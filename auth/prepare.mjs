import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
export function prepare(domain, source, out, sites) {
  if (!/^(?:[a-z0-9-]+\.)+[a-z]+$/.test(domain))
    throw Error('Provide a DNS suffix without scheme or path')
  const base = fileURLToPath(new URL('.', import.meta.url))
  const read = (path) => readFileSync(path, 'utf8')
  const origin = sites?.auth || 'https://auth.' + domain
  const sdk = read(base + 'client.js')
    .replace('__ORIGIN__', origin)
    .replace("'__SITES__'", JSON.stringify(sites || null))
  const css = read(base + 'client.css')
  const hash = 'sha256-' + createHash('sha256').update(sdk).digest('base64')
  const inject =
    '<link rel="stylesheet" href="/suite.css"><script src="/suite.js" integrity="' +
    hash +
    '"></script>'
  for (const app of ['life', 'post', 'images']) {
    const dir = resolve(out, app)
    mkdirSync(dir, { recursive: true })
    for (const filename of app === 'post' ? ['LICENSE', 'NOTICES.txt'] : ['LICENSE'])
      cpSync(resolve(source, app, filename), resolve(dir, filename))
    if (app === 'images') {
      const root = resolve(source, 'images')
      for (const f of [
        'providers.js',
        'app.js',
        'style.css',
        'icons.js',
        'CREDITS.txt',
        'logo.svg',
        'samples',
      ])
        cpSync(resolve(root, f), resolve(dir, f), { recursive: true })
    }
    let html = read(resolve(source, app, 'index.html'))
    if (app === 'images') {
      if (!read(dir + '/app.js').includes('SuiteAuth')) throw Error('Upgrade PicMoor')
      html = html.replace('https://api.github.com;', 'https://api.github.com ' + origin + ';')
    } else if (!html.includes('SuiteAuth')) throw Error('Upgrade ' + app)
    if (app === 'post')
      html = html
        .replace("style-src 'unsafe-inline'", "style-src 'self' 'unsafe-inline'")
        .replace("script-src 'sha256-", "script-src '" + hash + "' 'sha256-")
    if (sites)
      writeFileSync(
        dir + '/_headers',
        '/*\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n  Cache-Control: no-store\n',
      )
    if (!html.includes('</head>')) throw Error('Missing head')
    writeFileSync(dir + '/index.html', html.replace('</head>', inject + '</head>'))
    writeFileSync(dir + '/suite.js', sdk)
    writeFileSync(dir + '/suite.css', css)
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  prepare(process.argv[2], './clients', './public')
