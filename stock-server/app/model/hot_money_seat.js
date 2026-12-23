'use strict';

/**
 * 知名游资席位配置
 *
 * seat 为「券商关键词 + 路段关键词」二元组，两者需同时出现在东财营业部名称中才算命中。
 * 例如 ['国泰海通', '南京太平南路'] 只匹配「国泰海通证券股份有限公司南京太平南路证券营业部」，
 * 而不会误匹配「华泰证券股份有限公司太仓太平南路证券营业部」。
 * 券商更名后（如国泰君安→国泰海通）需同时保留两种写法。
 */
module.exports = app => {
  const mongoose = app.mongoose;

  const seatRuleSchema = new mongoose.Schema({
    broker: { type: String, required: true, trim: true },  // 券商关键词
    road: { type: String, required: true, trim: true },    // 路段关键词
  }, { _id: false });

  const schema = new mongoose.Schema({
    name: { type: String, required: true, unique: true, trim: true }, // 游资名称
    style: { type: String, default: '顶级游资' },                     // 风格
    tag: { type: String, default: '顶级游资' },                       // 标签
    desc: { type: String, default: '' },                             // 简介
    seat: { type: [seatRuleSchema], default: [] },                   // 席位匹配规则
    enabled: { type: Boolean, default: true },                       // 是否启用
    builtin: { type: Boolean, default: false },                      // 是否内置席位
    pinned: { type: Boolean, default: false },                       // 是否置顶
    sort: { type: Number, default: 0 },                              // 排序值，越小越靠前
  }, { timestamps: true });

  return mongoose.model('HotMoneySeat', schema, 'hotmoney_seats');
};
