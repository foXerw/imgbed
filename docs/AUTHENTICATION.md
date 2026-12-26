# 认证原理与令牌管理

[English](AUTHENTICATION.en.md)

**可选的共享登录**　[GitHub App 部署教程](../auth/README.md)介绍如何在自己的域名下登录一次，为 LifeFolio、OnePost 和 PicMoor 的 GitHub 图库分别分配仓库。原有静态令牌和 Go 服务的管理密钥继续可用。

## GitHub 轻量图库

在 [GitHub](https://github.com/settings/personal-access-tokens/new) 创建有到期时间的细粒度 PAT，只选择本人可写、已初始化、非派生的公开图片仓库，授权 Contents 读写。浏览器通过 HTTPS 向 api.github.com 发送 Authorization Bearer 头，检查用户 ID、仓库所有者、可见性、推送权限、仓库 ID 与默认分支。写入前检查分支并禁止强制推送。令牌不会随图片 URL 发送。

PicMoor 仅在页面内存中保管令牌。刷新或退出后重新输入。OnePost 可以另行加密记住凭证，两者不通过 URL 交换令牌。托管前端有能力读取你输入的信息，请确认域名、发布者和浏览器扩展可信。图片、名称、标签、相册、引用索引和 Git 历史均公开。私有文章代号可以关联多次发布。

## 自托管

浏览器打开公开登录页，通过带 X-Auth-Token 请求头的 GET /api/admin/library 验证管理令牌。服务逐次对比共享密钥，不发登录 Cookie 或 JWT。打开图片链接无需令牌。外网通信必须经过 HTTPS。

| 凭证 | 权限 | 禁止事项 |
| --- | --- | --- |
| token | 后台、整理、管理上传、列表、删除、手工解除引用 | 跨域上传、上传专用信息与自动登记接口 |
| uploadToken | 上传、读取上传限制、按已知 key 覆盖或清除引用 | 列举图库、删除文件、修改相册 |
| 无 | 登录页、健康检查、已知图片链接 | 所有管理操作 |

留空 uploadToken 并清空 allowedOrigins 可关闭外部编辑器接口。trackReferences 为 false 时禁止新登记，已有记录继续保护图片。原生客户端可使用管理令牌同源上传或不带 Origin 上传。

## 轮换与撤销

用 `openssl rand -hex 32` 分别生成随机值。配置文件只允许服务账号读取。怀疑泄漏时立即撤销 GitHub PAT 或替换对应配置项，执行 `docker compose up -d --force-recreate --wait app`，确认旧密钥被拒后更新客户端。检查操作日志、近期提交、引用与存储用量，必要时同时轮换备份中的密钥。服务端共享令牌没有自动到期或按设备撤销功能。
