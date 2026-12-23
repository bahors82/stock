'use strict';

const { mongoose } = require('./database');

module.exports = appInfo => {
  const config = {};

  config.appName = '简易框架';

  config.keys = appInfo.name + '_stock_2026';

  config.middleware = [ 'errorHandler' ];
  config.errorHandler = { match: '/' };

  // MongoDB
  config.mongoose = mongoose;

  // JWT：密钥正式环境请通过环境变量覆盖（STOCK_JWT_SECRET）
  config.jwt = {
    secret: process.env.STOCK_JWT_SECRET || 'stock-server-jwt-secret-2026',
    enable: true,
    expiresIn: 93600,
    refreshExpireIn: 604800,
    match: ctx => {
      if (/^\/operate\//.test(ctx.url) && ctx.url !== '/operate/login') return true;
      if (/^\/auth\//.test(ctx.url)) return true;
      return false;
    },
  };

  config.cors = {
    origin: '*',
    allowMethods: 'GET,HEAD,PUT,POST,DELETE,PATCH',
  };

  config.security = { csrf: { enable: false } };

  config.bodyParser = {
    jsonLimit: '10mb',
    formLimit: '10mb',
    enableTypes: [ 'json', 'form' ],
  };

  config.logger = {
    dir: 'logs/stock-server',
    consoleLevel: 'INFO',
    level: 'INFO',
  };

  // 定时任务示例的开关（空操作任务默认开启，可在 config.local.js 覆盖）
  config.enableExampleSchedule = true;

  return config;
};
