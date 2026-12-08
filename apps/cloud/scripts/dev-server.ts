/**
 * A local stand-in for `wrangler dev` with no dependency: the real Worker
 * handler over Node's SQLite as D1. Used by the clinic app's live sync test
 * (`make test-sync-e2e-worker`) and for manual sync development:
 *   SYNC_TOKEN=dev-token node scripts/dev-server.ts
 */
import { createServer, type IncomingMessage } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { handleRequest } from '../src/app.ts'
import type { Env } from '../src/env.ts'
import { createTestD1 } from '../test/d1.ts'

const port = Number(process.env.PORT ?? 8798)
const token = process.env.SYNC_TOKEN

const env: Env = {
  DB: createTestD1(new DatabaseSync(':memory:')),
  ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
  ...(token ? { SYNC_TOKEN: token } : {}),
}

const readBody = async (request: IncomingMessage): Promise<Uint8Array> => {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return new Uint8Array(Buffer.concat(chunks))
}

const server = createServer(async (request, response) => {
  const url = `http://${request.headers.host ?? `127.0.0.1:${port}`}${request.url ?? '/'}`
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) value.forEach((entry) => headers.append(name, entry))
    else if (value !== undefined) headers.set(name, value)
  }
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await readBody(request)
  const webRequest = new Request(url, {
    method: request.method,
    headers,
    ...(body?.byteLength ? { body: body as BodyInit } : {}),
  })
  const webResponse = await handleRequest(webRequest, env)
  if (webResponse.status >= 400) {
    console.warn(
      `${request.method} ${url} -> ${webResponse.status}`,
      await webResponse.clone().text(),
    )
  }
  response.statusCode = webResponse.status
  webResponse.headers.forEach((value, name) => response.setHeader(name, value))
  response.end(Buffer.from(await webResponse.arrayBuffer()))
})

server.listen(port, '127.0.0.1', () => {
  console.log(`vetcare-cloud dev server on http://127.0.0.1:${port}`)
})
