<img src="server/internal/api/web/admin/logo.svg" width="72" height="72" alt="" />

# PicMoor

**没有服务器或域名？** [用 Cloudflare Workers 和 Pages 免费额度部署共享登录](auth/cloudflare/README.md)。三个应用各有独立的 HTTPS 地址，支持同一浏览器一次登录。

[English](README.en.md) · [认证原理](docs/AUTHENTICATION.md) · [安全说明](SECURITY.md) · [部署、HTTPS 与恢复](docs/DEPLOYMENT.md) · [API 文档](docs/API.md)

[打开在线图库](https://foxerw.github.io/picmoor/) · [自托管部署](server/README.md) · [OnePost 编辑器](https://foxerw.github.io/onepost/) · [Windows 客户端](client/README.md)

用浏览器管理自己的博客图片。搜索文件名、标签或文章，按相册整理，批量复制外链，从图片查到引用它的文章。桌面和手机使用同一套界面。

![PicMoor 的图库和相册](docs/gallery.png)

**可选的共享登录**　[GitHub App 部署教程](auth/README.md)介绍如何在自己的域名下登录一次，为 LifeFolio、OnePost 和 PicMoor 的 GitHub 图库分别分配仓库。原有静态令牌和 Go 服务的管理密钥继续可用。

### 从旧版升级

请更新[在线图库书签](https://foxerw.github.io/picmoor/)。继续使用原来的图片仓库、分支和目录，无需迁移图片或重建索引。原有的 `.imgbed/` 目录、OnePost 图床配置和共享登录授权保持兼容。

已有源码副本可执行 `git remote set-url origin https://github.com/foXerw/picmoor.git`。已部署的 Docker 实例请保留原目录和 Compose 项目名，以便复用现有卷和证书。恢复脚本同时支持 `imgbed-*.tar.gz` 和 `picmoor-*.tar.gz` 备份。

## 选择存储方式

| | GitHub 轻量模式 | 自托管模式 |
| --- | --- | --- |
| 入口 | [在线图库](https://foxerw.github.io/picmoor/) → 连接 GitHub | 自己服务器的 `/admin/` |
| 存储 | 本人的独立公开图片仓库 | Go 服务端和本地磁盘 |
| 凭证 | 限定图片仓库的细粒度令牌 | 管理 `token` 与独立 `uploadToken` |
| 可见范围 | 图片、文件名、标签、相册、引用索引和提交历史公开 | 图片公开，管理数据仅凭管理令牌查看 |
| 上传 | 每张最多 10 MiB，原文件按内容去重 | 服务端限制大小和尺寸，可选 WebP 转换 |
| 适用 | 个人博客、小型图库 | 自有域名、独立备份、控制访问和容量 |

打开在线图库先进入示例空间，可以直接试用。示例中的操作和新增文件仅保留到本页关闭或刷新。连接自己的图库后，所有操作直接访问对应服务。管理后台只在当前页面内存中保存令牌。

## GitHub 轻量模式

1. [新建公开仓库](https://github.com/new?name=blog-images)，例如 `blog-images`。勾选添加 README，让默认分支有一次提交。已有仓库可直接使用。支持本人拥有、可写、非派生的个人仓库。
2. [创建细粒度令牌](https://github.com/settings/personal-access-tokens/new)，只授权图片仓库的 **Contents 读写**。不要上传个人证件、私密照片或带定位的原图。
3. 点「连接 GitHub」，输入 `用户名/仓库名`、目录（默认 `images`）与令牌。已在 OnePost 用 GitHub 图床时，两边使用相同的仓库、目录和可选 CDN 前缀。默认链接固定到 GitHub Raw 的提交版本。
4. 直接拖拽、粘贴或选取图片，确认公开上传。上传后点缩略图复制外链、Markdown 或打开原图。可多选后批量整理到相册、写入标签或复制链接。收藏和相册随仓库同步，其他设备点刷新查看。

相册和显示名称不会改变文件路径。图片目录下已有文件会自动出现。工作台按已知上传时间统计，缺少日期的历史文件不计入趋势。GitHub 模式使用默认分支，仓库根目录下的 `.imgbed/media.v1.json` 和 `.imgbed/references.v1.json` 分别记录整理信息和文章引用。每个索引最多 6 MiB。目录列表不完整、索引损坏或检测到并发修改时会停止写入。请检查仓库后刷新重试。

## 自托管模式

### Docker Compose 一键部署

在装有 Docker Compose v2 和 OpenSSL 的 Linux 主机上，将域名解析到服务器并开放 TCP 80、443。在仓库根目录执行下列命令，替换为自己的域名。

```sh
./deploy.sh img.example.org
```

Caddy 自动申请并续期 HTTPS 证书。管理入口为 `https://你的域名/admin/`。首次启动自动生成两枚独立令牌，保存在 `runtime/config.yaml`。默认关闭跨域，请先阅读[接入 OnePost、备份与恢复说明](docs/DEPLOYMENT.md)。请勿公开配置文件或备份。

### 原生运行

准备 Go 1.26.3 及 C 编译器。复制示例配置，修改管理令牌和图片域名。Web 后台编译进同一个二进制，启动后访问 `/admin/`。除本机调试外请使用 HTTPS。

```bash
cd server
cp config.example.yaml config.yaml
# 编辑 config.yaml，设置独立的随机密钥与 baseURL
go run ./cmd/imgserver -config config.yaml
```

[部署、权限和备份说明](server/README.md)涵盖旧版升级和接入 OnePost。原有 Windows 客户端仍支持剪贴板上传、全局热键、拖拽和历史记录。

## 在 OnePost 里追踪引用

- 在 [OnePost](https://foxerw.github.io/onepost/) 的「图床」选择同一 GitHub 图床或自建 PicMoor。自建服务升级后请重新「检查并保存」一次，网页编辑器只填上传令牌。
- 发布含图文章后刷新图库。在「OnePost 引用」按文章查图，或点图片详情查看来源。公开目标可跳转到 GitHub 源文件，私有目标与博客园交付仅保留摘要编号、图片路径和时间。博客园的实际发布状态以回执为准。
- 同一路径重新发布会替换该来源的引用，删除全部图片再发布或撤回托管文章会清除记录。发布失败的站点不会更新。已发布过的文章可按原路径重发补登记。草稿、手工外链、其他图床、CLI 和 ZIP 导出不会自动登记。
- 已登记引用会阻止移入回收站和永久删除。迁移或手工删稿后，核对原文章已停用，再从引用页手动解除陈旧记录。解除只影响索引。**未发现引用仍需核对其他网站。**
- 回收站保留图片和外链，恢复后可继续使用。自托管模式永久删除会移除磁盘文件。GitHub 模式仅从当前分支移除，历史提交、固定版本链接和缓存可能仍然可用。

## 开发与验证

两种模式共享 [静态前端](server/internal/api/web/admin)，无需构建前端。测试使用模拟 GitHub 数据和临时目录，无需提供真实令牌。浏览器测试需在 Node 环境中安装 Playwright 和 Chromium。

```bash
(cd server && go test -race ./... && go vet ./...)
python3 -m http.server 18561 --bind 127.0.0.1 --directory server/internal/api/web/admin
# 另一个终端
node tests/admin-browser.cjs
```

## 许可

项目采用 [MIT](LICENSE)。示例照片和图标的来源及许可见 [CREDITS.txt](server/internal/api/web/admin/CREDITS.txt)。
