// A confidential GitHub App client. The browser never receives GitHub credentials.
import { createServer } from 'node:http'
import { handler } from './core.mjs'
export { operation } from './core.mjs'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function broker(options) {
  const { handle, prune } = handler(options)
  const server = createServer(handle)
  const timer = setInterval(prune, 60000)
  timer.unref()
  server.on('close', () => clearInterval(timer))
  return server
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { DOMAIN: domain, CLIENT_ID: clientId, APP_SLUG: slug } = process.env
  broker({
    domain,
    clientId,
    slug,
    secret: readFileSync('/run/secrets/github_secret', 'utf8').trim(),
  }).listen(8080)
}
