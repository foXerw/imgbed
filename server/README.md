# PicMoor 图床服务端

[一键部署与自动 HTTPS](../docs/DEPLOYMENT.md) · [API](../docs/API.md) · [English deployment guide](../docs/DEPLOYMENT.en.md) · [English API](../docs/API.en.md)

Go 实现的个人图床服务。上传、静态托管、图片处理、Token 鉴权与内嵌管理界面。

## 运行

    go run ./cmd/imgserver -config config.yaml

## 配置

复制 `config.example.yaml` 为 `config.yaml` 并修改 token、baseURL。

## 接口

- `POST /api/upload`（multipart `file`，需 `X-Auth-Token`）
- `GET /api/images?page=1&pageSize=50`（需 token）
- `DELETE /api/images/{id}`（需 token）
- `GET /admin/` 打开登录页，无需在 URL 中携带凭证。下列管理 API 均需请求头 `X-Auth-Token: <管理 token>`，不开放跨域。
- `GET /api/admin/library` 返回图片、整理信息、引用、当前版本和无密钥的服务参数
- `POST /api/admin/upload` 同源管理端上传，表单字段 `file`
- `POST /api/admin/edit` 批量整理、移入回收站、恢复和永久删除
- `POST /api/admin/unlink` 解除一条陈旧引用，需来源 key 及当前 revision
- `GET /{path}`（公开静态图片）

## 交叉编译（VPS）

    GOOS=linux GOARCH=amd64 go build -o imgserver ./cmd/imgserver

## 接入 OnePost 或其他浏览器编辑器

1. 保留原来的存储目录和公开图片域名。在独立 HTTPS 域名后反向代理本服务，允许 OPTIONS、GET 和 POST，并给请求体预留 multipart 开销。不要把配置文件放入公开目录。
2. 管理令牌和上传令牌分别用 `openssl rand -hex 32` 生成。配置文件仅允许服务账号读取。示例中的占位值会阻止启动。

```yaml
listen: "127.0.0.1:8080"
storageDir: "./storage"
baseURL: "https://img.example.org"
token: "change-me"
uploadToken: "change-me"
allowedOrigins: ["https://foxerw.github.io"]
trackReferences: true
maxSizeMB: 5
maxDimension: 2560
convertWebp: false
allowedTypes: ["jpeg", "png", "webp", "gif"]
```

3. 重启服务。打开 [OnePost](https://foxerw.github.io/onepost/) → 图床 → 自建 PicMoor，填写服务根地址和 **uploadToken**，检查连接并保存。若自部署编辑器，换成自己的来源，包含协议和非默认端口，不带路径或结尾斜杠。浏览器的来源覆盖整个域名，包括该域名下其他项目。请只信任自己控制或信任的来源。开发时可使用 localhost 来源，file:// 不受支持。

| 接口 | 凭证 | 浏览器跨域 |
| --- | --- | --- |
| GET /api/upload/info | uploadToken | 允许名单中的来源，返回 baseURL、allowedTypes、maxSizeMB、maxDimension、convertWebp、references |
| POST /api/upload | uploadToken 或原生客户端的管理 token | 跨域仅 uploadToken，表单字段 file，返回 id、url、filename、size、width、height、ext |
| POST /api/references | uploadToken | 允许名单中的来源，只写入指定文章的引用或清除旧引用 |
| 列表、删除、管理 | token | 不开放 |

全部凭证放在 `X-Auth-Token` 请求头。默认不启用跨域。来源白名单只限制浏览器，泄露的 token 仍可被其他客户端使用。请在代理层配置速率、容量与访问日志脱敏策略。图片链接公开可读，上传前请核对隐私和 EXIF。

### 升级与存储

- 已设置有效 token 的桌面用户可继续使用。空令牌和 change-me 将拒绝启动。默认关闭新 SVG 上传，既有 SVG 仍可访问。
- 新文件按处理后的 SHA-256 存入 `objects/前两位/摘要.扩展名`，需要支持硬链接的本地文件系统。相同内容共享链接，删除会影响所有引用。旧日期目录不移动、不改名、不参与新文件去重。
- Go 1.26.3 或更高版本，WebP 库需要 CGO 和 C 编译器。跨平台构建时需对应目标平台的 C 工具链。运行 `go test -race ./...` 和 `go vet ./...` 验证服务。

- 先备份 `config.yaml` 和完整的 `storageDir`（含隐藏目录），停止旧进程，替换可执行文件后再启动。请保留原图片路径和域名，确认旧链接可访问。在 OnePost 重新检查并保存图床设置。
- 文件管理采用单进程模式。整理信息和引用保存在 `storageDir/.imgbed/catalog.json`，通过临时文件和原子改名更新。一个存储目录只运行一个写进程。做一致性备份时先停止写入。反向代理必须转发给 Go，禁止另行将整个存储目录映射为公开静态目录。
- `trackReferences` 默认开启，有独立上传令牌才可写入。该令牌可更新或清除指定 key 的引用，请只交给信任的编辑器。禁用后已有引用继续生效，管理端可核对并手动解除。管理端请使用独立强密钥，建议再通过反向代理限制管理路径的访问来源。

### 整理与引用协议

读取图库后使用 `catalog.revision` 进行修改。请求为 JSON，例如 `{"revision":4,"ids":["objects/aa/abc.jpg"],"action":"edit","tags":["旅行"],"album":"夏日","favorite":true}`。一次可编辑 1 至 200 张，`name` 仅限单张。其他动作有 `trash`、`restore` 和 `purge`。回收站不影响公开访问，永久删除需先入回收站。旧版客户端的 DELETE 仍直接删除文件，受引用保护。版本冲突或引用阻止删除会返回 409。

OnePost 在文章成功提交或内容一致后，向 `POST /api/references` 提交 JSON，每批最多 32 条，每条最多 512 张图片。每个 key 替换原有列表，空数组解除该来源，服务端生成更新时间。key 为仓库名（小写）、分支与文件路径组成的 JSON 数组按 UTF-8 编码后的 SHA-256 小写十六进制摘要。公开文章可带 GitHub 源文件链接，私有目标只发代号和图片路径。该接口不返回其他文章或图库信息。

```json
{
  "version": 1,
  "updates": [{
    "key": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "title": "山间旅行",
    "link": "https://github.com/example/blog/blob/main/travel.md",
    "images": ["objects/aa/abc.jpg"]
  }]
}
```
