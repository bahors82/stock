'use strict';

/**
 * 自选股分组迁移（幂等）：
 * - 创建“默认分组”
 * - 历史股票无 group 字段时归入默认分组
 * - 股票中已有的其它分组名补建分组文档
 * - 菜单“行情列表”改名为“自选股”，并补写 key=stockList
 *
 * 用法：node scripts/migrate_stock_groups.js
 */
const path = require('path');
const mongoose = require(path.join(__dirname, '../node_modules/mongoose'));
const dbConfig = require('../config/database');

const DEFAULT_GROUP = '默认分组';

async function main() {
  await mongoose.connect(dbConfig.mongoose.url, dbConfig.mongoose.options);
  const db = mongoose.connection.db;
  const now = new Date();

  await db.collection('stock_groups').updateOne(
    { name: DEFAULT_GROUP },
    { $setOnInsert: { name: DEFAULT_GROUP, sort: 0, createdAt: now, updatedAt: now } },
    { upsert: true },
  );

  const moved = await db.collection('stock_quotes').updateMany(
    { $or: [{ group: { $exists: false } }, { group: null }, { group: '' }] },
    { $set: { group: DEFAULT_GROUP } },
  );
  console.log('历史股票归入默认分组:', moved.modifiedCount);

  const names = await db.collection('stock_quotes').distinct('group');
  let maxSort = 0;
  for (const name of names.filter(Boolean)) {
    const doc = await db.collection('stock_groups').findOne({ name });
    if (!doc) {
      maxSort += 1;
      await db.collection('stock_groups').insertOne({
        name, sort: maxSort, createdAt: now, updatedAt: now,
      });
      console.log('补建分组:', name);
    }
  }

  const menu = await db.collection('privileges_menus').updateOne(
    { $or: [{ name: '行情列表' }, { name: '自选股' }, { key: 'stockList' }] },
    { $set: { name: '自选股', key: 'stockList', modifiedAt: now, updatedAt: now } },
  );
  console.log('菜单改名:', menu.modifiedCount ? '自选股' : '无需修改');
  console.log('分组总数:', await db.collection('stock_groups').countDocuments());
  console.log('股票总数:', await db.collection('stock_quotes').countDocuments());
  await mongoose.disconnect();
}

main().catch(err => { console.error('迁移失败:', err.message); process.exit(1); });
