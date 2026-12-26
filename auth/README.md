# 三个应用共用一个 GitHub 登录

**没有服务器或域名？** [用 Cloudflare Workers 和 Pages 免费额度部署共享登录](cloudflare/README.md)。三个应用各有独立的 HTTPS 地址，支持同一浏览器一次登录。

[English](README.en.md) · [PicMoor](../README.md) · [GitHub 官方授权说明](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)

在自己的服务器上运行一个账号中心，给 LifeFolio、OnePost 和 PicMoor 分别选择可访问的仓库。同一浏览器资料和设备可以复用登录。手机、电脑各登录一次。本文面向个人部署，界面为中文。

![使用示例账号选择各应用的仓库](preview.png)

**选择部署方式。** 只用原有静态站点、GitHub Pages 或下载的 HTML，可以继续使用细粒度令牌，不需要运行这里的服务。共享登录需要下列四个 HTTPS 地址，部署后从自己的地址打开应用。PicMoor 接入的是 GitHub 轻量图库。Go 自托管存储的管理密钥、上传令牌及第三方图床凭证仍独立。上线前请从原站点备份数据，浏览器不会把本地草稿、令牌和设置迁移到新域名。已有私有同步仓库可用原口令重新连接。

## 1　准备域名和服务器

准备一台能访问 GitHub 和 Docker Hub 的 Linux 主机，安装 Docker Engine 和新版 Compose v2（支持 `up --wait`）。以下把 `example.org` 换成你的专用域名后缀，也可用 `suite.example.org`。四个主机名都添加 A 记录指向同一台服务器。有 IPv6 连通性再添加 AAAA。开放公网 TCP 80、443。请使用自己控制的同站域名，不要把应用部署到彼此无关的顶级站点。

| 地址 | 用途 | 建议授权 |
| --- | --- | --- |
| `https://auth.example.org` | 登录、分配与退出 | 只在这里登录并保存权限 |
| `https://life.example.org` | LifeFolio | 私有档案库与公开展示库分开 |
| `https://post.example.org` | OnePost | 私有同步库、博客、图床和需要触发的订阅库 |
| `https://images.example.org` | PicMoor | 存放公开图片的独立仓库 |

本目录有独立的 Compose。不要与根目录的图床服务同时占用同一台机器的 80/443。已有反向代理时，最简单的做法是使用另一台主机。Caddy 自动申请、续期证书并把 HTTP 转到 HTTPS。保留 `tls` 卷，避免使用 `down -v`。服务启用 HSTS，请先确认域名。不要让其他用户在这四个域名上托管网页。

## 2　注册 GitHub App

1. 打开 [New GitHub App](https://github.com/settings/apps/new)，填写唯一名称。Homepage URL 填 `https://auth.example.org/`，Callback URL 精确填写 `https://auth.example.org/callback`。
2. 保持 **Expire user authorization tokens** 开启。关闭 Webhook 的 **Active**，不勾选安装时请求用户授权，不用 Device Flow、Setup URL 或私钥。个人使用选 **Only on this account**。如需允许别人安装，需要选择 **Any account** 并承担托管他人数据的责任。
3. Repository permissions 仅开启 **Contents → Read and write**，保留默认 **Metadata → Read-only**。使用 LifeFolio 公开主页时另开 **Pages → Read-only**。无需 Administration、Workflows 或组织权限。使用博客园和托管通知前仍需按 OnePost 文档配置目标工作流和对应的 GitHub Secrets。
4. 创建后记录 **Client ID**（区别于数字 App ID），以及应用公开链接 `https://github.com/apps/my-suite` 中的 `my-suite`。点击 **Generate a new client secret**，立即保存在密码管理器。不要把密钥放入网页、Git 仓库、聊天或命令行参数。
5. 在 **Install App** 选择个人账号和 **Only select repositories**。建议先创建有 README 的测试仓库。只支持当前账号拥有、可写、未归档的个人仓库，排除组织、Fork 和停用仓库。安装范围限制了服务本身能访问的仓库，账号中心的勾选进一步限制每个前端。

## 3　启动

解压独立包后进入含 `start.sh` 的目录，已包含三个前端。使用源码时先执行下列命令，首次启动需要 Git 下载两个固定提交，PicMoor 来自本地源码。

```bash
git clone https://github.com/foXerw/picmoor.git
cd picmoor/auth
```

两种方式接下来相同。在服务器的 Bash 中运行，按提示粘贴 **Client Secret** 后回车，输入不回显。最后一行换成自己的域名后缀、Client ID 和应用短名。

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

脚本将密钥文件权限设为 600，仅只读挂载给账号服务。非密钥配置写入 `.env`。使用 Node 24 容器构建 `public/`，再启动账号服务和 Caddy。首次签发可能需要几分钟。不要把整个工作目录作为网站根目录。

```bash
docker compose ps
curl -fsS https://auth.example.org/healthz
docker compose logs --tail 50 proxy broker
```

健康检查返回 `{"ok":true}` 只证明服务能响应。完成下面的登录和写入验证后再连接正式仓库。

## 4　首次使用和验收

1. 打开账号中心，点击「使用 GitHub 登录」，确认 GitHub 显示的是自己注册的应用并授权。仓库列表为空时点击「安装 GitHub App 或调整仓库」，返回「刷新列表」。
2. 只勾选需要的仓库并「保存授权」。例如给 LifeFolio 勾选私有档案库，给 OnePost 勾选博客库，给 OnePost 和 PicMoor 同时勾选同一个公开图片库。**不要把私有档案库授权给发布工具**。
3. 从顶部打开各应用，在 GitHub 连接窗口点击「使用此账号」。已打开的窗口可点「刷新」。只授权一个仓库时，带仓库输入框的部分界面会自动填入。应用仍需要自己的仓库路径和加密口令。LifeFolio 发布主页前在公开仓库 **Settings → Pages** 开启默认分支根目录发布，服务没有开启 Pages 的管理权限。
4. 在测试库同步一篇无敏感信息的档案，检查仓库内容为密文。在图库上传测试图，再用 OnePost 将测试稿发布到测试库。确认未勾选的库无法连接。调整授权后重新连接有变动的应用。
5. 在账号中心点「退出全部应用」，回到图库刷新应要求重新授权。已提交到 GitHub 的操作、已在途请求、本机副本、已解锁内容和手动令牌不会随之清除。共用电脑请另行锁定应用、清理本地数据。需要撤销 GitHub 授权时，在 [GitHub 应用设置](https://github.com/settings/apps/authorizations) 中撤销，并在 [安装列表](https://github.com/settings/installations) 调整仓库或卸载。

## 凭证和数据流

- 登录使用授权码、一次性 state、PKCE S256 以及仅有效 5 分钟的流程 Cookie。GitHub App 用户令牌只保留在账号服务内存，最长 8 小时，不保存刷新令牌。重启、过期或退出后重新登录并勾选仓库。一个实例最多 512 个会话，每次最多列出 1000 个仓库。此方案面向单实例自托管。
- 账号域使用 `__Host-`、Secure、HttpOnly、SameSite=Lax Cookie。前端读取会话状态，通过带来源校验的 `POST /session` 和 `POST /api` 访问允许的 GitHub 操作。服务按应用、仓库 ID、归属、可见性和授权版本检查请求。授权单位为仓库，OnePost 和 PicMoor 具有写入能力，避免使用存放敏感代码或高权限工作流的仓库。
- **请只信任自己能管理的部署。** 服务端能接触 GitHub 凭证和转发的内容，包括公开文章、图片和加密后的私有档案。浏览器内解密口令不会随共享登录传输。能修改前端代码的运维人员也能改变这一行为。代理不要记录请求体、Cookie 或回调查询参数。对外提供服务前应在入口增加访问频率控制和资源限制。

## 更新与排错

- 源码更新时在本目录执行 `git pull --ff-only`、`./fetch.sh`，再运行原来的 `./start.sh …`。独立包更新请在新目录保留原有的受保护密钥文件并重新启动。轮换密钥时生成新密钥、重写文件、重跑启动脚本，验证后在 GitHub 删除旧密钥。停止用 `docker compose down`。
- 登录循环或 401 时检查回调、Client ID、密钥、令牌过期选项和系统时间。403 时核对域名、浏览器 Cookie、安装范围和应用授权。检查 GitHub 是否要求接受新增权限。证书失败时检查 DNS、IPv6、防火墙、端口占用和 Caddy 日志。分享日志前先脱敏。
- 仓库回归测试使用 Node 22+ 运行 `node --test server.test.mjs`。另备 Playwright、Chromium、OpenSSL 和前端文件后运行 `node browser.cjs`，可用 `CHROMIUM` 指定浏览器路径。测试模拟 GitHub，不使用真实账号。
