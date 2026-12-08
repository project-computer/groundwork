import type { Env, ExecutionContext } from './env.ts'
import { handleRequest } from './app.ts'
import { trimRevisions } from './sync/store.ts'

// The Workers runtime requires a default export with a fetch handler (the
// documented exception to the repo's no-default-export rule).
export default {
  fetch: (request: Request, env: Env) => handleRequest(request, env),

  // Daily maintenance: keep the revision history bounded.
  scheduled: async (_controller: unknown, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(trimRevisions(env.DB))
  },
}
