'use strict';

const { Controller } = require('egg');

class MenuController extends Controller {
  async index() { this.ctx.body = await this.ctx.service.operate.menu.find(); }
}

module.exports = MenuController;
