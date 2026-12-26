// workerd with real SQLite storage, outbound GitHub calls intercepted in Node.
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { fixture } from '../fixture.mjs'
export const sites = {
  auth: 'https://auth.example.workers.dev',
  life: 'https://life.pages.dev',
  post: 'https://post.pages.dev',
  images: 'https://images.pages.dev',
}
export async function simulated() {
  const f = await fixture()
  const dir = mkdtempSync(join(tmpdir(), 'suite-cf-'))
  const origin = sites.auth
  let mf
  const restart = async (secret = 'test-client-secret') => {
    await mf?.dispose()
    mf = new Miniflare(
      convertV4MiniflareOptions({
        cf: false,
        modules: true,
        scriptPath: fileURLToPath(new URL('./local/bundle/worker.js', import.meta.url)),
        compatibilityDate: '2025-12-01',
        compatibilityFlags: ['nodejs_compat', 'fetch_redirect_error'],
        bindings: {
          AUTH: origin,
          LIFE: sites.life,
          POST: sites.post,
          IMAGES: sites.images,
          CLIENT_ID: 'client',
          APP_SLUG: 'demo',
          GITHUB_SECRET: secret,
        },
        durableObjects: { SESSIONS: { className: 'SuiteSession', useSQLite: true } },
        resourcePersistencePath: dir,
        outboundService: async (req) => {
          const body = req.url.startsWith('https://github.com/')
            ? new URLSearchParams(await req.text())
            : undefined
          const res = await f.request(req.url, {
            method: req.method,
            body,
            redirect: 'error',
            headers: { Authorization: req.headers.get('authorization') },
          })
          return new Response(await res.text(), { status: res.status, headers: res.headers })
        },
      }),
    )
    await mf.ready
  }
  const close = async () => {
    f.close()
    await mf?.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
  try {
    await restart()
  } catch (e) {
    await close()
    throw e
  }
  const call = (path, opts = {}) => mf.dispatchFetch(origin + path, { redirect: 'manual', ...opts })
  const post = (path, body, cookie) =>
    call(path, {
      method: 'POST',
      body: new URLSearchParams(body).toString(),
      headers: { origin, cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    })
  const cookies = (r) => r.headers.getSetCookie().map((x) => x.split(';')[0])
  const session = async () => {
    const start = await post('/login', {}, '')
    assert.equal(start.status, 303, (await start.text()).slice(0, 400))
    const redirect = new URL(start.headers.get('location'))
    assert.equal(redirect.searchParams.get('redirect_uri'), origin + '/callback')
    f.setChallenge(redirect.searchParams.get('code_challenge'))
    const flow = cookies(start)
    assert.equal(flow.length, 2)
    const callback = '/callback?code=single-use&state=' + redirect.searchParams.get('state')
    const res = await call(callback, { headers: { cookie: flow.join('; ') } })
    assert.equal(res.status, 303)
    assert.equal((await call(callback, { headers: { cookie: flow.join('; ') } })).status, 403)
    return [
      flow.find((v) => v.startsWith('__Host-scope=')),
      cookies(res).find((v) => v.startsWith('__Host-suite=')),
    ].join('; ')
  }
  return { ...f, dir, call, session, post, origin, restart, close }
}
