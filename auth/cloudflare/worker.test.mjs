import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { simulated, sites } from './simulator.mjs'
test('Workers, three separate Pages sites, persistence, grant rotation and logout', async (t) => {
  const f = await simulated()
  t.after(f.close)
  assert.equal((await f.call('/healthz')).status, 200)
  const cookie = await f.session()
  const get = (path) => f.call(path, { headers: { cookie } })
  const csrf = async () => (await (await get('/')).text()).match(/name="csrf" value="([^"]+)"/)[1]
  const save = async (grants) =>
    assert.equal((await f.post('/save', { ...grants, csrf: await csrf() }, cookie)).status, 303)
  await save({ archive: 1, onepost: 3, imgbed: 2, pages: 4 })
  await f.restart()
  const db = readdirSync(f.dir, { recursive: true })
    .map((file) => join(f.dir, file))
    .filter((path) => statSync(path).isFile())
  assert.ok(db.length)
  for (const file of db) assert.ok(!readFileSync(file).includes('ghu_fixture_only'))
  const linkFor = async (channel) => {
    const page = await (await get('/connect?channel=' + channel)).text()
    assert.doesNotMatch(page, /ghu_fixture|test-client-secret/)
    return page.match(/link:"([\w.-]+)"/)?.[1]
  }
  const link = await linkFor('imgbed')
  assert.match(link, /^[\w-]{43}\.[\w-]{43}$/)
  const check = (l = link, channel = 'imgbed', origin = sites.images, extra = {}) =>
    f.call('/session', {
      method: 'POST',
      headers: {
        origin,
        'Content-Type': 'application/json',
        'X-Suite-Channel': channel,
        'X-Suite-Link': l,
        ...extra,
      },
      body: '{}',
    })
  assert.deepEqual((await (await check()).json()).repos, ['river/photos'])
  assert.equal((await check('', 'imgbed', sites.images, { cookie })).status, 401)
  assert.equal((await check(link, 'imgbed', sites.post)).status, 403)
  assert.equal((await check(link, 'onepost', sites.post)).status, 401)
  assert.equal((await check(link, 'imgbed', 'https://preview.images.pages.dev')).status, 403)
  assert.equal((await check(await linkFor('archive'), 'pages', sites.life)).status, 401)
  const post = await linkFor('onepost')
  await save({ onepost: 3 })
  assert.equal((await check()).status, 401)
  assert.equal((await check(post, 'onepost', sites.post)).status, 200)
  assert.equal((await f.post('/logout', { csrf: await csrf() }, cookie)).status, 303)
  await f.restart()
  assert.equal((await check(post, 'onepost', sites.post)).status, 401)
  assert.equal(f.exchanges(), 1)
  const next = await f.session()
  await f.restart('rotated-secret')
  const dashboard = await (await f.call('/', { headers: { cookie: next } })).text()
  assert.ok(!dashboard.includes('@river') && dashboard.includes('使用 GitHub 登录'))
})
