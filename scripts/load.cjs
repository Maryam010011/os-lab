const os = require("node:os");
const { login } = require("./rehearsal.cjs");

const base = process.env.BASE_URL || "http://127.0.0.1:8080";
const SEED = Number(process.env.LOAD_SEED || 20270101);

function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function httpCall(path, token, body) {
  const t0 = performance.now();
  const res = await fetch(`${base}/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ms = performance.now() - t0;
  const node = res.headers.get("x-node") || "unknown";
  await res.text();
  return { status: res.status, ok: res.ok, ms, node };
}

function rankPercentile(sorted, p) {
  if (!sorted.length) return null;
  return Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(2));
}

async function run() {
  const rand = mulberry32(SEED);
  const curatorToken = await login("curator");
  const historianToken = await login("historian");

  // 100 warm reads
  for (let i = 0; i < 100; i++) {
    await httpCall(`api/folio/warm-${i % 10}`, historianToken);
  }

  const totalOps = 1000;
  const clients = 20;
  const opsPerClient = totalOps / clients;
  const readLatencies = [];
  const writeLatencies = [];
  const perNode = {};
  let unexpectedErrors = 0;
  let deliberateConflicts = 0;
  const acceptedKeys = [];

  const tStart = performance.now();
  await Promise.all(
    Array.from({ length: clients }, async (_, cIdx) => {
      for (let i = 0; i < opsPerClient; i++) {
        const opIndex = cIdx * opsPerClient + i;
        const r = rand();
        let res;
        if (opIndex < 120) {
          // 120 decisions on independent folios
          const folioId = `load-${SEED}-${opIndex}`;
          const key = `k-${SEED}-${opIndex}`;
          res = await httpCall(`api/folio/${folioId}`, curatorToken, {
            key,
            version: 0,
            action: "open",
          });
          if (res.ok) {
            writeLatencies.push(res.ms);
            acceptedKeys.push({ folioId, key });
          } else unexpectedErrors++;
        } else if (r < 0.05) {
          // deliberate version conflict
          res = await httpCall(`api/folio/load-${SEED}-0`, curatorToken, {
            key: `conflict-${SEED}-${opIndex}`,
            version: 0,
            action: "open",
          });
          if (res.status === 409) deliberateConflicts++;
          else unexpectedErrors++;
        } else {
          const target = `load-${SEED}-${Math.floor(rand() * 120)}`;
          res = await httpCall(`api/folio/${target}`, historianToken);
          if (res.ok) readLatencies.push(res.ms);
          else unexpectedErrors++;
        }
        perNode[res.node] = (perNode[res.node] || 0) + 1;
      }
    }),
  );
  const totalMs = performance.now() - tStart;

  readLatencies.sort((a, b) => a - b);
  writeLatencies.sort((a, b) => a - b);

  const report = {
    seed: SEED,
    hardware: {
      cpus: os.cpus().length,
      model: os.cpus()[0]?.model,
      totalMemMB: Math.round(os.totalmem() / 1048576),
      platform: os.platform(),
    },
    totalOperations: totalOps,
    clients,
    durationMs: Number(totalMs.toFixed(1)),
    throughputOpsPerSec: Number(((totalOps / totalMs) * 1000).toFixed(2)),
    reads: {
      count: readLatencies.length,
      p50ms: rankPercentile(readLatencies, 0.5),
      p95ms: rankPercentile(readLatencies, 0.95),
    },
    decisions: {
      count: writeLatencies.length,
      p50ms: rankPercentile(writeLatencies, 0.5),
      p95ms: rankPercentile(writeLatencies, 0.95),
      acceptedKeysCount: acceptedKeys.length,
    },
    deliberateConflicts,
    unexpectedErrors,
    perNode,
  };

  console.log(JSON.stringify(report, null, 2));
  if (unexpectedErrors > totalOps * 0.01) process.exitCode = 1;
}

run();
