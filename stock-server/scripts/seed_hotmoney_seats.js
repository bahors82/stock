'use strict';

/**
 * 游资席位种子脚本
 *
 * 把内置知名游资席位写入 hotmoney_seats 集合（幂等，可重复执行）。
 * 同时确保新增的「彩田路」席位存在并补齐其规则。
 *
 * 用法：node scripts/seed_hotmoney_seats.js
 */
const path = require('path');
const dbConfig = require('../config/database');
const mongoose = require(path.join(__dirname, '../node_modules/mongoose'));
const { BUILTIN_HOT_MONEY } = require('../app/service/operate/hotmoney_builtin');

async function main() {
  await mongoose.connect(dbConfig.mongoose.url, { useNewUrlParser: true, useUnifiedTopology: true });
  const col = mongoose.connection.db.collection('hotmoney_seats');
  const now = new Date();

  let created = 0;
  let updated = 0;

  for (let i = 0; i < BUILTIN_HOT_MONEY.length; i++) {
    const h = BUILTIN_HOT_MONEY[i];
    const seat = h.seat.map(([broker, road]) => ({ broker, road }));
    const exist = await col.findOne({ name: h.name });
    if (exist) {
      // 已存在则补齐缺失的席位规则，但不覆盖用户改过的其它字段
      const have = new Set((exist.seat || []).map(s => `${s.broker}|${s.road}`));
      const missing = seat.filter(s => !have.has(`${s.broker}|${s.road}`));
      if (missing.length) {
        await col.updateOne({ _id: exist._id }, {
          $push: { seat: { $each: missing } },
          $set: { updatedAt: now },
        });
        console.log(`  ~ ${h.name} 补充 ${missing.length} 条席位规则`);
        updated++;
      }
      continue;
    }
    await col.insertOne({
      name: h.name,
      style: h.style,
      tag: h.tag,
      desc: h.desc,
      seat,
      enabled: true,
      builtin: true,
      pinned: false,
      sort: i,
      createdAt: now,
      updatedAt: now,
    });
    created++;
    console.log(`  + ${h.name} (${h.seat.length} 条席位)`);
  }

  const total = await col.countDocuments();
  console.log(`\n完成：新增 ${created}，补充 ${updated}，库内共 ${total} 位游资席位`);

  await mongoose.disconnect();
}

main().catch(err => {
  console.error('执行失败:', err.message);
  process.exit(1);
});
