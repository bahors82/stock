'use strict';

/**
 * 通达信选股公式
 * 记录公式名称与公式文本，供公式选股引擎调用。
 */
module.exports = app => {
  const mongoose = app.mongoose;
  const schema = new mongoose.Schema({
    name: { type: String, required: true },        // 公式名称
    formula: { type: String, required: true },     // 通达信公式文本
    description: { type: String, default: '' },    // 说明
    builtin: { type: Boolean, default: false },    // 是否内置示例
  }, { timestamps: true });

  return mongoose.model('StockFormula', schema, 'stock_formulas');
};
