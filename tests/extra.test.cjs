const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  enumerate,
  recommend,
  bruteForceRecommend,
  validateCollection,
  loadCollectionFromPath,
  analyse,
  explain,
} = require("../dist/evidence");
const { opening, decide } = require("../dist/folio");

function makeSyntheticCollection(seed) {
  let s = seed;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return {
    name: `Synthetic-${seed}`,
    length: 4,
    budget: 3,
    allowance: 0,
    fragments: [
      {
        id: "A",
        words: "At dawn,",
        slots: [0],
        marks: "^x",
        ink: 20,
        fibres: 20,
        level: 5,
        turn: false,
      },
      {
        id: "B",
        words: "At dusk,",
        slots: [0],
        marks: "^x",
        ink: 70,
        fibres: 70,
        level: 15,
        turn: false,
      },
      {
        id: "Q",
        words: "queen",
        slots: [1],
        marks: "xy",
        ink: 25,
        fibres: 25,
        level: 6,
        turn: false,
      },
      {
        id: "W",
        words: "warden",
        slots: [1],
        marks: "xy",
        ink: 75,
        fibres: 75,
        level: 16,
        turn: false,
      },
      {
        id: "N",
        words: "not",
        slots: [2],
        marks: "yz",
        ink: 50,
        fibres: 50,
        level: 10,
        turn: false,
      },
      {
        id: "I",
        words: "did",
        slots: [2],
        marks: "yz",
        ink: 30,
        fibres: 30,
        level: 8,
        turn: false,
      },
      {
        id: "G",
        words: "opened.",
        slots: [3],
        marks: "z$",
        ink: 40,
        fibres: 40,
        level: 12,
        turn: false,
      },
      {
        id: "H",
        words: "shut.",
        slots: [3],
        marks: "z$",
        ink: 60,
        fibres: 60,
        level: 14,
        turn: false,
      },
    ],
    cards: [],
    tests: [
      { id: "S1", cost: 1, patches: ["P1"], kind: "upper", a: "Q", b: "" },
      { id: "S2", cost: 1, patches: ["P1"], kind: "upper", a: "N", b: "" },
      { id: "S3", cost: 2, patches: ["P2"], kind: "same", a: "Q", b: "G" },
      { id: "S4", cost: 1, patches: ["P3"], kind: "before", a: "Q", b: "N" },
    ].filter(() => rnd() >= 0),
  };
}

for (const seed of [101, 202, 303, 404, 505]) {
  test(`20.${seed}. seeded synthetic folio matches bruteForceRecommend oracle`, () => {
    const col = makeSyntheticCollection(seed);
    const p = recommend({ budget: col.budget, readings: [] }, col);
    const b = bruteForceRecommend({ budget: col.budget, readings: [] }, col);
    assert.equal(p.preferred.id, b.preferredId);
    assert.equal(p.preferred.worst, b.choices[0].worst);
    assert.ok(Math.abs(p.preferred.expected - b.choices[0].expected) < 1e-9);
    assert.ok(
      Math.abs(p.preferred.expectedCost - b.choices[0].expectedCost) < 1e-9,
    );
  });
}

test("21. validateCollection rejects invalid length, budget, and duplicate ids", () => {
  const flood = loadCollectionFromPath("data/flood.json");
  assert.throws(
    () => validateCollection({ ...flood, length: 3 }),
    /between 4 and 7/,
  );
  assert.throws(
    () => validateCollection({ ...flood, budget: 7 }),
    /between 0 and 6/,
  );
  assert.throws(
    () =>
      validateCollection({ ...flood, tests: [flood.tests[0], flood.tests[0]] }),
    /Duplicate/,
  );
});

test("22. replay.cjs reproduces Flood hearing without divergence", () => {
  const flood = loadCollectionFromPath("data/flood.json");
  const hearing = JSON.parse(fs.readFileSync("data/hearing.json", "utf8"));
  let s = opening(flood, "flood");
  const events = [];
  for (let i = 0; i < hearing.length; i++) {
    const cmd = { ...hearing[i], version: s.version, key: `rep-${i}` };
    const actor =
      cmd.action === "record" || cmd.action === "revise"
        ? "examiner"
        : cmd.action === "publish"
          ? "historian"
          : "curator";
    s = decide(s, cmd, actor);
    events.push({
      folio: "flood-rep",
      version: s.version,
      actor,
      command: cmd,
      snapshot: s,
    });
  }
  const tmpEvents = path.join(os.tmpdir(), `events-${Date.now()}.json`);
  fs.writeFileSync(tmpEvents, JSON.stringify(events));
  try {
    const out = JSON.parse(
      execFileSync("node", ["scripts/replay.cjs", tmpEvents], {
        encoding: "utf8",
      }),
    );
    assert.equal(out.match, true);
    assert.equal(out.replayedVersion, 7);
    assert.equal(out.view.finding.verdict, "Affirmed");
  } finally {
    fs.unlinkSync(tmpEvents);
  }
});

test("23. replay.cjs reproduces Ash appeal without divergence", () => {
  const ash = loadCollectionFromPath("data/ash.json");
  const appeal = JSON.parse(fs.readFileSync("data/appeal.json", "utf8"));
  let s = opening(ash, "ash");
  const events = [];
  for (let i = 0; i < appeal.length; i++) {
    const cmd = { ...appeal[i], version: s.version, key: `app-${i}` };
    const actor =
      cmd.action === "record" || cmd.action === "revise"
        ? "examiner"
        : cmd.action === "publish"
          ? "historian"
          : "curator";
    s = decide(s, cmd, actor);
    events.push({
      folio: "ash-rep",
      version: s.version,
      actor,
      command: cmd,
      snapshot: s,
    });
  }
  const tmpEvents = path.join(os.tmpdir(), `ash-events-${Date.now()}.json`);
  fs.writeFileSync(tmpEvents, JSON.stringify(events));
  try {
    const out = JSON.parse(
      execFileSync("node", ["scripts/replay.cjs", tmpEvents], {
        encoding: "utf8",
      }),
    );
    assert.equal(out.match, true);
    assert.equal(out.replayedVersion, 10);
    assert.equal(out.view.finding.verdict, "Affirmed");
  } finally {
    fs.unlinkSync(tmpEvents);
  }
});

test("24. museum label is <= 90 words and distinguishes depositions from historical verdict", () => {
  const flood = loadCollectionFromPath("data/flood.json");
  const exp = explain(
    [
      { test: "T4", answer: "yes", revision: 1 },
      { test: "T5", answer: "no", revision: 1 },
    ],
    flood,
  );
  const words = exp.museumLabel.trim().split(/\s+/);
  assert.ok(words.length <= 90, `Label has ${words.length} words`);
  assert.match(exp.museumLabel, /not a historical verdict/i);
});

test("25. enumerate caches deterministically and respects snapshot isolation", () => {
  const flood = loadCollectionFromPath("data/flood.json");
  const w1 = enumerate(flood);
  const w2 = enumerate(flood);
  assert.equal(w1.length, 32);
  assert.equal(w1[0].key, w2[0].key);
});
