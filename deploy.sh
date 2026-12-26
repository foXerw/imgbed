#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
domain=${1:-}
case "$domain" in *[!a-z0-9.-]*) echo "Invalid domain" >&2; exit 1;; esac
if ! printf '%s' "$domain" | LC_ALL=C grep -Eq '^localhost$|^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$' || [ "${#domain}" -gt 253 ]; then
  echo "Usage: ./deploy.sh img.example.org   (or localhost)" >&2
  exit 1
fi
docker compose version >/dev/null
docker info >/dev/null
if [ -f .env ] || [ -e runtime ]; then
  if ! grep -Fxq "DOMAIN=$domain" .env || [ ! -s runtime/config.yaml ] || [ ! -d runtime/storage ]; then
    echo "Existing or incomplete setup. Check .env and runtime before continuing." >&2
    exit 1
  fi
else
  # Inspect the host UID mapping from inside the target Docker daemon.
  probe=$(mktemp -d "$PWD/.probe.XXXXXX")
  user=$(docker run --rm --network none --entrypoint stat -v "$probe:/probe:ro" caddy:2-alpine -c '%u:%g' /probe)
  rmdir "$probe"
  if [ "$(id -u)" = 0 ] && [ "$user" = 0:0 ]; then user=65532:65532; fi
  admin=$(openssl rand -hex 32)
  writer=$(openssl rand -hex 32)
  mkdir runtime runtime/storage
  cat >runtime/config.yaml <<CONFIG
listen: ":8080"
storageDir: "/data"
baseURL: "https://$domain"
token: "$admin"
uploadToken: "$writer"
allowedOrigins: []
trackReferences: true
trustProxy: true
maxSizeMB: 5
maxDimension: 2560
quotaMB: 10240
authFailuresPerMinute: 10
writesPerMinute: 60
CONFIG
  if [ "$user" = 65532:65532 ] && [ "$(id -u)" = 0 ]; then chown 65532:65532 runtime/config.yaml runtime/storage; fi
  printf 'DOMAIN=%s\nAPP_USER=%s\n' "$domain" "$user" > .env
fi
unset DOMAIN APP_USER
docker compose up -d --build --wait
printf 'Admin: https://%s/admin/   Credentials: runtime/config.yaml\n' "$domain"
