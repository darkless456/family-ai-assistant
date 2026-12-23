const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Monorepo (pnpm): watch workspace packages outside the app root and
// resolve strict pnpm deps from the app and workspace node_modules.
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
// NOTE: do not disable hierarchical lookup under pnpm: Metro must walk
// up from a package's real location in the pnpm store to find its
// transitive deps (e.g. react-native -> invariant).

module.exports = config;
