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
