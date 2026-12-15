const { getDefaultConfig } = require('expo/metro-config')
const path = require('node:path')

// Monorepo (pnpm workspace): watch the repository root so Metro resolves
// packages/* and contracts/* sources, with node_modules lookup at both the
// package and the workspace root (Expo monorepo pattern).
const projectRoot = __dirname
const workspaceRoot = path.resolve(projectRoot, '../..')

const config = getDefaultConfig(projectRoot)
config.watchFolders = [workspaceRoot]
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
]
// Hierarchical lookup stays ON: pnpm's isolated store resolves transitive
// deps from sibling .pnpm node_modules (e.g. whatwg-fetch via
// @expo/metro-runtime), which a flattened lookup cannot see.

module.exports = config
