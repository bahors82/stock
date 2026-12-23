'use strict';

/**
 * 离线生成东财板块类型注册表 → app/service/operate/data/board_registry.json
 *
 * 背景：
 *   东财 push2 的 clist（板块列表）端点对多数出口 IP 限流，
 *   但 slist?secid=90.BKxxxx（spt=5）可逐个取到板块行情，
 *   故这里用「扫描板块代码区间」的方式得到全量板块。
 *
 * 板块分类：
 *   1. 东方财富 datacenter RPT_F10_CORETHEME_BOARDTYPE 的 BOARD_TYPE 字段
 *      → '行业' / '板块'(地域) / null(概念或特征)
 *   2. BOARD_TYPE 为 null 时，用 IS_PRECISE=1 判定为「有明确入选理由的概念」
 *   3. 仍未识别的，用特征板块关键词表排除（昨日涨停、融资融券、机构重仓…）
 *      剩余的按概念处理
 *
 * 用法：node scripts/build_board_registry.js
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const BOARD_CODE_MAX = 2400;
const CONCURRENCY = 24;

// 特征板块（行情特征/交易特征，不是题材）
const FEATURE_RE = new RegExp([
  '首亏', '首盈', '连续亏损', '连续盈利', '近期新高', '历史新高', '百日新高', '昨日', '近期',
  '股东户数', '减持', '增持', '龙虎榜', '高送转', '预盈', '预亏', '股权转让', 'ST股', '次新股',
  '破净', '高股息', '机构重仓', '社保', 'QFII', '沪股通', '深股通', '融资融券', '转融券',
  '标普', '富时', 'MSCI', '道琼斯', '沪深', '中证', '上证', '深证', '创业板', '科创', '北交',
  '同花顺', '东方财富', '机构', '基金', '专精特新', '独角兽', '壳资源', '破发', '高负债',
  '久不分红', '多板', '分红', '送转', '摘帽', '摘星', '举牌', '收购', '重组', '参股', '控股',
  '分拆', '并购', '定增', '可转债', '转债', '新股', '超跌', '题材', '小盘股', '中盘股', '大盘股',
  '低价股', '高价股', '高市净率', '低市净率', '股权分散', '风险提示', '微盘股', '超低价', '绩差股',
  '微利股', '高盈利', '低价', '次新', '老股', '预增', '预减', '扭亏', '解禁', '重仓', '新进',
  '增仓', '减仓', '资金前十', '成交前十', '密集调研', '海外业务', '风格', '趋势股', '反转股',
  '外资背景', '市盈率', '增发', '回购', '控制权', '金股', '历史新低', '创新高', '昨涨停',
  '科创板做市', '中特估', '红利', '周期股', '价值股', '权重股', '大盘成长', '大盘价值',
  '小盘成长', '小盘价值', '中盘成长', '中盘价值', '微盘精选', '长期破净', '行业龙头',
  '沪企改革', '央视50', 'HS300', '深成500', '上证50', '上证180', '创业成份', '创业板综',
  '上证380', '深证100', '茅指数', '宁组合', 'GDR', '养老金', '证金', '标准普尔', '内贸流通',
  '滨海新区', '长江三角', '京津冀', '成渝', '专精', 'IPO受益', 'B股', 'AB股', 'AH股',
].join('|'));

function get(url, referer) {
  return new Promise((resolve) => {
    const req = https.get(url, { headers: { 'User-Agent': UA, Accept: '*/*', Referer: referer || 'https://quote.eastmoney.com/' } }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', e => resolve({ status: 0, body: '', err: e.message }));
    req.setTimeout(15000, () => { req.destroy(); resolve({ status: 0, body: '', err: 'timeout' }); });
  });
}

async function getJson(url, referer) {
  const r = await get(url, referer);
  if (r.status !== 200) return null;
  try { return JSON.parse(r.body); } catch (e) { return null; }
}

/** 扫描全量板块行情 */
async function scanBoards() {
  const codes = [];
  for (let i = 1; i <= BOARD_CODE_MAX; i++) codes.push(`BK${String(i).padStart(4, '0')}`);
  const found = new Array(codes.length);
  let idx = 0;
  const workers = new Array(Math.min(CONCURRENCY, codes.length)).fill(0).map(async () => {
    while (idx < codes.length) {
      const i = idx++;
      const url = 'https://push2.eastmoney.com/api/qt/slist/get'
        + '?spt=5&fltt=2&invt=2&fields=f12,f13,f14,f3,f22,f24,f62,f128,f140,f136'
        + `&secid=90.${codes[i]}&pn=1&pz=1&po=1`;
      const json = await getJson(url);
      const diff = json && json.data && json.data.diff;
      if (diff) {
        const item = Array.isArray(diff) ? diff[0] : diff[Object.keys(diff)[0]];
        if (item && item.f14) found[i] = item;
      }
    }
  });
  await Promise.all(workers);
  return found.filter(Boolean).map(x => ({
    code: x.f12,
    name: x.f14,
    changePercent: x.f3,
    speed: x.f22,
    change60d: x.f24,
    mainInflow: x.f62,
    leader: x.f128 || '',
    leaderChange: x.f136,
  }));
}

/** 从 F10 拉取板块类型注册表 */
async function buildTypes() {
  const map = new Map();
  const collect = async (filter, maxPages) => {
    for (let p = 1; p <= maxPages; p++) {
      const url = 'https://datacenter.eastmoney.com/securities/api/data/get'
        + '?type=RPT_F10_CORETHEME_BOARDTYPE&sty=ALL'
        + `&filter=${encodeURIComponent(filter)}`
        + `&p=${p}&ps=500&source=HSF10&client=PC`
        + '&columns=NEW_BOARD_CODE%2CBOARD_NAME%2CBOARD_TYPE%2CIS_PRECISE';
      const json = await getJson(url, 'https://emweb.securities.eastmoney.com/');
      const rows = json && json.result && json.result.data;
      if (!Array.isArray(rows) || !rows.length) break;
      rows.forEach(r => {
        if (!r.NEW_BOARD_CODE) return;
        if (map.has(r.NEW_BOARD_CODE)) return;
        let cat = null;
        if (r.BOARD_TYPE === '行业') cat = '行业';
        else if (r.BOARD_TYPE === '板块') cat = '地域';
        else if (r.IS_PRECISE === 1) cat = '概念';
        if (cat) map.set(r.NEW_BOARD_CODE, { name: r.BOARD_NAME, cat });
      });
    }
  };
  await collect('(BOARD_TYPE="行业")', 40);
  await collect('(BOARD_TYPE="板块")', 20);
  await collect('(IS_PRECISE=1)', 90);
  return map;
}

async function main() {
  console.log('1/2 扫描全量板块行情（BK0001 - BK' + BOARD_CODE_MAX + '）...');
  const t0 = Date.now();
  const boards = await scanBoards();
  console.log('    扫描到', boards.length, '个板块，耗时', Date.now() - t0, 'ms');

  console.log('2/2 拉取板块类型注册表...');
  const types = await buildTypes();
  console.log('    识别类型', types.size, '个');

  const out = [];
  boards.forEach(b => {
    // 特征板块（行情特征/交易特征）一律排除，不参与题材排行
    if (FEATURE_RE.test(b.name)) return;
    const t = types.get(b.code);
    let cat = t ? t.cat : null;
    if (!cat) cat = '概念';
    // 申万行业代码段（BK0420-BK0499）统一归为行业
    const n = parseInt(b.code.slice(2), 10);
    if (cat === '概念' && n >= 420 && n < 500) cat = '行业';
    out.push({ ...b, cat });
  });

  const dist = {};
  out.forEach(b => { dist[b.cat] = (dist[b.cat] || 0) + 1; });
  console.log('    最终保留', out.length, '个板块：', JSON.stringify(dist));

  const file = path.join(__dirname, '../app/service/operate/data/board_registry.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out));
  console.log('\n已写入', file);
}

main().catch(err => {
  console.error('失败:', err.message);
  process.exit(1);
});
