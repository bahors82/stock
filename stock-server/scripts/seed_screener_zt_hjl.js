'use strict';

/**
 * 仅写入「涨停横巨量」三类选股公式（幂等，不影响其它数据）。
 * 公式源复用 scripts/seed.js 中的模板字符串定义，避免两处维护。
 * 用法：node scripts/seed_screener_zt_hjl.js
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dbConfig = require('../config/database');

const seedSrc = fs.readFileSync(path.join(__dirname, 'seed.js'), 'utf8');

function extract(name) {
  const m = seedSrc.match(new RegExp('const ' + name + ' = `([\\s\\S]*?)`;'));
  if (!m) throw new Error('未找到公式定义: ' + name);
  return m[1];
}

const tdx = require('../app/common/tdx_parser');

const FORMULAS = [
  {
    name: '涨停横巨量·A巨量启动',
    formula: extract('F_ZT_HJL_A'),
    description: '战法追涨：当日涨停/大阳+巨量(≥前20日均量2.5倍)+收盘创近20日新高+C>MA5>MA10，箭头日当天选出',
    builtin: true,
  },
  {
    name: '涨停横巨量·B回踩低吸',
    formula: extract('F_ZT_HJL_B'),
    description: '战法低吸：涨停后1~6日缩量回踩、不破涨停低点、收盘站MA10上方且MA10上行，涨停日创20日新高',
    builtin: true,
  },
  {
    name: '涨停横巨量·C横盘蓄势',
    formula: extract('F_ZT_HJL_C'),
    description: '战法本源：涨停后2~12日高位横盘、横盘期均量≥涨停前20日均量2倍、均线粘合不破MA20，蓄势待突破',
    builtin: true,
  },
];

async function main() {
  for (const f of FORMULAS) {
    try { tdx.compile(f.formula); } catch (e) {
      throw new Error('公式编译失败 ' + f.name + ': ' + e.message);
    }
  }
  await mongoose.connect(dbConfig.mongoose.url, dbConfig.mongoose.options);
  const col = mongoose.connection.db.collection('stock_formulas');
  const now = new Date();
  for (const f of FORMULAS) {
    const r = await col.updateOne(
      { name: f.name },
      { $set: { ...f, updatedAt: now }, $setOnInsert: { createdAt: now } },
      { upsert: true },
    );
    console.log((r.upsertedCount ? '+ 新增: ' : '~ 更新: ') + f.name);
  }
  const total = await col.countDocuments();
  console.log('公式总数:', total);
  await mongoose.disconnect();
}

main().catch(err => { console.error('写入失败:', err.message); process.exit(1); });
