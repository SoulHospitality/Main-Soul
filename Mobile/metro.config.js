// Metro also watches the web PMS's permission files, which the app imports as-is (@pms/*) so menu rules
// have one source. Nothing else outside Mobile/ is bundled.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const pmsUtils = path.resolve(__dirname, '../Client/src/admin/utils');

config.watchFolders = [...(config.watchFolders || []), pmsUtils];
config.resolver.extraNodeModules = { ...(config.resolver.extraNodeModules || {}), '@pms': pmsUtils };
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

module.exports = config;
