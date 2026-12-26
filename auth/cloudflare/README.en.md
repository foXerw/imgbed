# GitHub App sign-in on Cloudflare Free

[简体中文](README.md) · [Docker alternative](../README.en.md) · [Account center screenshot](../preview.png)

Use one Worker for OAuth and the GitHub API proxy and three separate Pages projects for static clients. Cloudflare supplies HTTPS and hostnames. You need a computer with Node.js 24 for deployment only. The interface is in Chinese. Existing standalone copies, the original sites and GitHub Pages keep supporting personal tokens. Back up local data before switching origins. Reconnect encrypted repositories using their original passphrases. The Go image server and third-party hosting credentials are separate.

## Prepare the accounts

1. Sign in to [Cloudflare](https://dash.cloudflare.com/), use Workers Free and activate your account's `workers.dev` subdomain under Workers & Pages. No purchased domain is required. With `river-lab.workers.dev` and a dedicated prefix `river-notes-72`, your account center will be `https://river-notes-72-auth.river-lab.workers.dev`. Use a new prefix. Deployments update the matching Worker and Direct Upload projects. Check the active account when using multiple accounts.
2. [Register a GitHub App](https://github.com/settings/apps/new) with the account center as Homepage URL. Set its Callback URL to the same origin plus `/callback`. Keep expiring user tokens enabled. Disable webhooks, Device Flow and authorization during installation. Choose **Only on this account** for personal deployments.
3. Set repository **Contents** to read/write and keep **Metadata** read-only. Add **Pages** read-only for LifeFolio portfolios. Do not grant administration or workflow management permissions. Record the **Client ID**, app slug (the last part of its public GitHub URL) and generated Client Secret. Store the secret in a password manager. Never put it in JSON, Pages, source control, chat or command arguments. No private key is required.
4. Under Install App choose your personal account and only selected repositories. Use initialized test repositories first. The service lists writable personal repositories, excluding organizations, forks, archived and disabled repos.

## Build and deploy

In a standalone ZIP, enter the extracted `cloudflare` directory and skip cloning. It includes all clients. For source installs use a shell with Git.

```bash
git clone https://github.com/foXerw/picmoor.git
cd picmoor/auth/cloudflare
```

Install dependencies, allow Wrangler to sign in using your browser and copy the public config template.

```bash
npm ci
npm run login
mkdir -p local
cp config.example.json local/config.json
```

Set the four fields in `local/config.json`. The account field is the label immediately before `.workers.dev`. Replace all examples with your own values. Use the GitHub client ID instead of the numeric App ID.

```json
{
  "account": "river-lab",
  "prefix": "river-notes-72",
  "clientId": "Iv1ReplaceWithYourClientID",
  "slug": "your-github-app-slug"
}
```

Build and test locally without publishing. Check the printed callback address.

```bash
npm run preview
npm test
```

When ready to publish, run the two commands below. The first creates or updates Pages projects, deploys the Worker with a SQLite Durable Object binding and uploads the three static clients. The second prompts for the **GitHub App Client Secret** using Wrangler. Alternatively add the Worker secret `GITHUB_SECRET` in Settings and deploy. A missing secret results in HTTP 503.

```bash
npm run deploy
npm run secret
```

Use the final production hostnames in the table. Pages may append a suffix to avoid collisions. Preview hosts are excluded. No separate KV, D1 or R2 setup is required.

## Verify and operate

- Check `/healthz` on the Worker for `{"ok":true}`. Then sign in through the account center, grant repositories and click **保存授权**. Keep private LifeFolio archives separate from publishing tools. Give both OnePost and PicMoor access to the same public image repository if desired. Enable Pages manually on the portfolio repository's default branch at the root.
- Open each application from the account center. In its GitHub panel choose **连接共享账号**, allow the popup, then choose **使用此账号**. Other apps reuse the login in the same browser profile. Each device signs in independently. Reconnect after reload if needed. Test an encrypted archive, an image upload, a sample post and rejection of unselected repos. Verify that **退出全部应用** blocks further requests. Previously sent requests, unlocked content and local tokens may remain. Review [GitHub authorizations](https://github.com/settings/apps/authorizations) and [installations](https://github.com/settings/installations) for full revocation.
- The authorization code flow uses PKCE, single-use state and host-only HttpOnly cookies. A top-level popup uses `postMessage` to the exact allowed Pages origin. The browser holds a scoped capability in memory. API calls omit cookies. The Worker checks origin, channel, grant version, repository identity, owner and visibility.
- GitHub user tokens and grants are stored in SQLite Durable Objects with AES-GCM encryption using a key derived from the Worker secret and deployment details. Sessions expire within eight hours. Refresh tokens are discarded. Sign in and grant repositories again after expiry or secret rotation. Logout removes live sessions. Alarms clean up expired data. Operators and runtime infrastructure can see proxied content. Use trusted hosts, keep credentials and request data out of logs, and disable the Worker before releasing any trusted Pages address.
- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) currently allows 100,000 requests per account per day and 10 ms of CPU per ordinary Worker invocation. [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/) has separate limits including 100,000 requests, 13,000 GB-s and 100,000 row writes per day, and 5 GB stored. [Pages](https://developers.cloudflare.com/pages/platform/limits/) has a 25 MiB per-file limit and 500 monthly builds on Free. This script uses Direct Upload. A single publish can make multiple API calls. Exceeding quotas can interrupt service. Public hosting needs abuse controls and a privacy review.
- For login errors check the exact callback, credentials and token expiry setting. Check installation scope for empty lists, browser popup permissions for connection issues and quotas for API failures. For 503 check the secret and binding. Domains must be reachable from your network.
- For a source update run `git pull --ff-only`, `../fetch.sh`, `npm ci` and `npm run deploy`. When upgrading bundles copy `local/config.json` to the new bundle before installing and deploying. Use `npm run secret` for rotation, verify and retire the old secret at GitHub. To decommission, revoke access, disable the Worker and then remove the Pages projects.
