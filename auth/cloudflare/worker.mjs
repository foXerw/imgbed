// One SQLite-backed Durable Object per browser. Only the account center uses cookies.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { handler } from '../core.mjs'

const keyPattern = /^[A-Za-z0-9_-]{43}$/
const scope = '__Host-scope'
const failed = (status) =>
  new Response('Request unavailable', { status, headers: { 'Cache-Control': 'no-store' } })
function settings(env) {
  const sites = { auth: env.AUTH, life: env.LIFE, post: env.POST, images: env.IMAGES }
  if (
    !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(sites.auth) ||
    ![sites.life, sites.post, sites.images].every((x) =>
      /^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(x),
    ) ||
    new Set(Object.values(sites)).size !== 4 ||
    !env.GITHUB_SECRET
  )
    throw Error('Check deployment settings')
  return sites
}
function route(request, sites) {
  const url = new URL(request.url)
  if (url.origin !== sites.auth) return null
  const rpc = ['/session', '/api'].includes(url.pathname)
  if (rpc) {
    if (![sites.life, sites.post, sites.images].includes(request.headers.get('Origin'))) return null
    const [part, version, ...extra] = (request.headers.get('X-Suite-Link') || '').split('.')
    return extra.length === 0 && keyPattern.test(part) && keyPattern.test(version) ? part : ''
  }
  const id = request.headers
    .get('Cookie')
    ?.split(/; */)
    .find((v) => v.startsWith(scope + '='))
    ?.slice(scope.length + 1)
  if (keyPattern.test(id)) return id
  return ''
}
async function respond(req, core) {
  const headers = new Headers()
  let status = 200,
    body
  const res = {
    setHeader(key, value) {
      headers.delete(key)
      for (const v of [].concat(value)) headers.append(key, v)
    },
    writeHead(code, values = {}) {
      status = code
      for (const [k, v] of Object.entries(values)) this.setHeader(k, v)
    },
    end(data) {
      body = data
    },
  }
  const url = new URL(req.url)
  const shim = {
    url: url.pathname + url.search,
    method: req.method,
    headers: Object.fromEntries(req.headers),
    async *[Symbol.asyncIterator]() {
      if (req.body) yield* req.body
    },
  }
  await core.handle(shim, res)
  return new Response(body ?? null, { status, headers })
}
function makeCore(env, sites, shard, state = {}) {
  return handler({
    domain: new URL(sites.auth).hostname,
    sites,
    shard,
    clientId: env.CLIENT_ID,
    slug: env.APP_SLUG,
    secret: env.GITHUB_SECRET,
    ...state,
  })
}
export default {
  async fetch(request, env) {
    try {
      const sites = settings(env)
      let shard = route(request, sites)
      if (shard === null) return failed(403)
      const path = new URL(request.url).pathname
      if (path === '/healthz' || request.method === 'OPTIONS') shard = ''
      if (
        path === '/login' &&
        request.method === 'POST' &&
        request.headers.get('Origin') === sites.auth
      )
        shard ||= randomBytes(32).toString('base64url')
      if (!shard) return respond(request, makeCore(env, sites, ''))
      const forwarded = new Request(request)
      forwarded.headers.set('X-Internal-Shard', shard)
      return await env.SESSIONS.get(env.SESSIONS.idFromName(shard)).fetch(forwarded)
    } catch {
      return failed(503)
    }
  },
}

// Bind ciphertext to the object and trusted deployment. Secret rotation ends old sessions.
function cipherKey(env, id) {
  return hkdfSync(
    'sha256',
    env.GITHUB_SECRET,
    id,
    JSON.stringify(['suite-1', settings(env), env.CLIENT_ID, env.APP_SLUG]),
    32,
  )
}
function seal(key, data) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(data))), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body])
}
function open(key, bytes) {
  const raw = Buffer.from(bytes)
  const cipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
  cipher.setAuthTag(raw.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString())
}
export class SuiteSession {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.key = cipherKey(env, ctx.id.toString())
    this.sessions = new Map()
    this.pending = new Map()
    ctx.blockConcurrencyWhile(async () => {
      const bytes = await ctx.storage.get('state')
      if (!bytes) return
      try {
        const state = open(this.key, bytes)
        for (const [k, v] of state.sessions) {
          v.grants = Object.fromEntries(
            Object.entries(v.grants).map(([name, entries]) => [name, new Map(entries)]),
          )
          this.sessions.set(k, v)
        }
        this.pending = new Map(state.pending)
      } catch {
        this.sessions.clear()
        await ctx.storage.deleteAll()
      }
    })
  }
  async persist() {
    const sessions = [...this.sessions].map(([k, v]) => [
      k,
      {
        ...v,
        active: 0,
        grants: Object.fromEntries(Object.entries(v.grants).map(([name, map]) => [name, [...map]])),
      },
    ])
    const pending = [...this.pending]
    const storage = this.ctx.storage
    if (!sessions.length && !pending.length) {
      await Promise.all([storage.delete('state'), storage.deleteAlarm()])
      return
    }
    const next = Math.min(...sessions.concat(pending).map(([, v]) => v.expires))
    await Promise.all([
      storage.put('state', seal(this.key, { sessions, pending })),
      storage.setAlarm(next),
    ])
  }
  async alarm() {
    for (const map of [this.pending, this.sessions])
      for (const [k, v] of map) if (v.expires <= Date.now()) map.delete(k)
    await this.persist()
  }
  async fetch(req) {
    const shard = req.headers.get('X-Internal-Shard')
    if (!keyPattern.test(shard)) return failed(403)
    const core = makeCore(this.env, settings(this.env), shard, {
      sessions: this.sessions,
      pending: this.pending,
    })
    const path = new URL(req.url).pathname
    const before = this.sessions.size + this.pending.size
    const result = await respond(req, core)
    if (
      before !== this.sessions.size + this.pending.size ||
      ['/login', '/callback', '/save', '/logout'].includes(path)
    )
      await this.persist()
    if (path === '/login' && result.status === 303)
      result.headers.append(
        'Set-Cookie',
        scope + '=' + shard + '; Path=/; Max-Age=30000; HttpOnly; Secure; SameSite=Lax',
      )
    if (path === '/logout' && result.status === 303)
      result.headers.append(
        'Set-Cookie',
        scope + '=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax',
      )
    return result
  }
}
