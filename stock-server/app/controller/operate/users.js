'use strict';

const { Controller } = require('egg');

class UsersController extends Controller {

  constructor(props) {
    super(props);
    this.service = this.ctx.service.operate.users;
  }

  async index() { this.ctx.body = await this.service.find(this.ctx.query); }
  async roles() { this.ctx.body = await this.service.roles(); }
  async create() { this.ctx.body = await this.service.create(this.ctx.request.body); }
  async update() { this.ctx.body = await this.service.update(this.ctx.params.id, this.ctx.request.body); }
  async destroy() { this.ctx.body = await this.service.destroy(this.ctx.params.id); }
  async info() { this.ctx.body = await this.service.info(); }
  async privileges() { this.ctx.body = await this.service.privileges(); }
  async login() { this.ctx.body = await this.service.login(this.ctx.request.body); }
  async logout() { this.ctx.body = await this.service.logout(); }
  async longToken() { this.ctx.body = await this.service.longToken(); }
  async password() { this.ctx.body = await this.service.password(this.ctx.request.body); }
  async captcha() { this.ctx.body = await this.service.captcha(this.ctx.query); }
  async admin() { this.ctx.body = await this.service.createAdmin(this.ctx.params.password); }
}

module.exports = UsersController;
