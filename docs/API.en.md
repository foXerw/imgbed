# Self-hosted HTTP API

[简体中文](API.md)

Examples use `https://img.example.org` as the base. Send credentials in the X-Auth-Token header. Use application/json for writes except multipart/form-data uploads. Typical errors take the form `{"error":"message"}`. A denotes the admin token and U the upload token.

| Method and path | Auth | Request and response |
| --- | --- | --- |
| GET /healthz | — | Liveness only, returns `{"ok":true}` without testing disk |
| GET /admin/ | — | Login shell, destination of /admin redirect |
| GET /{id} | — | Public image bytes including trashed images |
| GET /api/upload/info | U | baseURL, allowedTypes, maxSizeMB, maxDimension, convertWebp, references |
| POST /api/upload | U or A from same origin or without Origin | Form field file, returns upload object below |
| POST /api/admin/upload | A | Same upload, no CORS |
| GET /api/images?page=1&pageSize=50 | A | Excludes trash. Returns images, page, pageSize and total. Max 200 per page |
| DELETE /api/images/{id} | A | Legacy permanent deletion checks references then returns `{"ok":true}` |
| GET /api/admin/library | A | Full files, catalog and non-secret config |
| POST /api/admin/edit | A | Batch edit, returns new revision |
| POST /api/admin/unlink | A | Send key and revision to remove a stale source. Returns new revision |
| POST /api/references | U | Replace reference sets, returns `{"ok":true}` |

Only upload, upload/info and references provide OPTIONS preflight for allowed origins, returning 204. Keep admin routes same-origin.

## Upload example

In Bash enter an upload token interactively. Feed headers via stdin to keep credentials out of process arguments.

```bash
read -rs -p "Upload token " key
printf 'X-Auth-Token: %s\n' "$key" | curl -fsS -H @- -F file=@photo.jpg https://img.example.org/api/upload
unset key
```

```json
{"id":"objects/ab/abc.jpg","url":"https://img.example.org/objects/ab/abc.jpg","filename":"photo.jpg","size":32170,"width":640,"height":480,"ext":"jpg"}
```

Digests are shortened for clarity. Content addressing uses processed bytes, so output format and dimensions may change. List entries include id, url, size and uploadedAt. Empty collections may be null.

## Edits and conflicts

Read catalog.revision first. catalog.images maps IDs to name, album, tags, favorite and trashedAt. catalog.sources maps keys to sources. Submit 1–200 distinct IDs. A single-image name is limited to 250 bytes, album to 120 bytes and tags to 20 entries of 90 bytes each. Actions are edit, trash, restore and purge. Trash before purging. Reload and review after a conflict.

```json
{"revision":4,"action":"edit","ids":["objects/ab/abc.jpg"],"favorite":true,"album":"Travel","tags":["city"]}
```

## OnePost references

With trackReferences enabled send 1–32 sources per batch and up to 512 images each. The key is the lowercase hex SHA-256 of the compact UTF-8 JSON array `[repo.toLowerCase(),branch,path]`. Title is limited to 800 bytes. Link is empty or a GitHub blob link. Use relative IDs in images. An empty array removes that source. The service sets updatedAt and returns no library data.

```json
{"version":1,"updates":[{"key":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","title":"Travel","link":"https://github.com/example/blog/blob/main/post.md","images":["objects/ab/abc.jpg"]}]}
```

## Status codes

Success normally returns 200. 400 invalid input, image or JSON. 401 bad credentials. 403 disallowed origin or tracking disabled. 404 missing file. 409 revision conflict, active reference or missing trash step. 413 upload too large. 415 unsupported type. 429 rate or concurrency limit, wait Retry-After seconds. 500 storage or catalog error. 507 image quota or reference capacity exhausted. Inspect files and revisions after interrupted writes.
