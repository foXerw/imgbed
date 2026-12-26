#!/bin/sh
# For a disposable checkout only. Never run on an existing deployment.
set -eu
cd "$(dirname "$0")/.."
test ! -e .env && test ! -e runtime || exit 1
umask 077
export HTTP_PORT=127.0.0.1:18081 HTTPS_PORT=127.0.0.1:18443
tmp=$(mktemp -d)
./deploy.sh localhost
for n in $(seq 1 30); do
  if docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt "$tmp/ca.pem" 2>/dev/null; then break; fi
  sleep 1
done
url=https://localhost:18443
request() { curl --noproxy '*' --cacert "$tmp/ca.pem" -sS "$@"; }
test "$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' http://localhost:18081/healthz)" = 308
request -f "$url/healthz" | grep -q '"ok":true'
request -f "$url/admin/" | grep -q 'data-mode="server"'
test "$(request -o /dev/null -w '%{http_code}' "$url/api/admin/library")" = 401
sed -n 's/^token: "\(.*\)"/X-Auth-Token: \1/p' runtime/config.yaml > "$tmp/owner"
sed -n 's/^uploadToken: "\(.*\)"/X-Auth-Token: \1/p' runtime/config.yaml > "$tmp/writer"
test "$(request -H "@$tmp/writer" -o /dev/null -w '%{http_code}' "$url/api/admin/library")" = 401
request -f -H "@$tmp/writer" -F file=@server/internal/api/web/admin/samples/arch.jpg "$url/api/upload" > "$tmp/upload"
id=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$tmp/upload")
request -f -H "@$tmp/owner" "$url/api/admin/library" | grep -Fq "$id"
request -f "$url/$id" -o "$tmp/photo"
test -s "$tmp/photo"
test "$(request -o /dev/null -w '%{http_code}' "$url/.imgbed/catalog.json")" = 404
snapshot=$(./deploy/backup.sh)
case "$snapshot" in backups/picmoor-*.tar.gz) ;; *) exit 1;; esac
mkdir -p "$tmp/recovery/deploy" "$tmp/recovery/backups"
cp deploy/restore.sh "$tmp/recovery/deploy/"
cp "$snapshot" "$snapshot.sha256" "$tmp/recovery/backups/"
"$tmp/recovery/deploy/restore.sh" "$snapshot"
cmp runtime/config.yaml "$tmp/recovery/runtime/config.yaml"
cmp "$tmp/photo" "$tmp/recovery/runtime/storage/$id"
cmp runtime/storage/.imgbed/catalog.json "$tmp/recovery/runtime/storage/.imgbed/catalog.json"
mkdir -p "$tmp/legacy/deploy" "$tmp/legacy/backups"
cp deploy/restore.sh "$tmp/legacy/deploy/"
cp "$snapshot" "$tmp/legacy/backups/imgbed-legacy.tar.gz"
cp "$snapshot.sha256" "$tmp/legacy/backups/imgbed-legacy.tar.gz.sha256"
"$tmp/legacy/deploy/restore.sh" backups/imgbed-legacy.tar.gz
cmp "$tmp/photo" "$tmp/legacy/runtime/storage/$id"
docker compose restart proxy
request --retry 10 --retry-connrefused --retry-all-errors -f "$url/$id" -o "$tmp/reloaded"
cmp "$tmp/photo" "$tmp/reloaded"
docker compose logs >"$tmp/log"
python3 - "$tmp/log" <<'PY'
import sys
logs=open(sys.argv[1]).read()
assert 'audit ip=' in logs
for line in open('runtime/config.yaml'):
    if line.startswith(('token:', 'uploadToken:')):
        assert line.split('"')[1] not in logs
PY
echo 'PASS HTTPS, authorization, upload, backup, offline recovery and certificate reuse'
