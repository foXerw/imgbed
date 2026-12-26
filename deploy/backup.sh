#!/bin/sh
# Run from cron or manually. Only back up a running Compose instance.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
mkdir backups/.running || { echo 'Backup already running or stale lock' >&2; exit 1; }
restart=no
finish() {
  if [ "$restart" = yes ]; then docker compose start app >&2 || echo 'Restart app manually!' >&2; fi
  rmdir backups/.running
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
docker compose ps --status running --services | grep -qx app
file="backups/picmoor-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
test ! -e "$file"
restart=yes
docker compose stop app >&2
tar -czf "$file.partial" runtime .env
docker compose start app >&2
restart=no
tar -tzf "$file.partial" >/dev/null
mv "$file.partial" "$file"
sha256sum "$file" > "$file.sha256"
printf '%s\n' "$file"
