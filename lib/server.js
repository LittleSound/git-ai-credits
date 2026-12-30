import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { lineRange } from './inspect.js'

/** The unguessable URL and loopback Host check confine reads to this browser session.
 * Never accept Git options, revisions, filesystem locations or raw commands from a client.
 * @param {import('./inspect.js').Inspector} repo @param {string} html
 */
export async function serve(repo, html) {
  const prefix = '/' + randomBytes(24).toString('hex') + '/'
  let host = ''
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    if (
      req.method !== 'GET' ||
      req.headers.host !== host ||
      !req.url?.startsWith(prefix) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    ) {
      res.writeHead(403).end()
      return
    }
    const url = new URL(req.url, 'http://' + host)
    if (url.pathname === prefix) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html)
      return
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const path = url.searchParams.get('path') ?? ''
    try {
      let data
      switch (url.pathname.slice(prefix.length)) {
        case 'file':
          data = await repo.file(path)
          break
        case 'history': {
          const { start, end } = lineRange(url.searchParams.get('lines') ?? '', Number.MAX_SAFE_INTEGER)
          data = await repo.history(path, start, end)
          break
        }
        case 'changes':
          data = await repo.changes(url.searchParams.get('hash') ?? '')
          break
        default:
          res.writeHead(404).end()
          return
      }
      res.end(JSON.stringify(data))
    } catch (error) {
      res
        .writeHead(400)
        .end(
          JSON.stringify({ error: error instanceof Error ? error.message : 'Unable to read history.' }),
        )
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not open the local inspector.')
  host = '127.0.0.1:' + address.port
  return { server, url: 'http://' + host + prefix }
}
