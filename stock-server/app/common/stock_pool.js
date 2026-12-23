'use strict';

/**
 * 全A股股票池：从新浪分页接口拉取，内存+文件缓存，支持板块/ST/市值筛选。
 * 东财 clist 全量接口在部分网络被阻断，改用新浪 Market_Center 接口（每页100只）。
 */

const fs = require('fs');
const path = require('path');

const CACHE_FILE = path.join(__dirname, '..', '..', 'app', 'data', 'pool_cache.json');
const CACHE_TTL = 2 * 60 * 60 * 1000; // 2小时

let memoryCache = null; // { at, list }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** 拉单页 */
async function fetchPage(ctx, page) {
  const url = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData'
    + '?page=' + page + '&num=100&sort=symbol&asc=1&node=hs_a';
  const res = await ctx.curl(url, {
    dataType: 'json', timeout: 15000,
    headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://finance.sina.com.cn' },
  });
  return res.data || [];
}

/** 拉全量（分页，小并发） */
async function fetchAll(ctx) {
  const first = await fetchPage(ctx, 1);
  if (!first.length) throw new Error('股票池接口返回空');
  // 探测总页数：每页100，先按常见数量 60 页并发拉，空页停止
  const all = [...first];
  const CONC = 6;
  let page = 2;
  let emptyStreak = 0;
  while (emptyStreak < CONC && page <= 80) {
    const batch = [];
    for (let i = 0; i < CONC && page <= 80; i++) batch.push(page++);
    const results = await Promise.all(batch.map(p => fetchPage(ctx, p).catch(() => [])));
    let got = 0;
    for (const rows of results) {
      if (!rows.length) { emptyStreak++; continue; }
      emptyStreak = 0; got += rows.length; all.push(...rows);
    }
    if (got === 0) break;
  }
  // 归一化 + 去重
  const seen = new Set();
  const list = [];
  for (const r of all) {
    const code = String(r.code || '').trim();
    if (!/^\d{6}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    const symbol = String(r.symbol || '');
    const market = symbol.slice(0, 2).toUpperCase() || (code.startsWith('6') ? 'SH' : 'SZ');
    list.push({
      code,
      name: String(r.name || '').trim(),
      market,
      board: boardOf(code, market),
      isSt: /ST|退/i.test(r.name || ''),
      price: num(r.trade),
      changePercent: num(r.changepercent),
      marketCap: num(r.mktcap),       // 总市值（万元）
      floatCap: num(r.nmc),           // 流通市值（万元）
      pe: num(r.per), pb: num(r.pb),
    });
  }
  return list;
}

/** 板块分类 */
function boardOf(code, market) {
  if (/^688|^689/.test(code)) return 'STAR';    // 科创板
  if (/^30/.test(code)) return 'GEM';           // 创业板
  if (/^(8|4|920)/.test(code) || market === 'BJ') return 'BSE'; // 北交所
  if (/^60/.test(code)) return 'MAIN_SH';       // 沪市主板
  if (/^000|^001|^002|^003/.test(code)) return 'MAIN_SZ'; // 深市主板(含原中小板)
  return 'OTHER';
}

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

/** 取股票池（带缓存） */
async function getPool(ctx, force = false) {
  const now = Date.now();
  if (!force && memoryCache && now - memoryCache.at < CACHE_TTL) return memoryCache.list;
  // 读文件缓存
  if (!force) {
    try {
      const raw = fs.readFileSync(CACHE_FILE, 'utf8');
      const cached = JSON.parse(raw);
      if (now - cached.at < CACHE_TTL && Array.isArray(cached.list) && cached.list.length) {
        memoryCache = cached;
        return cached.list;
      }
    } catch (e) { /* 忽略 */ }
  }
  const list = await fetchAll(ctx);
  const payload = { at: now, list };
  memoryCache = payload;
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(payload));
  } catch (e) { ctx.logger && ctx.logger.warn('[stock_pool] 缓存写入失败: %s', e.message); }
  return list;
}

/** 筛选 */
function filterPool(list, opts = {}) {
  const { board = 'ALL', excludeSt = true, minCap = null, maxCap = null, keyword = '' } = opts;
  let rows = list;
  // 板块（市值单位：万元，前端按亿元输入需 *10000）
  if (board && board !== 'ALL') {
    rows = rows.filter(r => {
      // MAIN_ONLY：仅沪深主板，排除创业板(GEM)/科创板(STAR)/北交所(BSE)
      if (board === 'MAIN_ONLY') return r.board === 'MAIN_SH' || r.board === 'MAIN_SZ';
      if (board === 'MAIN') return r.board === 'MAIN_SH' || r.board === 'MAIN_SZ';
      return r.board === board;
    });
  }
  if (excludeSt) rows = rows.filter(r => !r.isSt);
  if (minCap != null && minCap !== '') rows = rows.filter(r => r.marketCap != null && r.marketCap >= Number(minCap));
  if (maxCap != null && maxCap !== '') rows = rows.filter(r => r.marketCap != null && r.marketCap <= Number(maxCap));
  if (keyword) {
    const kw = String(keyword).trim().toLowerCase();
    rows = rows.filter(r => r.code.includes(kw) || r.name.toLowerCase().includes(kw));
  }
  return rows;
}

/** 缓存状态 */
function cacheInfo() {
  return memoryCache ? { at: memoryCache.at, count: memoryCache.list.length } : { at: 0, count: 0 };
}

module.exports = { getPool, filterPool, boardOf, cacheInfo, CACHE_FILE };
