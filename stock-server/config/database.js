'use strict';

const fs = require('fs');
const path = require('path');

// 本地开发可从 stock-server/.env 读取连接串（.env 已被 .gitignore 忽略，不入库）
function loadLocalEnv() {
  if (process.env.STOCK_MONGO_URL) return;
  const envFile = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
  }
}

loadLocalEnv();

/**
 * 数据库连接配置
 * 通过 STOCK_MONGO_URL 指定 MongoDB 连接串，未设置时默认连接本机 stock 库。
 */
module.exports = {
  mongoose: {
    url: process.env.STOCK_MONGO_URL || 'mongodb://127.0.0.1:27017/stock',
    options: { useNewUrlParser: true, useUnifiedTopology: true },
  },
};
