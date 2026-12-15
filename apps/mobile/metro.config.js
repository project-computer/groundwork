const { getDefaultConfig } = require('expo/metro-config')
const path = require('node:path')

const config = getDefaultConfig(__dirname)
// Monorepo: watch the shared sources (apps/shared) outside this app root so
// Metro can bundle @clinic-core/* and the shared compiled locale catalogs.
config.watchFolders = [path.resolve(__dirname, '../shared')]
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]

module.exports = config
