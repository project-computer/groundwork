// Platform-agnostic timer globals: both browsers and React Native return a
// numeric handle. Declared locally so the package needs no DOM/Node lib.
declare const setInterval: (handler: () => void, timeout?: number) => number
declare const clearInterval: (handle: number) => void
