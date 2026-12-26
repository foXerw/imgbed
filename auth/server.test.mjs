import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { operation } from './server.mjs'
test('only intended GitHub operations and channels', () => {
  assert.equal(
    operation('onepost', 'POST', '/repos/me/blog/dispatches', { event_type: 'onepost-content-v1' }),
    'me/blog',
  )
  assert.equal(
    operation('imgbed', 'PATCH', '/repos/me/images/git/refs/heads/main', {
      force: false,
      sha: 'a'.repeat(40),
    }),
    'me/images',
  )
  assert.throws(() => operation('invalid', 'GET', '/user'))
  assert.equal(
    operation('archive', 'PUT', '/repos/A/vault/contents/lifefolio.v1.json', {}),
    'a/vault',
  )
  assert.equal(operation('pages', 'GET', '/repos/a/page/pages/builds/latest'), 'a/page')
  for (const [channel, method, path] of [
    ['archive', 'PUT', 'contents/index.html'],
    ['pages', 'POST', 'pages'],
    ['imgbed', 'DELETE', 'contents/a.jpg'],
    ['imgbed', 'POST', 'dispatches'],
    ['onepost', 'POST', 'dispatches'],
    ['imgbed', 'GET', 'actions/secrets'],
    ['onepost', 'PATCH', 'git/refs/heads/main'],
    ['onepost', 'GET', 'contents/../settings'],
  ])
    assert.throws(() => operation(channel, method, '/repos/a/site/' + path, { force: true }))
})
test('one exchange, scoped repository grants, CSRF, session isolation, revoked access and logout', async (t) => {
  const f = await fixture()
  t.after(f.close)
  const cookie = await f.session()
  const rpc = (channel, origin, path, version, auth = cookie) =>
    f.call(path ? '/api' : '/session', {
      method: 'POST',
      headers: {
        cookie: auth,
        Origin: 'https://' + origin + '.suite.test',
        'X-Suite-Channel': channel,
        'X-Suite-Session': version || '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path, method: 'GET' }),
    })
  assert.equal((await f.post('/save', { imgbed: 2 }, cookie)).status, 403)
  assert.equal((await f.post('/login', {}, cookie, 'https://evil.test')).status, 403)
  assert.deepEqual((await (await rpc('imgbed', 'images')).json()).repos, [])
  await f.grant(cookie)
  for (const [ch, site, repo] of [
    ['imgbed', 'images', 'photos'],
    ['onepost', 'post', 'journal'],
    ['archive', 'life', 'vault'],
    ['pages', 'life', 'showcase'],
  ]) {
    const session = await rpc(ch, site)
    assert.equal(
      session.headers.get('access-control-allow-origin'),
      'https://' + site + '.suite.test',
    )
    const info = await session.json()
    assert.deepEqual(info.repos, ['river/' + repo])
    assert.ok(!JSON.stringify(info).includes('ghu_'))
    assert.equal((await rpc(ch, site, '/repos/river/' + repo, info.version)).status, 200)
    assert.equal((await rpc(ch, site, '/repos/river/unknown', info.version)).status, 403)
    assert.equal((await rpc(ch, site, '/user', 'wrong-version')).status, 401)
  }
  assert.equal(f.exchanges(), 1)
  assert.equal((await rpc('onepost', 'images')).status, 403)
  assert.equal((await rpc('imgbed', 'untrusted')).status, 403)
  const old = (await (await rpc('imgbed', 'images')).json()).version
  f.repos[1].id = 100
  assert.equal((await rpc('imgbed', 'images', '/repos/river/photos', old)).status, 403)
  await f.grant(cookie, { onepost: 3 })
  assert.equal((await rpc('imgbed', 'images', '/user', old)).status, 401)
  const csrf = (await (await f.call('/', { headers: { cookie } })).text()).match(
    /name="csrf" value="([^"]+)"/,
  )[1]
  assert.equal((await f.post('/logout', { csrf }, cookie)).status, 303)
  assert.equal((await rpc('onepost', 'post')).status, 401)
  const newCookie = await f.session()
  f.expire()
  assert.equal((await rpc('onepost', 'post', null, '', newCookie)).status, 401)
})
