# Palimpsest (CS 301 L Final Exam) — Engineering Report

**Student ID:** 241949 | **Course:** CS 301 L (Full Stack Web Development Lab) | **Date:** 1 January 2027

---

## 1. Executive Summary & Architecture

Palimpsest reconstructs two witness depositions (Dawn and Dusk), ranks physically admissible arrangements using a logistic-regression seam model, plans optimal non-repeatable inspections under a conservation budget, and records all decisions in an append-only journal.

- **Backend (`src/`):** NestJS (`main.ts`), JWT guard (`auth.guard.ts`), uniform HTTP error filter (`error.filter.ts`), domain & exact planner (`evidence.ts`), state machine & payload validation (`folio.ts`), shared seam features (`model.ts`), TypeORM persistence & Redis versioned cache (`store.ts`), and TypeORM migration (`migrations/1700000000000-InitSchema.ts`).
- **Frontend (`web/`):** React 19 + Redux Toolkit (`store.js`) + Context (`context/FolioContext.jsx`) + custom polling hook (`hooks/useFolio.js`) + routed views (`Table.jsx`, `Inspections.jsx`, `Journal.jsx`, `Login.jsx`, `FindingBanner.jsx`).
- **Operations (`ops/`, `scripts/`):** NGINX reverse proxy, Prometheus scrape & alert rules, Grafana dashboard, Docker Compose (2 replicas + Postgres + Redis + Prometheus + Grafana), seeded load generator (`load.cjs`), replay verifier (`replay.cjs`), and independent proof checker (`check-proof.cjs`).

---

## 2. Defect Summary

See [`docs/DEFECTS.md`](DEFECTS.md) for the full 19-item defect log with minimal inputs, expected vs. observed outputs, reasoning, and repeatable test names. Key fixes included:
1. `holds("before")` now enforces same-row ordering.
2. Allowance counts distinct disputed boxes rather than individual disagreeing cards (resolving Flood opening from 24 to 32).
3. `^` and `$` are forbidden on internal seams, and `?` cannot replace exterior markers.
4. Tie-breaking uses deterministic ascending ASCII order instead of `localeCompare`.
5. Seam probability is clamped to `[1e-9, 1 - 1e-9]`, and `train.cjs` + `src/evidence.ts` share `seamFeatures()` (`gap / 25`).
6. Blank and pending authorisations immediately consume cost and patches; at most one blank is permitted; `revise` allows only `yes <-> no` with a non-empty reason; Conflict blocks new authorisations.
7. Exact memoised planner (`recommend()`) with no depth cap, `STOP` choice at every state, 0.20 blank / 0.80 proportional yes/no split, and full surviving-set state key.
8. Versioned Redis keys (`folio:<id>:v<version>`), full-command idempotency returning stored responses without double-counting metrics, `?at=` 400 validation, structured `/check` JSON, and NGINX `/metrics/` blocking.

---

## 3. Rehearsal Evidence (Verified)

### 3.1 Flood Depositions (`data/flood.json`, `data/hearing.json`)
- **Opening (v0/v1):** 32 arrangements, D=16, A=16, pairs=256, 4 distinct transcriptions, `Disputed`. Preferred inspection: **T6** (worst=6, expected=0.384, expectedCost=3.47). Competitors: T9 (9, 1.1712, 3.812), T4 (9, 1.4412, 3.605), T7 (9, 2.0512, 3.797), T5 (15, 4.536, 4.0), T2 (15, 5.304, 3.6), T3 (25, 5.3184, 3.765), T8 (36, 12.12, 4.0), T1 (36, 13.976, 4.0), STOP (256, 256, 0).
- **After T4=yes (budget 3):** 8 arrangements, D=4, A=4, pairs=16, `Disputed`. Preferred: **T9** (worst=0, expected=0, expectedCost=1.4).
- **After T5=no (budget 1):** 4 arrangements, D=0, A=4, `Affirmed`, consumed patches `N1, O1, O2, Q1`, preferred `STOP`. Smallest decisive set: **`[T4, T5]`**. Verified independently by `scripts/check-proof.cjs`.
- **Blank variants:** `T4=blank, T5=no` -> 16 arrangements (`Disputed`); `T4=yes, T5=blank` -> 8 arrangements (`Disputed`).

### 3.2 Ash Copy (`data/ash.json`, `data/appeal.json`)
- **Opening:** 4 arrangements, D=2, A=2, `Disputed`, preferred **L1**.
- **After L1=yes, L2=yes, L3=no (budget 0):** 0 arrangements, **`Conflict`**, confidence `null`. Smallest inconsistent set: **`[L1, L2, L3]`**. Smallest restoring withdrawal: **`[L1]`** (restores 1 `Denied` arrangement as a read-only comparison).
- **After L3 revised to yes (budget 0):** 1 arrangement, **`Affirmed`**, smallest decisive set **`[L1]`**, budget remains 0.

---

## 4. Planner Comparison

- **Exact DP vs. Cheapest-Legal-Then-ID:** On Flood opening, cheapest-legal selects `T3` (cost 1, lexicographically before `T4`, `T6`, `T7`, `T9`), whereas the exact planner selects **`T6`** (worst 6, expected 0.384).
- **Shared-Patch Example:** `T4` consumes `N1, O1` (blocking `T2` which also needs `N1`). Choosing `T6` (patch `W1`) preserves `N1` and `O1` for subsequent steps, achieving worst 6 vs `T4`'s worst 9.
- **Oracle Verification:** `recommend()` matched the independent `bruteForceRecommend()` on Flood, Ash, and 5 seeded synthetic folios (seeds 101–505) within `1e-9` float tolerance.

---

## 5. Seam Model Evaluation (`npm run train && npm run evaluate`)

| Method | Dev Brier (76–90) | Final Eval Brier (91–120) |
| :--- | :---: | :---: |
| Constant fraction | 0.2451 | 0.2436 |
| Logistic Regression (`logit-2`) | **0.1846** | **0.1595** |
| Binned Naive Bayes (5 bins, Laplace α=1) | 0.1861 | 0.1659 |

- **API Parity:** `apiParity: true` across all 540 evaluation rows.
- **Constant vs. Logit on Flood:** Both yield 32 admissible arrangements, D=16, A=16, `Disputed` (only relative weights/confidence shift: 0.4983 vs 0.5000).
- **Unseen Combinations:** Binned Naive Bayes uses Laplace smoothing (`alpha = 1`) per marginal bin so unseen combinations never yield 0 or NaN.

---

## 6. API, Persistence, Replay, CI/CD & Operations

- **State & Replay:** `scripts/replay.cjs` verified 0 divergences on both Flood (7 events) and Ash (10 events).
- **PostgreSQL Locks, `EXPLAIN ANALYZE`, `pg_dump` Restore, Docker Compose Load Test & Alert Trigger:** **NOT VERIFIED** in this environment because the Docker daemon is not running (`//./pipe/docker_engine` unavailable). Commands to verify when Docker Desktop is running:
  - `node scripts/setup.cjs && docker compose up --build -d --wait`
  - `BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/rehearsal.cjs`
  - `BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/load.cjs`
- **CI/CD:** `.github/workflows/release.yml` builds once, runs `check`, `build`, `test`, `npm audit`, Trivy scan, Compose smoke/load, pushes once, and promotes the immutable `image_digest` through `staging` and approval-gated `examination`. `ops/release.sh` runs migrations separately and rolls back on failure.

---

## 7. Engineering Decisions (ADRs)

1. **Archival Assumption — Snapshotting Collection on Open:** Opening a folio copies the collection JSON and its SHA-256 hash into `State`. *Alternative:* referencing `data/flood.json` dynamically. *Reconsider if:* collections grow >1 MB (would store normalised collection table by hash instead).
2. **Versioned Redis Cache Keys (`folio:<id>:v<version>`):** Prevents historical `?at=N` reads from contaminating live reads and eliminates cache-aside write races across replicas.
3. **Server vs. Draft vs. Historical State Split:** Redux stores user draft (`draftRows`, `whatIfAllowance`, `selectedFragment`) so `/check` rejections never wipe user work; `useFolio` manages server state and pauses polling when `?v=N` is pinned.

---

## 8. AI-Use Log, Definition of Done & Self-Review

- **AI-Use Log:** Used AI assistance to refactor `evidence.ts`, `folio.ts`, `store.ts`, `web/` components, and test suites. Every mathematical claim (Flood 32/T6, Ash Conflict/withdrawal, Brier scores) was independently verified by running `tsc`, `node --test`, `evaluate.cjs`, `check-proof.cjs`, and `replay.cjs`.
- **Definition of Done:** Code formatted (`prettier --check`), type-checked (`tsc --noEmit`), built (`npm run build`), 29/29 automated tests passing (`npm test`), committed per phase.

---

## 9. Requirements Traceability Table

| Requirement | Status | Evidence / Notes |
| :--- | :---: | :--- |
| Domain rules & 11 defects fixed | **DONE** | `src/evidence.ts`, `src/folio.ts`, 29/29 tests |
| Exact memoised planner + oracle | **DONE** | `recommend()` + `bruteForceRecommend()` |
| Proofs, minimal sets, museum label | **DONE** | `explain()`, `scripts/check-proof.cjs` |
| API, versioned cache, idempotency, replay | **DONE** | `src/store.ts`, `src/main.ts`, `scripts/replay.cjs` |
| Postgres locks, `EXPLAIN ANALYZE`, `pg_dump` | **PARTIAL** | Migration/SQL written; **NOT VERIFIED** (no Docker daemon) |
| Seam model 3-way eval & API parity | **DONE** | `scripts/train.cjs`, `scripts/evaluate.cjs` |
| React SPA split, routes, accessibility | **DONE** | `web/`, Vite build 51 modules |
| 3 Playwright E2E browser journeys | **NOT DONE** | Not installed/executed; API E2E verified in test 19 |
| Prometheus/Grafana/Alerts/Load test | **PARTIAL** | Configs & `load.cjs` fixed; **NOT VERIFIED** (no Docker daemon) |
| CI/CD digest promotion & rollback | **DONE** | `.github/workflows/release.yml`, `ops/release.sh` |

---

## 10. Clean-Start Commands & Remaining User TODOs

```bash
npm ci
npm run build
npm test
npm run check
npm run train && npm run evaluate
```

**User-only TODOs:**
1. Push repository to private GitHub (`https://github.com/Maryam010011/os-lab`), configure Agile board, PR review, and `examination` environment approval.
2. Start Docker Desktop and run `node scripts/setup.cjs && docker compose up --build -d --wait` followed by `rehearsal.cjs` and `load.cjs` to capture live Prometheus/Grafana screenshots and `EXPLAIN ANALYZE`.
3. Conduct independent-user usability observation on the running SPA.
