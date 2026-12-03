// Metro also watches the web PMS's permission files, which the app imports as-is (@pms/*) so menu rules
// have one source, and the website's guest copy and display rules (@site/i18n, @site/utils) so the app reads
// exactly what the website says. Nothing else outside Mobile/ is bundled.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const pmsUtils = path.resolve(__dirname, '../Client/src/admin/utils');
const site = path.resolve(__dirname, '../Client/src');

config.watchFolders = [...(config.watchFolders || []), pmsUtils, path.join(site, 'i18n'), path.join(site, 'utils')];
config.resolver.extraNodeModules = { ...(config.resolver.extraNodeModules || {}), '@pms': pmsUtils, '@site': site };
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

module.exports = config;
