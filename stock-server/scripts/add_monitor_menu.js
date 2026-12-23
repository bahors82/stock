'use strict';

/**
 * 增量：把“看盘”菜单加入股票行情子菜单，并给所有角色授权。
 * 只动菜单与角色，不触碰股票/公式等数据，可重复执行。
 *
 * 用法：node scripts/add_monitor_menu.js
 */
const path = require('path');
const dbConfig = require('../config/database');
const mongoose = require(path.join(__dirname, '../node_modules/mongoose'));

async function main() {
  await mongoose.connect(dbConfig.mongoose.url, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;
  const col = name => db.collection(name);
  const now = new Date();

  // 1. 父菜单“股票行情”（历史数据无 key，按名称/link 匹配）
  const stock = await col('privileges_menus').findOne({ name: '股票行情' })
    || await col('privileges_menus').findOne({ link: '/stock/list', pid: null });
  if (!stock) throw new Error('未找到“股票行情”父菜单，请先执行 seed.js --apply');
  // 兼容 pid 为 undefined 的情况：找到自选股的真实父级
  const stockList = await col('privileges_menus').findOne({ link: '/stock/list' });
  const parentId = (stockList && stockList.pid) || stock._id;

  // 2. upsert 看盘菜单
  let monitor = await col('privileges_menus').findOne({ $or: [{ key: 'stockMonitor' }, { link: '/stock/monitor' }, { name: '看盘' }] });
  const monitorDoc = {
    key: 'stockMonitor', name: '看盘', icon: 'area-chart',
    link: '/stock/monitor', target: '', pid: parentId, sortNo: 22,
    modifiedAt: now, updatedAt: now,
  };
  if (!monitor) {
    const r = await col('privileges_menus').insertOne({ ...monitorDoc, createdAt: now });
    monitor = { _id: r.insertedId };
    console.log('  + 菜单: 看盘');
  } else {
    await col('privileges_menus').updateOne({ _id: monitor._id }, { $set: monitorDoc });
    console.log('  = 菜单已存在: 看盘（已更新）');
  }

  // 3. 公式选股顺延到 23，避免与看盘排序号冲突
  await col('privileges_menus').updateOne(
    { $or: [{ name: '公式选股' }, { link: '/stock/screener' }] },
    { $set: { sortNo: 23, updatedAt: now } },
  );

  // 4. 给所有角色授权看盘菜单（admin 读全量，其余按 menus 白名单）
  const roles = await col('privileges_roles').find({}).toArray();
  for (const role of roles) {
    if (!Array.isArray(role.menus)) continue;
    if (role.menus.map(String).indexOf(String(monitor._id)) >= 0) continue;
    await col('privileges_roles').updateOne(
      { _id: role._id },
      { $addToSet: { menus: String(monitor._id) }, $set: { updatedAt: now } },
    );
    console.log('  + 角色授权:', role.name || role.key);
  }

  const menus = await col('privileges_menus').find({ pid: parentId }).sort({ sortNo: 1 }).toArray();
  console.log('  股票行情子菜单:', menus.map(m => `${m.name}(${m.sortNo})`).join(' -> '));
  await mongoose.disconnect();
  console.log('\n完成：看盘菜单已加入数据库。');
}

main().catch(err => {
  console.error('失败:', err.message);
  process.exit(1);
});
