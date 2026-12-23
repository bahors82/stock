'use strict';

const { Controller } = require('egg');

class PrivilegesMenuController extends Controller {

  constructor(props) {
    super(props);
    this.service = this.ctx.service.operate.privilegesMenu;
  }

  async index() { this.ctx.body = await this.service.find(); }
  async create() { this.ctx.body = await this.service.create(this.ctx.request.body); }
  async update() { this.ctx.body = await this.service.update(this.ctx.params.id, this.ctx.request.body); }
  async drag() { this.ctx.body = await this.service.drag(this.ctx.request.body); }
  async destroy() { this.ctx.body = await this.service.destroy(this.ctx.params.id); }
}

module.exports = PrivilegesMenuController;
