'use strict';

/**
 * 初始化 stock 数据库（菜单 / 权限 / 角色 / 管理员 / 示例行情）
 *
 * 用法：
 *   node scripts/seed.js             # 预演，仅打印
 *   node scripts/seed.js --apply     # 实际写入
 *
 * 重复执行是安全的：已存在的记录会跳过或更新，不会重复插入。
 */
const path = require('path');
const bcrypt = require('bcryptjs');

const dbConfig = require('../config/database');
const mongoose = require(path.join(__dirname, '../node_modules/mongoose'));

const APPLY = process.argv.indexOf('--apply') > -1;

// ---------- 菜单定义 ----------
const MENUS = [
  { key: 'dashboard', name: '首页', icon: 'dashboard', link: '/dashboard', target: '', sortNo: 10 },
  { key: 'stock', name: '股票行情', icon: 'line-chart', link: '', target: '', sortNo: 20 },
  { key: 'stockList', name: '自选股', icon: 'bars', link: '/stock/list', target: '', sortNo: 21, parent: 'stock' },
  { key: 'stockMonitor', name: '看盘', icon: 'area-chart', link: '/stock/monitor', target: '', sortNo: 22, parent: 'stock' },
  { key: 'stockScreener', name: '公式选股', icon: 'filter', link: '/stock/screener', target: '', sortNo: 23, parent: 'stock' },
  { key: 'stockSentiment', name: '情绪周期', icon: 'heart', link: '/stock/sentiment', target: '', sortNo: 24, parent: 'stock' },
  { key: 'system', name: '系统管理', icon: 'setting', link: '', target: '', sortNo: 90 },
  { key: 'users', name: '账户管理', icon: 'user', link: '/users', target: '', sortNo: 91, parent: 'system' },
  { key: 'privilegeMenu', name: '权限菜单', icon: 'menu', link: '/privilege/menus', target: '', sortNo: 92, parent: 'system' },
  { key: 'privilegeRole', name: '权限角色', icon: 'team', link: '/privilege/roles', target: '', sortNo: 93, parent: 'system' },
];

// ---------- 权限项定义（menu=key 表示挂到对应菜单；menu='' 为全局权限） ----------
const PRIVILEGES = [
  { key: 'stock:view', name: '查看行情', method: 'GET', url: '/operate/stock', menu: 'stockList' },
  { key: 'stock:create', name: '新增行情', method: 'POST', url: '/operate/stock', menu: 'stockList' },
  { key: 'stock:update', name: '编辑行情', method: 'PUT', url: '/operate/stock/:id', menu: 'stockList' },
  { key: 'stock:delete', name: '删除行情', method: 'DELETE', url: '/operate/stock/:id', menu: 'stockList' },
  { key: 'user:view', name: '查看账户', method: 'GET', url: '/operate/users', menu: 'users' },
  { key: 'user:create', name: '新增账户', method: 'POST', url: '/operate/users', menu: 'users', required: true },
  { key: 'role:view', name: '查看角色', method: 'GET', url: '/operate/privileges/role', menu: 'privilegeRole' },
  { key: 'role:edit', name: '编辑角色', method: 'PUT', url: '/operate/privileges/role/:id', menu: 'privilegeRole' },
  { key: 'common:access', name: '基础访问', method: 'GET', url: '/operate/user/info', menu: '' },
];

const SAMPLE_QUOTES = [
  { code: '600519', name: '贵州茅台', market: 'SH', group: '默认分组', price: 1688.00, change: 12.50, changePercent: 0.75, volume: 325600 },
  { code: '000858', name: '五粮液', market: 'SZ', group: '默认分组', price: 138.60, change: -1.20, changePercent: -0.86, volume: 1289000 },
  { code: '601318', name: '中国平安', market: 'SH', group: '默认分组', price: 45.32, change: 0.28, changePercent: 0.62, volume: 896400 },
  { code: '000001', name: '平安银行', market: 'SZ', group: '默认分组', price: 11.25, change: 0.06, changePercent: 0.54, volume: 2156700 },
  { code: '300750', name: '宁德时代', market: 'SZ', group: '默认分组', price: 195.80, change: -2.35, changePercent: -1.19, volume: 543200 },
];

// ===== 涨停横巨量战法 · 三类选股公式（来自资料库完整版，2026-12-11）=====
// A类 巨量启动（追涨）：当日涨停/大阳 + 巨量 + 突破近期高点
const F_ZT_HJL_A = `
量比阈:=2.5;
涨幅阈:=6;
收位阈:=70;
新高系:=0.98;
涨幅:=(C/REF(C,1)-1)*100;
前20量:=REF(MA(V,20),1);
量比:=IF(前20量>0,V/前20量,0);
巨量:=量比>=量比阈;
大涨:=涨幅>=涨幅阈;
收位:=IF(H>L,(C-L)/(H-L)*100,100);
强收:=收位>=收位阈;
前20高:=REF(HHV(H,20),1);
新高:=C>=前20高*新高系;
多头:=C>MA(C,5) AND MA(C,5)>MA(C,10);
XG:巨量 AND 大涨 AND 强收 AND 新高 AND 多头;
`;
// B类 涨停后回踩低吸：涨停后1~6日缩量回踩、不破涨停低点、收盘站MA10
const F_ZT_HJL_B = `
回踩天:=6;
缩量系:=0.9;
低点系:=0.995;
涨阈:=IF(NAMELIKE('ST') OR NAMELIKE('*ST'),4.6,IF(CODELIKE('300') OR CODELIKE('688'),19.3,IF(CODELIKE('8') OR CODELIKE('4'),29.3,9.5)));
ZT:=(C/REF(C,1)-1)*100>=涨阈 AND C>=H*0.999;
D:=BARSLAST(ZT);
回踩窗:=D>=1 AND D<=回踩天;
ZC:=REF(C,D);
ZL:=REF(L,D);
小回调:=C<REF(C,1) AND C>=ZC*0.85;
缩量:=V<REF(V,1)*缩量系;
不破低:=L>=ZL*低点系;
站稳10:=C>=MA(C,10);
趋势在:=MA(C,5)>MA(C,10) AND MA(C,10)>REF(MA(C,10),D);
突破前高:=ZC>=REF(HHV(H,20),D+1);
XG:回踩窗 AND 小回调 AND 缩量 AND 不破低 AND 站稳10 AND 趋势在 AND 突破前高;
`;
// C类 涨停后放量横盘蓄势（战法本源）：横盘期量能仍维持涨停前20日均量2倍以上
const F_ZT_HJL_C = `
横天上限:=12;
横量倍:=2.0;
振幅限:=0.12;
低点系:=0.99;
粘合阈:=8;
涨阈:=IF(NAMELIKE('ST') OR NAMELIKE('*ST'),4.6,IF(CODELIKE('300') OR CODELIKE('688'),19.3,IF(CODELIKE('8') OR CODELIKE('4'),29.3,9.5)));
ZT:=(C/REF(C,1)-1)*100>=涨阈 AND C>=H*0.999;
D:=BARSLAST(ZT);
横窗:=D>=2 AND D<=横天上限;
ZC:=REF(C,D);
ZL:=REF(L,D);
不破低:=L>=ZL*低点系;
区间内:=C>=ZC*(1-振幅限) AND C<=ZC*(1+振幅限);
横均量:=SUM(V,D)/D;
前均量:=REF(MA(V,20),D+1);
横巨量:=前均量>0 AND 横均量>=前均量*横量倍;
MA5C:=MA(C,5);
MA10C:=MA(C,10);
MA20C:=MA(C,20);
粘合:=(MAX(MAX(MA5C,MA10C),MA20C)-MIN(MIN(MA5C,MA10C),MA20C))/MA20C*100<=粘合阈;
未破位:=C>=MA20C;
XG:横窗 AND 不破低 AND 区间内 AND 横巨量 AND 粘合 AND 未破位;
`;

// 天量战法：当日量能创近半年(120交易日)新高 + 均线多头排列
// 用 REF(HHV(V,120),1) 剔除当天自身，否则 HHV 包含当天会导致条件恒真。
// 次数限制：天量事件在半年内只允许出现 1~2 次（含当天），第 3 次及以后不再入选。
//   次数:=COUNT(天量事件,120) 统计最近 120 根K线内出现过的天量事件数（含当天）。
//   注意：每个事件自身的判定需回看 120 天，故 K线天数需 >= 241 才不会因历史不足而误判。
// ST/创业板/科创板/北交所 的排除由股票池过滤层（MAIN_ONLY + excludeSt）负责，
// 因为公式层 CODELIKE 是子串匹配（603078 含 "30"、002688 含 "688"）会误伤主板股。
const F_TIANLIANG = `天量事件:=V>REF(HHV(V,120),1);
半年次数:=COUNT(天量事件,120);
MA5C:=MA(C,5);
MA10C:=MA(C,10);
MA20C:=MA(C,20);
MA30C:=MA(C,30);
多头排列:=MA5C>MA10C AND MA10C>MA20C AND MA20C>MA30C AND C>MA5C;
XG:天量事件 AND 半年次数<=2 AND 多头排列;`;

// 内置示例选股公式（通达信语法）
const SAMPLE_FORMULAS = [
  { name: '均线多头排列', formula: 'C>MA(C,5) AND MA(C,5)>MA(C,10) AND MA(C,10)>MA(C,20)', description: '收盘价站上5日线且短期均线多头排列', builtin: true },
  { name: '均线金叉', formula: 'M5:=MA(C,5);\nM10:=MA(C,10);\nXG:CROSS(M5,M10);', description: '5日线上穿10日线', builtin: true },
  { name: '放量突破20日新高', formula: 'C>=HHV(H,20) AND V>MA(V,5)*1.2', description: '收盘创20日新高且成交量放大', builtin: true },
  { name: '涨停横巨量·A巨量启动', formula: F_ZT_HJL_A, description: '战法追涨：当日涨停/大阳+巨量(≥前20日均量2.5倍)+收盘创近20日新高+C>MA5>MA10，箭头日当天选出', builtin: true },
  { name: '涨停横巨量·B回踩低吸', formula: F_ZT_HJL_B, description: '战法低吸：涨停后1~6日缩量回踩、不破涨停低点、收盘站MA10上方且MA10上行，涨停日创20日新高', builtin: true },
  { name: '涨停横巨量·C横盘蓄势', formula: F_ZT_HJL_C, description: '战法本源：涨停后2~12日高位横盘、横盘期均量≥涨停前20日均量2倍、均线粘合不破MA20，蓄势待突破', builtin: true },
  { name: '天量战法', formula: F_TIANLIANG, description: '战法追势：当日量能创近半年（120个交易日）新高（严格大于前120日最大量能）+ 均线多头排列(MA5>MA10>MA20>MA30且收盘站上MA5)。已剔除 ST、创业板、科创板、北交所（仅沪深主板）；K线天数需130以上以覆盖半年窗口；乖离率不设上限（天量股当天暴涨、股价天然远离MA20，设限会误杀目标股）。', builtin: true },
];

async function main() {
  await mongoose.connect(dbConfig.mongoose.url, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;
  const col = name => db.collection(name);
  const now = new Date();

  // 1. 菜单
  const menuIds = {};
  for (const m of MENUS) {
    let doc = await col('privileges_menus').findOne({ $or: [{ key: m.key }, { name: m.name }] });
    if (doc && APPLY) {
      await col('privileges_menus').updateOne(
        { _id: doc._id },
        { $set: { key: m.key, name: m.name, icon: m.icon, link: m.link, target: m.target, sortNo: m.sortNo, updatedAt: now } },
      );
    }
    if (!doc) {
      const insert = {
        key: m.key, name: m.name, icon: m.icon, link: m.link, target: m.target,
        pid: m.parent ? menuIds[m.parent] : undefined, sortNo: m.sortNo,
        modifiedAt: now, createdAt: now, updatedAt: now,
      };
      if (APPLY) {
        const r = await col('privileges_menus').insertOne(insert);
        doc = { _id: r.insertedId };
        console.log('  + 菜单:', m.name);
      }
    } else {
      console.log('  = 菜单已存在:', m.name);
    }
    if (doc) menuIds[m.key] = doc._id;
  }

  // 2. 权限项
  const privilegeIds = [];
  for (const p of PRIVILEGES) {
    let doc = await col('privileges').findOne({ key: p.key, menu: menuIds[p.menu] || '' });
    if (!doc && APPLY) {
      const insert = {
        key: p.key, name: p.name, method: p.method, url: p.url,
        menu: menuIds[p.menu] ? String(menuIds[p.menu]) : '',
        required: !!p.required, modifiedAt: now, createdAt: now, updatedAt: now,
      };
      const r = await col('privileges').insertOne(insert);
      doc = { _id: r.insertedId };
      console.log('  + 权限:', p.name);
    }
    if (doc) privilegeIds.push(doc._id);
  }

  // 3. 管理员角色（拥有全部菜单和权限）
  let adminRole = await col('privileges_roles').findOne({ key: 'admin' });
  if (APPLY) {
    await col('privileges_roles').updateOne(
      { key: 'admin' },
      {
        $set: {
          key: 'admin', name: '管理员', creator: 'seed',
          menus: Object.values(menuIds).map(String),
          privileges: privilegeIds.map(String),
          modifiedAt: now, updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true },
    );
    console.log('  = 角色: admin（已授权全部菜单/权限）');
  }

  // 4. 管理员账号 admin / admin123
  let admin = await col('admin_users').findOne({ username: 'admin' });
  if (!admin && APPLY) {
    await col('admin_users').insertOne({
      username: 'admin',
      password: bcrypt.hashSync('admin123', 10),
      realname: '超级管理员',
      role: 'admin',
      createdAt: now, updatedAt: now,
    });
    console.log('  + 管理员账号: admin / admin123');
  } else if (admin) {
    console.log('  = 管理员账号已存在: admin');
  }

  // 5. 默认自选分组 + 示例行情数据
  if (APPLY) {
    await col('stock_groups').updateOne(
      { name: '默认分组' },
      { $setOnInsert: { name: '默认分组', sort: 0, createdAt: now, updatedAt: now } },
      { upsert: true },
    );
    for (const q of SAMPLE_QUOTES) {
      const r = await col('stock_quotes').updateOne(
        { code: q.code },
        { $set: { ...q, updatedAt: now }, $setOnInsert: { createdAt: now } },
        { upsert: true },
      );
      if (r.upsertedCount) console.log('  + 行情:', q.code, q.name);
    }
  }

  // 6. 内置示例选股公式
  if (APPLY) {
    for (const f of SAMPLE_FORMULAS) {
      const r = await col('stock_formulas').updateOne(
        { name: f.name },
        { $set: { ...f, updatedAt: now }, $setOnInsert: { createdAt: now } },
        { upsert: true },
      );
      if (r.upsertedCount) console.log('  + 公式:', f.name);
    }
  }

  const collections = (await db.listCollections().toArray()).map(c => c.name).sort();
  console.log('\n数据库 stock 集合:', collections.join(', '));
  console.log(APPLY
    ? '\n初始化完成（重复执行安全）。'
    : '\n这是预演，未写库。确认后加 --apply 执行。');

  await mongoose.disconnect();
}

main().catch(err => {
  console.error('初始化失败:', err);
  process.exit(1);
});
