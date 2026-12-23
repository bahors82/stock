'use strict';

exports.mongoose = {
  enable: true,
  package: 'egg-mongoose',
};

exports.jwt = {
  enable: true,
  package: 'egg-jwt',
};

exports.cors = {
  enable: true,
  package: 'egg-cors',
};

// 生产运行不需要文件监听热重启；且本机某些目录 fs.watch 会卡住导致启动超时。
// 关闭内置 watcher 插件，避免 beforeStart 等待 watcher.ready() 永远不完成。
exports.watcher = {
  enable: false,
};
