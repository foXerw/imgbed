# 图床服务端

Go 实现的个人图床服务。上传、静态托管、图片处理、Token 鉴权与内嵌管理界面。

## 运行

    go run ./cmd/imgserver -config config.yaml

## 配置

复制 `config.example.yaml` 为 `config.yaml` 并修改 token、baseURL。

## 接口

- `POST /api/upload`（multipart `file`，需 `X-Auth-Token`）
- `GET /api/images?page=1&pageSize=50`（需 token）
- `DELETE /api/images/{id}`（需 token）
- `GET /admin`（需 token）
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
maxSizeMB: 5
maxDimension: 2560
convertWebp: false
allowedTypes: ["jpeg", "png", "webp", "gif"]
```

3. 重启服务。打开 [OnePost](https://foxerw.github.io/onepost/) → 图床 → 自建 imgbed，填写服务根地址和 **uploadToken**，检查连接并保存。若自部署编辑器，换成自己的来源，包含协议和非默认端口，不带路径或结尾斜杠。浏览器的来源覆盖整个域名，包括该域名下其他项目。请只信任自己控制或信任的来源。开发时可使用 localhost 来源，file:// 不受支持。

| 接口 | 凭证 | 浏览器跨域 |
| --- | --- | --- |
| GET /api/upload/info | uploadToken | 允许名单中的来源，返回 baseURL、allowedTypes、maxSizeMB、maxDimension、convertWebp |
| POST /api/upload | uploadToken 或原生客户端的管理 token | 跨域仅 uploadToken，表单字段 file，返回 id、url、filename、size、width、height、ext |
| 列表、删除、管理 | token | 不开放 |

全部凭证放在 `X-Auth-Token` 请求头。默认不启用跨域。来源白名单只限制浏览器，泄露的 token 仍可被其他客户端使用。请在代理层配置速率、容量与访问日志脱敏策略。图片链接公开可读，上传前请核对隐私和 EXIF。

### 升级与存储

- 已设置有效 token 的桌面用户可继续使用。空令牌和 change-me 将拒绝启动。默认关闭新 SVG 上传，既有 SVG 仍可访问。
- 新文件按处理后的 SHA-256 存入 `objects/前两位/摘要.扩展名`，需要支持硬链接的本地文件系统。相同内容共享链接，删除会影响所有引用。旧日期目录不移动、不改名、不参与新文件去重。
- Go 1.26.3 或更高版本，WebP 库需要 CGO 和 C 编译器。跨平台构建时需对应目标平台的 C 工具链。运行 `go test -race ./...` 和 `go vet ./...` 验证服务。
