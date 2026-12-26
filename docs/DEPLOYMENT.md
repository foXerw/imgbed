# 部署、HTTPS 与恢复

[English](DEPLOYMENT.en.md)

## 1. 准备主机

使用 Linux、Docker Engine、Compose v2（支持 `up --wait`）、Git 和 OpenSSL。使域名的 A 记录指向服务器。有 AAAA 记录时必须确保 IPv6 同样可达。放行公网 TCP 80 和 443，允许出站 DNS、HTTPS。不要暴露 8080 或 2019。已有反向代理占用端口时参见下文。

```sh
git clone https://github.com/foXerw/picmoor.git
cd picmoor
./deploy.sh img.example.org
```

将示例域名替换成自己的小写域名。脚本首次生成两个独立的 256 位令牌，存入权限为 600 的 `runtime/config.yaml`，不会打印令牌。`.env` 存放域名和容器用户映射。同域名再次运行会保留原配置和图库。请在本机安全查看配置，用 token 登录 `https://你的域名/admin/`。不要在聊天中发送密钥。

## 2. 验证证书与服务

```sh
docker compose ps
docker compose logs --tail=60 proxy
curl -I http://img.example.org/healthz
curl -fsS https://img.example.org/healthz
openssl s_client -connect img.example.org:443 -servername img.example.org </dev/null 2>/dev/null | openssl x509 -noout -issuer -dates
```

预期 HTTP 308 跳转、HTTPS 返回 `{"ok":true}`。Compose 启动完成并不保证证书已签发。Caddy 为公网域名自动申请并提前续期，保持代理运行并持久化 `certificates` 卷，无需定时运行 Certbot。不要使用 `docker compose down -v`。代理发送一年 HSTS，切换域名或回滚时仍需保留有效 HTTPS。

仅本机测试可将域名换成 localhost。Caddy 使用本地 CA，浏览器默认不信任。可只为测试请求指定根证书，无需关闭校验或全局安装根证书。

```sh
docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt /tmp/picmoor-local.crt
curl --cacert /tmp/picmoor-local.crt https://localhost/healthz
```

证书失败先查 DNS、CAA、IPv6、NAT 转发、系统时间和代理日志。CDN 验证期间可切换到仅 DNS。避免反复删除卷触发 CA 限流。502 检查 app 日志、目录权限和内部 DNS。若 429，按 Retry-After 等待。507 时检查磁盘、回收站和引用容量。

## 3. 配置与升级

初始配置关闭跨域。要从 OnePost 在线版上传，在 `runtime/config.yaml` 修改下面的字段，保存后重建应用容器，以便重新挂载文件。只把 uploadToken 填到编辑器中。

```yaml
allowedOrigins: ["https://foxerw.github.io"]
trackReferences: true
```

```sh
docker compose up -d --force-recreate --wait app
```

默认每张 5 MiB，最长边 2560 像素，图片总量 10240 MiB。其他参数见 [配置示例](../server/config.example.yaml)。Compose 内保持监听 `:8080`、存储 `/data`。升级前先备份，执行 `git pull --ff-only`，再用原域名运行部署脚本。降级请在独立目录恢复对应版本的备份，先检查再切流。

已有 HTTPS 网关时，使用 [Go 原生服务](../server/README.md) 监听 `127.0.0.1:8080`，网关转发所有路径和 OPTIONS。Go 本身提供 HTTP。保留原域名与存储目录，不直接发布磁盘目录。若开启 trustProxy，网关必须覆盖 X-Real-IP 且其他客户端不能直连 Go。

## 4. 备份和恢复

`./deploy/backup.sh` 短暂停止应用，打包 runtime 与 .env，重新启动并生成校验文件。归档含明文令牌，需要加密离机保存。证书卷单独保留。定时备份可按下例加入部署用户的 crontab，替换实际目录。定期检查可用空间、保留周期和恢复演练结果。

```cron
15 3 * * * cd /srv/picmoor && ./deploy/backup.sh
```

在全新检出目录创建 backups，放入可信归档及同名 .sha256 文件。校验和仅检测损坏。恢复脚本拒绝覆盖已有数据，恢复后核对 .env 用户映射、权限、公开域名和端口，再启动。不要让两个进程同时写同一目录。

```sh
./deploy/restore.sh backups/picmoor-20261201T031500Z.tar.gz
./deploy.sh img.example.org
```
