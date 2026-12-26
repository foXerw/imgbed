# Deployment, HTTPS and recovery

[简体中文](DEPLOYMENT.md)

## 1. Prepare the host

Use Linux, Docker Engine, Compose v2 with `up --wait`, Git and OpenSSL. Point the A record at this server. If an AAAA record exists, IPv6 must work too. Allow inbound TCP 80 and 443 plus outbound DNS and HTTPS. Keep 8080 and 2019 private. See below if another proxy already owns these ports.

```sh
git clone https://github.com/foXerw/picmoor.git
cd picmoor
./deploy.sh img.example.org
```

Replace the example with your lowercase domain. On first run the script generates two independent 256-bit tokens in mode-600 `runtime/config.yaml` without printing them. The domain and container identity live in `.env`. Repeating the command for the same domain preserves configuration and images. Inspect the config privately on the host and use token at `https://YOUR-DOMAIN/admin/`. Never share credentials in chat.

## 2. Verify TLS and service health

```sh
docker compose ps
docker compose logs --tail=60 proxy
curl -I http://img.example.org/healthz
curl -fsS https://img.example.org/healthz
openssl s_client -connect img.example.org:443 -servername img.example.org </dev/null 2>/dev/null | openssl x509 -noout -issuer -dates
```

Expect HTTP 308 and HTTPS `{"ok":true}`. Compose startup does not guarantee issuance. Caddy obtains and renews public certificates automatically. Keep the proxy running and persist the `certificates` volume. No Certbot cron job is needed. Avoid `docker compose down -v`. HSTS lasts one year, so maintain working HTTPS through domain changes and rollback.

Use localhost instead of a public domain for local testing. Caddy uses a local CA which browsers do not trust by default. Trust its root only for the test request. Keep TLS verification enabled.

```sh
docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt /tmp/picmoor-local.crt
curl --cacert /tmp/picmoor-local.crt https://localhost/healthz
```

For certificate failures check DNS, CAA, IPv6, NAT forwarding, clock and proxy logs. Try DNS-only mode on a CDN during validation. Recreating volumes can trigger CA rate limits. For 502 check app logs, file permissions and internal DNS. Respect Retry-After on 429. On 507 check disk, trash and reference limits.

## 3. Configuration and upgrades

Cross-origin access starts disabled. To upload from hosted OnePost, edit the following fields in `runtime/config.yaml` and recreate the app to remount the file. Only enter uploadToken in the editor.

```yaml
allowedOrigins: ["https://foxerw.github.io"]
trackReferences: true
```

```sh
docker compose up -d --force-recreate --wait app
```

Defaults are 5 MiB per upload, 2560 pixels on the longest side and 10240 MiB in images. See [example settings](../server/config.example.yaml). In Compose keep `:8080` and `/data`. Back up before upgrading, run `git pull --ff-only`, then rerun the deployment script with the same domain. To roll back, restore a matching snapshot into a separate checkout and verify before routing traffic.

With an existing TLS gateway, run the [native Go service](../server/README.md) on `127.0.0.1:8080`. Forward all paths including OPTIONS. Go speaks HTTP. Preserve the original domain and storage directory. Never expose the disk directory. Only enable trustProxy when the gateway overwrites X-Real-IP and clients cannot reach Go directly.

## 4. Backup and recovery

Run `./deploy/backup.sh` to stop the app briefly, archive runtime and .env, restart and generate a checksum. Archives contain plaintext credentials. Encrypt offsite copies and retain certificate volumes separately. For scheduled backups use the deploying user's crontab with the actual path below. Monitor free space, retention and restore drills.

```cron
15 3 * * * cd /srv/picmoor && ./deploy/backup.sh
```

Create backups in a fresh checkout and copy a trusted archive together with its .sha256 file. The checksum only detects corruption. Restore refuses to overwrite existing data. Check user mapping in .env, permissions, public domain and ports before starting. Never allow two writers to share storage.

```sh
./deploy/restore.sh backups/picmoor-20261201T031500Z.tar.gz
./deploy.sh img.example.org
```
