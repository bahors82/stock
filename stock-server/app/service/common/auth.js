'use strict';

const Service = require('egg').Service;

class AuthService extends Service {

  /**
   * 生成 access_token 与 refresh_token
   */
  getToken(payload) {
    const { secret, expiresIn, refreshExpireIn } = this.config.jwt;
    const token = this.app.jwt.sign(payload, secret, { expiresIn });
    const refresh_token = this.app.jwt.sign(
      { ...payload, tokenType: 'refresh_token' },
      secret,
      { expiresIn: refreshExpireIn },
    );
    return { token, refresh_token, expiresIn, refreshExpireIn };
  }
}

module.exports = AuthService;
