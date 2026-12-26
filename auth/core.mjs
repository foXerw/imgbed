import { createHash, randomBytes } from 'node:crypto'
import { Buffer } from 'node:buffer'

const random = () => randomBytes(32).toString('base64url')
const escape = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const cookie = (name, id, seconds) =>
  `__Host-${name}=${id}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`
const getCookie = (r, name) =>
  r.headers.cookie
    ?.split(/; */)
    .find((s) => s.startsWith('__Host-' + name + '='))
    ?.split('=')[1]
const stop = (code) => {
  throw Object.assign(Error(), { code })
}
const requireOk = (test, code = 403) => {
  if (!test) stop(code)
}
async function read(req, max) {
  let size = 0,
    chunks = []
  for await (const c of req) {
    size += c.length
    requireOk(size <= max, 413)
    chunks.push(c)
  }
  return Buffer.concat(chunks).toString()
}
// 'imgbed' is PicMoor's stable grant key across client versions.
const hosts = { archive: 'life', pages: 'life', onepost: 'post', imgbed: 'images' }
const channels = Object.keys(hosts)
const eligible = (channel, r) =>
  channel === 'onepost' || (channel === 'archive' ? r.private : !r.private)
const wrap = (
  body,
) => `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GitHub · 共享登录</title>
<style>*{box-sizing:border-box}body{margin:0;color:#1b2741;background:#f6f8fc;font:15px/1.65 system-ui,sans-serif}main{width:min(900px,94%);margin:6vh auto}h1{font-size:28px;letter-spacing:-1px;margin:8px 0}h2{font-size:19px}p,small{color:#526582}a{color:#384edf;text-decoration:none}nav,footer{display:flex;align-items:center;flex-wrap:wrap;gap:18px}nav b{margin-right:auto}section{padding:clamp(16px,4vw,38px);background:#fff;border:1px solid #dce3ef;border-radius:20px;margin:24px 0;box-shadow:0 12px 38px #1b274106}button{font:inherit;font-weight:600;border:0;border-radius:10px;color:white;background:#4254dc;padding:10px 18px;cursor:pointer}button.secondary{background:#e8ecf9;color:#2f4470}article{display:flex;gap:12px 24px;align-items:center;flex-wrap:wrap;padding:17px 0;border-top:1px solid #e4e9f2}article b{flex:1;min-width:145px;overflow-wrap:anywhere}input{accent-color:#4254dc;width:17px;height:17px;vertical-align:middle}label{cursor:pointer}footer{margin-top:18px}.eyebrow{color:#4254dc;font-size:12px;letter-spacing:2px;font-weight:700}</style></head><body><main>${body}</main></body></html>`

// Only operations used by the bundled clients. Never proxy a user-provided URL.
export function operation(channel, method, path, body) {
  requireOk(channels.includes(channel))
  requireOk(typeof path === 'string' && path.length <= 4096 && !/[#\\\s\x00-\x1f]/.test(path))
  if (path === '/user' && method === 'GET') return null
  const [raw, query, ...extra] = path.split('?')
  requireOk(
    !extra.length &&
      (query === undefined ||
        (method === 'GET' && /^(recursive=1|ref=[a-zA-Z0-9_.%~-]+)$/.test(query))),
  )
  const parts = raw.split('/')
  const [, prefix, owner, slug, ...tail] = parts
  requireOk(
    parts[0] === '' &&
      prefix === 'repos' &&
      /^[a-z0-9-]+$/i.test(owner) &&
      /^[a-z0-9_.-]+$/i.test(slug),
  )
  for (const p of parts.slice(1)) {
    let value
    try {
      value = decodeURIComponent(p)
    } catch {
      stop(400)
    }
    requireOk(
      !/[\\%?#\x00-\x1f]/.test(value) &&
        value.split('/').every((x) => x && x !== '.' && x !== '..'),
    )
  }
  const suffix = tail.join('/')
  const isLife = channel === 'archive' || channel === 'pages'
  const lifeFile = channel === 'archive' ? 'contents/lifefolio.v1.json' : 'contents/index.html'
  if (method === 'GET') {
    requireOk(
      !suffix ||
        /^git\/blobs\/[0-9a-f]{40}$/.test(suffix) ||
        (isLife
          ? suffix === lifeFile ||
            (channel === 'pages' && ['contents', 'pages', 'pages/builds/latest'].includes(suffix))
          : /^(branches\/.+|git\/trees\/[0-9a-f]{40})$/.test(suffix) ||
            (channel === 'onepost' && suffix.startsWith('contents/'))),
    )
  } else {
    requireOk(body && typeof body === 'object' && !Array.isArray(body))
    if (method === 'PUT')
      requireOk(
        isLife ? suffix === lifeFile : channel === 'onepost' && suffix.startsWith('contents/'),
      )
    else if (method === 'POST')
      requireOk(
        !isLife &&
          (['git/blobs', 'git/trees', 'git/commits'].includes(suffix) ||
            (channel === 'onepost' &&
              suffix === 'dispatches' &&
              ['onepost-content-v1', 'onepost-cnblogs-v1'].includes(body.event_type))),
      )
    else
      requireOk(
        !isLife &&
          method === 'PATCH' &&
          suffix.startsWith('git/refs/heads/') &&
          body.force === false &&
          /^[a-f0-9]{40}$/.test(body.sha),
      )
  }
  return (owner + '/' + slug).toLowerCase()
}
export function handler({
  domain,
  clientId,
  secret,
  slug,
  request = fetch,
  now = Date.now,
  sites,
  shard,
  sessions = new Map(),
  pending = new Map(),
}) {
  requireOk(
    /^(?:[a-z0-9-]+\.)+[a-z]+$/.test(domain) &&
      /^[A-Za-z0-9_-]+$/.test(clientId) &&
      /^[a-z0-9-]+$/.test(slug) &&
      secret,
  )
  const origin = (name) => (sites ? sites[name] : 'https://' + name + '.' + domain)
  const self = origin('auth'),
    callback = self + '/callback'
  const nav = `<nav><b>GitHub · 共享登录</b><a href="${origin('life')}/">LifeFolio</a><a href="${origin('post')}/">OnePost</a><a href="${origin('images')}/">PicMoor</a></nav>`
  function prune() {
    for (const map of [sessions, pending])
      for (const [id, s] of map) if (s.expires <= now()) map.delete(id)
  }
  const api = async (token, path, method = 'GET', body) =>
    request('https://api.github.com' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'PicMoor-Suite',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
      },
      body: method === 'GET' ? undefined : JSON.stringify(body),
    })
  async function enumerate(s) {
    const result = []
    for (let page = 1; page <= 10; page++) {
      const r = await api(s.token, '/user/installations?per_page=100&page=' + page)
      requireOk(r.ok, r.status === 401 ? 401 : 502)
      const { installations } = await r.json()
      const found = installations.find(
        (i) => i.app_slug === slug && i.account?.id === s.user.id && !i.suspended_at,
      )
      if (found) {
        for (let j = 1; j <= 10; j++) {
          const res = await api(
            s.token,
            '/user/installations/' + found.id + '/repositories?per_page=100&page=' + j,
          )
          requireOk(res.ok, res.status === 401 ? 401 : 502)
          const { repositories } = await res.json()
          result.push(
            ...repositories.filter(
              (r) =>
                r.owner?.id === s.user.id &&
                !r.archived &&
                !r.disabled &&
                !r.fork &&
                r.permissions?.push !== false &&
                ['public', 'private'].includes(r.visibility) &&
                r.private === (r.visibility === 'private'),
            ),
          )
          if (repositories.length < 100) break
        }
        break
      }
      if (installations.length < 100) break
    }
    return result
  }
  const handle = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://github.com; frame-ancestors 'none'; base-uri 'none'",
    )
    const send = (status, data, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' })
      res.end(data)
    }
    const html = (body, status = 200) =>
      send(status, wrap(nav + '<section>' + body + '</section>'), 'text/html')
    const redirect = (url) => {
      res.writeHead(303, { Location: url })
      res.end()
    }
    let url
    try {
      url = new URL(req.url, self)
    } catch {
      return send(400, '{}')
    }
    const path = url.pathname,
      method = req.method
    const rpc = path === '/session' || path === '/api'
    try {
      prune()
      let id = getCookie(req, 'suite')
      if (sites && rpc) {
        // Cross-site fetches never authenticate with a cookie. Only a capability
        // bound to this shard, channel and permission version is accepted.
        const ch = req.headers['x-suite-channel']
        id =
          channels.includes(ch) &&
          [...sessions].find(
            ([, value]) => req.headers['x-suite-link'] === shard + '.' + value.version[ch],
          )?.[0]
      }
      const s = sessions.get(id)
      if (sites && path === '/connect' && method === 'GET') {
        const ch = url.searchParams.get('channel')
        requireOk(channels.includes(ch))
        const target = origin(hosts[ch])
        const nonce = random()
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-" +
            nonce +
            "'; frame-ancestors 'none'; base-uri 'none'",
        )
        const link = s?.grants[ch]?.size ? shard + '.' + s.version[ch] : null
        return html(`<h1>连接共享账号</h1><p>如果没有自动连接，请先在账号中心登录并保存仓库授权，然后回到应用重新连接。</p>
         <a href="/" target="_blank" rel="noopener noreferrer">打开账号中心 ↗</a>
         <script nonce="${nonce}">if(window.opener){
           window.opener.postMessage({type:'suite-connect',channel:'${ch}',link:${JSON.stringify(link)}},'${target}')
           if(${!!link}) window.close()
         }</script>`)
      }
      if (path === '/healthz') return send(200, '{"ok":true}')
      if (rpc) {
        const source = req.headers.origin
        requireOk(Object.values(hosts).some((name) => source === origin(name)))
        res.setHeader('Access-Control-Allow-Origin', source)
        if (!sites) res.setHeader('Access-Control-Allow-Credentials', 'true')
        res.setHeader('Vary', 'Origin')
        if (method === 'OPTIONS') {
          res.setHeader(
            'Access-Control-Allow-Headers',
            'Content-Type, X-Suite-Channel, X-Suite-Session' + (sites ? ', X-Suite-Link' : ''),
          )
          res.setHeader('Access-Control-Allow-Methods', 'POST')
          return send(204)
        }
        const ch = req.headers['x-suite-channel']
        requireOk(
          method === 'POST' &&
            channels.includes(ch) &&
            source === origin(hosts[ch]) &&
            req.headers['content-type'] === 'application/json',
        )
        requireOk(s, 401)
        if (path === '/session') {
          return send(
            200,
            JSON.stringify({
              login: s.user.login,
              version: s.version[ch],
              repos: [...s.grants[ch].keys()],
              expires: s.expires,
            }),
          )
        }
        const version = req.headers['x-suite-session']
        const live = () =>
          requireOk(sessions.get(id) === s && s.version[ch] === version && now() < s.expires, 401)
        live()
        if (s.active >= 8) stop(429)
        s.active++
        try {
          const data = JSON.parse(await read(req, 48 * 1024 * 1024))
          const repo = operation(ch, data.method, data.path, data.body)
          live()
          if (!repo) return send(200, JSON.stringify(s.user))
          const grant = s.grants[ch].get(repo)
          requireOk(grant)
          const meta = await api(s.token, '/repos/' + repo)
          if (meta.status === 401) sessions.delete(id)
          requireOk(meta.ok, meta.status === 401 ? 401 : 403)
          const info = await meta.json()
          requireOk(
            info.id === grant.id &&
              info.full_name.toLowerCase() === repo &&
              info.owner?.id === s.user.id &&
              info.private === grant.private &&
              info.visibility === grant.visibility &&
              !info.fork &&
              !info.archived &&
              !info.disabled &&
              info.permissions?.push !== false,
          )
          live()
          if (data.path.toLowerCase() === '/repos/' + repo) return send(200, JSON.stringify(info))
          const upstream = await api(s.token, data.path, data.method, data.body)
          if (upstream.status === 401) sessions.delete(id)
          if (!upstream.ok) return send(upstream.status, '{}')
          if (upstream.status === 204) return send(204)
          const output = await upstream.text()
          live()
          return send(upstream.status, output)
        } finally {
          s.active--
        }
      }
      if (method === 'POST') requireOk(req.headers.origin === self)
      if (path === '/login' && method === 'POST') {
        requireOk(pending.size < 1024, 429)
        const state = random(),
          verifier = random()
        if (sites) pending.clear()
        pending.set(state, { verifier, expires: now() + 300000 })
        res.setHeader('Set-Cookie', cookie('flow', state, 300))
        const params = new URLSearchParams({
          client_id: clientId,
          redirect_uri: callback,
          state,
          code_challenge: createHash('sha256').update(verifier).digest('base64url'),
          code_challenge_method: 'S256',
        })
        return redirect('https://github.com/login/oauth/authorize?' + params)
      }
      if (path === '/callback' && method === 'GET') {
        const state = url.searchParams.get('state'),
          code = url.searchParams.get('code'),
          flow = pending.get(state)
        requireOk(flow && state === getCookie(req, 'flow') && code && code.length < 512)
        pending.delete(state)
        requireOk(sessions.size < 512, 429)
        const exchange = await request('https://github.com/login/oauth/access_token', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
          headers: { Accept: 'application/json', 'User-Agent': 'PicMoor-Suite' },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: secret,
            code,
            redirect_uri: callback,
            code_verifier: flow.verifier,
          }),
        })
        requireOk(exchange.ok, 502)
        const { access_token: token, expires_in } = await exchange.json()
        requireOk(
          typeof token === 'string' &&
            token.startsWith('ghu_') &&
            Number.isSafeInteger(expires_in) &&
            expires_in > 0,
          401,
        )
        const identity = await api(token, '/user')
        requireOk(identity.ok, 401)
        const { id: uid, login, type } = await identity.json()
        requireOk(Number.isSafeInteger(uid) && login && type === 'User')
        const sid = random(),
          ttl = Math.min(28800, expires_in)
        if (sites) sessions.clear()
        else sessions.delete(id)
        sessions.set(sid, {
          expires: now() + ttl * 1000,
          token,
          user: { id: uid, login, type },
          csrf: random(),
          active: 0,
          version: Object.fromEntries(channels.map((k) => [k, random()])),
          grants: Object.fromEntries(channels.map((k) => [k, new Map()])),
        })
        res.setHeader('Set-Cookie', [cookie('suite', sid, ttl), cookie('flow', '', 0)])
        return redirect('/')
      }
      if (path === '/' && method === 'GET' && !s)
        return html(
          `<span class="eyebrow">LIFEFOLIO · ONEPOST · PICMOOR</span><h1>一次登录，按需授权</h1><p>登录后为每个应用选择仓库。GitHub 凭证由此服务临时保管，最长 8 小时。${sites ? '会话加密保存在 Cloudflare。' : ''}已有加密档案仍需使用本机口令解锁。</p><form action="/login" method="post"><button>使用 GitHub 登录</button></form>`,
        )
      requireOk(s, 401)
      if (method === 'POST' && (path === '/save' || path === '/logout')) {
        const form = new URLSearchParams(await read(req, 128 * 1024))
        requireOk(form.get('csrf') === s.csrf)
        if (path === '/logout') {
          sessions.delete(id)
          if (sites) pending.clear()
          res.setHeader('Set-Cookie', cookie('suite', '', 0))
          return redirect('/')
        }
        const repos = await enumerate(s)
        requireOk(form.get('csrf') === s.csrf && sessions.get(id) === s)
        for (const ch of channels) {
          const selected = new Set(form.getAll(ch))
          const grants = new Map(
            repos
              .filter((r) => eligible(ch, r) && selected.has(String(r.id)))
              .map((r) => [
                r.full_name.toLowerCase(),
                { id: r.id, private: r.private, visibility: r.visibility },
              ]),
          )
          if (JSON.stringify([...grants].sort()) !== JSON.stringify([...s.grants[ch]].sort()))
            s.version[ch] = random()
          s.grants[ch] = grants
        }
        s.csrf = random()
        return redirect('/?saved=1')
      }
      requireOk(path === '/' && method === 'GET', 404)
      const csrf = `<input type="hidden" name="csrf" value="${s.csrf}">`
      const repos = await enumerate(s)
      const names = {
        onepost: 'OnePost',
        archive: 'LifeFolio 私有档案',
        pages: 'LifeFolio 公开主页',
        imgbed: 'PicMoor',
      }
      const rows = repos
        .map(
          (r) =>
            `<article><b>${escape(r.full_name)}<br><small>${r.private ? '私有' : '公开'}</small></b>${channels
              .filter((ch) => eligible(ch, r))
              .map(
                (ch) =>
                  `<label><input type="checkbox" name="${ch}" value="${r.id}" ${s.grants[ch].get(r.full_name.toLowerCase())?.id === r.id ? 'checked' : ''}> ${names[ch]}</label>`,
              )
              .join('')}</article>`,
        )
        .join('')
      return html(`<form method="post" action="/logout">${csrf}<nav><b>已登录 @${escape(s.user.login)}</b><button class="secondary">退出全部应用</button></nav></form>
   <h1>选择仓库访问权限</h1><p>仅勾选应用需要读写的仓库。请使用独立仓库，尤其不要将私有档案授权给发布工具。修改权限后请重新连接对应应用。</p>
   <p><a target="_blank" rel="noopener noreferrer" href="https://github.com/apps/${slug}/installations/new">安装 GitHub App 或调整仓库 ↗</a>　<a href="/">刷新列表</a></p>
   <form method="post" action="/save">${csrf}${rows || '<p>暂未找到可用的个人仓库。请安装应用、选择仓库后刷新。</p>'}
   <footer>${rows ? '<button>保存授权</button>' : ''}${url.searchParams.has('saved') ? '已保存，请返回原来的应用标签页继续。' : ''}</footer></form>`)
    } catch (e) {
      const status = [400, 401, 403, 404, 413, 429, 502].includes(e.code) ? e.code : 502
      if (rpc) return send(status, '{}')
      if (status === 401) {
        sessions.delete(getCookie(req, 'suite'))
        res.setHeader('Set-Cookie', cookie('suite', '', 0))
      }
      html(
        '<h2>暂时无法继续</h2><p>请核对 GitHub App 配置、用户令牌有效期及当前登录状态。错误码 ' +
          status +
          '</p><a href="/">返回账号中心</a>',
        status,
      )
    }
  }
  return { handle, prune }
}
