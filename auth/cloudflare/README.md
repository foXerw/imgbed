# 用免费的 Cloudflare 地址部署 GitHub 共享登录

[English](README.en.md) · [Docker 版](../README.md) · [账号中心示例](../preview.png)

适合没有服务器和域名的个人用户。安装时需要电脑、Node.js 24、GitHub 账号和 Cloudflare 免费账号。部署完可以关掉电脑。日常使用只需浏览器。一个 Worker 提供登录和 GitHub API 代理，三个 Pages 项目分别托管静态前端，Cloudflare 管理 HTTPS。

**先看使用范围。** 部署会生成三条新的在线地址。现有 GitHub Pages、LifeFolio 原站和下载的 HTML 保留原来的令牌模式。原站本地数据无法自动跨域迁移，切换前先导出备份或完成私有同步。PicMoor 接入的是 GitHub 轻量图库，Go 存储服务和第三方图床仍需各自的认证。博客园和订阅工作流也要保留已有配置。

## 1　先确定四个地址

到 [Cloudflare](https://dash.cloudflare.com/) 注册或登录，在 **Workers & Pages** 选择免费计划，开通账号的 `workers.dev` 子域。无需添加网站或购买域名。假设得到 `river-lab.workers.dev`，再给这次部署选一个没用过的前缀，例如 `river-notes-72`。

| 入口 | 示例地址 |
| --- | --- |
| GitHub 账号中心 | `https://river-notes-72-auth.river-lab.workers.dev` |
| LifeFolio | `https://river-notes-72-life.pages.dev` |
| OnePost | `https://river-notes-72-post.pages.dev` |
| PicMoor | `https://river-notes-72-images.pages.dev` |

Worker 地址由前缀和账号子域确定。Pages 重名时可能追加字符，脚本会读取实际生产域名。只用这四个项目的专用名字，重复部署会更新同名 Worker 和 Direct Upload 项目。多账号时先确认 Wrangler 选择的账号，必要时设置 `CLOUDFLARE_ACCOUNT_ID`。

## 2　在 GitHub 注册应用

打开 [New GitHub App](https://github.com/settings/apps/new)。按自己的地址替换示例。

| 表单字段 | 设置 |
| --- | --- |
| GitHub App name | 全局唯一名称 |
| Homepage URL | `https://river-notes-72-auth.river-lab.workers.dev/` |
| Callback URL | `https://river-notes-72-auth.river-lab.workers.dev/callback` |
| Expire user authorization tokens | 保持开启 |
| Request user authorization during installation、Device Flow、Webhook Active | 均关闭 |
| Repository permissions | Contents 读写，默认 Metadata 只读。用 LifeFolio 公开主页时再加 Pages 只读 |
| Where can this GitHub App be installed? | 个人使用选 Only on this account |

点 **Create GitHub App**。记下 **Client ID** 和公开链接 `github.com/apps/应用短名` 最后的一段。生成 **Client Secret** 后存到密码管理器。不要创建私钥，也不要把 Secret 写进下面的 JSON、网页、命令参数、仓库或聊天。

在 **Install App** 选择自己的个人账号和 **Only select repositories**，先用含 README 的测试库。服务只列出本人拥有、可写、未归档的个人仓库，排除 Fork 和组织库。公开多人使用需要另行开放安装范围、提供隐私说明和控制资源消耗。

## 3　用电脑部署

使用独立 ZIP 时，解压后在其中的 `cloudflare` 目录打开终端。已包含三个前端，跳过克隆步骤。使用源码时在 macOS、Linux 或 Git Bash 执行以下命令，首次构建用 Git 抓取固定版本的前端。

```bash
git clone https://github.com/foXerw/picmoor.git
cd picmoor/auth/cloudflare
```

安装依赖，登录 Cloudflare，在弹出的浏览器中确认 Wrangler 授权。

```bash
npm ci
npm run login
mkdir -p local
cp config.example.json local/config.json
```

Windows 使用解压包时也可用文件管理器新建 `local` 文件夹并复制示例。编辑 `local/config.json`，仅填四项公开配置。第二次部署请保留这个文件。

```json
{
  "account": "river-lab",
  "prefix": "river-notes-72",
  "clientId": "Iv1ReplaceWithYourClientID",
  "slug": "your-github-app-slug"
}
```

- `account` 是 `.workers.dev` 前一段，不要填邮箱、URL 或 Cloudflare 数字 ID。
- `prefix` 用小写英文、数字和中间的短横线。确保与第 2 步一致。
- `clientId` 填 GitHub App 的 Client ID，区别于数字 App ID。
- `slug` 填 GitHub 应用短名，可能与项目名前缀不同。

先在本机验证构建和模拟授权。以下两条命令不创建云资源。

```bash
npm run preview
npm test
```

核对打印的 Callback URL。准备上线时执行以下命令，第一条创建或更新三个 Pages 项目、一个 Worker 和 SQLite Durable Object 绑定。第二条通过 Wrangler 隐藏输入写入 Worker Secret，按提示粘贴 GitHub App 的 **Client Secret**。首次设置前账号中心会返回 503。

```bash
npm run deploy
npm run secret
```

也可以在 Cloudflare 该 Worker 的 **Settings → Variables and Secrets** 添加类型为 **Secret**、名称为 `GITHUB_SECRET` 的值并部署。不要把 Secret 放入 Pages。使用部署结束时打印的正式地址，忽略哈希预览网址。无需手动创建 KV、D1、R2 或购买套餐。

## 4　验证一次登录

1. 访问账号中心的 `/healthz`，预期返回 `{"ok":true}`。这只说明服务配置可读取。打开账号中心首页，点「使用 GitHub 登录」，检查应用名，再在 GitHub 授权。
2. 在账号中心勾选各仓库的用途并点「保存授权」。私有档案库只给 LifeFolio。公开照片库可同时给 OnePost 和 PicMoor。给 OnePost 勾选私有同步库、目标博客和需要通知的订阅库。不要选存放敏感代码或特权工作流的仓库。
3. 从导航打开应用，在 GitHub 连接窗口点「连接共享账号」，允许短暂弹窗，再点「使用此账号」。同一浏览器的其他应用重复此操作，无需重新走 GitHub 授权。手机和电脑分别登录。刷新页面后可能需要再连接，私有内容仍需本机解密口令。
4. 用测试库写入一篇档案、上传一张公开图片、发布测试稿，再确认未勾选的仓库无法访问。LifeFolio 公开主页需先在公开仓库 **Settings → Pages** 启用默认分支根目录发布。
5. 账号中心点「退出全部应用」，旧页面再请求仓库应被拒。退出不会撤回已发出的请求，亦不会清除本地数据或手动令牌。公共设备上还要锁定本机工作区。需要彻底撤销时同时检查 [GitHub 授权](https://github.com/settings/apps/authorizations) 和 [安装范围](https://github.com/settings/installations)。

## 5　费用与安全边界

- [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) 当前为每账号每天 100,000 次请求，普通 Worker 每次 10 ms CPU。[SQLite Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) 另计每天 100,000 次请求、13,000 GB-s、500 万行读、10 万行写、总存储 5 GB。[Pages 限制](https://developers.cloudflare.com/pages/platform/limits/) 包括免费计划每月 500 次构建和单文件 25 MiB。这里使用 Direct Upload 上传已构建的静态文件。
- 登录、预检、读取、写入与后台清理都会消耗相应配额。一次发布可能调用多次 API。免费额度适合个人试用，超额可能暂停请求，GitHub 还有独立限流。不要开启付费套餐来解决配置问题。公网滥用也会耗尽配额。正式开放给陌生用户前应另行评估限流和负载。
- 登录使用一次性 state、PKCE 和仅账号中心可读的 HttpOnly Cookie。跨站连接用顶层弹窗与指定生产来源间的 `postMessage`，不依赖第三方 Cookie。前端仅在内存保存受应用、授权版本和会话限制的访问凭证，不应分享。服务同时检查来源、仓库 ID、归属和可见性。切勿把其他人的站点加入信任范围，停用 Pages 项目前先解绑或关闭 Worker。
- GitHub 用户令牌和授权记录由 Worker 以 AES-GCM 加密后写入 SQLite Durable Objects，密钥由 Worker Secret 和部署信息派生。会话最长 8 小时，不保存刷新令牌。过期后重新登录并勾选仓库。退出会删除有效会话，过期数据由定时任务清理。密钥轮换会使原有会话失效。
- 服务运营者和云运行环境能接触 GitHub 凭证及转发内容。请只使用可信部署。避免导出包含 Cookie、`X-Suite-Link`、授权码、请求正文的日志，亦不要上传整个项目目录。新域名下的所有本地数据都需要重新导入或同步。

## 更新和排错

- 更新源码时在本目录执行 `git pull --ff-only`、`../fetch.sh`、`npm ci`、`npm run deploy`。升级独立包时把旧的 `local/config.json` 复制到新包对应目录，再安装依赖并部署。相同 Worker 名称通常无需重填密钥。轮换时执行 `npm run secret`，验证后撤销旧密钥。
- 登录回调失败时核对大小写和 `/callback`，检查令牌过期选项、Client ID 和 Secret。列表为空时检查安装账号、仓库和短名。无法连接时允许弹窗、使用正式域名并在同一浏览器中登录。若网络无法访问 `workers.dev`、`pages.dev` 或 GitHub，需要可达的网络或其他部署环境。
- 若提示域名不匹配，请核对 Cloudflare 账号与 `account`，修正后重跑部署。授权过期或 401 时重新登录，403 时检查仓库授权和 API 限流。503 时先检查 Worker 的 Secret 和 Durable Object 绑定。停止使用时先退出和撤销 GitHub 授权，再停用 Worker，最后删除三个 Pages 项目。
