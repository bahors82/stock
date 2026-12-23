'use strict';

/**
 * 自选股分组
 * 每个分组有一个唯一名称；股票文档用 group 字段保存所属分组名。
 */
module.exports = app => {
  const mongoose = app.mongoose;
  const schema = new mongoose.Schema({
    name: { type: String, required: true, unique: true, trim: true },
    sort: { type: Number, default: 0 },
  }, { timestamps: true });

  return mongoose.model('StockGroup', schema, 'stock_groups');
};
