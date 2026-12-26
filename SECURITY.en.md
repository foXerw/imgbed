# Security policy

[简体中文](SECURITY.md)

## Trust boundaries

Designed for personal hosting of public images. Anyone knowing a URL can retrieve the image. Remove location metadata, sensitive screenshots and personal information first. Trash preserves URLs. Git history and CDNs may retain deleted content. Reference protection only covers registered sources. Upload credentials can change known reference keys. Check other sites before deleting files.

Use a dedicated origin and HTTPS. Never serve the storage directory directly or let untrusted users write to it. Only allow trusted origins. CORS covers all paths on the origin and does not restrict non-browser clients. Consider a VPN or gateway restrictions on /admin/, /api/admin/ and /api/images. Keep tokens out of URLs, screenshots, tickets and repositories.

## Defaults and residual risks

- After 10 auth failures per client IP in a fixed minute, protected requests from that IP are blocked until the window ends. The service admits 60 authenticated writes per minute including subsequent validation errors. Two uploads can run concurrently. Restart resets counters. Shared egress may affect other users.
- Enable trustProxy only on an isolated backend with an edge that replaces X-Real-IP. It defaults off and is enabled on the private Compose network. Check attribution separately for multi-proxy deployments.
- quotaMB counts recognized image files including trash. Identical uploads reuse storage. Compose sets 10240 MiB. Omitted legacy settings default to 0 for unlimited storage. Metadata, temporary files, backups, logs and certificates use additional space. References are capped at 50000 sources and 16 MiB serialized. Monitor disk space and apply edge rate limits.
- API logs record time, IP, method, route template and status. Credentials, query strings, filenames and bodies are excluded. Compose rotates three 10 MB log files per service. Restrict access to IP data. Shared keys cannot attribute individual actions and logs are not tamper resistant.

## Reporting

Use private reporting on [GitHub Security](https://github.com/foXerw/picmoor/security) when available. Otherwise open an issue requesting a private contact channel only. Share version, affected feature, sanitized steps and impact privately. Keep secrets, user images and details of unresolved issues private. Prefer the latest fixes on main.
