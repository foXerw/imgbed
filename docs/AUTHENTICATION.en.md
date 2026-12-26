# Authentication and token management

[简体中文](AUTHENTICATION.md)

**Optional shared login**　[Deploy the GitHub App service](../auth/README.en.md) to sign in once and grant repositories separately to LifeFolio, OnePost and the GitHub gallery. Static tokens and the Go server’s own keys remain available.

## GitHub gallery

Create an expiring [fine-grained PAT](https://github.com/settings/personal-access-tokens/new) limited to Contents read/write on your own initialized, writable, public, non-fork image repository. The browser sends an Authorization Bearer header over HTTPS to api.github.com. It checks identity, ownership, visibility, push access, repository ID and default branch. Writes recheck the branch and never force push. Image URLs carry no token.

PicMoor keeps the token in page memory until reload or logout. OnePost separately supports encrypted credential storage. URLs never transfer credentials between them. Trust the frontend publisher, origin and browser extensions before entering credentials. Images, names, tags, albums, references and Git history are public. Private article identifiers can correlate repeated publications.

## Self-hosting

The public login shell verifies the admin token with GET /api/admin/library and the X-Auth-Token header. Each request checks a shared secret. No login cookie or JWT is issued. Public image links require no credentials. Use HTTPS on external connections.

| Credential | Allowed | Excluded |
| --- | --- | --- |
| token | Admin, edits, management upload, listing, deletion and manual unlink | Cross-origin upload, upload-only info and automatic registration |
| uploadToken | Uploads, capability lookup, replacing or clearing a known reference key | Gallery listing, deletion and album edits |
| None | Login shell, health check, known image links | All management operations |

Leave uploadToken empty and clear allowedOrigins to disable external editor access. Setting trackReferences to false blocks new registrations and keeps existing protections. Native clients can upload with the admin token without Origin or from the same origin.

## Rotation and revocation

Generate each value separately with `openssl rand -hex 32`. Restrict config access to the service account. On suspected leakage revoke the GitHub PAT or replace the affected setting, run `docker compose up -d --force-recreate --wait app`, confirm rejection of the old key and update clients. Inspect logs, recent commits, references and storage usage. Rotate restored credentials as needed. Shared service tokens have no automatic expiry or per-device revocation.
