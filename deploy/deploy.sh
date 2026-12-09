#!/bin/sh
# Safe redeploy on a server: back up data, pull, build, swap, verify, clean up.
#   sh deploy/deploy.sh            # from the repo root
# The running container keeps serving while the new image builds; it is
# replaced only after a successful build. Persistent data lives in /data
# (named volume or POPSPACE_DATA) and is never touched by the rebuild.
#
# Env: BACKUP_DIR (default ../popspace-backups), KEEP_BACKUPS (default 7),
#      CACHE_KEEP (build cache to keep, default 7GB: the
#      dependency layer is ~5.5GB), SMOKE_BASE_URL.
set -eu
cd "$(dirname "$0")/.."

BACKUP_DIR=${BACKUP_DIR:-../popspace-backups}
KEEP_BACKUPS=${KEEP_BACKUPS:-7}
CACHE_KEEP=${CACHE_KEEP:-7GB}
ts=$(date +%Y%m%d-%H%M%S)

step() { printf '\n==> %s\n' "$*"; }

step "Backing up /data"
mkdir -p "$BACKUP_DIR"
if docker compose ps --status running --services | grep -qx popspace; then
  docker compose exec -T popspace tar czf - -C /data . > "$BACKUP_DIR/popspace-data-$ts.tgz"
  ls -lh "$BACKUP_DIR/popspace-data-$ts.tgz"
  # keep only the newest $KEEP_BACKUPS backups
  ls -1t "$BACKUP_DIR"/popspace-data-*.tgz | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f
else
  echo "popspace is not running, skipping backup"
fi

step "Pulling"
before=$(git rev-parse --short HEAD)
git pull --ff-only
after=$(git rev-parse --short HEAD)
echo "$before -> $after"

step "Building (old container keeps running)"
docker compose build --pull popspace

step "Starting new containers"
docker compose up -d --remove-orphans

step "Waiting for the app"
i=0
# UI must return 200; the API only has to answer (its root is a 404)
api_up() { [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8889/)" != 000 ]; }
until { curl -fsS -o /dev/null http://127.0.0.1:8888/ 2>/dev/null && api_up; } || [ $i -ge 60 ]; do
  i=$((i + 1)); sleep 5
done
[ $i -lt 60 ] || { echo "app did not come up, see: docker compose logs popspace" >&2; exit 1; }
docker compose ps

if [ -n "${SMOKE_BASE_URL:-}" ] && command -v node >/dev/null; then
  step "Smoke test"
  node deploy/smoke-test.js
fi

step "Cleaning up"
# the previous popspace image is now untagged
docker image prune -f
# keep recent build cache so the next build reuses the dependency layer
docker builder prune -f --reserved-space "$CACHE_KEEP"
docker system df
