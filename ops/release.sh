#!/usr/bin/env bash
set -euo pipefail

: "${IMAGE:?IMAGE digest must be set}"
: "${RELEASE_DIR:?RELEASE_DIR must be set}"

cd "$RELEASE_DIR"
PREV_IMAGE=""
if [ -f .current_image ]; then
  PREV_IMAGE=$(cat .current_image)
fi

rollback() {
  echo "Deployment failed! Rolling back to previous image: ${PREV_IMAGE:-none}" >&2
  if [ -n "$PREV_IMAGE" ]; then
    IMAGE="$PREV_IMAGE" docker compose up --no-build -d --wait
  fi
  exit 1
}
trap rollback ERR

echo "1. Pulling immutable image digest: $IMAGE"
docker pull "$IMAGE"

echo "2. Running schema migrations as a separate controlled step"
docker compose up -d db
docker compose run --rm --no-deps east node -e "
  const { db } = require('./dist/store');
  db.initialize().then(() => db.runMigrations()).then(() => process.exit(0));
"

echo "3. Starting services with new digest"
IMAGE="$IMAGE" docker compose up --no-build -d --wait

echo "4. Verifying health and authenticated rehearsal"
curl -fsS http://127.0.0.1:8080/health
BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/rehearsal.cjs

echo "$IMAGE" > .current_image
echo "Release succeeded: $IMAGE"
