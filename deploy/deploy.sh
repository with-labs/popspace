#!/bin/sh
# Safe redeploy on a server: back up data, pull, build, swap, verify, clean up.
#   sh deploy/deploy.sh            # from the repo root
# The running container keeps serving while the new image builds; it is
# replaced only after a successful build. Persistent data lives in /data
# (named volume or POPSPACE_DATA) and is never touched by the rebuild.
#
# Env: BACKUP_DIR     backups of /data (default ../popspace-backups)
#      KEEP_BACKUPS   how many to keep (default 7)
#      CACHE_KEEP     build cache kept for the next build (default 4GB,
#                     the dependency layer is ~2GB)
#      MIN_FREE_GB    free disk needed before building (default 7)
#      STOP_BELOW_GB  abort the build if free disk drops below (default 2),
#                     so a big build can never fill the disk under the
#                     other services
#      SMOKE_BASE_URL run deploy/smoke-test.js against this URL afterwards
set -eu
cd "$(dirname "$0")/.."

BACKUP_DIR=${BACKUP_DIR:-../popspace-backups}
KEEP_BACKUPS=${KEEP_BACKUPS:-7}
CACHE_KEEP=${CACHE_KEEP:-4GB}
MIN_FREE_GB=${MIN_FREE_GB:-7}
STOP_BELOW_GB=${STOP_BELOW_GB:-2}
ts=$(date +%Y%m%d-%H%M%S)
docker_dir=$(docker info -f '{{.DockerRootDir}}')

step() { printf '\n==> %s\n' "$*"; }
free_gb() { df -P -BG "$docker_dir" | awk 'NR==2 { sub("G", "", $4); print $4 }'; }

step "Backing up /data"
mkdir -p "$BACKUP_DIR"
if docker compose ps --status running --services | grep -qx popspace; then
  docker compose exec -T popspace tar czf - -C /data . < /dev/null > "$BACKUP_DIR/popspace-data-$ts.tgz"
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

step "Checking disk space"
docker image prune -f > /dev/null
docker builder prune -f --reserved-space "$CACHE_KEEP" > /dev/null
echo "$(free_gb)GB free, need ${MIN_FREE_GB}GB"
if [ "$(free_gb)" -lt "$MIN_FREE_GB" ]; then
  echo "not enough free disk to build safely; free space or lower MIN_FREE_GB" >&2
  exit 1
fi

step "Building (old container keeps running)"
docker compose build --pull popspace &
build=$!
while kill -0 $build 2>/dev/null; do
  if [ "$(free_gb)" -lt "$STOP_BELOW_GB" ]; then
    echo "free disk below ${STOP_BELOW_GB}GB, aborting the build" >&2
    kill $build; wait $build || true
    docker builder prune -f > /dev/null
    exit 1
  fi
  sleep 5
done
wait $build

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

if [ -n "${SMOKE_BASE_URL:-}" ]; then
  step "Smoke test"
  # runs inside the container, which has the packages the test needs
  docker compose exec -T popspace sh -c 'mkdir -p deploy && cat > deploy/smoke-test.js' < deploy/smoke-test.js
  docker compose exec -T -e SMOKE_BASE_URL="$SMOKE_BASE_URL" popspace node deploy/smoke-test.js < /dev/null
fi

step "Cleaning up"
# the previous popspace image is now untagged
docker image prune -f
# keep recent build cache so the next build reuses the dependency layer
docker builder prune -f --reserved-space "$CACHE_KEEP"
docker system df
echo "$(free_gb)GB free"
