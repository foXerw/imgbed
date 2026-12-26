// Start with local prebuilt clients. All GitHub requests use a synthetic fixture.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path')
;(async () => {
  const { fixture } = await import('./fixture.mjs')
  const { prepare } = await import('./prepare.mjs')
  const output = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'suite-web-'))
  process.on('exit', () => fs.rmSync(output, { recursive: true, force: true }))
  prepare('suite.test', path.join(__dirname, 'clients'), output)
  const f = await fixture(),
    cookie = await f.session()
  // A real local TLS listener keeps browser redirects and Set-Cookie semantics intact.
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'suite-'))
  const key = path.join(tmp, 'key.pem'),
    cert = path.join(tmp, 'cert.pem')
  require('node:child_process').execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=auth.suite.test',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  )
  const https = require('node:https').createServer(
    { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
    (req, res) => {
      const app = req.headers.host.split('.')[0]
      if (app !== 'auth') {
        const route = new URL(req.url, 'https://suite.test').pathname
        const file = path.join(output, app, route === '/' ? 'index.html' : route)
        if (
          !['life', 'post', 'images'].includes(app) ||
          !fs.existsSync(file) ||
          !fs.statSync(file).isFile()
        ) {
          res.writeHead(404)
          return res.end()
        }
        res.setHeader(
          'content-type',
          {
            '.js': 'text/javascript',
            '.css': 'text/css',
            '.html': 'text/html; charset=utf-8',
            '.svg': 'image/svg+xml',
          }[path.extname(file)] || 'application/octet-stream',
        )
        return fs.createReadStream(file).pipe(res)
      }
      const upstream = require('node:http').request(
        f.base + req.url,
        { method: req.method, headers: req.headers },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers)
          reply.pipe(res)
        },
      )
      req.pipe(upstream)
    },
  )
  fs.rmSync(tmp, { recursive: true })
  https.listen(0, '127.0.0.1')
  await require('node:events').once(https, 'listening')
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM,
    args: [
      '--no-proxy-server',
      '--host-resolver-rules=MAP *.suite.test 127.0.0.1:' + https.address().port,
    ],
  })
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 840 },
  })
  const errors = []
  try {
    await context.addCookies([
      {
        name: '__Host-suite',
        value: cookie.split('=')[1],
        url: f.origin,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])
    await context.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        headers = await request.allHeaders()
      const app = url.hostname.split('.')[0]
      if (url.origin === f.origin) return route.continue()
      assert.ok(!headers.cookie && !headers.authorization)
      if (!['life', 'post', 'images'].includes(app) || url.hostname !== app + '.suite.test') {
        errors.push('unexpected network ' + url.origin)
        return route.abort()
      }
      return route.continue()
    })
    const open = async (name) => {
      const p = await context.newPage()
      p.setDefaultTimeout(6500)
      p.on('pageerror', (e) => errors.push(e.message))
      p.on('console', (m) => {
        if (m.type() === 'error' && !m.text().includes('Failed to load'))
          console.log(name, m.text().slice(0, 180))
      })
      await p.goto('https://' + name + '.suite.test/')
      return p
    }
    const auth = await open('auth')
    for (const [channel, id] of [
      ['archive', 1],
      ['imgbed', 2],
      ['onepost', 3],
      ['pages', 4],
    ])
      await auth.check('input[name=' + channel + '][value="' + id + '"]')
    await auth.click('button:text("保存授权")')
    await auth.waitForURL('**/?saved=1')
    if (process.env.SHOTS) await auth.screenshot({ path: path.join(process.env.SHOTS, 'auth.png') })
    const use = async (p) => {
      await p.click('button:text("使用此账号")')
      assert.match(await p.innerText('[data-suite]'), /@river/)
    }
    const post = await open('post')
    await post.click('#account')
    await use(post)
    await post.click('#authorize')
    await post.waitForSelector('#connection', { state: 'hidden' })
    await post.click('#account')
    assert.match(await post.innerText('#identity'), /@river/)
    console.log('PASS OnePost')
    const images = await open('images')
    await images.click('#connect')
    await use(images)
    assert.equal(await images.inputValue('input[name=repo]'), 'river/photos')
    await images.click('#modal .primary')
    await images.waitForSelector('#modal', { state: 'hidden' })
    assert.match(await images.innerText('#workspace'), /river\/photos/)
    console.log('PASS ImgBed')
    const life = await open('life')
    await life.click('.coralBtn')
    await life.click('#prefs')
    await life.click('#gitArea .primary')
    await use(life)
    const pass = 'offline-fixture-pass'
    await life.fill('[name=passphrase]', pass)
    await life.click('#modal [type=submit]')
    await life.fill('#confirmSync', pass)
    await life.click('#modal [type=submit]')
    await life.waitForFunction(() => !!ghSession && !ghRunning)
    assert.ok(
      f.events.some(([method, url]) => method === 'PUT' && url.endsWith('/lifefolio.v1.json')),
    )
    assert.equal(await life.evaluate(() => !!ghLink.box), false)
    console.log('PASS LifeFolio private archive')
    await life.evaluate(() => {
      openSurface('portfolio')
      pageSetup()
    })
    await use(life)
    await life.click('#modal [type=submit]')
    await life.waitForFunction(() => !pageBusy)
    assert.ok(f.events.some(([, url]) => url === '/repos/river/showcase/pages'))
    console.log('PASS LifeFolio Pages channel')
    assert.equal(f.exchanges(), 1)
    await auth.click('button:text("退出全部应用")')
    await auth.waitForURL('https://auth.suite.test/')
    assert.equal(
      (await context.cookies(f.origin)).some((c) => c.name === '__Host-suite'),
      false,
    )
    await images.click('#reload')
    await images.waitForFunction(() =>
      document.querySelector('#toast').textContent.includes('共享账号'),
    )
    for (const p of [life, post, images])
      assert.ok(
        !/ghu_fixture|test-client-secret|__Host-suite/.test(
          await p.evaluate(() => JSON.stringify(localStorage) + document.cookie),
        ),
      )
    assert.deepEqual(errors, [])
    console.log('PASS shared logout and credential isolation')
  } catch (e) {
    for (const p of context.pages())
      console.log(p.url(), (await p.innerText('body').catch(() => '')).slice(-240))
    console.log(errors)
    throw e
  } finally {
    await browser.close()
    https.close()
    f.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
