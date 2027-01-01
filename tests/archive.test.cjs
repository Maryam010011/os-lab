const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { opening, decide, view } = require("../dist/folio");
const {
  asciiCmp,
  join,
  holds,
  probability,
  analyse,
  inspect,
  remaining,
  recommend,
  explain,
  bruteForceRecommend,
  loadCollectionFromPath,
  model,
} = require("../dist/evidence");
const {
  clampProbability,
  seamFeatures,
  predictWithModel,
} = require("../dist/model");
const { verifyProof } = require("../scripts/check-proof.cjs");

const flood = loadCollectionFromPath("data/flood.json");
const ash = loadCollectionFromPath("data/ash.json");

test("1. join allows matching and ? internally", () => {
  assert.ok(join("x", "x"));
  assert.ok(join("?", "a"));
  assert.equal(join("z", "x"), false);
});

test("2. exterior markers ^ and $ are forbidden internally even with ?", () => {
  assert.equal(join("^", "?"), false);
  assert.equal(join("?", "^"), false);
  assert.equal(join("$", "?"), false);
  assert.equal(join("?", "$"), false);
});

test("3. holds('before') requires same row", () => {
  const rows = [
    [{ id: "A" }, { id: "X" }],
    [{ id: "B" }, { id: "Y" }],
  ];
  assert.equal(holds(rows, { kind: "before", a: "A", b: "X" }), true);
  assert.equal(holds(rows, { kind: "before", a: "X", b: "B" }), false);
});

test("4. ASCII tie breaking is deterministic", () => {
  assert.ok(asciiCmp("A", "a") < 0);
  assert.ok(asciiCmp("T10", "T2") < 0);
});

test("5. probability is clamped to [1e-9, 1 - 1e-9]", () => {
  assert.equal(clampProbability(0), 1e-9);
  assert.equal(clampProbability(1), 1 - 1e-9);
  const p = probability({ ink: 45, fibres: 70, gap: 8 });
  assert.ok(p >= 1e-9 && p <= 1 - 1e-9);
});

test("6. train and serve use identical seam feature scaling", () => {
  const sample = { ink: 80, fibres: 60, gap: 20 };
  assert.deepEqual(seamFeatures(sample), [1, 0.8, 0.6, 0.8]);
  assert.equal(probability(sample), predictWithModel(sample, model));
});

test("7. flood opening counts: 32 arrangements, D=16, A=16, pairs=256, 4 transcriptions", () => {
  const a = analyse([], flood);
  assert.equal(a.total, 32);
  assert.equal(a.negative, 16);
  assert.equal(a.positive, 16);
  assert.equal(a.pairs, 256);
  assert.equal(a.distinctTranscriptions, 4);
  assert.equal(a.verdict, "Disputed");
  assert.ok(a.strongestDenial && a.strongestAffirmation);
  assert.ok(a.changedPositions.length > 0);
  assert.ok(a.seamDifferences.length > 0);
});

test("8. flood opening planner prefers T6 and matches all 9 test expectations", () => {
  const p = recommend({ budget: flood.budget, readings: [] }, flood);
  assert.equal(p.preferred.id, "T6");
  const byId = Object.fromEntries(p.choices.map((c) => [c.id, c]));
  const expected = {
    T6: [6, 0.384, 3.47],
    T9: [9, 1.1712, 3.812],
    T4: [9, 1.4412, 3.605],
    T7: [9, 2.0512, 3.797],
    T5: [15, 4.536, 4],
    T2: [15, 5.304, 3.6],
    T3: [25, 5.3184, 3.765],
    T8: [36, 12.12, 4],
    T1: [36, 13.976, 4],
  };
  for (const [id, [w, exp, cost]] of Object.entries(expected)) {
    assert.equal(byId[id].worst, w, `${id} worst`);
    assert.ok(Math.abs(byId[id].expected - exp) < 1e-9, `${id} expected`);
    assert.ok(Math.abs(byId[id].expectedCost - cost) < 1e-9, `${id} cost`);
  }
});

test("9. flood after T4=yes: 8 arrangements, D=4, A=4, pairs=16, prefers T9", () => {
  const readings = [{ test: "T4", answer: "yes", revision: 1 }];
  const a = analyse(readings, flood);
  assert.equal(a.total, 8);
  assert.equal(a.negative, 4);
  assert.equal(a.positive, 4);
  assert.equal(a.pairs, 16);
  const p = recommend({ budget: 3, readings }, flood);
  assert.equal(p.preferred.id, "T9");
  assert.equal(p.preferred.worst, 0);
  assert.equal(p.preferred.expected, 0);
  assert.ok(Math.abs(p.preferred.expectedCost - 1.4) < 1e-9);
});

test("10. flood after T5=no: 4 arrangements, Affirmed, STOP, minimal decisive set [T4, T5]", () => {
  const readings = [
    { test: "T4", answer: "yes", revision: 1 },
    { test: "T5", answer: "no", revision: 1 },
  ];
  const a = analyse(readings, flood);
  assert.equal(a.total, 4);
  assert.equal(a.negative, 0);
  assert.equal(a.positive, 4);
  assert.equal(a.verdict, "Affirmed");
  const p = recommend({ budget: 1, readings }, flood);
  assert.equal(p.preferred.id, "STOP");
  const exp = explain(readings, flood);
  assert.deepEqual(exp.minimalDecisiveSet, ["T4", "T5"]);
  const verified = verifyProof(
    flood,
    readings,
    "Affirmed",
    exp.witness.key,
    exp.certificate,
  );
  assert.equal(verified.ok, true);
});

test("11. flood blank variants: T4=blank,T5=no -> 16 Disputed; T4=yes,T5=blank -> 8 Disputed", () => {
  const v1 = analyse(
    [
      { test: "T4", answer: "blank", revision: 1 },
      { test: "T5", answer: "no", revision: 1 },
    ],
    flood,
  );
  assert.equal(v1.total, 16);
  assert.equal(v1.verdict, "Disputed");

  const v2 = analyse(
    [
      { test: "T4", answer: "yes", revision: 1 },
      { test: "T5", answer: "blank", revision: 1 },
    ],
    flood,
  );
  assert.equal(v2.total, 8);
  assert.equal(v2.verdict, "Disputed");
});

test("12. ash opening, conflict, withdrawal, and appeal revision", () => {
  const a0 = analyse([], ash);
  assert.equal(a0.total, 4);
  assert.equal(a0.verdict, "Disputed");
  assert.equal(
    recommend({ budget: ash.budget, readings: [] }, ash).preferred.id,
    "L1",
  );

  let s = opening(ash, "ash");
  s = decide(s, { key: "k1", version: 0, action: "open" }, "curator");
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "L1" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "L1", answer: "yes" },
    "examiner",
  );
  assert.equal(analyse(s.readings, ash).total, 2);

  s = decide(
    s,
    { key: "k4", version: 3, action: "authorise", test: "L2" },
    "curator",
  );
  s = decide(
    s,
    { key: "k5", version: 4, action: "record", test: "L2", answer: "yes" },
    "examiner",
  );
  assert.equal(analyse(s.readings, ash).total, 1);

  s = decide(
    s,
    { key: "k6", version: 5, action: "authorise", test: "L3" },
    "curator",
  );
  s = decide(
    s,
    { key: "k7", version: 6, action: "record", test: "L3", answer: "no" },
    "examiner",
  );
  const conflictA = analyse(s.readings, ash);
  assert.equal(conflictA.total, 0);
  assert.equal(conflictA.verdict, "Conflict");
  assert.equal(conflictA.confidence, null);

  const expC = explain(s.readings, ash);
  assert.deepEqual(expC.smallestInconsistentSet, ["L1", "L2", "L3"]);
  assert.deepEqual(expC.smallestRestoringWithdrawal, ["L1"]);
  assert.equal(expC.restoredPreview.verdict, "Denied");
  assert.equal(expC.restoredPreview.total, 1);

  // Conflict blocks authorise
  assert.throws(
    () =>
      decide(
        s,
        { key: "k8", version: 7, action: "authorise", test: "L4" },
        "curator",
      ),
    /Conflict/,
  );

  // Revise L3 to yes
  s = decide(
    s,
    {
      key: "k8",
      version: 7,
      action: "revise",
      test: "L3",
      answer: "yes",
      reason: "Second reading",
    },
    "examiner",
  );
  assert.equal(s.budget, 0);
  const resolved = analyse(s.readings, ash);
  assert.equal(resolved.total, 1);
  assert.equal(resolved.verdict, "Affirmed");
  assert.deepEqual(explain(s.readings, ash).minimalDecisiveSet, ["L1"]);
});

test("13. blank and pending authorisations consume patches immediately", () => {
  let s = opening(flood, "flood");
  s = decide(s, { key: "k1", version: 0, action: "open" }, "curator");
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T4" },
    "curator",
  );
  // T4 uses patch N1; T2 also uses N1, so T2 must be unavailable while pending
  assert.equal(
    remaining(s, flood).some((t) => t.id === "T2"),
    false,
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T4", answer: "blank" },
    "examiner",
  );
  // After blank, N1 remains consumed
  assert.equal(
    remaining(s, flood).some((t) => t.id === "T2"),
    false,
  );
});

test("14. at most one blank reading per folio", () => {
  let s = opening(flood, "flood");
  s = decide(s, { key: "k1", version: 0, action: "open" }, "curator");
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T4" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T4", answer: "blank" },
    "examiner",
  );
  s = decide(
    s,
    { key: "k4", version: 3, action: "authorise", test: "T5" },
    "curator",
  );
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k5",
          version: 4,
          action: "record",
          test: "T5",
          answer: "blank",
        },
        "examiner",
      ),
    /one blank/,
  );
});

test("15. revise rejects blank readings, blank target, and unchanged answer", () => {
  let s = opening(flood, "flood");
  s = decide(s, { key: "k1", version: 0, action: "open" }, "curator");
  s = decide(
    s,
    { key: "k2", version: 1, action: "authorise", test: "T4" },
    "curator",
  );
  s = decide(
    s,
    { key: "k3", version: 2, action: "record", test: "T4", answer: "blank" },
    "examiner",
  );
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k4",
          version: 3,
          action: "revise",
          test: "T4",
          answer: "yes",
          reason: "fix",
        },
        "examiner",
      ),
    /Blank/,
  );
  s = decide(
    s,
    { key: "k4", version: 3, action: "authorise", test: "T5" },
    "curator",
  );
  s = decide(
    s,
    { key: "k5", version: 4, action: "record", test: "T5", answer: "no" },
    "examiner",
  );
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k6",
          version: 5,
          action: "revise",
          test: "T5",
          answer: "no",
          reason: "same",
        },
        "examiner",
      ),
    /change/,
  );
  assert.throws(
    () =>
      decide(
        s,
        {
          key: "k6",
          version: 5,
          action: "revise",
          test: "T5",
          answer: "blank",
          reason: "bad",
        },
        "examiner",
      ),
    /yes or no/,
  );
});

test("16. command payload validation rejects extraneous fields per action", () => {
  const s = opening(flood, "flood");
  assert.throws(
    () =>
      decide(
        s,
        { key: "k1", version: 0, action: "open", test: "T1" },
        "curator",
      ),
    /does not accept/,
  );
});

test("17. inspect returns structured admitted flag and rejection reasons", () => {
  const bad = inspect("A+.Q+.D+.I+.O+.G+/B+.W+.E+.N+.P+.H+", [], flood);
  assert.equal(bad.admitted, false);
  assert.ok(Array.isArray(bad.reasons) && bad.reasons.length > 0);
  const f = analyse([], flood);
  const good = inspect(f.candidates[0].key, [], flood);
  assert.equal(good.admitted, true);
  assert.equal(good.reasons.length, 0);
});

test("18. planner matches independent bruteForceRecommend oracle on Flood and Ash", () => {
  const pFlood = recommend({ budget: 4, readings: [] }, flood);
  const bFlood = bruteForceRecommend({ budget: 4, readings: [] }, flood);
  assert.equal(pFlood.preferred.id, bFlood.preferredId);

  const pAsh = recommend({ budget: 3, readings: [] }, ash);
  const bAsh = bruteForceRecommend({ budget: 3, readings: [] }, ash);
  assert.equal(pAsh.preferred.id, bAsh.preferredId);
});

test("19. live NestJS API integration: auth, roles, ?at=400, idempotency, check, and Flood hearing", async () => {
  const tmpDb = path.join(os.tmpdir(), `palimpsest-test-${Date.now()}.sqlite`);
  const port = 3456;
  const proc = spawn("node", ["dist/main.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      DB_FILE: tmpDb,
      COLLECTION: "flood",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`${base}/health`);
        if (r.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }

    const login = async (name) => {
      const r = await fetch(`${base}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, password: `${name}-local` }),
      });
      assert.equal(r.status, 201);
      return (await r.json()).token;
    };

    const cur = await login("curator");
    const exm = await login("examiner");
    const his = await login("historian");

    // ?at=abc and ?at= must return 400
    const badAt1 = await fetch(`${base}/api/folio/f1?at=abc`, {
      headers: { Authorization: `Bearer ${cur}` },
    });
    assert.equal(badAt1.status, 400);
    const badAt2 = await fetch(`${base}/api/folio/f1?at=`, {
      headers: { Authorization: `Bearer ${cur}` },
    });
    assert.equal(badAt2.status, 400);

    // Role restriction: examiner cannot open
    const forbidden = await fetch(`${base}/api/folio/f1`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${exm}`,
      },
      body: JSON.stringify({ key: "k0", version: 0, action: "open" }),
    });
    assert.equal(forbidden.status, 403);

    // Execute full Flood hearing
    const hearing = JSON.parse(fs.readFileSync("data/hearing.json", "utf8"));
    let version = 0;
    for (let i = 0; i < hearing.length; i++) {
      const cmd = hearing[i];
      const tok =
        cmd.action === "record" || cmd.action === "revise"
          ? exm
          : cmd.action === "publish"
            ? his
            : cur;
      const r = await fetch(`${base}/api/folio/f1`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({ ...cmd, version, key: `h-${i}` }),
      });
      assert.equal(r.status, 201);
      const body = await r.json();
      version = body.version;
    }
    assert.equal(version, 7);

    // Idempotent replay returns original response; reused key with different payload -> 409
    const replay = await fetch(`${base}/api/folio/f1`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cur}`,
      },
      body: JSON.stringify({ action: "open", version: 0, key: "h-0" }),
    });
    assert.equal(replay.status, 201);
    const replayBody = await replay.json();
    assert.equal(replayBody.version, 1);

    const conflictKey = await fetch(`${base}/api/folio/f1`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cur}`,
      },
      body: JSON.stringify({ action: "submit", version: 0, key: "h-0" }),
    });
    assert.equal(conflictKey.status, 409);

    // Historical ?at=0 stays at version 0
    const v0 = await (
      await fetch(`${base}/api/folio/f1?at=0`, {
        headers: { Authorization: `Bearer ${his}` },
      })
    ).json();
    assert.equal(v0.version, 0);
    assert.equal(v0.finding.total, 32);
  } finally {
    proc.kill();
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  }
});
