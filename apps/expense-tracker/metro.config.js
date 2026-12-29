const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.resolver = {
  ...config.resolver,
  extraNodeModules: {
    ...(config.resolver?.extraNodeModules ?? {}),
    buffer: path.resolve(__dirname, 'src/ai/bufferShim.js'),
  },
};

module.exports = config;
