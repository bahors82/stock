'use strict';

const { Controller } = require('egg');

class PrivilegesRoleController extends Controller {

  constructor(props) {
    super(props);
    this.service = this.ctx.service.operate.privilegesRole;
  }

  async index() { this.ctx.body = await this.service.find(); }
  async create() { this.ctx.body = await this.service.create(this.ctx.request.body); }
  async show() { this.ctx.body = await this.service.show(this.ctx.params.id); }
  async update() { this.ctx.body = await this.service.update(this.ctx.params.id, this.ctx.request.body); }
  async destroy() { this.ctx.body = await this.service.destroy(this.ctx.params.id); }
  async roles() { this.ctx.body = await this.service.find(); }
}

module.exports = PrivilegesRoleController;
