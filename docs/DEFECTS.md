# Defect Log (`docs/DEFECTS.md`)

Baseline symptoms observed on untouched starter (`tag: baseline`):

- `analyse([])` on `data/flood.json` returned **24** surviving arrangements (expected **32**).
- `recommend({ budget: 4, readings: [] })` on `data/flood.json` returned **T2** (expected **T6**).

## Confirmed Defects & Fixes

1. **`holds("before")` ignores same-row requirement (`src/evidence.ts`)**
   - **Minimal input:** Two rows where `a` is in Dawn col 4 and `b` is in Dusk col 1.
   - **Expected:** `holds(rows, { kind: "before", a, b }) === false`.
   - **Observed:** Flattened both rows and returned `true`.
   - **Reasoning:** `before` is only true when `a` and `b` share a row and `a` is to the left of `b`.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`holds before requires same row`).

2. **Allowance counted disagreeing cards instead of distinct disputed boxes (`src/evidence.ts`)**
   - **Minimal input:** `data/flood.json` with `allowance: 1` where 2 cards in the same box disagree.
   - **Expected:** 32 surviving arrangements; disagreeing cards grouped by box.
   - **Observed:** 24 surviving arrangements.
   - **Reasoning:** `rejected.length` counted individual cards instead of `new Set(cards.map(c => c.box)).size`.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`flood opening counts and ranking`).

3. **Exterior markers `^`/`$` accepted on internal seams (`src/evidence.ts`)**
   - **Minimal input:** Internal seam with `^` or `$` paired with `?`.
   - **Expected:** `join("^", "?") === false` and `join("?", "$") === false`.
   - **Observed:** `join` returned `true`.
   - **Reasoning:** Exterior markers are forbidden internally; `?` never replaces an exterior marker.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`exterior markers forbidden internally`).

4. **Tie-breaking used `localeCompare` instead of ASCII (`src/evidence.ts`)**
   - **Minimal input:** Arrangement keys or inspection IDs differing in case/punctuation.
   - **Expected:** Deterministic ascending ASCII comparison (`a < b ? -1 : a > b ? 1 : 0`).
   - **Observed:** Locale-dependent `localeCompare`.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`ascii tie breaking`).

5. **Probability missing upper clamp `1 - 1e-9` (`src/model.ts`, `src/evidence.ts`)**
   - **Minimal input:** Extreme positive `z` yielding `1 / (1 + Math.exp(-z)) === 1`.
   - **Expected:** Clamped to `[1e-9, 1 - 1e-9]`.
   - **Observed:** Only `Math.max(e.p, 1e-9)` was applied at `Math.log`.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`probability clamped to [1e-9, 1 - 1e-9]`).

6. **Train/serve feature skew (`scripts/train.cjs` vs `src/evidence.ts`)**
   - **Minimal input:** Seam with `gap = 20`.
   - **Expected:** Shared `seamFeatures()` scaling `gap / 25` in both training and serving.
   - **Observed:** `train.cjs` divided by 25 while `probability()` divided by 20.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`model evaluation matches API probability`).

7. **Blank readings and pending authorisations failed to consume patches (`src/evidence.ts`, `src/folio.ts`)**
   - **Minimal input:** `T4=blank` or `pending="T4"`, checking `remaining()`.
   - **Expected:** Patches of `T4` consumed immediately on authorisation and remain consumed after blank.
   - **Observed:** `remaining()` filtered `r.answer !== "blank"` and ignored `s.pending`.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`blank and pending consume patches`).

8. **Multiple blank readings accepted (`src/folio.ts`)**
   - **Minimal input:** Recording a second `blank` answer on the same folio.
   - **Expected:** 400 Bad Request; at most one blank per folio.
   - **Observed:** Accepted silently.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`at most one blank per folio`).

9. **Invalid `revise` transitions accepted (`src/folio.ts`)**
   - **Minimal input:** Revising a blank reading, revising to `blank`, or revising to the same answer.
   - **Expected:** 400 Bad Request; only `yes <-> no` with non-empty reason in `Study`.
   - **Observed:** Accepted.
   - **Repeatable check:** `node --test tests/archive.test.cjs` (`revise rules enforced`).

10. **New authorisations allowed at Conflict (`src/folio.ts`)**
    - **Minimal input:** Ash copy after `L1=yes, L2=yes, L3=no` (Conflict), attempting `authorise`.
    - **Expected:** 409 Conflict; allow `revise`, `submit`, `publish`.
    - **Observed:** Allowed authorisation.
    - **Repeatable check:** `node --test tests/archive.test.cjs` (`conflict blocks authorise but allows revise/submit/publish`).

11. **Command DTO accepted extraneous fields per action (`src/folio.ts`)**
    - **Minimal input:** `{ key: "k1", version: 0, action: "open", test: "T1" }`.
    - **Expected:** 400 Bad Request.
    - **Observed:** Accepted and transitioned to `Study`.
    - **Repeatable check:** `node --test tests/archive.test.cjs` (`action payload validation rejects extra fields`).

12. **Planner depth cap, state key, blank probability, and tie-breaking (`src/evidence.ts`)**
    - **Minimal input:** `data/flood.json` opening state.
    - **Expected:** Exact memoised search without depth cap, state key by surviving set, STOP choice, 0.20 blank / 0.80 proportional yes/no, preferring `T6` (worst 6, expected 0.384, cost 3.47).
    - **Observed:** Depth cap 3, keyed by `next.length`, equal branch average, preferred `T2`.
    - **Repeatable check:** `node --test tests/archive.test.cjs` (`planner matches brute-force oracle and flood expectations`).

13. **Redis cache key ignored `?at=` version (`src/store.ts`)**
    - **Minimal input:** Read `folio/f1?at=0`, then read `folio/f1` live.
    - **Expected:** Keyed by `folio:<id>:v<version>` so historical and live views never contaminate each other.
    - **Observed:** Single key `folio:<id>` served stale/wrong version.
    - **Repeatable check:** `node --test tests/archive.test.cjs` (`historical and live reads are isolated`).

14. **Idempotency checked only actor and action (`src/store.ts`)**
    - **Minimal input:** Same `key` and `action: "record"` with different `answer` or `test`.
    - **Expected:** 409 Conflict; identical full command returns original stored response without incrementing `palimpsest_decisions_total`.
    - **Observed:** Returned current state and incremented counter.
    - **Repeatable check:** `node --test tests/archive.test.cjs` (`idempotency compares full command and replays original response`).

15. **`?at=abc` or empty `?at=` parsed as `NaN` or `0` (`src/main.ts`)**
    - **Minimal input:** `GET /api/folio/f1?at=abc` or `?at=`.
    - **Expected:** 400 Bad Request.
    - **Observed:** `Number("") === 0` silently returned version 0.
    - **Repeatable check:** `node --test tests/archive.test.cjs` (`invalid at query returns 400`).

16. **`check` returned empty body on rejected arrangement (`src/main.ts`, `src/evidence.ts`)**
    - **Minimal input:** `POST /api/folio/f1/check` with invalid key.
    - **Expected:** JSON `{ admitted: false, world: null, reasons: [...] }` and DTO validation.
    - **Observed:** `null` serialized as empty body.
    - **Repeatable check:** `node --test tests/archive.test.cjs` (`check returns structured rejection reasons`).

17. **NGINX `/metrics/` trailing slash bypass (`ops/nginx.conf`)**
    - **Minimal input:** `GET /metrics/` through NGINX.
    - **Expected:** Blocked (403/404) alongside `/metrics`.
    - **Observed:** Only exact `location = /metrics` was blocked.
    - **Repeatable check:** `ops/nginx.conf` (`location ~ ^/metrics(/|$)`).

18. **Prometheus & Grafana label mismatch (`ops/prometheus.yml`, `ops/board.json`)**
    - **Minimal input:** `folio_name: palimpsest` in `prometheus.yml` and `folio="palimpsest"` in `board.json`.
    - **Expected:** `job_name: palimpsest` and `job="palimpsest"`.
    - **Observed:** Scrape config invalid / dashboard panels empty.
    - **Repeatable check:** `ops/prometheus.yml`, `ops/board.json`.

19. **CI/CD rebuilt image in `publish` (`release.yml`)**
    - **Minimal input:** `.github/workflows/release.yml`.
    - **Expected:** Build once, test that image, push, and promote the exact same digest across staging and exam environments.
    - **Observed:** `publish` ran `docker build` again.
    - **Repeatable check:** `.github/workflows/release.yml`.
