# 自托管 HTTP API

[English](API.en.md)

以 `https://img.example.org` 表示根地址。密钥一律放在 X-Auth-Token 请求头。除上传使用 multipart/form-data 外，写请求使用 application/json。错误通常是 `{"error":"message"}`。下表中 A 为管理令牌，U 为上传令牌。

| 方法与路径 | 权限 | 请求与响应 |
| --- | --- | --- |
| GET /healthz | — | 存活检查，返回 `{"ok":true}`，不检查磁盘 |
| GET /admin/ | — | 登录页，/admin 重定向到此处 |
| GET /{id} | — | 公开图片二进制，回收站链接仍有效 |
| GET /api/upload/info | U | baseURL、allowedTypes、maxSizeMB、maxDimension、convertWebp、references |
| POST /api/upload | U 或同源、无 Origin 的 A | 表单字段 file，返回下方图片对象 |
| POST /api/admin/upload | A | 同上，不开放跨域 |
| GET /api/images?page=1&pageSize=50 | A | 排除回收站，返回 images、page、pageSize、total。单页最多 200 |
| DELETE /api/images/{id} | A | 旧客户端直接永久删除，检查引用后返回 `{"ok":true}` |
| GET /api/admin/library | A | 全量 files、catalog 和无密钥的 config |
| POST /api/admin/edit | A | 批量修改，返回新 revision |
| POST /api/admin/unlink | A | 提交 key 和 revision，解除陈旧来源，返回新 revision |
| POST /api/references | U | 批量覆盖引用，返回 `{"ok":true}` |

仅 upload、upload/info 和 references 为允许的来源提供 OPTIONS 预检，成功返回 204。不要对管理路径放开跨域。

## 上传示例

在 Bash 中交互式输入上传令牌。请求头从标准输入读取，避免密钥出现在命令行参数中。

```bash
read -rs -p "Upload token " key
printf 'X-Auth-Token: %s\n' "$key" | curl -fsS -H @- -F file=@photo.jpg https://img.example.org/api/upload
unset key
```

```json
{"id":"objects/ab/abc.jpg","url":"https://img.example.org/objects/ab/abc.jpg","filename":"photo.jpg","size":32170,"width":640,"height":480,"ext":"jpg"}
```

示例省略部分摘要。按处理后内容寻址，返回值可能与原图尺寸、格式不同。列表项含 id、url、size、uploadedAt。空列表可能为 null。

## 编辑与冲突

先读取 catalog.revision。catalog.images 按 id 存放 name、album、tags、favorite 和 trashedAt，catalog.sources 按 key 索引。一次提交 1 至 200 个不同的 id。name 限单张、250 字节，album 最多 120 字节，tags 最多 20 个、各 90 字节。可用动作有 edit、trash、restore、purge。永久删除必须先入回收站。版本冲突时重新加载并核对，不盲目重试。

```json
{"revision":4,"action":"edit","ids":["objects/ab/abc.jpg"],"favorite":true,"album":"Travel","tags":["city"]}
```

## OnePost 引用

启用 trackReferences 后，每次提交 1 至 32 个来源，每来源最多 512 张图片。key 为 UTF-8 编码的紧凑 JSON 数组 `[repo.toLowerCase(),branch,path]` 的 SHA-256 小写十六进制摘要。title 上限 800 字节。link 可为空或 GitHub blob 链接。images 使用相对 id，空数组解除该来源。服务写入 updatedAt，不返回图库数据。

```json
{"version":1,"updates":[{"key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","title":"Travel","link":"https://github.com/example/blog/blob/main/post.md","images":["objects/ab/abc.jpg"]}]}
```

## 状态码

成功一般为 200。400 参数、图片或 JSON 无效。401 凭证无效。403 来源或追踪设置不允许。404 文件缺失。409 版本冲突、存在引用或尚未入回收站。413 上传超限。415 格式不支持。429 频率或并发超限，按 Retry-After 秒数等待。500 存储或索引错误。507 图片配额或引用容量已满。遇到写入中断请先核对实际文件与版本。
