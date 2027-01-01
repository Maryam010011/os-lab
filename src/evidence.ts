import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  SeamModel,
  clampProbability,
  loadModel,
  predictWithModel,
} from "./model";

export type Strip = {
  id: string;
  words: string;
  slots: number[];
  marks: string;
  ink: number;
  fibres: number;
  level: number;
  turn: boolean;
};

export type Fact = { kind: string; a: string; b: string };
export type Card = Fact & { box: string; yes: boolean };
export type Probe = Fact & { id: string; cost: number; patches: string[] };

export type Collection = {
  name: string;
  length: number;
  budget: number;
  allowance: number;
  fragments: Strip[];
  cards: Card[];
  tests: Probe[];
};

export type Reading = {
  test: string;
  answer: string;
  revision: number;
  reason?: string;
};

export type Position = {
  budget: number;
  readings: Reading[];
  pending?: string;
};

export const asciiCmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function hashCollection(col: Collection): string {
  return createHash("sha256")
    .update(JSON.stringify(col))
    .digest("hex")
    .slice(0, 16);
}

export function validateCollection(col: Collection): void {
  if (!col || typeof col !== "object") throw new Error("Invalid collection");
  if (!Number.isInteger(col.length) || col.length < 4 || col.length > 7) {
    throw new Error("Collection length must be an integer between 4 and 7");
  }
  if (!Number.isInteger(col.budget) || col.budget < 0 || col.budget > 6) {
    throw new Error("Collection budget must be an integer between 0 and 6");
  }
  if (!Number.isInteger(col.allowance) || col.allowance < 0) {
    throw new Error("Collection allowance must be a non-negative integer");
  }
  if (
    !Array.isArray(col.fragments) ||
    col.fragments.length === 0 ||
    col.fragments.length > 14
  ) {
    throw new Error("Collection must have between 1 and 14 fragments");
  }
  const fragIds = new Set<string>();
  for (const f of col.fragments) {
    if (!f.id || fragIds.has(f.id))
      throw new Error(`Duplicate or empty fragment id: ${f.id}`);
    fragIds.add(f.id);
    if (typeof f.marks !== "string" || f.marks.length !== 2) {
      throw new Error(`Invalid marks on fragment ${f.id}`);
    }
    if (
      !Array.isArray(f.slots) ||
      f.slots.length === 0 ||
      f.slots.some((s) => !Number.isInteger(s) || s < 0 || s >= col.length)
    ) {
      throw new Error(`Invalid slots on fragment ${f.id}`);
    }
    if (
      f.ink < 0 ||
      f.ink > 100 ||
      f.fibres < 0 ||
      f.fibres > 100 ||
      f.level < 0
    ) {
      throw new Error(`Invalid readings on fragment ${f.id}`);
    }
  }
  for (const req of ["A", "B", "Q", "W", "N"]) {
    if (!fragIds.has(req)) throw new Error(`Missing required fragment ${req}`);
  }
  if (!Array.isArray(col.cards) || col.cards.length > 12) {
    throw new Error("Collection may have at most 12 cards");
  }
  const validKinds = new Set(["upper", "same", "turned", "before"]);
  for (const c of col.cards) {
    if (!validKinds.has(c.kind))
      throw new Error(`Invalid card kind: ${c.kind}`);
    if (!fragIds.has(c.a))
      throw new Error(`Invalid card fragment ref a: ${c.a}`);
    if ((c.kind === "same" || c.kind === "before") && !fragIds.has(c.b)) {
      throw new Error(`Invalid card fragment ref b: ${c.b}`);
    }
  }
  if (!Array.isArray(col.tests) || col.tests.length > 10) {
    throw new Error("Collection may have at most 10 inspections");
  }
  const testIds = new Set<string>();
  for (const t of col.tests) {
    if (!t.id || testIds.has(t.id))
      throw new Error(`Duplicate or empty test id: ${t.id}`);
    testIds.add(t.id);
    if (!Number.isInteger(t.cost) || t.cost <= 0) {
      throw new Error(`Inspection ${t.id} must have positive integer cost`);
    }
    if (!Array.isArray(t.patches) || t.patches.length === 0) {
      throw new Error(`Inspection ${t.id} must list at least one patch`);
    }
    if (!validKinds.has(t.kind))
      throw new Error(`Invalid test kind: ${t.kind}`);
    if (!fragIds.has(t.a))
      throw new Error(`Invalid test fragment ref a: ${t.a}`);
    if ((t.kind === "same" || t.kind === "before") && !fragIds.has(t.b)) {
      throw new Error(`Invalid test fragment ref b: ${t.b}`);
    }
  }
}

export function loadCollectionFromPath(filePath: string): Collection {
  const col = JSON.parse(readFileSync(filePath, "utf8")) as Collection;
  validateCollection(col);
  return col;
}

const defaultCollectionPath =
  process.env.COLLECTION_PATH ||
  `data/${process.env.COLLECTION === "ash" ? "ash" : "flood"}.json`;

export const collection: Collection = loadCollectionFromPath(
  defaultCollectionPath,
);
export const collectionHash: string = hashCollection(collection);
export const model: SeamModel = loadModel();

export function probability(
  s: { ink: number; fibres: number; gap: number },
  m: SeamModel = model,
): number {
  return predictWithModel(s, m);
}

export type Tile = Strip & { reverse: boolean; left: string; right: string };
export type Rows = Tile[][];

export function holds(rows: Rows, rule: Fact): boolean {
  const a = rows.findIndex((row) => row.some((t) => t.id === rule.a));
  const b = rows.findIndex((row) => row.some((t) => t.id === rule.b));
  switch (rule.kind) {
    case "upper":
      return a === 0;
    case "same":
      return a !== -1 && a === b;
    case "turned":
      return a !== -1 && rows[a].some((t) => t.id === rule.a && t.reverse);
    case "before":
      return (
        a !== -1 &&
        a === b &&
        rows[a].findIndex((t) => t.id === rule.a) <
          rows[b].findIndex((t) => t.id === rule.b)
      );
    default:
      return false;
  }
}

/**
 * Internal seam join rule: exterior markers (^ and $) are forbidden internally,
 * and ? never replaces an exterior marker.
 */
export const join = (left: string, right: string): boolean =>
  left !== "^" &&
  left !== "$" &&
  right !== "^" &&
  right !== "$" &&
  (left === "?" || right === "?" || left === right);

function edge(a: Tile, b: Tile, m: SeamModel = model) {
  const x = {
    ink: 100 - Math.abs(a.ink - b.ink),
    fibres: 100 - Math.abs(a.fibres - b.fibres),
    gap: Math.abs(a.level - b.level),
  };
  return { from: a.id, to: b.id, ...x, p: probability(x, m) };
}

function describe(rows: Rows, col: Collection, m: SeamModel = model) {
  const disagreeingCards = col.cards.filter((c) => holds(rows, c) !== c.yes);
  const disagreeingByBox: Record<string, Card[]> = {};
  for (const c of disagreeingCards) {
    if (!disagreeingByBox[c.box]) disagreeingByBox[c.box] = [];
    disagreeingByBox[c.box].push(c);
  }
  const disputedBoxes = Object.keys(disagreeingByBox).sort(asciiCmp);
  const seams = rows.flatMap((row) =>
    row.slice(1).map((b, i) => edge(row[i], b, m)),
  );
  const names = rows.map((row) =>
    row.map((t) => t.id + (t.reverse ? "-" : "+")),
  );
  const key = names.map((row) => row.join(".")).join("/");
  const score = seams.reduce((n, e) => n + Math.log(clampProbability(e.p)), 0);
  const denied = holds(rows, { kind: "same", a: "Q", b: "N" });
  return {
    key,
    names,
    tiles: rows.map((r) =>
      r.map((t) => ({
        id: t.id,
        reverse: t.reverse,
        words: t.words,
        left: t.left,
        right: t.right,
      })),
    ),
    denied,
    rejected: disputedBoxes,
    disagreeingByBox,
    score,
    seams,
    lines: rows.map((r) => r.map((t) => t.words).join(" ")),
    answers: Object.fromEntries(
      col.tests.map((t) => [t.id, holds(rows, t) ? "yes" : "no"]),
    ),
  };
}

export type World = ReturnType<typeof describe>;

const worldCache = new Map<string, World[]>();

export function enumerate(
  col: Collection = collection,
  m: SeamModel = model,
): World[] {
  const cacheKey = `${hashCollection(col)}:${m.version}:${JSON.stringify(m.w ?? m.constant ?? "")}`;
  const hit = worldCache.get(cacheKey);
  if (hit) return hit;

  const out: World[] = [];
  const size = col.length;
  const used = new Set<string>();
  const rows: Rows = [[], []];

  function visit(n: number) {
    if (n === 2 * size) {
      const w = describe(rows, col, m);
      if (w.rejected.length <= col.allowance) out.push(w);
      return;
    }
    const colIdx = n % size;
    const r = Math.floor(n / size);
    const line = rows[r];
    for (const s of col.fragments) {
      if (
        used.has(s.id) ||
        !s.slots.includes(colIdx) ||
        (colIdx === 0 && s.id !== (r === 0 ? "A" : "B"))
      ) {
        continue;
      }
      for (const reverse of s.turn ? [false, true] : [false]) {
        const left = s.marks[reverse ? 1 : 0];
        const right = s.marks[reverse ? 0 : 1];
        if (colIdx === 0) {
          if (left !== "^" || right === "^" || right === "$") continue;
        } else {
          if (!join(line[colIdx - 1].right, left)) continue;
        }
        if (colIdx === size - 1) {
          if (right !== "$" || left === "^" || left === "$") continue;
        } else if (colIdx > 0) {
          if (right === "^" || right === "$") continue;
        }
        line.push({ ...s, reverse, left, right });
        used.add(s.id);
        visit(n + 1);
        used.delete(s.id);
        line.pop();
      }
    }
  }

  visit(0);
  out.sort((a, b) => b.score - a.score || asciiCmp(a.key, b.key));
  worldCache.set(cacheKey, out);
  return out;
}

export function survivors(
  readings: Reading[],
  col: Collection = collection,
  m: SeamModel = model,
): World[] {
  return enumerate(col, m).filter((w) =>
    readings.every(
      (r) => r.answer === "blank" || w.answers[r.test] === r.answer,
    ),
  );
}

export function inspect(
  key: string,
  readings: Reading[],
  col: Collection = collection,
  m: SeamModel = model,
) {
  const pool = survivors(readings, col, m);
  const found = pool.find((w) => w.key === key);
  if (found) return { admitted: true, world: found, reasons: [] as string[] };

  const reasons: string[] = [];
  const parts = key.split("/");
  if (parts.length !== 2) {
    return {
      admitted: false,
      world: null,
      reasons: ["Arrangement must have two rows separated by '/'"],
    };
  }
  const rowTokens = parts.map((p) => p.split(".").filter(Boolean));
  if (
    rowTokens[0].length !== col.length ||
    rowTokens[1].length !== col.length
  ) {
    return {
      admitted: false,
      world: null,
      reasons: [`Each row must contain ${col.length} fragments`],
    };
  }
  const fragMap = new Map(col.fragments.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const builtRows: Rows = [[], []];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < col.length; c++) {
      const tok = rowTokens[r][c];
      const sign = tok.slice(-1);
      const id = tok.slice(0, -1);
      if (sign !== "+" && sign !== "-") {
        reasons.push(`Invalid orientation token '${tok}'`);
        continue;
      }
      const frag = fragMap.get(id);
      if (!frag) {
        reasons.push(`Unknown fragment '${id}'`);
        continue;
      }
      if (seen.has(id)) reasons.push(`Duplicate fragment '${id}'`);
      seen.add(id);
      const reverse = sign === "-";
      if (reverse && !frag.turn)
        reasons.push(`Fragment '${id}' cannot be reversed`);
      if (c === 0 && id !== (r === 0 ? "A" : "B")) {
        reasons.push(
          `Column 0 of ${r === 0 ? "Dawn" : "Dusk"} must be '${r === 0 ? "A" : "B"}'`,
        );
      }
      if (!frag.slots.includes(c))
        reasons.push(`Fragment '${id}' is not permitted at column ${c}`);
      const left = frag.marks[reverse ? 1 : 0];
      const right = frag.marks[reverse ? 0 : 1];
      if (c === 0 && left !== "^")
        reasons.push(`Exterior left of '${id}' must be '^'`);
      if (c === col.length - 1 && right !== "$")
        reasons.push(`Exterior right of '${id}' must be '$'`);
      if (
        c > 0 &&
        builtRows[r][c - 1] &&
        !join(builtRows[r][c - 1].right, left)
      ) {
        reasons.push(
          `Seam mismatch between '${builtRows[r][c - 1].id}' (${builtRows[r][c - 1].right}) and '${id}' (${left})`,
        );
      }
      builtRows[r].push({ ...frag, reverse, left, right });
    }
  }
  if (reasons.length === 0) {
    const w = describe(builtRows, col, m);
    if (w.rejected.length > col.allowance) {
      reasons.push(
        `Disputed boxes (${w.rejected.join(", ")}) exceed allowance (${col.allowance})`,
      );
    }
    for (const r of readings) {
      if (r.answer !== "blank" && w.answers[r.test] !== r.answer) {
        reasons.push(`Conflicts with inspection ${r.test}=${r.answer}`);
      }
    }
  }
  return { admitted: false, world: null, reasons };
}

function counts(pool: World[]) {
  const negative = pool.filter((w) => w.denied).length;
  const positive = pool.length - negative;
  return {
    negative,
    positive,
    pairs: negative * positive,
  };
}

export function buildMuseumLabel(
  verdict: string,
  col: Collection,
  minimalSet: string[],
  strongestDenial: World | null,
  strongestAffirmation: World | null,
): string {
  if (verdict === "Affirmed") {
    const ev = minimalSet.length
      ? `inspections ${minimalSet.join(", ")}`
      : "the opening catalogue";
    return `In ${col.name}, ${ev} establish that the depositions place the negation away from the queen, affirming her order. This label describes the surviving witness texts only and is not a historical verdict on the queen's conduct.`;
  }
  if (verdict === "Denied") {
    const ev = minimalSet.length
      ? `inspections ${minimalSet.join(", ")}`
      : "the opening catalogue";
    return `In ${col.name}, ${ev} establish that the depositions place the negation with the queen, denying her order. This label describes the surviving witness texts only and is not a historical verdict on the queen's conduct.`;
  }
  if (verdict === "Disputed") {
    const dLine = strongestDenial ? strongestDenial.lines[0] : "denial reading";
    const aLine = strongestAffirmation
      ? strongestAffirmation.lines[0]
      : "affirmation reading";
    return `In ${col.name}, surviving reconstructions remain disputed between opposing readings ("${aLine}" versus "${dLine}"). This label describes the surviving witness texts only and is not a historical verdict on the queen's conduct.`;
  }
  return `In ${col.name}, the recorded readings admit no consistent reconstruction (Conflict). This label describes the surviving witness texts only and is not a historical verdict on the queen's conduct.`;
}

export function analyse(
  readings: Reading[],
  col: Collection = collection,
  m: SeamModel = model,
  meta?: { folioId?: string; version?: number; collectionHash?: string },
) {
  const pool = survivors(readings, col, m);
  const { negative, positive, pairs } = counts(pool);
  const verdict = !pool.length
    ? "Conflict"
    : !negative
      ? "Affirmed"
      : !positive
        ? "Denied"
        : "Disputed";
  const distinctTranscriptions = new Set(pool.map((w) => w.lines.join("\n")))
    .size;
  const maxScore = pool[0]?.score ?? 0;
  const weights = pool.map((w) => Math.exp(w.score - maxScore));
  const mass = weights.reduce((a, b) => a + b, 0);
  const sample = pool.slice(0, 12);

  const strongestDenial = pool.find((w) => w.denied) ?? null;
  const strongestAffirmation = pool.find((w) => !w.denied) ?? null;

  const changedPositions: {
    row: number;
    col: number;
    denial: { id: string; reverse: boolean; words: string };
    affirmation: { id: string; reverse: boolean; words: string };
  }[] = [];
  const seamDifferences: {
    row: number;
    seamIndex: number;
    denialSeam: string;
    affirmationSeam: string;
    denialLogP: number;
    affirmationLogP: number;
    diff: number;
  }[] = [];

  if (strongestDenial && strongestAffirmation) {
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < col.length; c++) {
        const dt = strongestDenial.tiles[r][c];
        const at = strongestAffirmation.tiles[r][c];
        if (dt.id !== at.id || dt.reverse !== at.reverse) {
          changedPositions.push({
            row: r,
            col: c,
            denial: { id: dt.id, reverse: dt.reverse, words: dt.words },
            affirmation: { id: at.id, reverse: at.reverse, words: at.words },
          });
        }
      }
    }
    const perRow = col.length - 1;
    for (let i = 0; i < strongestDenial.seams.length; i++) {
      const ds = strongestDenial.seams[i];
      const as = strongestAffirmation.seams[i];
      const dLog = Math.log(clampProbability(ds.p));
      const aLog = Math.log(clampProbability(as.p));
      seamDifferences.push({
        row: Math.floor(i / perRow),
        seamIndex: i % perRow,
        denialSeam: `${ds.from}->${ds.to}`,
        affirmationSeam: `${as.from}->${as.to}`,
        denialLogP: dLog,
        affirmationLogP: aLog,
        diff: dLog - aLog,
      });
    }
  }

  return {
    folioId: meta?.folioId ?? null,
    version: meta?.version ?? null,
    modelVersion: m.version,
    collectionHash: meta?.collectionHash ?? hashCollection(col),
    verdict,
    negative,
    positive,
    pairs,
    total: pool.length,
    distinctTranscriptions,
    confidence:
      verdict === "Conflict" || !mass
        ? null
        : weights.filter((_, i) => pool[i].denied).reduce((a, b) => a + b, 0) /
          mass,
    candidates: sample.map((w) => ({
      key: w.key,
      score: w.score,
      weight: mass ? Math.exp(w.score - maxScore) / mass : 0,
      denied: w.denied,
      lines: w.lines,
      names: w.names,
      seams: w.seams,
      disagreeingByBox: w.disagreeingByBox,
    })),
    contrast: pool.find((w) => w.denied !== pool[0].denied)?.key ?? null,
    strongestDenial: strongestDenial
      ? {
          key: strongestDenial.key,
          score: strongestDenial.score,
          lines: strongestDenial.lines,
          seams: strongestDenial.seams,
          disagreeingByBox: strongestDenial.disagreeingByBox,
        }
      : null,
    strongestAffirmation: strongestAffirmation
      ? {
          key: strongestAffirmation.key,
          score: strongestAffirmation.score,
          lines: strongestAffirmation.lines,
          seams: strongestAffirmation.seams,
          disagreeingByBox: strongestAffirmation.disagreeingByBox,
        }
      : null,
    changedPositions,
    seamDifferences,
    constrainingCards: col.cards,
    activeReadings: readings,
    correlationNote:
      "Correlated seams share fragments and catalogue constraints, so the summed log-probability weights are relative rankings rather than independent calibrated posteriors.",
  };
}

export function remaining(s: Position, col: Collection = collection): Probe[] {
  const usedIds = new Set(s.readings.map((r) => r.test));
  if (s.pending) usedIds.add(s.pending);
  const consumedPatches = new Set<string>();
  for (const t of col.tests) {
    if (usedIds.has(t.id)) {
      for (const p of t.patches) consumedPatches.add(p);
    }
  }
  return col.tests.filter(
    (t) =>
      t.cost <= s.budget &&
      !usedIds.has(t.id) &&
      !t.patches.some((p) => consumedPatches.has(p)),
  );
}

export type PlanBranch = {
  answer: "yes" | "no" | "blank";
  probability: number;
  size: number;
  worst: number;
  expected: number;
  expectedCost: number;
  nextPreferred: string | null;
  subChoices?: PlanChoice[];
};

export type PlanChoice = {
  id: string;
  cost: number;
  worst: number;
  expected: number;
  expectedCost: number;
  branches: PlanBranch[];
};

function compareChoices(a: PlanChoice, b: PlanChoice): number {
  if (a.worst !== b.worst) return a.worst - b.worst;
  if (Math.abs(a.expected - b.expected) > 1e-9) return a.expected - b.expected;
  if (Math.abs(a.expectedCost - b.expectedCost) > 1e-9) {
    return a.expectedCost - b.expectedCost;
  }
  if (a.id === "STOP" && b.id !== "STOP") return -1;
  if (b.id === "STOP" && a.id !== "STOP") return 1;
  return asciiCmp(a.id, b.id);
}

export function recommend(
  s: Position,
  col: Collection = collection,
  m: SeamModel = model,
  expandLevels = 2,
) {
  const t0 = performance.now();
  const allWorlds = enumerate(col, m);
  const worldIndex = new Map(allWorlds.map((w, i) => [w.key, i]));
  const pool = survivors(readingsFromPosition(s), col, m);

  if (pool.length === 0) {
    return {
      suspended: true,
      verdict: "Conflict",
      preferred: null,
      choices: [] as PlanChoice[],
      cheapestRule: null,
      states: 0,
      runtimeMs: Number((performance.now() - t0).toFixed(3)),
    };
  }

  const memo = new Map<string, { choices: PlanChoice[]; best: PlanChoice }>();

  function solve(
    subPool: World[],
    legalTests: Probe[],
    credits: number,
    blankAllowed: boolean,
    depthRemaining: number,
  ): { choices: PlanChoice[]; best: PlanChoice } {
    const mask = subPool
      .map((w) => worldIndex.get(w.key)!)
      .sort((a, b) => a - b)
      .join(",");
    const legalKey = legalTests
      .map((t) => t.id)
      .sort(asciiCmp)
      .join(",");
    const stateKey = `${mask}|${credits}|${legalKey}|${blankAllowed ? 1 : 0}`;
    const cached = memo.get(stateKey);
    if (cached && depthRemaining <= 0) return cached;

    const { pairs } = counts(subPool);
    const stopChoice: PlanChoice = {
      id: "STOP",
      cost: 0,
      worst: pairs,
      expected: pairs,
      expectedCost: 0,
      branches: [],
    };

    if (pairs === 0 || legalTests.length === 0) {
      const res = { choices: [stopChoice], best: stopChoice };
      memo.set(stateKey, res);
      return res;
    }

    const choices: PlanChoice[] = [stopChoice];
    for (const t of legalTests) {
      if (t.cost > credits) continue;
      const nextLegal = legalTests.filter(
        (u) =>
          u.id !== t.id &&
          u.cost <= credits - t.cost &&
          !u.patches.some((p) => t.patches.includes(p)),
      );
      const yesPool = subPool.filter((w) => w.answers[t.id] === "yes");
      const noPool = subPool.filter((w) => w.answers[t.id] === "no");
      const branches: PlanBranch[] = [];

      const rawBranches: {
        answer: "yes" | "no" | "blank";
        nextPool: World[];
        nextBlank: boolean;
        prob: number;
      }[] = [];
      const nonBlankShare = blankAllowed ? 0.8 : 1.0;
      if (yesPool.length > 0) {
        rawBranches.push({
          answer: "yes",
          nextPool: yesPool,
          nextBlank: blankAllowed,
          prob: nonBlankShare * (yesPool.length / subPool.length),
        });
      }
      if (noPool.length > 0) {
        rawBranches.push({
          answer: "no",
          nextPool: noPool,
          nextBlank: blankAllowed,
          prob: nonBlankShare * (noPool.length / subPool.length),
        });
      }
      if (blankAllowed) {
        rawBranches.push({
          answer: "blank",
          nextPool: subPool,
          nextBlank: false,
          prob: 0.2,
        });
      }

      for (const b of rawBranches) {
        const child = solve(
          b.nextPool,
          nextLegal,
          credits - t.cost,
          b.nextBlank,
          depthRemaining - 1,
        );
        branches.push({
          answer: b.answer,
          probability: b.prob,
          size: b.nextPool.length,
          worst: child.best.worst,
          expected: child.best.expected,
          expectedCost: child.best.expectedCost,
          nextPreferred: child.best.id,
          ...(depthRemaining > 0 ? { subChoices: child.choices } : {}),
        });
      }

      const worst = Math.max(...branches.map((b) => b.worst));
      const expected = branches.reduce(
        (acc, b) => acc + b.probability * b.expected,
        0,
      );
      const expectedCost =
        t.cost +
        branches.reduce((acc, b) => acc + b.probability * b.expectedCost, 0);

      choices.push({
        id: t.id,
        cost: t.cost,
        worst,
        expected,
        expectedCost,
        branches,
      });
    }

    choices.sort(compareChoices);
    const res = { choices, best: choices[0] };
    memo.set(stateKey, res);
    return res;
  }

  const startLegal = remaining(s, col);
  const blankAllowed = !s.readings.some((r) => r.answer === "blank");
  const solved = solve(pool, startLegal, s.budget, blankAllowed, expandLevels);

  const cheapestLegal = [...startLegal].sort(
    (a, b) => a.cost - b.cost || asciiCmp(a.id, b.id),
  )[0];
  const cheapestRule =
    counts(pool).pairs === 0 || !cheapestLegal ? "STOP" : cheapestLegal.id;

  return {
    suspended: false,
    verdict:
      counts(pool).pairs === 0
        ? pool[0].denied
          ? "Denied"
          : "Affirmed"
        : "Disputed",
    preferred: solved.best,
    choices: solved.choices,
    cheapestRule,
    states: memo.size,
    runtimeMs: Number((performance.now() - t0).toFixed(3)),
  };
}

function readingsFromPosition(s: Position): Reading[] {
  return s.readings;
}

/**
 * Generates all subsets of indices [0..n-1] of exact size k in lexicographical order.
 */
function* combinations(
  n: number,
  k: number,
  start = 0,
  cur: number[] = [],
): Generator<number[]> {
  if (cur.length === k) {
    yield [...cur];
    return;
  }
  for (let i = start; i <= n - (k - cur.length); i++) {
    cur.push(i);
    yield* combinations(n, k, i + 1, cur);
    cur.pop();
  }
}

export type PrunedBranch = {
  depth: number;
  fragment: string;
  reverse: boolean;
  reason: string;
};

export function generateProofCertificate(
  readings: Reading[],
  targetVerdict: "Affirmed" | "Denied",
  col: Collection = collection,
) {
  const oppositeDenied = targetVerdict === "Affirmed"; // prove oppositeDenied is impossible
  const size = col.length;
  const used = new Set<string>();
  const rows: Rows = [[], []];
  const prunedBranches: PrunedBranch[] = [];
  let witnessesFound = 0;

  function trace(n: number) {
    if (n === 2 * size) {
      const disputed = new Set(
        col.cards.filter((c) => holds(rows, c) !== c.yes).map((c) => c.box),
      );
      if (disputed.size > col.allowance) {
        prunedBranches.push({
          depth: n,
          fragment: "COMPLETE",
          reverse: false,
          reason: `box_allowance:${disputed.size}>${col.allowance}`,
        });
        return;
      }
      for (const r of readings) {
        if (r.answer === "blank") continue;
        const t = col.tests.find((x) => x.id === r.test);
        if (!t) continue;
        const ans = holds(rows, t) ? "yes" : "no";
        if (ans !== r.answer) {
          prunedBranches.push({
            depth: n,
            fragment: "COMPLETE",
            reverse: false,
            reason: `reading_mismatch:${r.test}`,
          });
          return;
        }
      }
      const isDenied = holds(rows, { kind: "same", a: "Q", b: "N" });
      if (isDenied === oppositeDenied) {
        witnessesFound++;
      } else {
        prunedBranches.push({
          depth: n,
          fragment: "COMPLETE",
          reverse: false,
          reason: "matches_target_verdict",
        });
      }
      return;
    }

    const colIdx = n % size;
    const r = Math.floor(n / size);
    const line = rows[r];
    for (const s of col.fragments) {
      if (used.has(s.id)) continue;
      if (!s.slots.includes(colIdx)) {
        prunedBranches.push({
          depth: n,
          fragment: s.id,
          reverse: false,
          reason: "slot",
        });
        continue;
      }
      if (colIdx === 0 && s.id !== (r === 0 ? "A" : "B")) {
        prunedBranches.push({
          depth: n,
          fragment: s.id,
          reverse: false,
          reason: "anchor",
        });
        continue;
      }
      for (const reverse of s.turn ? [false, true] : [false]) {
        const left = s.marks[reverse ? 1 : 0];
        const right = s.marks[reverse ? 0 : 1];
        if (colIdx === 0 && (left !== "^" || right === "^" || right === "$")) {
          prunedBranches.push({
            depth: n,
            fragment: s.id,
            reverse,
            reason: "exterior_mark",
          });
          continue;
        }
        if (colIdx > 0 && !join(line[colIdx - 1].right, left)) {
          prunedBranches.push({
            depth: n,
            fragment: s.id,
            reverse,
            reason: "seam_mismatch",
          });
          continue;
        }
        if (
          colIdx === size - 1 &&
          (right !== "$" || left === "^" || left === "$")
        ) {
          prunedBranches.push({
            depth: n,
            fragment: s.id,
            reverse,
            reason: "exterior_mark",
          });
          continue;
        }
        if (
          colIdx > 0 &&
          colIdx < size - 1 &&
          (right === "^" || right === "$")
        ) {
          prunedBranches.push({
            depth: n,
            fragment: s.id,
            reverse,
            reason: "exterior_mark",
          });
          continue;
        }
        line.push({ ...s, reverse, left, right });
        used.add(s.id);
        trace(n + 1);
        used.delete(s.id);
        line.pop();
      }
    }
  }

  trace(0);
  return {
    targetVerdict,
    oppositeClaimImpossibility: witnessesFound === 0,
    oppositeWitnessesFound: witnessesFound,
    prunedCount: prunedBranches.length,
    prunedBranches,
  };
}

export function explain(
  readings: Reading[],
  col: Collection = collection,
  m: SeamModel = model,
) {
  const pool = survivors(readings, col, m);
  const { negative, positive } = counts(pool);
  const verdict = !pool.length
    ? "Conflict"
    : !negative
      ? "Affirmed"
      : !positive
        ? "Denied"
        : "Disputed";

  const nonBlank = [...readings]
    .filter((r) => r.answer !== "blank")
    .sort((a, b) => asciiCmp(a.test, b.test));

  const verdictFor = (subset: Reading[]) => {
    const p = survivors(subset, col, m);
    const c = counts(p);
    if (!p.length) return "Conflict";
    if (!c.negative) return "Affirmed";
    if (!c.positive) return "Denied";
    return "Disputed";
  };

  if (verdict === "Affirmed" || verdict === "Denied") {
    let minimalSet: string[] = [];
    let subsetsCheckedSmaller = 0;
    let found = false;
    for (let k = 0; k <= nonBlank.length && !found; k++) {
      for (const idxs of combinations(nonBlank.length, k)) {
        const sub = idxs.map((i) => nonBlank[i]);
        if (verdictFor(sub) === verdict) {
          minimalSet = sub.map((r) => r.test);
          found = true;
          break;
        }
        subsetsCheckedSmaller++;
      }
    }
    const witness = pool[0];
    const certificate = generateProofCertificate(readings, verdict, col);
    return {
      verdict,
      minimalDecisiveSet: minimalSet,
      subsetsCheckedSmaller,
      witness: { key: witness.key, lines: witness.lines, names: witness.names },
      certificate,
      museumLabel: buildMuseumLabel(verdict, col, minimalSet, null, null),
    };
  }

  if (verdict === "Conflict") {
    let smallestInconsistentSet: string[] = [];
    let checkedInconsistentSmaller = 0;
    let foundInc = false;
    for (let k = 0; k <= nonBlank.length && !foundInc; k++) {
      for (const idxs of combinations(nonBlank.length, k)) {
        const sub = idxs.map((i) => nonBlank[i]);
        if (verdictFor(sub) === "Conflict") {
          smallestInconsistentSet = sub.map((r) => r.test);
          foundInc = true;
          break;
        }
        checkedInconsistentSmaller++;
      }
    }

    let smallestRestoringWithdrawal: string[] | null = null;
    let checkedWithdrawSmaller = 0;
    let restoredPreview: { verdict: string; total: number } | null = null;
    if (verdictFor([]) !== "Conflict") {
      let foundWith = false;
      for (let k = 1; k <= nonBlank.length && !foundWith; k++) {
        for (const idxs of combinations(nonBlank.length, k)) {
          const drop = new Set(idxs);
          const remainingSub = nonBlank.filter((_, i) => !drop.has(i));
          const subPool = survivors(remainingSub, col, m);
          if (subPool.length > 0) {
            smallestRestoringWithdrawal = idxs.map((i) => nonBlank[i].test);
            const c = counts(subPool);
            restoredPreview = {
              verdict: !c.negative
                ? "Affirmed"
                : !c.positive
                  ? "Denied"
                  : "Disputed",
              total: subPool.length,
            };
            foundWith = true;
            break;
          }
          checkedWithdrawSmaller++;
        }
      }
    }

    return {
      verdict,
      smallestInconsistentSet,
      checkedInconsistentSmaller,
      smallestRestoringWithdrawal,
      checkedWithdrawSmaller,
      unrepairable: smallestRestoringWithdrawal === null,
      restoredPreview,
      note: "The smallest inconsistent set identifies the minimal contradiction, whereas the smallest restoring withdrawal identifies the fewest readings whose temporary removal restores at least one admissible arrangement.",
      museumLabel: buildMuseumLabel(verdict, col, [], null, null),
    };
  }

  return {
    verdict,
    strongestDenial: pool.find((w) => w.denied)?.key ?? null,
    strongestAffirmation: pool.find((w) => !w.denied)?.key ?? null,
    museumLabel: buildMuseumLabel(
      verdict,
      col,
      [],
      pool.find((w) => w.denied) ?? null,
      pool.find((w) => !w.denied) ?? null,
    ),
  };
}

/**
 * Independently written brute-force enumerator (no shared memoisation or planner helpers)
 * for verifying recommend() on small inputs.
 */
export function bruteForceRecommend(
  s: Position,
  col: Collection = collection,
  m: SeamModel = model,
) {
  const pool = survivors(s.readings, col, m);
  if (pool.length === 0) return { preferredId: null, choices: [] };

  function solveRec(
    curPool: World[],
    usedTests: Set<string>,
    usedPatches: Set<string>,
    credits: number,
    blankOk: boolean,
  ): { id: string; worst: number; expected: number; expectedCost: number }[] {
    const neg = curPool.filter((w) => w.denied).length;
    const pos = curPool.length - neg;
    const pairs = neg * pos;
    const opts: {
      id: string;
      worst: number;
      expected: number;
      expectedCost: number;
    }[] = [{ id: "STOP", worst: pairs, expected: pairs, expectedCost: 0 }];
    if (pairs === 0) return opts;

    for (const t of col.tests) {
      if (usedTests.has(t.id) || t.cost > credits) continue;
      if (t.patches.some((p) => usedPatches.has(p))) continue;

      const nextUsed = new Set(usedTests);
      nextUsed.add(t.id);
      const nextPatches = new Set(usedPatches);
      for (const p of t.patches) nextPatches.add(p);

      const yesP = curPool.filter((w) => w.answers[t.id] === "yes");
      const noP = curPool.filter((w) => w.answers[t.id] === "no");

      const branches: {
        p: number;
        res: { worst: number; expected: number; expectedCost: number };
      }[] = [];
      const share = blankOk ? 0.8 : 1.0;
      if (yesP.length) {
        const best = solveRec(
          yesP,
          nextUsed,
          nextPatches,
          credits - t.cost,
          blankOk,
        )[0];
        branches.push({ p: share * (yesP.length / curPool.length), res: best });
      }
      if (noP.length) {
        const best = solveRec(
          noP,
          nextUsed,
          nextPatches,
          credits - t.cost,
          blankOk,
        )[0];
        branches.push({ p: share * (noP.length / curPool.length), res: best });
      }
      if (blankOk) {
        const best = solveRec(
          curPool,
          nextUsed,
          nextPatches,
          credits - t.cost,
          false,
        )[0];
        branches.push({ p: 0.2, res: best });
      }

      opts.push({
        id: t.id,
        worst: Math.max(...branches.map((b) => b.res.worst)),
        expected: branches.reduce((a, b) => a + b.p * b.res.expected, 0),
        expectedCost:
          t.cost + branches.reduce((a, b) => a + b.p * b.res.expectedCost, 0),
      });
    }

    opts.sort((a, b) => {
      if (a.worst !== b.worst) return a.worst - b.worst;
      if (Math.abs(a.expected - b.expected) > 1e-9)
        return a.expected - b.expected;
      if (Math.abs(a.expectedCost - b.expectedCost) > 1e-9)
        return a.expectedCost - b.expectedCost;
      if (a.id === "STOP") return -1;
      if (b.id === "STOP") return 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return opts;
  }

  const usedT = new Set(s.readings.map((r) => r.test));
  if (s.pending) usedT.add(s.pending);
  const usedP = new Set<string>();
  for (const t of col.tests) {
    if (usedT.has(t.id)) t.patches.forEach((p) => usedP.add(p));
  }
  const blankOk = !s.readings.some((r) => r.answer === "blank");
  const choices = solveRec(pool, usedT, usedP, s.budget, blankOk);
  return { preferredId: choices[0].id, choices };
}
