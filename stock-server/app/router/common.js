'use strict';

module.exports = app => {
  const { router, controller } = app;

  router.get('/', controller.common.home.index);
  // 验证码接口（示例：保留验证码机制，登录默认不强制校验）
  router.get('/users/operate/captcha', controller.operate.users.captcha);
  // 刷新 token
  router.get('/auth/refresh', controller.common.auth.refresh);
};
