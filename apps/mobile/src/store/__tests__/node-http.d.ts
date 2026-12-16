declare module 'node:http' {
  interface NodeResponseLike {
    statusCode?: number
    on: (event: 'data' | 'end', listener: (chunk?: Uint8Array) => void) => void
  }
  interface NodeRequestLike {
    on: (event: 'error', listener: (error: unknown) => void) => void
    write: (data: string) => void
    end: () => void
  }
  interface NodeHttpLike {
    request: (
      url: URL,
      options: { method: string; headers?: Record<string, string> },
      callback: (response: NodeResponseLike) => void,
    ) => NodeRequestLike
  }
  const http: NodeHttpLike
  export default http
}

declare module 'node:https' {
  interface NodeHttpsLike {
    request: (
      url: URL,
      options: { method: string; headers?: Record<string, string> },
      callback: (response: { statusCode?: number; on: (event: 'data' | 'end', listener: (chunk?: Uint8Array) => void) => void }) => void,
    ) => { on: (event: 'error', listener: (error: unknown) => void) => void; write: (data: string) => void; end: () => void }
  }
  const https: NodeHttpsLike
  export default https
}
