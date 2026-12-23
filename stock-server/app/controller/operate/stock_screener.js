'use strict';

const { Controller } = require('egg');

class StockScreenerController extends Controller {
  constructor(props) {
    super(props);
    this.service = this.ctx.service.operate.stockScreener;
  }

  // 公式 CRUD
  async formulaList() { this.ctx.body = await this.service.formulaList(); }
  async formulaCreate() { this.ctx.body = await this.service.formulaCreate(this.ctx.request.body); }
  async formulaUpdate() { this.ctx.body = await this.service.formulaUpdate(this.ctx.params.id, this.ctx.request.body); }
  async formulaDestroy() { this.ctx.body = await this.service.formulaDestroy(this.ctx.params.id); }

  // 股票池
  async poolInfo() { this.ctx.body = await this.service.poolInfo(); }
  async refreshPool() { this.ctx.body = await this.service.refreshPool(); }
  async clearCache() { this.ctx.body = await this.service.clearKlineCache(); }

  // 选股
  async screen() { this.ctx.body = await this.service.startScreening(this.ctx.request.body); }
  async task() { this.ctx.body = await this.service.taskStatus(this.ctx.params.id); }
  async addToWatchlist() {
    const body = this.ctx.request.body;
    const codes = Array.isArray(body) ? body : (body && body.codes) || [];
    const group = Array.isArray(body) ? null : body && body.group;
    this.ctx.body = await this.service.addToWatchlist(codes, group);
  }
}

module.exports = StockScreenerController;
