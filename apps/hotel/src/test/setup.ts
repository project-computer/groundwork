// React 19 requires this flag for act() outside a testing renderer.
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
