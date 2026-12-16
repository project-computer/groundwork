// Expo dynamic config (ADR-0046): static fields live in app.json; the
// release `version` is sourced from the workspace release version
// (root Cargo.toml `[workspace.package] version`, the same value the
// Tauri desktop and frozen Android app ship) instead of a hand-edited
// copy in app.json. app.json's 0.0.0 is only the fallback.
const fs = require('node:fs')
const path = require('node:path')

const appJson = require('./app.json')

const workspaceVersion = () => {
  try {
    const cargoToml = fs.readFileSync(path.join(__dirname, '../../Cargo.toml'), 'utf8')
    const match = cargoToml.match(/\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"/m)
    return match?.[1] ?? appJson.expo.version
  } catch {
    return appJson.expo.version
  }
}

module.exports = () => ({
  expo: {
    ...appJson.expo,
    version: workspaceVersion(),
  },
})
