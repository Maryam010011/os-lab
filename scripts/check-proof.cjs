#!/usr/bin/env node
/**
 * Independent proof certificate verifier.
 * Verifies an Affirmed/Denied proof certificate from the raw collection JSON,
 * readings, and certificate without importing any application code.
 */
const fs = require("node:fs");

function holds(rows, rule) {
  const a = rows.findIndex((row) => row.some((t) => t.id === rule.a));
  const b = rows.findIndex((row) => row.some((t) => t.id === rule.b));
  if (rule.kind === "upper") return a === 0;
  if (rule.kind === "same") return a !== -1 && a === b;
  if (rule.kind === "turned")
    return a !== -1 && rows[a].some((t) => t.id === rule.a && t.reverse);
  if (rule.kind === "before") {
    return (
      a !== -1 &&
      a === b &&
      rows[a].findIndex((t) => t.id === rule.a) <
        rows[b].findIndex((t) => t.id === rule.b)
    );
  }
  return false;
}

function join(l, r) {
  return (
    l !== "^" &&
    l !== "$" &&
    r !== "^" &&
    r !== "$" &&
    (l === "?" || r === "?" || l === r)
  );
}

function verifyProof(col, readings, targetVerdict, witnessKey, certificate) {
  const size = col.length;
  const fragMap = new Map(col.fragments.map((f) => [f.id, f]));
  const parts = witnessKey.split("/");
  if (parts.length !== 2) throw new Error("Witness key must have 2 rows");
  const rows = parts.map((rowStr, r) =>
    rowStr.split(".").map((tok, c) => {
      const sign = tok.slice(-1);
      const id = tok.slice(0, -1);
      const f = fragMap.get(id);
      if (!f) throw new Error(`Unknown fragment ${id}`);
      const rev = sign === "-";
      if (rev && !f.turn) throw new Error(`Fragment ${id} cannot turn`);
      if (c === 0 && id !== (r === 0 ? "A" : "B"))
        throw new Error(`Bad anchor ${id}`);
      if (!f.slots.includes(c)) throw new Error(`Bad slot ${c} for ${id}`);
      const left = f.marks[rev ? 1 : 0];
      const right = f.marks[rev ? 0 : 1];
      if (c === 0 && left !== "^") throw new Error("Missing ^");
      if (c === size - 1 && right !== "$") throw new Error("Missing $");
      return { ...f, reverse: rev, left, right };
    }),
  );
  for (let r = 0; r < 2; r++) {
    for (let c = 1; c < size; c++) {
      if (!join(rows[r][c - 1].right, rows[r][c].left))
        throw new Error("Seam mismatch in witness");
    }
  }
  const disputed = new Set(
    col.cards.filter((c) => holds(rows, c) !== c.yes).map((c) => c.box),
  );
  if (disputed.size > col.allowance)
    throw new Error("Witness exceeds box allowance");
  for (const r of readings) {
    if (r.answer === "blank") continue;
    const t = col.tests.find((x) => x.id === r.test);
    if ((holds(rows, t) ? "yes" : "no") !== r.answer)
      throw new Error(`Witness violates ${r.test}`);
  }
  const witnessDenied = holds(rows, { kind: "same", a: "Q", b: "N" });
  if ((targetVerdict === "Denied") !== witnessDenied)
    throw new Error("Witness does not match verdict");

  // Independently re-run exhaustive search for opposite claim
  const oppositeDenied = targetVerdict === "Affirmed";
  let oppositeCount = 0;
  const used = new Set();
  const curRows = [[], []];
  function dfs(n) {
    if (n === 2 * size) {
      const disp = new Set(
        col.cards.filter((c) => holds(curRows, c) !== c.yes).map((c) => c.box),
      );
      if (disp.size > col.allowance) return;
      for (const r of readings) {
        if (r.answer === "blank") continue;
        const t = col.tests.find((x) => x.id === r.test);
        if ((holds(curRows, t) ? "yes" : "no") !== r.answer) return;
      }
      if (holds(curRows, { kind: "same", a: "Q", b: "N" }) === oppositeDenied) {
        oppositeCount++;
      }
      return;
    }
    const c = n % size;
    const r = Math.floor(n / size);
    for (const f of col.fragments) {
      if (used.has(f.id) || !f.slots.includes(c)) continue;
      if (c === 0 && f.id !== (r === 0 ? "A" : "B")) continue;
      for (const rev of f.turn ? [false, true] : [false]) {
        const left = f.marks[rev ? 1 : 0];
        const right = f.marks[rev ? 0 : 1];
        if (c === 0 && (left !== "^" || right === "^" || right === "$"))
          continue;
        if (c > 0 && !join(curRows[r][c - 1].right, left)) continue;
        if (c === size - 1 && (right !== "$" || left === "^" || left === "$"))
          continue;
        if (c > 0 && c < size - 1 && (right === "^" || right === "$")) continue;
        curRows[r].push({ ...f, reverse: rev, left, right });
        used.add(f.id);
        dfs(n + 1);
        used.delete(f.id);
        curRows[r].pop();
      }
    }
  }
  dfs(0);
  if (oppositeCount !== 0)
    throw new Error(`Opposite claim has ${oppositeCount} witnesses`);
  if (!certificate || certificate.oppositeClaimImpossibility !== true) {
    throw new Error("Certificate does not assert impossibility");
  }
  return {
    ok: true,
    targetVerdict,
    witnessKey,
    oppositeCount: 0,
    prunedCount: certificate.prunedCount,
  };
}

if (require.main === module) {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: node scripts/check-proof.cjs <proof.json>");
    process.exit(1);
  }
  const payload = JSON.parse(fs.readFileSync(file, "utf8"));
  const res = verifyProof(
    payload.collection,
    payload.readings,
    payload.verdict,
    payload.witness.key,
    payload.certificate,
  );
  console.log(JSON.stringify(res));
}

module.exports = { verifyProof };
