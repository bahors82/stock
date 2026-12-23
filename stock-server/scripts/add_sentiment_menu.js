'use strict';

/**
 * 增量：把“情绪周期”菜单加入股票行情子菜单，并给所有角色授权。
 * 只动菜单与角色，不触碰股票/公式等数据，可重复执行。
 *
 * 用法：node scripts/add_sentiment_menu.js
 */
const path = require('path');
const dbConfig = require('../config/database');
const mongoose = require(path.join(__dirname, '../node_modules/mongoose'));

async function main() {
  await mongoose.connect(dbConfig.mongoose.url, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;
  const col = name => db.collection(name);
  const now = new Date();

  // 父级：以自选股的 pid 为准
  const stockList = await col('privileges_menus').findOne({ link: '/stock/list' });
  const parent = await col('privileges_menus').findOne({ name: '股票行情' });
  if (!stockList && !parent) throw new Error('未找到“股票行情”父菜单，请先执行 seed.js --apply');
  const parentId = (stockList && stockList.pid) || parent._id;

  // upsert 情绪周期菜单
  let doc = await col('privileges_menus').findOne({ $or: [{ key: 'stockSentiment' }, { link: '/stock/sentiment' }, { name: '情绪周期' }] });
  const menuDoc = {
    key: 'stockSentiment', name: '情绪周期', icon: 'heart',
    link: '/stock/sentiment', target: '', pid: parentId, sortNo: 24,
    modifiedAt: now, updatedAt: now,
  };
  if (!doc) {
    const r = await col('privileges_menus').insertOne({ ...menuDoc, createdAt: now });
    doc = { _id: r.insertedId };
    console.log('  + 菜单: 情绪周期');
  } else {
    await col('privileges_menus').updateOne({ _id: doc._id }, { $set: menuDoc });
    console.log('  = 菜单已存在: 情绪周期（已更新）');
  }

  // 给所有角色授权
  const roles = await col('privileges_roles').find({}).toArray();
  for (const role of roles) {
    if (!Array.isArray(role.menus)) continue;
    if (role.menus.map(String).indexOf(String(doc._id)) >= 0) continue;
    await col('privileges_roles').updateOne(
      { _id: role._id },
      { $addToSet: { menus: String(doc._id) }, $set: { updatedAt: now } },
    );
    console.log('  + 角色授权:', role.name || role.key);
  }

  const menus = await col('privileges_menus').find({ pid: parentId }).sort({ sortNo: 1 }).toArray();
  console.log('  股票行情子菜单:', menus.map(m => `${m.name}(${m.sortNo})`).join(' -> '));
  await mongoose.disconnect();
  console.log('\n完成：情绪周期菜单已加入数据库。');
}

main().catch(err => {
  console.error('失败:', err.message);
  process.exit(1);
});
