'use strict';

const { Controller } = require('egg');

class PrivilegesController extends Controller {

  constructor(props) {
    super(props);
    this.service = this.ctx.service.operate.privileges;
  }

  async index() { this.ctx.body = await this.service.find(this.ctx.query); }
  async create() { this.ctx.body = await this.service.create(this.ctx.request.body); }
  async show() { this.ctx.body = { code: 1, data: await this.service.find({ menu: this.ctx.params.id }) }; }
  async update() { this.ctx.body = await this.service.update(this.ctx.params.id, this.ctx.request.body); }
  async destroy() { this.ctx.body = await this.service.destroy(this.ctx.params.id); }
  async table() { this.ctx.body = await this.service.table(); }
  async roles() { this.ctx.body = await this.service.roles(); }
}

module.exports = PrivilegesController;
