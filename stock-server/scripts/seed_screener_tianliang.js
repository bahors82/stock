'use strict';

/**
 * 仅写入「天量战法」选股公式（幂等，不影响其它数据）。
 *
 * 战法定义（用户需求）：
 *   1) 放出当天量能为近半年以来内最大量能的个股
 *      - 去除 ST
 *      - 去除北交所
 *      - 去除科创板
 *      - 去除创业板
 *   2) 均线多头排列
 *
 * 实现说明：
 *   - 「当天量为近半年最大」用 V>REF(HHV(V,120),1)：
 *     HHV(V,120) 若直接包含当天，则条件恒真（当天必然 >= 前 120 日最大值），
 *     必须用 REF(...,1) 把当天剔除，拿到"前 120 日"的最大量能再做严格大于。
 *     120 个交易日 ≈ 半年。
 *   - 均线多头排列：MA5>MA10>MA20>MA30，且收盘价站上 MA5。
 *   - 板块/ST 排除不在公式里做：公式层的 CODELIKE 是「子串」匹配，
 *     603078 含 "30"、002688 含 "688" 会误伤沪深主板个股；
 *     因此改由股票池过滤层按 board 字段精确排除（MAIN_ONLY + excludeSt）。
 *     公式里保留 NAMELIKE('ST') 作为兜底（ST 前缀匹配安全）。
 *
 * 用法：node scripts/seed_screener_tianliang.js
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const dbConfig = require('../config/database');
const tdx = require('../app/common/tdx_parser');

// 公式源复用 scripts/seed.js 中的定义，避免两处维护
const seedSrc = fs.readFileSync(path.join(__dirname, 'seed.js'), 'utf8');
const m = seedSrc.match(/const F_TIANLIANG = `([\s\S]*?)`;/);
if (!m) throw new Error('未找到公式定义: F_TIANLIANG');
const F_TIANLIANG = m[1];

const FORMULAS = [
  {
    name: '天量战法',
    formula: F_TIANLIANG,
    description: '战法追势：当日量能创近半年（120个交易日）新高（严格大于前120日最大量能），'
      + '且半年内天量事件仅出现1~2次（含当天），第3次及以后不再入选；并要求均线多头排列(MA5>MA10>MA20>MA30且收盘站上MA5)。'
      + '已剔除 ST、创业板、科创板、北交所（仅沪深主板）；K线天数需250以上以保证半年内出现次数统计不失真；'
      + '乖离率不设上限（天量股当天暴涨、股价天然远离MA20，设限会误杀目标股）。',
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
