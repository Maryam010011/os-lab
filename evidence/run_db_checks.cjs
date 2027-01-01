const { DataSource } = require("typeorm");
const { Client } = require("pg");
const { execFileSync } = require("child_process");
const fs = require("fs");
const { InitSchema1700000000000 } = require(process.cwd() + "/dist/migrations/1700000000000-InitSchema");

(async () => {
  // 1. Fresh migration on evidence_mig
  const ds = new DataSource({
    type: "postgres",
    url: process.env.MIG_URL,
    migrations: [InitSchema1700000000000],
  });
  await ds.initialize();
  const migs = await ds.runMigrations();
  console.log("FRESH_MIGRATIONS:", migs.map((m) => m.name));

  // 2. Two-connection lock test (advisory lock + lock_timeout 500ms)
  const c1 = new Client({ connectionString: process.env.MIG_URL });
  const c2 = new Client({ connectionString: process.env.MIG_URL });
  const c3 = new Client({ connectionString: process.env.MIG_URL });
  await Promise.all([c1.connect(), c2.connect(), c3.connect()]);

  await c1.query("BEGIN");
  await c1.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["lock-folio"]);

  await c2.query("BEGIN");
  await c2.query("SET LOCAL lock_timeout = '500ms'");
  let lockErr = null;
  try {
    await c2.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["lock-folio"]);
  } catch (e) {
    lockErr = { code: e.code, message: e.message };
  }
  await c2.query("ROLLBACK");

  await c3.query("BEGIN");
  await c3.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["unrelated-folio"]);
  await c3.query("COMMIT");
  await c1.query("COMMIT");
  console.log("TWO_CONN_LOCK:", { sameFolioBlocked: lockErr, unrelatedFolioProgressed: true });
  await Promise.all([c1.end(), c2.end(), c3.end()]);

  // 3. Synthetic 10,000-row dataset + EXPLAIN ANALYZE
  await ds.query(
    "INSERT INTO folio (id, state) SELECT 'syn-' || g, '{}' FROM generate_series(1, 200) g ON CONFLICT DO NOTHING",
  );
  await ds.query(
    "INSERT INTO decision (folio, version, actor, key, command, snapshot, at) SELECT 'syn-' || ((g % 200) + 1), (g / 200) + 1, 'curator', 'k-' || g, '{}', '{}', '2027-01-01T00:00:00Z' FROM generate_series(1, 10000) g ON CONFLICT DO NOTHING",
  );
  await ds.query("ANALYZE decision");
  const plan = await ds.query(
    "EXPLAIN ANALYZE SELECT * FROM decision WHERE folio = 'syn-42' ORDER BY version ASC",
  );
  console.log("EXPLAIN_ANALYZE:\n" + plan.map((r) => r["QUERY PLAN"]).join("\n"));

  // 4. Verify append-only trigger on decision
  let triggerErr = null;
  try {
    await ds.query("DELETE FROM decision WHERE folio = 'syn-42'");
  } catch (e) {
    triggerErr = e.message;
  }
  console.log("APPEND_ONLY_TRIGGER:", triggerErr);
  await ds.destroy();

  // 5. Replay from restored database (evidence_restore)
  const rc = new Client({ connectionString: process.env.RESTORE_URL });
  await rc.connect();
  const res = await rc.query(
    "SELECT folio, version, actor, command::json, snapshot::json FROM decision WHERE folio LIKE 'folio-%' ORDER BY version ASC",
  );
  await rc.end();
  fs.writeFileSync("/tmp/restored-events.json", JSON.stringify(res.rows));
  const out = execFileSync("node", ["scripts/replay.cjs", "/tmp/restored-events.json"], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(out);
  console.log("PG_DUMP_RESTORE_REPLAY:", {
    rows: res.rows.length,
    match: parsed.match,
    replayedVersion: parsed.replayedVersion,
    verdict: parsed.view.finding.verdict,
  });
})();
