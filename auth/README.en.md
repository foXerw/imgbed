# Shared GitHub App sign-in

**No server or domain?** [Deploy shared sign-in on Cloudflare Workers and Pages](cloudflare/README.en.md) using free-tier hostnames and separate origins for the three clients.

[简体中文](README.md) · [GitHub user authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)

Run one account center for LifeFolio, OnePost and the GitHub-backed PicMoor gallery. Sign in once per browser profile and device, then choose repositories per app. The UI uses Simplified Chinese.

![Example repository grants with synthetic data](preview.png)

The original static websites, GitHub Pages builds and offline files continue to work with fine-grained personal tokens. The Go image server's admin and upload keys and third-party image host credentials remain separate. Back up local data before switching domains. Browsers keep local settings and drafts separate for each origin. Reconnect encrypted workspaces with the original repository and passphrase.

## 1. Prepare a server

Use a Linux host with Docker Engine and Compose v2 supporting `up --wait`, outbound access to GitHub and Docker Hub, and public TCP ports 80 and 443. Replace `example.org` with a domain suffix you control, such as `suite.example.org`. Point all four A records at the same server. Only add AAAA records if IPv6 works. Use dedicated hosts under the same site.

| Host | Purpose |
| --- | --- |
| `auth.example.org` | Sign in, grant repositories and sign out |
| `life.example.org` | LifeFolio private archive and separate public portfolio |
| `post.example.org` | OnePost sync, publishing destinations, images and subscribers |
| `images.example.org` | PicMoor public GitHub image repository |

This Compose stack is independent of the Go server in the repository root. If ports 80 and 443 are already in use, choose a separate host. Caddy redirects HTTP to HTTPS, enables HSTS and automatically obtains and renews certificates. Preserve the `tls` volume. Avoid `down -v`. Keep untrusted websites off these hosts.

## 2. Create the GitHub App

1. Open [New GitHub App](https://github.com/settings/apps/new). Use a unique name, homepage `https://auth.example.org/` and exact callback `https://auth.example.org/callback`.
2. Keep **Expire user authorization tokens** enabled. Turn off the webhook and leave authorization during installation, Device Flow and Setup URL disabled. No private key is required. Choose **Only on this account** for personal use. **Any account** lets others install the app and makes you responsible for their data.
3. Select repository **Contents → Read and write**, default **Metadata → Read-only** and **Pages → Read-only** if you use LifeFolio Pages. Leave Administration, Workflows and organization permissions off. OnePost integrations such as CNBlogs still require the destination workflow and secrets.
4. Copy the **Client ID** instead of the numeric App ID. The slug is the last segment of `https://github.com/apps/my-suite`. Generate a **Client Secret** and store it in a password manager. Keep it out of chat, code, command arguments and frontend files.
5. In **Install App**, choose your personal account and **Only select repositories**. Start with disposable repositories initialized with a README. The account center lists personal writable repositories and skips organizations, forks, disabled and archived repos. GitHub installation access is the outer boundary. The center further restricts each frontend.

## 3. Start the stack

For the prebuilt bundle, unzip it and enter the directory containing `start.sh`. The three clients are included. For source deployments, start here. The script uses Git to fetch pinned LifeFolio and OnePost commits and copies the local PicMoor UI.

```bash
git clone https://github.com/foXerw/picmoor.git
cd picmoor/auth
```

For either path, run the following in Bash on the server. Enter the secret at the hidden prompt. Substitute your DNS suffix, Client ID and app slug on the last line.

```bash
chmod +x start.sh fetch.sh
umask 077
mkdir -p private
chmod 700 private
read -rsp 'GitHub App Client Secret: ' key && printf '%s' "$key" > private/github
unset key
echo
./start.sh example.org Iv1ExampleClientId my-suite
```

Only the broker gets the read-only secret file (mode 600). The script saves non-secret settings in `.env`, builds `public/` in Node 24 and starts the broker and Caddy. Never serve the project directory itself. Allow a few minutes for initial certificate issuance.

```bash
docker compose ps
curl -fsS https://auth.example.org/healthz
docker compose logs --tail 50 proxy broker
```

A response of `{"ok":true}` verifies service availability. Test GitHub separately before using real data.

## 4. Verify access

1. Open the account center, click **使用 GitHub 登录** and verify the app name on GitHub. If the list is empty, install the app on specific repositories, then click **刷新列表**.
2. Grant each app only what it needs and click **保存授权**. For a shared public image repo, select both OnePost and PicMoor. Keep private LifeFolio archives out of publishing tools.
3. Open each app using the navigation links. In its GitHub connection panel, click **使用此账号**. Use **刷新** to recheck an open panel. Enter the repository and local encryption passphrase as needed. Enable Pages manually in the public portfolio repository under **Settings → Pages** using the default branch root.
4. Sync a dummy entry and verify the archive is encrypted. Upload a sample picture and publish a sample article to test repos. Verify unselected repositories are inaccessible. Reconnect affected apps after grant changes.
5. Choose **退出全部应用**, then reload the gallery to check further access is denied. In-flight writes, previous commits, cached content, unlocked workspaces and manual tokens may remain. Lock apps and clear local data separately on shared devices. To revoke GitHub access, review [authorized apps](https://github.com/settings/apps/authorizations) and [installations](https://github.com/settings/installations).

## Trust, operations and troubleshooting

- The authorization code flow uses PKCE S256 and single-use state with a five-minute flow cookie. User access tokens stay in server memory for up to eight hours. Refresh tokens are discarded. Sign in and grant repositories again after expiry, logout or restart. This single-instance deployment supports up to 512 sessions and lists up to 1,000 repositories per personal installation.
- The account host uses a Secure, HttpOnly, SameSite=Lax, host-only cookie. The broker verifies origins, app channels, grant versions, owner IDs, repository identities and visibility. It accepts session checks on `POST /session` and selected GitHub operations on `POST /api`. OnePost and PicMoor have write access. Use dedicated repositories without privileged automation or sensitive code.
- Use a trusted operator. The server sees credentials and proxied content including articles, images and encrypted archives. Local passphrases stay in the browser, but operators can change the frontend code. Keep cookies, query strings and bodies out of logs. Add ingress rate and resource limits before offering this to others.
- To upgrade from source, run `git pull --ff-only`, `./fetch.sh` and the original start command. With bundles, transfer the protected secret to the new directory before restarting. Rotate by generating a new secret, updating the file, rerunning the script and deleting the old secret on GitHub after verification. Stop with `docker compose down`.
- For 401 or login loops, check callback, client ID, secret, expiring tokens and system clock. For 403 check exact origins, cookies, installed repositories, accepted GitHub permissions and grants. For TLS issues check DNS, IPv6, ports, firewall and proxy logs. Redact logs before sharing.
- Run `node --test server.test.mjs` on Node 22+. With the clients, Playwright, Chromium and OpenSSL installed, run `node browser.cjs`. Set `CHROMIUM` to a local executable if needed. Both tests simulate GitHub.
