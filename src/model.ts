import { readFileSync } from "node:fs";

export type SeamInput = { ink: number; fibres: number; gap: number };

export type SeamModel = {
  version: string;
  method?: string;
  w?: number[];
  constant?: number;
  brier?: number;
  trainingRows?: number;
  featureOrder?: string[];
  transforms?: Record<string, string>;
  dataHash?: string;
  seed?: number | null;
  command?: string;
};

export const PROB_MIN = 1e-9;
export const PROB_MAX = 1 - 1e-9;

export function clampProbability(p: number): number {
  return Math.min(PROB_MAX, Math.max(PROB_MIN, p));
}

/**
 * Shared feature extraction for both training/evaluation and serving.
 * Scales ink and fibres by 100, and gap by 25 (matching archive.json [0, 25]).
 */
export function seamFeatures(s: SeamInput): [number, number, number, number] {
  return [1, s.ink / 100, s.fibres / 100, s.gap / 25];
}

export function predictWithModel(s: SeamInput, m: SeamModel): number {
  if (m.method === "constant" && typeof m.constant === "number") {
    return clampProbability(m.constant);
  }
  const w = m.w ?? [0, 0, 0, 0];
  const x = seamFeatures(s);
  const z = x.reduce((sum, val, i) => sum + val * (w[i] ?? 0), 0);
  return clampProbability(1 / (1 + Math.exp(-z)));
}

export function loadModel(
  path = process.env.MODEL_PATH || "data/model.json",
): SeamModel {
  return JSON.parse(readFileSync(path, "utf8")) as SeamModel;
}
