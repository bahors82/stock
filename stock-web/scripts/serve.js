'use strict';

/**
 * 前端启动包装器
 *
 * 背景：
 * - 老版本 Node（如 8.x）不接受 NODE_OPTIONS=--openssl-legacy-provider，
 *   在 npm script 里直接写这个参数会直接报 ELIFECYCLE / Exit status 9。
 * - 新版本 Node（17+）的 webpack 4 又需要这个参数，否则报 ERR_OSSL_EVP_UNSUPPORTED。
 *
 * 因此这里按当前 Node 能力动态决定：
 * - Node < 17：清空 NODE_OPTIONS，直接用 roadhog 启动（已验证可正常编译）。
 * - Node >= 17 且支持该参数：自动加 --openssl-legacy-provider。
 * - Node >= 17 但不支持：不加，避免启动即失败。
 */

var path = require('path');
var childProcess = require('child_process');

var root = path.resolve(__dirname, '..');
var roadhogBin = path.join(root, 'node_modules', 'roadhog', 'bin', 'roadhog.js');
var mode = process.argv[2] === 'build' ? 'build' : 'start';

function nodeMajor() {
  return parseInt(process.versions.node.split('.')[0], 10);
}

function supportsLegacyProvider() {
  if (nodeMajor() < 17) return false;
  try {
    var env = Object.assign({}, process.env);
    delete env.NODE_OPTIONS;
    var result = childProcess.spawnSync(
      process.execPath,
      ['--openssl-legacy-provider', '-e', 'process.exit(0)'],
      { env: env, stdio: 'ignore' }
    );
    return result.status === 0;
  } catch (e) {
    return false;
  }
}

var env = Object.assign({}, process.env);
// 清掉外部注入的 NODE_OPTIONS（可能含老 Node 不认识的 --require 路径）
delete env.NODE_OPTIONS;
env.NODE_ENV = mode === 'build' ? 'production' : 'development';

if (mode === 'start') {
  env.PORT = process.env.PORT || '3102';
}

if (supportsLegacyProvider()) {
  env.NODE_OPTIONS = '--openssl-legacy-provider';
}

var args = mode === 'build' ? [roadhogBin, 'build'] : [roadhogBin, 'server'];
var child = childProcess.spawn(process.execPath, args, {
  cwd: root,
  env: env,
  stdio: 'inherit',
});

child.on('error', function (err) {
  console.error('[stock-web] 启动失败:', err.message);
  process.exit(1);
});
child.on('exit', function (code, signal) {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code == null ? 1 : code);
  }
});
