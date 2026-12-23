'use strict';

const { Controller } = require('egg');

class StockController extends Controller {

  constructor(props) {
    super(props);
    this.service = this.ctx.service.operate.stock;
  }

  async index() { this.ctx.body = await this.service.list(this.ctx.query); }
  async create() { this.ctx.body = await this.service.create(this.ctx.request.body); }
  async update() { this.ctx.body = await this.service.update(this.ctx.params.id, this.ctx.request.body); }
  async destroy() { this.ctx.body = await this.service.destroy(this.ctx.params.id); }
  async search() { this.ctx.body = await this.service.search(this.ctx.query); }
  async indices() { this.ctx.body = await this.service.indices(); }
  async quote() { this.ctx.body = await this.service.quote(this.ctx.query); }
  async details() { this.ctx.body = await this.service.details(this.ctx.query); }
  async sentiment() { this.ctx.body = await this.service.sentiment(this.ctx.query); }
  async sentimentCycle() { this.ctx.body = await this.service.sentimentCycle(this.ctx.query); }
  async sentimentPool() { this.ctx.body = await this.service.sentimentPool(this.ctx.query); }
  async add() { this.ctx.body = await this.service.add(this.ctx.request.body); }
  async refresh() { this.ctx.body = await this.service.refresh(); }
  async batchGroup() { this.ctx.body = await this.service.batchGroup(this.ctx.request.body); }
  async batchRemove() { this.ctx.body = await this.service.batchRemove(this.ctx.request.body); }
  async groups() { this.ctx.body = await this.service.groups(); }
  async createGroup() { this.ctx.body = await this.service.createGroup(this.ctx.request.body); }
  async renameGroup() { this.ctx.body = await this.service.renameGroup(this.ctx.params.id, this.ctx.request.body); }
  async destroyGroup() { this.ctx.body = await this.service.destroyGroup(this.ctx.params.id); }
  async kline() { this.ctx.body = await this.service.kline(this.ctx.query); }
  async timeline() { this.ctx.body = await this.service.timeline(this.ctx.query); }
  // 个股资料：行业 / 板块 / 概念 / 财务 / 估值
  async profile() {
    this.ctx.body = await this.ctx.service.operate.stockProfile.profile(this.ctx.query);
  }
  // 炒什么：最强板块 / 今日主线 / 大盘异动 / 板块排行
  async theme() {
    this.ctx.body = await this.ctx.service.operate.stockTheme.theme(this.ctx.query);
  }
  // 板块成分股
  async themeStocks() {
    this.ctx.body = await this.ctx.service.operate.stockTheme.boardStocks(this.ctx.query);
  }
  // 主线 / 支线分析（含龙头、中军）
  async themeLines() {
    this.ctx.body = await this.ctx.service.operate.stockTheme.analyzeLines(this.ctx.query);
  }
}

module.exports = StockController;
