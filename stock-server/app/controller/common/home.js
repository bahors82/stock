'use strict';

const { Controller } = require('egg');

class HomeController extends Controller {
  async index() {
    this.ctx.body = {
      code: 1,
      msg: 'stock-server is running',
      appName: this.config.appName,
      db: this.config.mongoose.url.replace(/\/\/.*@/, '//***@'),
    };
  }
}

module.exports = HomeController;
