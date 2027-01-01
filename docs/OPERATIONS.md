# Operations Guide (`docs/OPERATIONS.md`)

## Clean Launch (Local Node / SQLite)
```bash
npm ci
npm run build
npm test
npm start
```

## Production / Examination Stack (Docker Compose)
```bash
node scripts/setup.cjs
docker compose up --build -d --wait
BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/rehearsal.cjs
BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/load.cjs
```

## Endpoints & Ports
- NGINX Load Balancer: `http://127.0.0.1:8080` (`/metrics` and `/metrics/` blocked)
- Prometheus: `http://127.0.0.1:9090` (scrapes `east:3000`, `west:3000`, loads `ops/alerts.yml`)
- Grafana: `http://127.0.0.1:3100` (provisions `ops/board.json`)
- PostgreSQL & Redis: internal Docker network only (no published host ports)

## Alert Runbook
1. **PalimpsestLostRedundancy** (`sum(up{job="palimpsest"}) < 2` for 1m): Check `docker compose ps`, inspect replica logs, restart failed replica (`docker compose up -d east|west`). Recovery: `sum(up{job="palimpsest"}) == 2`.
2. **PalimpsestDegradedLatencyOrErrors** (p95 > 500ms or 5xx > 5% for 2m): Inspect DB/Redis health and `X-Request-Id` structured logs.
