<img src="server/internal/api/web/admin/logo.svg" width="72" height="72" alt="" />

# PicMoor

**No server or domain?** [Deploy shared sign-in on Cloudflare Workers and Pages](auth/cloudflare/README.en.md) using free-tier hostnames and separate origins for the three clients.

[简体中文](README.md) · [Try the gallery](https://foxerw.github.io/picmoor/) · [OnePost](https://foxerw.github.io/onepost/)

Manage public blog images on desktop or mobile. Search albums, tags and articles, copy Markdown links, review usage and recover files from trash. The demo lives in the current tab. The interface currently uses Simplified Chinese.

![Media library](docs/gallery.png)

**Optional shared login**　[Deploy the GitHub App service](auth/README.en.md) to sign in once and grant repositories separately to LifeFolio, OnePost and the GitHub gallery. Static tokens and the Go server’s own keys remain available.

### Upgrading an existing installation

Update your [gallery bookmark](https://foxerw.github.io/picmoor/). Keep your image repository, branch and directory. PicMoor reads the existing `.imgbed/` indexes, OnePost settings and shared sign-in grants. No media migration is required.

For existing clones, run `git remote set-url origin https://github.com/foXerw/picmoor.git`. Keep the original Docker deployment directory and Compose project name to reuse volumes and certificates. Restore accepts both `imgbed-*.tar.gz` and `picmoor-*.tar.gz` backups.

## Quick start

**GitHub mode** runs in the browser. Choose 连接 GitHub and enter your own initialized public repository, directory and a fine-grained token limited to Contents read/write for that repository. Default links use a pinned Raw commit. Metadata, article references and history are public. The token stays in page memory.

**Self-hosted mode** uses a Go service with private administration and public image links. On a Linux host with Docker Compose v2 and OpenSSL, point your domain at the host and allow TCP 80 and 443. Run from the repository root with your domain.

```sh
./deploy.sh img.example.org
```

Caddy handles certificate issuance and renewal. Open `https://YOUR-DOMAIN/admin/`. The installer generates separate admin and upload credentials in `runtime/config.yaml`. Keep that file private. Cross-origin uploads start disabled.

## OnePost

Configure the same image repository or self-hosted server in OnePost. For the hosted editor, add `https://foxerw.github.io` to allowedOrigins, recreate the app container and check the upload token in the editor. Republish existing articles to register them. Published updates replace references and hosted withdrawals remove them. Registered usage blocks deletion. Manual links from other tools may be missing. The Windows client's legacy deletion skips trash.

## Documentation

[Authentication](docs/AUTHENTICATION.en.md) · [Security](SECURITY.en.md) · [Deployment, HTTPS and backups](docs/DEPLOYMENT.en.md) · [API](docs/API.en.md)

Run `go test -race ./...` and `go vet ./...` from server. Run `./tests/compose.sh` in a disposable checkout with Docker, OpenSSL, Python 3 and curl. It generates test credentials and starts a local stack. Stop it with `docker compose down`.

[MIT](LICENSE) · [Photo and icon credits](server/internal/api/web/admin/CREDITS.txt)
