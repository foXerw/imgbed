#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
export DOMAIN=${1:?usage: ./start.sh example.org CLIENT_ID APP_SLUG}
export CLIENT_ID=${2:?GitHub App Client ID required}
export APP_SLUG=${3:?GitHub App slug required}
case "$DOMAIN" in *[!a-z0-9.-]*|.*|*.|*..*) exit 1;; esac
case "$CLIENT_ID" in *[!a-zA-Z0-9_-]*) exit 1;; esac
case "$APP_SLUG" in *[!a-z0-9-]*) exit 1;; esac
if [ ! -s private/github ]; then echo "First store your Client Secret in auth/private/github (see README.md)" >&2; exit 1; fi
if [ -e .env ] && ! grep -Fxq "DOMAIN=$DOMAIN" .env; then echo 'Deployment domain changed. Check .env before switching.' >&2;exit 1; fi
chmod 700 private
chmod 600 private/github
if [ ! -f clients/life/index.html ] || [ ! -f clients/post/index.html ] || [ ! -f clients/images/index.html ]; then ./fetch.sh; fi
APP_USER=$(docker run --rm --network none --entrypoint stat -v "$PWD/private/github:/probe:ro" caddy:2-alpine -c '%u:%g' /probe)
export APP_USER
mkdir -p public
docker run --rm --network none -u "$APP_USER" -v "$PWD/prepare.mjs:/src/prepare.mjs:ro" -v "$PWD/client.js:/src/client.js:ro" -v "$PWD/client.css:/src/client.css:ro" -v "$PWD/clients:/src/clients:ro" -v "$PWD/public:/src/public" -w /src node:24-alpine node prepare.mjs "$DOMAIN"
chmod -R a+rX public
printf 'DOMAIN=%s\nCLIENT_ID=%s\nAPP_SLUG=%s\nAPP_USER=%s\n' "$DOMAIN" "$CLIENT_ID" "$APP_SLUG" "$APP_USER" > .env
docker compose up -d --force-recreate --wait
echo "https://auth.$DOMAIN/"
