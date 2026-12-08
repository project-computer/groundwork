/**
 * The Worker's runtime types, written out because `apps/cloud` has no
 * dependency of its own: `apps/clinic` owns the repo's JS toolchain and this
 * app is deliberately Make-only (see AGENT.md). `wrangler types` can generate
 * the full file once the app is deployed; these are the members it uses.
 */

export interface D1Meta {
  changes?: number
  [key: string]: unknown
}

export interface D1Result<T = unknown> {
  results?: T[]
  success: boolean
  meta: D1Meta
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>
  exec(query: string): Promise<unknown>
}

/** The static-assets binding declared in wrangler.toml. */
export interface Fetcher {
  fetch(request: Request): Promise<Response>
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void
  passThroughOnException(): void
}

export interface Env {
  ASSETS: Fetcher
  DB: D1Database
  /** Shared administrator token (`wrangler secret put SYNC_TOKEN`). Unset
   * disables auth for local development only, exactly like the Rust server. */
  SYNC_TOKEN?: string
  APP_NAME?: string
}

export interface CloudHandler {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>
  scheduled?(controller: unknown, env: Env, ctx: ExecutionContext): Promise<void>
}
