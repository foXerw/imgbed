#!/bin/sh
# Restore a trusted snapshot into a new checkout. Never merge into a live library.
set -eu
cd "$(dirname "$0")/.."
umask 077
file=${1:?Pass backups/picmoor-TIMESTAMP.tar.gz}
case "$file" in backups/picmoor-*.tar.gz|backups/imgbed-*.tar.gz) ;; *) exit 1;; esac
if [ -e runtime ] || [ -e .env ] || [ -L runtime ] || [ -L .env ]; then
  echo 'Use an empty deployment directory' >&2
  exit 1
fi
expected=$(cut -d ' ' -f1 "$file.sha256")
actual=$(sha256sum "$file" | cut -d ' ' -f1)
test "$expected" = "$actual" || { echo 'Checksum mismatch' >&2; exit 1; }
tar -xzf "$file" runtime .env
test -s runtime/config.yaml && test -d runtime/storage && test -s .env || exit 1
echo 'Restored offline. Check domain, ownership, keys and ports before starting.'
