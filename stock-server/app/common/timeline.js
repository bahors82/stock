'use strict';

/**
 * 当日分时数据拉取（东方财富主源 / 腾讯备用）。
 * 返回统一结构：{ times, prices, avgPrices, volumes, highs, lows, preClose, date, name, source }
 * 纯工具模块，依赖通过 ctx.curl 传入。
 */

function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function parseJson(data) {
  if (!data) return null;
  if (typeof data === 'object' && !Buffer.isBuffer(data)) return data;
  const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
  try { return JSON.parse(text); } catch (e) { return null; }
}
// 北交所 920 段（2024 起新号段）按代码前缀强制识别
function prefixOf(code, market) {
  const c = String(code || '').trim();
  if (/^(920|4|8)/.test(c)) return 'bj';
  if (market === 'SH') return 'sh';
  if (market === 'BJ') return 'bj';
  return 'sz';
}

/** 拉取当日分时，失败返回 null */
async function fetchTimeline(ctx, code, market) {
  code = String(code || '').trim();
  const prefix = prefixOf(code, market);

  // 主源：东方财富 trends2（含价格/均价/分钟量/分钟高低）
  try {
    // 北交所 920 段东财 secid 亦用 0（无数据会自动降级腾讯）
    const secid = (prefix === 'sh' ? '1' : '0') + code;
    const url = 'https://push2his.eastmoney.com/api/qt/stock/trends2/get'
      + '?secid=' + secid
      + '&fields1=f1,f2,f3,f4,f5,f6,f7,f8'
      + '&fields2=f51,f52,f53,f54,f55,f56,f57,f58'
      + '&iscr=0&ndays=1';
    const res = await ctx.curl(url, {
      dataType: 'text', timeout: 10000,
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://quote.eastmoney.com/' },
    });
    const json = parseJson(res.data);
    const d = json && json.data;
    const rows = d && d.trends;
    if (Array.isArray(rows) && rows.length) {
      const out = {
        times: [], prices: [], avgPrices: [], volumes: [], highs: [], lows: [],
        preClose: toNum(d.preClose), date: '', name: d.name || '', source: 'eastmoney',
      };
      for (const row of rows) {
        const f = String(row).split(',');
        const time = String(f[0] || '');
        const price = toNum(f[2]);
        if (!time || price == null) continue;
        out.times.push(time.length >= 16 ? time.slice(11, 16) : time.slice(-5));
        if (!out.date) out.date = time.slice(0, 10);
        out.prices.push(price);
        out.highs.push(toNum(f[3]));
        out.lows.push(toNum(f[4]));
        out.volumes.push(toNum(f[5]) || 0);
        out.avgPrices.push(toNum(f[7]));
      }
      if (out.prices.length > 10) return out;
    }
  } catch (e) { /* 降级备用源 */ }

  // 备用源：腾讯分时（累计成交量需差分成分钟量）
  try {
    const url = 'https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=' + prefix + code;
    const res = await ctx.curl(url, {
      dataType: 'text', timeout: 10000,
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://gu.qq.com/' },
    });
    const json = parseJson(res.data);
    const node = json && json.data && json.data[prefix + code];
    const rows = node && node.data && node.data.data;
    if (!Array.isArray(rows) || rows.length < 10) return null;
    const qt = json.qt && json.qt[prefix + code];
    const out = {
      times: [], prices: [], avgPrices: [], volumes: [], highs: [], lows: [],
      preClose: qt && toNum(qt[4]), date: String((node.data && node.data.date) || ''),
      name: (qt && qt[1]) || '', source: 'tencent',
    };
    let prevVol = 0;
    for (const row of rows) {
      const f = String(row).trim().split(/\s+/);
      const time = String(f[0] || '');
      const price = toNum(f[1]);
      if (time.length !== 4 || price == null) continue;
      const cumVol = toNum(f[2]) || 0;
      const cumAmt = toNum(f[3]) || 0;
      out.times.push(time.slice(0, 2) + ':' + time.slice(2));
      out.prices.push(price);
      out.highs.push(price);
      out.lows.push(price);
      out.volumes.push(Math.max(0, cumVol - prevVol));
      prevVol = cumVol;
      out.avgPrices.push(cumVol > 0 ? Number((cumAmt / (cumVol * 100)).toFixed(3)) : null);
    }
    if (out.date.length === 8) out.date = out.date.slice(0, 4) + '-' + out.date.slice(4, 6) + '-' + out.date.slice(6, 8);
    return out.prices.length > 10 ? out : null;
  } catch (e) { return null; }
}

module.exports = { fetchTimeline };
