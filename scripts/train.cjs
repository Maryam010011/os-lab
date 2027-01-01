const fs = require("node:fs");
const crypto = require("node:crypto");
const { seamFeatures, clampProbability } = require("../dist/model");

const raw = fs.readFileSync("data/archive.json", "utf8");
const rows = JSON.parse(raw);
const dataHash = crypto
  .createHash("sha256")
  .update(raw)
  .digest("hex")
  .slice(0, 16);

function fitLogit(trainRows) {
  const w = [0, 0, 0, 0];
  const predict = (s) => {
    const x = seamFeatures(s);
    const z = x.reduce((a, b, i) => a + b * w[i], 0);
    return clampProbability(1 / (1 + Math.exp(-z)));
  };
  for (let epoch = 0; epoch < 160; epoch++) {
    for (const s of trainRows) {
      const delta = s.joined - predict(s);
      seamFeatures(s).forEach((v, i) => (w[i] += 0.025 * v * delta));
    }
  }
  return { w, predict };
}

const train75 = rows.filter((r) => r.batch <= 75);
const dev76_90 = rows.filter((r) => r.batch > 75 && r.batch <= 90);
const train90 = rows.filter((r) => r.batch <= 90);
const eval91_120 = rows.filter((r) => r.batch > 90);

const devFit = fitLogit(train75);
const devBrier =
  dev76_90.reduce((a, s) => a + (s.joined - devFit.predict(s)) ** 2, 0) /
  dev76_90.length;

const finalFit = fitLogit(train90);
const brier =
  eval91_120.reduce((a, s) => a + (s.joined - finalFit.predict(s)) ** 2, 0) /
  eval91_120.length;

const model = {
  version: "logit-2",
  method: "logistic-regression",
  dataHash,
  featureOrder: ["bias", "ink/100", "fibres/100", "gap/25"],
  transforms: {
    ink: "s.ink / 100",
    fibres: "s.fibres / 100",
    gap: "s.gap / 25",
    clamp: "[1e-9, 1 - 1e-9]",
  },
  w: finalFit.w,
  devBrier,
  brier,
  trainingRows: train90.length,
  seed: null,
  command: "npm run train",
};

fs.writeFileSync("data/model.json", JSON.stringify(model, null, 2));
console.log(model);
