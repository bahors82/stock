'use strict';

/**
 * 示例业务模型：股票行情
 * 用于演示"保留一些例子"——在菜单里挂一个可运行的行情列表页，
 * 后续可替换为真实的行情同步逻辑。
 */
module.exports = app => {
  const mongoose = app.mongoose;
  const schema = new mongoose.Schema({
    code: { type: String, unique: true },   // 股票代码
    name: String,                            // 股票名称
    market: String,                          // 市场 SH / SZ
    group: { type: String, default: '默认分组' }, // 自选分组
    price: Number,                           // 最新价
    change: Number,                          // 涨跌额
    changePercent: Number,                   // 涨跌幅 %
    volume: Number,                          // 成交量
    updatedAt: Date,
  }, { timestamps: true });

  return mongoose.model('StockQuote', schema, 'stock_quotes');
};
