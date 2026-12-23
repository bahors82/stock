'use strict';

/**
 * 公开日K数据拉取（新浪主源 / 腾讯备用） + 周期聚合。
 * 纯工具模块，依赖通过参数 ctx 传入（egg 的 ctx.curl），便于 service 复用。
 */

function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
// 北交所 920 段（2024 起新号段）按代码前缀强制识别，避免前端传错 market 导致拉不到数据
function prefixOf(code, market) {
  const c = String(code || '').trim();
  if (/^(920|4|8)/.test(c)) return 'bj';
  if (market === 'SH') return 'sh';
  if (market === 'BJ') return 'bj';
  return 'sz';
}

/** 拉取日K，返回 {close,open,high,low,volume,amount,dates} */
async function fetchDaily(ctx, code, market, days = 120) {
  code = String(code || '').trim();
  const prefix = prefixOf(code, market);
  const daysN = Math.min(500, Math.max(30, Number(days) || 120));

  // 主源：新浪
  try {
    const url = 'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData'
      + '?symbol=' + prefix + code + '&scale=240&ma=no&datalen=' + daysN;
    const res = await ctx.curl(url, {
      dataType: 'json', timeout: 12000,
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://finance.sina.com.cn' },
    });
    const rows = res.data;
    if (Array.isArray(rows) && rows.length) {
      const out = emptySeries();
      for (const r of rows) {
        out.dates.push(r.day);
        out.open.push(toNum(r.open));
        out.high.push(toNum(r.high));
        out.low.push(toNum(r.low));
        out.close.push(toNum(r.close));
        out.volume.push(toNum(r.volume));
        out.amount.push(toNum(r.volume) * toNum(r.close));
      }
      if (out.close.filter(v => v != null).length >= 20) return out;
    }
  } catch (e) { /* 降级备用源 */ }

  // 备用源：腾讯
  try {
    const url = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param='
      + prefix + code + ',day,,,' + daysN + ',qfq';
    const res = await ctx.curl(url, {
      dataType: 'text', timeout: 12000,
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://gu.qq.com/' },
    });
    const text = String(res.data || '');
    if (text.trim().startsWith('<!DOCTYPE') || text.indexOf('qfqday') === -1) return null;
    const json = JSON.parse(text);
    const node = json.data && json.data[prefix + code];
    const rows = (node && (node.qfqday || node.day)) || [];
    if (!rows.length) return null;
    const out = emptySeries();
    for (const r of rows) {
      out.dates.push(r[0]); out.open.push(toNum(r[1])); out.close.push(toNum(r[2]));
      out.high.push(toNum(r[3])); out.low.push(toNum(r[4])); out.volume.push(toNum(r[5]));
      out.amount.push(toNum(r[5]) * toNum(r[2]));
    }
    return out;
  } catch (e) { return null; }
}

function emptySeries() {
  return { close: [], open: [], high: [], low: [], volume: [], amount: [], dates: [] };
}

/**
 * 周期聚合：把日K合并为周K / 月K。
 * period: 'day' | 'week' | 'month'
 */
function aggregate(daily, period) {
  if (!daily || !daily.close.length || period === 'day') return daily;
  const out = emptySeries();
  let i = 0;
  const n = daily.close.length;
  while (i < n) {
    // 以自然周/月为界分组
    const date = daily.dates[i] || String(i);
    const key = bucketKey(date, period);
    let j = i;
    let o = daily.open[i], h = daily.high[i], l = daily.low[i];
    let vol = 0, amt = 0;
    while (j < n && bucketKey(daily.dates[j] || String(j), period) === key) {
      if (daily.high[j] != null) h = h == null ? daily.high[j] : Math.max(h, daily.high[j]);
      if (daily.low[j] != null) l = l == null ? daily.low[j] : Math.min(l, daily.low[j]);
      if (daily.close[j] != null) o = o == null ? daily.open[j] : o; // 开=组内首根
      vol += daily.volume[j] || 0;
      amt += daily.amount[j] || 0;
      j++;
    }
    out.dates.push(date);
    out.open.push(o); out.high.push(h); out.low.push(l);
    out.close.push(daily.close[j - 1]);
    out.volume.push(vol); out.amount.push(amt);
    i = j;
  }
  return out;
}

function bucketKey(dateStr, period) {
  const s = String(dateStr);
  if (period === 'month') return s.slice(0, 7);
  // 周：按 ISO 周序号聚合
  const d = new Date(s + 'T00:00:00');
  if (isNaN(d.getTime())) return s.slice(0, 10);
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((tmp - yearStart) / 86400000 + 1) / 7);
  return tmp.getUTCFullYear() + '-W' + week;
}

// ---------- 进程级K线缓存 ----------
// key 带自然日，跨日自动失效；TTL 到期也会失效。大幅减少重复选股时的网络请求。
const CACHE = new Map();
const DEFAULT_TTL = 10 * 60 * 1000; // 10分钟

function cacheKey(code, market, days, period = 'day') {
  const d = new Date().toISOString().slice(0, 10);
  return `${code}_${market || ''}_${days}_${period}_${d}`;
}
function cacheGet(key) {
  const it = CACHE.get(key);
  if (!it) return null;
  if (Date.now() - it.ts > it.ttl) { CACHE.delete(key); return null; }
  return it.data;
}
function cacheSet(key, data, ttl) {
  CACHE.set(key, { ts: Date.now(), ttl: ttl || DEFAULT_TTL, data });
}
function cacheClear() { const n = CACHE.size; CACHE.clear(); return n; }
function cacheInfo() {
  return { size: CACHE.size, ttlMs: DEFAULT_TTL };
}

module.exports = { fetchDaily, aggregate, cacheKey, cacheGet, cacheSet, cacheClear, cacheInfo };
