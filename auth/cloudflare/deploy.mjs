// Run from npm scripts. Only local/wrangler.json is passed to the Worker CLI.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepare } from '../prepare.mjs'
import assert from 'node:assert/strict'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const publish = process.argv[2] === 'publish'
assert(publish || process.argv[2] === 'preview')
const config = 'local/config.json'
if (publish && !existsSync(config))
  throw Error('Create local/config.json from config.example.json first')
const { account, prefix, clientId, slug } = JSON.parse(
  readFileSync(existsSync(config) ? config : 'config.example.json'),
)
for (const label of [account, prefix, slug])
  assert(
    typeof label === 'string' && /^[a-z0-9][a-z0-9-]{0,49}[a-z0-9]$/.test(label),
    'Use lowercase DNS labels',
  )
assert(/^[A-Za-z0-9_-]+$/.test(clientId) && typeof clientId === 'string')
if (publish)
  assert(
    account !== 'example' && clientId !== 'Iv1Example' && prefix !== 'my-suite-demo',
    'Replace example configuration',
  )
mkdirSync('local', { recursive: true, mode: 0o700 })
const report = resolve('local/deploy.jsonl')
const run = (args, output = false) =>
  execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    encoding: 'utf8',
    stdio: output ? ['inherit', 'pipe', 'inherit'] : 'inherit',
    env: {
      ...process.env,
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_HIDE_BANNER: 'true',
      WRANGLER_OUTPUT_FILE_PATH: report,
      NO_COLOR: '1',
    },
  })
const reported = (kind) =>
  readFileSync(report, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .findLast((d) => d.type === kind)
const apps = ['life', 'post', 'images']
const name = prefix + '-auth'
const auth = 'https://' + name + '.' + account + '.workers.dev'
const sites = { auth }
const projects = Object.fromEntries(apps.map((app) => [app, prefix + '-' + app]))
if (!existsSync('../clients/life/index.html'))
  execFileSync('sh', ['../fetch.sh'], { stdio: 'inherit' })
if (publish) {
  const list = () => JSON.parse(run(['pages', 'project', 'list', '--json'], true))
  let records = list()
  for (const project of Object.values(projects)) {
    if (!records.some((r) => r['Project Name'] === project))
      run(['pages', 'project', 'create', project, '--production-branch', 'main', '--force'])
  }
  records = list()
  for (const app of apps) {
    const record = records.find((r) => r['Project Name'] === projects[app])
    assert(record && record['Git Provider'] === 'No', 'Choose dedicated Direct Upload projects')
    const actual = record['Project Domains']
      .split(/, */)
      .filter((x) => /^[a-z0-9-]+\.pages\.dev$/.test(x))
    assert.equal(actual.length, 1, 'Check Pages production domain for ' + projects[app])
    sites[app] = 'https://' + actual[0]
  }
} else for (const app of apps) sites[app] = 'https://' + projects[app] + '.pages.dev'
assert.equal(new Set(Object.values(sites)).size, 4)
const worker = {
  name,
  main: '../worker.mjs',
  workers_dev: true,
  preview_urls: false,
  compatibility_date: '2025-12-01',
  compatibility_flags: ['nodejs_compat', 'fetch_redirect_error'],
  vars: {
    AUTH: auth,
    LIFE: sites.life,
    POST: sites.post,
    IMAGES: sites.images,
    CLIENT_ID: clientId,
    APP_SLUG: slug,
  },
  durable_objects: { bindings: [{ name: 'SESSIONS', class_name: 'SuiteSession' }] },
  migrations: [{ tag: 'v1', new_sqlite_classes: ['SuiteSession'] }],
  observability: { enabled: false },
}
const file = 'local/wrangler.json'
writeFileSync(file, JSON.stringify(worker, null, 2))
prepare(new URL(auth).hostname, '../clients', 'local/web', sites)
run(['deploy', '--config', file, '--dry-run', '--outdir', resolve('local/bundle')])
console.table(sites)
console.log('Callback URL: ' + auth + '/callback')
if (publish) {
  writeFileSync(report, '')
  run(['deploy', '--config', file])
  const deployment = reported('deploy')
  assert(
    deployment?.worker_name === name && deployment.targets?.includes(auth),
    'Check the workers.dev suffix in local/config.json. Pages upload stopped.',
  )
  for (const app of apps) {
    run([
      'pages',
      'deploy',
      'local/web/' + app,
      '--project-name',
      projects[app],
      '--branch',
      'main',
      '--commit-dirty=true',
    ])
    const result = reported('pages-deploy-detailed')
    assert(
      result?.pages_project === projects[app] && result.environment === 'production',
      'Check production branch (main) and Pages deployment status',
    )
  }
  console.table(sites)
  console.log('First deployment or rotation: npm run secret')
}
