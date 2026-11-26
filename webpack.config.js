/* eslint-disable @typescript-eslint/no-var-requires */
const CopyWebpackPlugin = require('copy-webpack-plugin');
const path = require('path');
const webpack = require('webpack');

// Fallback plan endpoint, used only when the join did not carry one
// (Corpitall normally sends it with the moderator join as userdata-breakout_plan_url).
const DEFAULT_PLAN_URL = process.env.BREAKOUT_PLAN_URL || 'https://api.corpitall.com/bbb-plugin/breakout-plan';

module.exports = {
  entry: './src/index.tsx',
  output: {
    filename: 'BbbBreakoutPlugin.js',
    library: 'BbbBreakoutPlugin',
    libraryTarget: 'umd',
    publicPath: '/',
    globalObject: 'this',
    path: path.resolve(__dirname, 'dist'),
    clean: true,
  },
  devServer: {
    allowedHosts: 'all',
    port: 4701,
    host: '0.0.0.0',
    hot: false,
    liveReload: false,
    client: { overlay: false },
    onBeforeSetupMiddleware: (devServer) => {
      if (!devServer) throw new Error('webpack-dev-server is not defined');
      devServer.app.get('/manifest.json', (req, res) => {
        res.sendFile(path.resolve(__dirname, 'manifest.json'));
      });
    },
  },
  module: {
    rules: [
      { test: /\.tsx?$/, use: 'ts-loader', exclude: /node_modules/ },
    ],
  },
  resolve: { extensions: ['.js', '.jsx', '.tsx', '.ts'] },
  plugins: [
    new webpack.DefinePlugin({
      __DEFAULT_PLAN_URL__: JSON.stringify(DEFAULT_PLAN_URL),
    }),
    new CopyWebpackPlugin({ patterns: [{ from: 'manifest.json', to: './' }] }),
  ],
};
