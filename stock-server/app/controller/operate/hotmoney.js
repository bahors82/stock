'use strict';

const { Controller } = require('egg');

class HotMoneyController extends Controller {
  constructor(props) {
    super(props);
    this.service = this.ctx.service.operate.hotmoney;
  }

  // 游资列表（含近期介入概览）
  async index() { this.ctx.body = await this.service.list(this.ctx.query); }
  // 单个游资的介入明细（股票/时间/介入度）
  async detail() { this.ctx.body = await this.service.detail(this.ctx.query); }

  // ---------- 席位管理 ----------
  // 席位配置列表
  async seatList() { this.ctx.body = await this.service.seatList(); }
  // 新增游资席位
  async seatCreate() { this.ctx.body = await this.service.seatCreate(this.ctx.request.body); }
  // 更新游资席位
  async seatUpdate() {
    this.ctx.body = await this.service.seatUpdate(this.ctx.params.id, this.ctx.request.body);
  }
  // 删除游资席位
  async seatDestroy() { this.ctx.body = await this.service.seatDestroy(this.ctx.params.id); }
  // 置顶 / 取消置顶
  async seatPin() {
    const pinned = this.ctx.request.body && this.ctx.request.body.pinned;
    this.ctx.body = await this.service.seatPin(this.ctx.params.id, pinned);
  }
}

module.exports = HotMoneyController;
