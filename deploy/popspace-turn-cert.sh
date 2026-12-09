#!/bin/sh
# Copy the reverse proxy's TLS cert for TURN_DOMAIN to coturn and restart
# coturn when it changed. Run as root, e.g. installed as
#   install -m 755 deploy/popspace-turn-cert.sh /etc/cron.daily/popspace-turn-cert
# Defaults match Caddy's certificate storage; override with env vars.
set -e
ENV_FILE=${POPSPACE_ENV:-/srv/apps/popspace/.env}
DOMAIN=${TURN_DOMAIN:-$(sed -n 's/^TURN_DOMAIN=//p' "$ENV_FILE" | tail -1)}
[ -n "$DOMAIN" ] || { echo "TURN_DOMAIN not set (env or $ENV_FILE)" >&2; exit 1; }
SRC=${TURN_CERT_SRC:-$(ls -d /var/lib/caddy/.local/share/caddy/certificates/*/"$DOMAIN" | head -1)}
DST=${TURN_CERT_DIR:-/srv/apps/popspace-turn/certs}
CONTAINER=${TURN_CONTAINER:-popspace-coturn-1}

install -d -m 755 "$DST"
if ! cmp -s "$SRC/$DOMAIN.crt" "$DST/turn.crt" || ! cmp -s "$SRC/$DOMAIN.key" "$DST/turn.key"; then
  install -m 644 -o root -g root "$SRC/$DOMAIN.crt" "$DST/turn.crt"
  # coturn runs as nobody (65534)
  install -m 640 -o root -g 65534 "$SRC/$DOMAIN.key" "$DST/turn.key"
  if docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
    docker restart "$CONTAINER" >/dev/null
  fi
  logger -t popspace-turn-cert "TURN cert for $DOMAIN updated"
fi
