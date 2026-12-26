// Run against the public local demo or a static server. All GitHub writes are mocked.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const path = require('node:path')
const sample = path.resolve(__dirname, '../server/internal/api/web/admin/samples/arch.jpg')
const url = process.env.DEMO_URL || 'http://127.0.0.1:18561/'
const open = async (browser, width) => {
  const p = await browser.newPage({ viewport: { width, height: 940 } })
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto(url)
  await p.waitForSelector('.card')
  assert.equal(await p.title(), 'PicMoor · 图床管理')
  assert.equal(await p.locator('a[href="https://github.com/foXerw/picmoor"]').count(), 1)
  assert.ok(await p.locator('.brand img').last().evaluate((img) => img.naturalWidth > 0))
  return p
}
async function demo(browser) {
  for (const width of [1440, 390, 320]) {
    const p = await open(browser, width)
    const fits = async () =>
      assert.ok(
        await p.evaluate(() => document.body.scrollWidth <= innerWidth),
        'overflow at ' + width,
      )
    const nav = async (name) => {
      if (width < 900) await p.click('#menu')
      await p.locator('#nav button').filter({ hasText: name }).click()
    }
    await fits()
    await p.locator('.open-image').first().click()
    await p.getByText('移入回收站', { exact: true }).click()
    assert.match(await p.innerText('#dialogTitle'), /正在被引用/)
    await p.click('#close')
    await p.click('#list')
    await p.fill('#search', '春日')
    assert.equal(await p.locator('.file-row').count(), 1)
    await fits()
    await p.click('#grid')
    await nav('工作台')
    assert.equal(await p.locator('.metric').count(), 4)
    await fits()
    await nav('OnePost')
    assert.equal(await p.locator('.ref-item').count(), 4)
    await fits()
    await nav('全部图片')
    await p.click('#upload')
    await p.setInputFiles('#modal input[type=file]', sample)
    await p.click('#modal .primary')
    await p.waitForSelector('#modal', { state: 'hidden' })
    assert.equal(await p.locator('.card').count(), 16)
    await p.locator('.card').first().hover()
    await p.locator('.pick').first().click()
    await p.locator('.card').nth(1).locator('.open-image').click()
    await p.getByText('整理', { exact: true }).click()
    await p.fill('input[name=album]', '新建分组')
    await p.fill('input[name=tags]', '摄影,城市')
    await p.click('#modal .primary')
    await nav('新建分组')
    assert.equal(await p.locator('.card').count(), 2)
    await p.close()
  }
  console.log(
    'PASS desktop and mobile gallery, navigation, references, upload, bulk albums and tags',
  )
}
async function lightweight(browser) {
  const p = await open(browser, 1440)
  const fixture = 'github_pat_' + 't'.repeat(30)
  let head = 'a'.repeat(40),
    sequence = 0,
    tree = 'b'.repeat(40),
    changes,
    patches = 0
  const ref = 'f'.repeat(64),
    refIndex = {
      version: 1,
      sources: {
        [ref]: {
          key: ref,
          images: ['images/cover.jpg'],
          title: '公开文章',
          link: '',
          updatedAt: '2025-01-02',
        },
      },
    }
  let files = new Map([
    ['images/cover.jpg', 'sample'],
    ['.imgbed/references.v1.json', JSON.stringify(refIndex)],
  ])
  const blobs = new Map()
  const sha = () => String(++sequence).padStart(40, '0')
  const headers = { 'access-control-allow-origin': '*' }
  await p.route('https://raw.githubusercontent.com/**', (route) => {
    assert.ok(!route.request().headers().authorization)
    return route.fulfill({ path: sample, contentType: 'image/jpeg' })
  })
  await p.route('https://api.github.com/**', (route) => {
    const req = route.request(),
      endpoint = new URL(req.url()).pathname
    assert.equal(req.headers().authorization, 'Bearer ' + fixture)
    const json = (json) => route.fulfill({ json, headers })
    const owner = { type: 'User', id: 13 }
    if (endpoint === '/user') return json(owner)
    if (endpoint === '/repos/river/photos')
      return json({
        owner,
        id: 55,
        full_name: 'river/photos',
        private: false,
        fork: false,
        visibility: 'public',
        permissions: { push: true },
        default_branch: 'main',
      })
    if (endpoint.endsWith('/branches/main'))
      return json({ name: 'main', commit: { sha: head, commit: { tree: { sha: tree } } } })
    if (endpoint.endsWith('/git/trees/' + tree))
      return json({
        truncated: false,
        tree: Array.from(files, ([path, data]) => {
          const id = sha()
          blobs.set(id, Buffer.from(data).toString('base64'))
          return { path, size: Buffer.byteLength(data), sha: id, mode: '100644' }
        }),
      })
    if (endpoint.includes('/git/blobs/')) {
      const id = endpoint.split('/').pop()
      return json({ sha: id, encoding: 'base64', content: blobs.get(id) })
    }
    const body = req.postDataJSON()
    if (endpoint.endsWith('/git/blobs')) {
      const id = sha()
      blobs.set(id, body.content)
      return json({ sha: id })
    }
    if (endpoint.endsWith('/git/trees')) {
      assert.equal(body.base_tree, tree)
      changes = body.tree
      return json({ sha: sha() })
    }
    if (endpoint.endsWith('/git/commits')) {
      assert.deepEqual(body.parents, [head])
      return json({ sha: sha() })
    }
    if (endpoint.endsWith('/git/refs/heads/main')) {
      assert.equal(req.method(), 'PATCH')
      assert.equal(body.force, false)
      head = body.sha
      tree = sha()
      patches++
      for (const change of changes) {
        if (change.sha === null) files.delete(change.path)
        else files.set(change.path, change.content || Buffer.from(blobs.get(change.sha), 'base64'))
      }
      return json({ object: { sha: head } })
    }
    throw Error(endpoint)
  })
  await p.click('#connect')
  await p.fill('input[name=repo]', 'river/photos')
  await p.fill('input[name=token]', fixture)
  await p.click('#modal .primary')
  await p.waitForSelector('[data-id="images/cover.jpg"]')
  assert.equal(await p.innerText('.usage'), '1 引用')
  await p.locator('.open-image').first().click()
  await p.getByText('移入回收站', { exact: true }).click()
  assert.match(await p.innerText('#dialogTitle'), /正在被引用/)
  await p.click('#close')
  await p.click('#upload')
  await p.setInputFiles('#modal input[type=file]', sample)
  await p.click('#modal .primary')
  await p.waitForSelector('#modal', { state: 'hidden' })
  assert.equal(patches, 1)
  assert.equal(await p.locator('.card').count(), 2)
  const photo = Array.from(files.keys()).find((x) => /^images\/[0-9a-f]{64}\.jpg$/.test(x))
  assert.ok(photo)
  const f = p.locator('[data-id="' + photo + '"]')
  await f.hover()
  await f.locator('.fav').click()
  await f.locator('.fav.on').waitFor()
  assert.equal(JSON.parse(files.get('.imgbed/media.v1.json')).images[photo].favorite, true)
  head = sha()
  await f.locator('.fav').click()
  await p.waitForFunction(() => document.querySelector('#toast').textContent.includes('刷新'))
  assert.equal(patches, 2)
  await p.click('#reload')
  await f.locator('.open-image').click()
  await p.locator('#modal .warn').click()
  await p.locator('#modal .danger').click()
  await p.waitForSelector('#modal', { state: 'hidden' })
  await p.locator('#nav button').filter({ hasText: '回收站' }).click()
  await f.locator('.open-image').click()
  await p.locator('#modal .warn').click()
  await p.locator('#modal .danger').click()
  await p.waitForSelector('#modal', { state: 'hidden' })
  assert.equal(files.has(photo), false)
  assert.deepEqual(JSON.parse(files.get('.imgbed/references.v1.json')), refIndex)
  await p.locator('#nav button').filter({ hasText: 'OnePost' }).click()
  await p.locator('button[title^="解除引用"]').click()
  await p.fill('input[name=confirmation]', '确认解除')
  await p.click('#modal .danger')
  await p.waitForSelector('#modal', { state: 'hidden' })
  assert.deepEqual(JSON.parse(files.get('.imgbed/references.v1.json')).sources, {})
  assert.ok(files.has('images/cover.jpg'))
  assert.ok(!(await p.evaluate((key) => JSON.stringify(localStorage).includes(key), fixture)))
  await p.close()
  console.log(
    'PASS GitHub adapter, scoped credentials, guards, content-addressed upload, favorite, conflict, trash and purge',
  )
}
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    args: ['--no-sandbox'],
  })
  try {
    await demo(browser)
    await lightweight(browser)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
