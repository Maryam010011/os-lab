const rows = require("../data/archive.json");
const {
  clampProbability,
  seamFeatures,
  predictWithModel,
} = require("../dist/model");
const {
  analyse,
  loadCollectionFromPath,
  model: activeModel,
  probability,
} = require("../dist/evidence");

const train75 = rows.filter((r) => r.batch <= 75);
const dev = rows.filter((r) => r.batch > 75 && r.batch <= 90);
const train90 = rows.filter((r) => r.batch <= 90);
const test = rows.filter((r) => r.batch > 90);

const mean = (a) => (a.length ? a.reduce((n, v) => n + v, 0) / a.length : null);

function fitLogit(trainSet) {
  const w = [0, 0, 0, 0];
  const predict = (s) => {
    const z = seamFeatures(s).reduce((a, b, i) => a + b * w[i], 0);
    return clampProbability(1 / (1 + Math.exp(-z)));
  };
  for (let epoch = 0; epoch < 160; epoch++) {
    for (const s of trainSet) {
      const delta = s.joined - predict(s);
      seamFeatures(s).forEach((v, i) => (w[i] += 0.025 * v * delta));
    }
  }
  return predict;
}

/**
 * Third method: Binned Naive Bayes (5 equal bins per feature, Laplace smoothing alpha=1).
 * Unseen bin combinations never fail or produce NaN because each marginal bin has +1 smoothing
 * and falls back smoothly toward the training prior.
 */
function fitBinnedNaiveBayes(trainSet, bins = 5, alpha = 1) {
  const pos = trainSet.filter((s) => s.joined === 1);
  const neg = trainSet.filter((s) => s.joined === 0);
  const priorPos = (pos.length + alpha) / (trainSet.length + 2 * alpha);

  const binInk = (v) =>
    Math.min(bins - 1, Math.max(0, Math.floor((v / 100) * bins)));
  const binFib = (v) =>
    Math.min(bins - 1, Math.max(0, Math.floor((v / 100) * bins)));
  const binGap = (v) =>
    Math.min(bins - 1, Math.max(0, Math.floor((v / 25) * bins)));

  const counts = (subset) => {
    const ink = Array(bins).fill(0);
    const fib = Array(bins).fill(0);
    const gap = Array(bins).fill(0);
    for (const s of subset) {
      ink[binInk(s.ink)]++;
      fib[binFib(s.fibres)]++;
      gap[binGap(s.gap)]++;
    }
    return { ink, fib, gap, n: subset.length };
  };

  const cPos = counts(pos);
  const cNeg = counts(neg);

  return (s) => {
    const bi = binInk(s.ink);
    const bf = binFib(s.fibres);
    const bg = binGap(s.gap);
    const pPos =
      priorPos *
      ((cPos.ink[bi] + alpha) / (cPos.n + bins * alpha)) *
      ((cPos.fib[bf] + alpha) / (cPos.n + bins * alpha)) *
      ((cPos.gap[bg] + alpha) / (cPos.n + bins * alpha));
    const pNeg =
      (1 - priorPos) *
      ((cNeg.ink[bi] + alpha) / (cNeg.n + bins * alpha)) *
      ((cNeg.fib[bf] + alpha) / (cNeg.n + bins * alpha)) *
      ((cNeg.gap[bg] + alpha) / (cNeg.n + bins * alpha));
    return clampProbability(pPos / (pPos + pNeg));
  };
}

function summary(predict, dataset) {
  const bands = Array.from({ length: 5 }, () => []);
  const obs = dataset.map((row) => {
    const p = clampProbability(predict(row));
    const idx = p >= 1 ? 4 : Math.min(4, Math.floor(p * 5));
    bands[idx].push({ p, y: row.joined });
    return (p - row.joined) ** 2;
  });
  return {
    n: obs.length,
    brier: mean(obs),
    bands: bands.map((b, i) => ({
      range:
        i === 4
          ? `[${(i / 5).toFixed(1)}, 1.0]`
          : `[${(i / 5).toFixed(1)}, ${((i + 1) / 5).toFixed(1)})`,
      n: b.length,
      predicted: mean(b.map((s) => s.p)),
      observed: mean(b.map((s) => s.y)),
    })),
  };
}

const const75 = mean(train75.map((s) => s.joined));
const logit75 = fitLogit(train75);
const nb75 = fitBinnedNaiveBayes(train75);

const const90 = mean(train90.map((s) => s.joined));
const logit90 = fitLogit(train90);
const nb90 = fitBinnedNaiveBayes(train90);

const flood = loadCollectionFromPath("data/flood.json");
const rankLogit = analyse([], flood, activeModel);
const rankConst = analyse([], flood, {
  version: "const-1",
  method: "constant",
  constant: const90,
});

const apiParity = test.every(
  (row) =>
    Math.abs(probability(row) - predictWithModel(row, activeModel)) < 1e-12,
);

console.log(
  JSON.stringify(
    {
      dev_76_90: {
        constant: summary(() => const75, dev).brier,
        logit: summary(logit75, dev).brier,
        naiveBayes: summary(nb75, dev).brier,
      },
      eval_91_120: {
        constant: summary(() => const90, test),
        logit: summary(logit90, test),
        naiveBayes: summary(nb90, test),
        activeApiModel: summary(probability, test),
      },
      apiParity,
      floodModelComparison: {
        logit: {
          verdict: rankLogit.verdict,
          total: rankLogit.total,
          D: rankLogit.negative,
          A: rankLogit.positive,
          topKey: rankLogit.candidates[0]?.key,
          confidence: rankLogit.confidence,
        },
        constant: {
          verdict: rankConst.verdict,
          total: rankConst.total,
          D: rankConst.negative,
          A: rankConst.positive,
          topKey: rankConst.candidates[0]?.key,
          confidence: rankConst.confidence,
        },
      },
    },
    null,
    2,
  ),
);
