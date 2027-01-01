#!/usr/bin/env node
const fs = require("node:fs");
const { opening, view, decide } = require("../dist/folio");

const events = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const at = Number(process.argv[3] ?? events.length);
if (!Number.isInteger(at) || at < 0 || at > events.length) {
  throw new Error("Unknown decision");
}

let state = events[0]?.snapshot?.collection
  ? opening(events[0].snapshot.collection, events[0].snapshot.collectionHash)
  : opening();

const divergences = [];
for (const e of events.slice(0, at)) {
  if (e.version !== state.version + 1) {
    throw new Error(
      `Unexpected order: expected ${state.version + 1}, got ${e.version}`,
    );
  }
  state = decide(state, e.command, e.actor);
  if (e.snapshot) {
    const expected = JSON.stringify({
      phase: state.phase,
      version: state.version,
      pending: state.pending,
      budget: state.budget,
      readings: state.readings,
    });
    const recorded = JSON.stringify({
      phase: e.snapshot.phase,
      version: e.snapshot.version,
      pending: e.snapshot.pending,
      budget: e.snapshot.budget,
      readings: e.snapshot.readings,
    });
    if (expected !== recorded) {
      divergences.push({ version: e.version, expected, recorded });
      break;
    }
  }
}

const finalView = view(state, events[0]?.folio);
console.log(
  JSON.stringify(
    {
      replayedVersion: state.version,
      divergences,
      match: divergences.length === 0,
      view: finalView,
    },
    null,
    2,
  ),
);
