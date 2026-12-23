'use strict';

const { Controller } = require('egg');

class AuthController extends Controller {

  // 刷新 token：用 refresh_token 换新的 token
  async refresh() {
    const { ctx } = this;
    const payload = ctx.state.user;
    if (!payload || payload.tokenType !== 'refresh_token') {
      ctx.body = { code: 2, msg: 'invalid_refresh_token' };
      return;
    }
    const { id, role, schema } = payload;
    if (!schema) {
      ctx.body = { code: 3, msg: 'invalid_schema' };
      return;
    }
    const Model = ctx.model[schema];
    if (!Model) {
      ctx.body = { code: 4, msg: 'invalid_user' };
      return;
    }
    const user = await Model.findOne({ _id: id }).select('username realname role group').lean();
    if (!user) {
      ctx.body = { code: 5, msg: 'invalid_user' };
      return;
    }
    delete payload.iat;
    delete payload.exp;
    delete payload.tokenType;
    const data = ctx.service.common.auth.getToken({ ...payload, role, schema });
    ctx.body = { code: 1, id, data };
  }
}

module.exports = AuthController;
