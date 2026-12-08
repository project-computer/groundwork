import type { Env } from './env.ts'
import { json } from './http.ts'
import { withSecurityHeaders } from './security.ts'
import { handleSyncRequest } from './sync/routes.ts'

/**
 * The Worker's one request pipeline: the app's static shell (the ASSETS
 * binding, with the SPA fallback from wrangler.toml), the sync API, and a
 * health check. Every response leaves with the security headers.
 */
export const handleRequest = async (request: Request, env: Env): Promise<Response> => {
  const url = new URL(request.url)
  const response =
    url.pathname === '/health'
      ? json({ status: 'ok' })
      : url.pathname.startsWith('/v1/')
        ? await handleSyncRequest(request, env)
        : await env.ASSETS.fetch(request)
  return withSecurityHeaders(response)
}
