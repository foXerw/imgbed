// Offline fixtures. No real authorization codes, tokens or repositories.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { broker } from './server.mjs'

export async function fixture() {
  const owner = { id: 9, login: 'river', type: 'User' }
  const repos = ['vault', 'photos', 'journal', 'showcase'].map((name, i) => ({
    id: i + 1,
    full_name: 'river/' + name,
    owner,
    default_branch: 'main',
    permissions: { push: true },
    private: i === 0,
    visibility: i === 0 ? 'private' : 'public',
    fork: false,
    archived: false,
    disabled: false,
  }))
  let challenge,
    exchanges = 0,
    time = Date.now()
  const sha = 'a'.repeat(40),
    secret = 'test-client-secret',
    token = 'ghu_fixture_only'
  const events = []
  const request = async (url, opt) => {
    const u = new URL(url)
    if (url === 'https://github.com/login/oauth/access_token') {
      assert.equal(opt.body.get('client_secret'), secret)
      assert.equal(opt.body.get('code'), 'single-use')
      assert.equal(
        createHash('sha256').update(opt.body.get('code_verifier')).digest('base64url'),
        challenge,
      )
      exchanges++
      return Response.json({ access_token: token, expires_in: 28800 })
    }
    assert.equal(u.origin, 'https://api.github.com')
    assert.equal(opt.headers.Authorization, 'Bearer ' + token)
    assert.equal(opt.redirect, 'error')
    const p = u.pathname
    events.push([opt.method, p])
    if (p === '/user') return Response.json(owner)
    if (p === '/user/installations')
      return Response.json({ installations: [{ account: owner, id: 101, app_slug: 'demo' }] })
    if (p === '/user/installations/101/repositories') return Response.json({ repositories: repos })
    const repo = repos.find((r) => p === '/repos/' + r.full_name)
    if (repo) return Response.json(repo)
    if (p.endsWith('/branches/main'))
      return Response.json({ name: 'main', commit: { sha, commit: { tree: { sha } } } })
    if (p.includes('/git/trees/')) return Response.json({ tree: [], truncated: false })
    if (opt.method === 'PUT' && p.includes('/contents/'))
      return Response.json({ content: { path: p.split('/contents/')[1], sha }, commit: { sha } })
    if (p.endsWith('/contents')) return Response.json([])
    if (p.endsWith('/pages'))
      return Response.json({
        build_type: 'legacy',
        source: { branch: 'main', path: '/' },
        html_url: 'https://river.github.io/showcase/',
      })
    return new Response('{}', { status: 404 })
  }
  const server = broker({
    domain: 'suite.test',
    clientId: 'client',
    slug: 'demo',
    secret,
    request,
    now: () => time,
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'https://auth.suite.test',
    base = 'http://127.0.0.1:' + server.address().port
  const call = async (path, opts = {}) => fetch(base + path, { redirect: 'manual', ...opts })
  const post = (path, body, cookie, source = origin) =>
    call(path, {
      method: 'POST',
      headers: { cookie, origin: source },
      body: new URLSearchParams(body),
    })
  const session = async () => {
    const start = await post('/login', {}, '')
    assert.equal(start.status, 303)
    const redirect = new URL(start.headers.get('location'))
    assert.equal(redirect.origin, 'https://github.com')
    assert.equal(redirect.searchParams.get('redirect_uri'), origin + '/callback')
    challenge = redirect.searchParams.get('code_challenge')
    const cookie = start.headers.get('set-cookie').split(';')[0]
    const callback = '/callback?code=single-use&state=' + redirect.searchParams.get('state')
    assert.equal((await call(callback)).status, 403)
    const r = await call(callback, { headers: { cookie } })
    assert.equal(r.status, 303)
    assert.equal((await call(callback, { headers: { cookie } })).status, 403)
    const set = r.headers.getSetCookie()[0]
    assert.match(set, /HttpOnly; Secure; SameSite=Lax/)
    return set.split(';')[0]
  }
  const grant = async (cookie, grants = { archive: 1, imgbed: 2, onepost: 3, pages: 4 }) => {
    const dashboard = await (await call('/', { headers: { cookie } })).text()
    assert.ok(!dashboard.includes(token) && !dashboard.includes(secret))
    const csrf = dashboard.match(/name="csrf" value="([^"]+)"/)[1]
    assert.equal((await post('/save', { ...grants, csrf }, cookie)).status, 303)
  }
  return {
    base,
    origin,
    call,
    post,
    session,
    grant,
    events,
    request,
    setChallenge: (value) => {
      challenge = value
    },
    repos,
    expire: () => (time += 28800001),
    exchanges: () => exchanges,
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}
