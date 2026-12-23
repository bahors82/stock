'use strict';

const { Service } = require('egg');
const fs = require('fs');
const path = require('path');

/**
 * 炒什么（板块主线）服务
 *
 * 回答「今天该炒什么」：
 *   1. 最强板块  → 板块涨幅第一（附强度排名、涨速、60日涨幅、领涨股）
 *   2. 今日主线  → 涨停家数最多的板块 + 龙一/龙二/龙三梯队
 *   3. 大盘异动  → 涨停时间轴，按板块聚合成「XX 异动拉升」
 *   4. 行业/概念板块排行 → 全量板块涨跌幅 + 领涨股
 *
 * 数据来源（均为公开接口）：
 *   1. 东方财富 push2 slist（spt=5）→ 全量板块行情
 *      涨跌幅 / 涨速 / 60日涨幅 / 主力净流入 / 领涨股
 *   2. 东方财富 push2 slist（spt=3）→ 个股所属板块，反查用于聚合涨停主线
 *   3. 东方财富 push2ex getTopicZTPool → 涨停池（连板数 / 首封时间）
 *   4. 东方财富 datacenter RPT_F10_CORETHEME_BOARDTYPE → 板块成分股
 *
 * 板块类型（行业 / 概念 / 地域）由 data/board_registry.json 给出，
 * 该文件由 scripts/build_board_registry.js 离线生成。
 *
 * 缓存：板块行情 60 秒（盘中变动快），涨停池 30 秒。
 */

const BOARD_TTL = 60 * 1000;
const POOL_TTL = 30 * 1000;
const REGISTRY_TTL = 12 * 3600 * 1000;
const SNAPSHOT_KEEP_DAYS = 7; // 快照最多保留一周（自然日）

const boardCache = new Map();
const poolCache = new Map();
const registryCache = new Map();
const linesCache = new Map();

// 主线 / 支线分析缓存（成分股查询较重，缓存 3 分钟）
const LINES_TTL = 3 * 60 * 1000;

// 主线 / 支线判定口径（前端展示用）
const LINE_CRITERIA = {
  score: '板块强度分 = 涨停家数×40 + 最高连板×8 + 板块涨幅×1.5 + 主力净流入(亿)×0.6 + 涨停封单额(亿)×0.4 + 涨停家数占比×20',
  main: '主线 = 强度分最高且达到最高分 78% 阈值、且满足「涨停≥2 家 或 存在连板」的题材（最多 2 条）',
  sub: '支线 = 有涨停但强度明显低于主线的题材（最多 6 条）',
  leader: '龙头 = 板块内连板最高者；同板数时取首封更早、封单更大者',
  middleArmy: '中军 = 板块成分股中未涨停的权重股：流通市值×60% + 成交额×30% + 涨幅×10% 综合排序取前 2',
};

// 按天快照目录：每次实时查询把结果落盘，之后可回看前几天的板块主线
const SNAPSHOT_DIR = path.join(__dirname, 'data', 'theme_snapshots');
// 主线 / 支线分析快照目录
const LINES_SNAPSHOT_DIR = path.join(__dirname, 'data', 'theme_lines_snapshots');

// 东财板块代码区间：地域 1~300，申万行业 420~500，其余为概念/特征
const BOARD_CODE_MAX = 2400;

// 特征板块（行情特征/交易特征，不是题材）——主线聚合时也要排除
const FEATURE_BOARD_RE = /首亏|首盈|连续亏损|连续盈利|近期新高|历史新高|百日新高|昨日|近期|股东户数|减持|增持|龙虎榜|高送转|预盈|预亏|股权转让|ST股|次新股|破净|高股息|机构重仓|社保|QFII|沪股通|深股通|融资融券|转融券|标普|富时|MSCI|道琼斯|沪深|中证|上证|深证|创业板|科创|北交|同花顺|东方财富|机构|基金|专精特新|独角兽|壳资源|破发|高负债|久不分红|多板|分红|送转|摘帽|摘星|举牌|收购|重组|参股|控股|分拆|并购|定增|可转债|转债|新股|超跌|题材|小盘股|中盘股|大盘股|低价股|高价股|高市净率|低市净率|股权分散|风险提示|微盘股|超低价|绩差股|微利股|高盈利|低价|次新|老股|预增|预减|扭亏|解禁|重仓|新进|增仓|减仓|资金前十|成交前十|密集调研|海外业务|风格|趋势股|反转股|外资背景|市盈率|增发|回购|控制权|金股|历史新低|创新高|昨涨停|科创板做市|中特估|红利|周期股|价值股|权重股|大盘成长|大盘价值|小盘成长|小盘价值|中盘成长|中盘价值|微盘精选|长期破净|行业龙头|沪企改革|央视50|HS300|深成500|上证50|上证180|创业成份|创业板综|上证380|深证100|茅指数|宁组合|GDR|养老金|证金|标准普尔|内贸流通|滨海新区|长江三角|京津冀|成渝|专精|IPO受益|B股|AB股|AH股/;
// 板块扫描并发
const SCAN_CONCURRENCY = 24;

function toNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 读取板块类型注册表（离线生成） */
function loadRegistry() {
  if (registryCache.get('data') && Date.now() - registryCache.get('time') < REGISTRY_TTL) {
    return registryCache.get('data');
  }
  let list = [];
  try {
    const file = path.join(__dirname, 'data', 'board_registry.json');
    list = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    list = [];
  }
  const map = new Map();
  list.forEach(b => map.set(b.code, b));
  registryCache.set('data', map);
  registryCache.set('time', Date.now());
  return map;
}

class StockThemeService extends Service {

  // ---------- 数据源 ----------

  /**
   * 扫描全量东财板块行情。
   * 用 spt=5 + secid=90.BKxxxx 逐个取板块快照，并发 24 时约 3 秒完成 1100+ 板块。
   */
  async fetchAllBoards() {
    const cached = boardCache.get('all');
    if (cached && Date.now() - cached.time < BOARD_TTL) return cached.data;

    // 过期但已有数据：先返回旧数据（stale-while-revalidate），后台静默刷新，
    // 避免用户为一次全量扫描（约 3 秒）阻塞首屏。
    if (cached && cached.data) {
      if (!cached.refreshing) {
        cached.refreshing = true;
        this.scanAllBoards().then((fresh) => {
          boardCache.set('all', { time: Date.now(), data: fresh });
        }).catch(() => {
          const c = boardCache.get('all');
          if (c) c.refreshing = false;
        });
      }
      return cached.data;
    }

    return this.scanAllBoards();
  }

  /**
   * 真正执行板块全量扫描（不走缓存判断）。
   */
  async scanAllBoards() {
    const registry = loadRegistry();
    const codes = [];
    for (let i = 1; i <= BOARD_CODE_MAX; i++) codes.push(`BK${String(i).padStart(4, '0')}`);

    const found = new Array(codes.length);
    let idx = 0;
    const workers = new Array(Math.min(SCAN_CONCURRENCY, codes.length)).fill(0).map(async () => {
      while (idx < codes.length) {
        const i = idx++;
        const board = await this.fetchBoardQuote(codes[i]).catch(() => null);
        if (board) found[i] = board;
      }
    });
    await Promise.all(workers);

    const all = found.filter(Boolean);
    const industries = [];
    const concepts = [];
    const regions = [];

    all.forEach(b => {
      // 注册表已剔除特征板块（昨日涨停 / 融资融券 / 机构重仓 等），
      // 此处只保留注册表内的板块，保证行业/概念/地域三类口径干净
      const meta = registry.get(b.code);
      if (!meta) return;
      const cat = meta.cat;
      const item = {
        code: b.code,
        name: b.name,
        type: cat === '行业' ? 'industry' : (cat === '地域' ? 'region' : 'concept'),
        cat,
        changePercent: b.changePercent,
        speed: b.speed,
        change60d: b.change60d,
        mainInflow: b.mainInflow,
        leader: b.leader,
        leaderChange: b.leaderChange,
      };
      if (item.type === 'industry') industries.push(item);
      else if (item.type === 'region') regions.push(item);
      else concepts.push(item);
    });

    const sortByChange = arr => arr.filter(b => b.changePercent != null).sort((a, b) => b.changePercent - a.changePercent);
    const data = {
      industries: sortByChange(industries),
      concepts: sortByChange(concepts),
      regions: sortByChange(regions),
      total: all.length,
      fetchedAt: Date.now(),
    };
    boardCache.set('all', { time: Date.now(), data });
    return data;
  }

  /** 单个板块快照（东财 push2 slist spt=5） */
  async fetchBoardQuote(code) {
    const url = 'https://push2.eastmoney.com/api/qt/slist/get'
      + `?spt=5&fltt=2&invt=2&fields=f12,f13,f14,f3,f22,f24,f62,f128,f140,f136`
      + `&secid=90.${code}&pn=1&pz=1&po=1`;
    const json = await this.fetchJson(url);
    const diff = json && json.data && json.data.diff;
    if (!diff) return null;
    const item = Array.isArray(diff) ? diff[0] : diff[Object.keys(diff)[0]];
    if (!item || !item.f14) return null;
    return {
      code: item.f12 || code,
      name: item.f14,
      changePercent: toNum(item.f3),
      speed: toNum(item.f22),
      change60d: toNum(item.f24),
      mainInflow: toNum(item.f62),
      leader: item.f128 || '',
      leaderChange: toNum(item.f136),
    };
  }

  /** 东财涨停池（含行业、连板数、首封时间）。date 为空用当天交易日 */
  async fetchLimitPool(date) {
    const reqDate = /^\d{8}$/.test(String(date || '')) ? String(date) : this.tradeDate();
    const cacheKey = `zt_${reqDate}`;
    const cached = poolCache.get(cacheKey);
    if (cached && Date.now() - cached.time < POOL_TTL) return cached.data;

    const url = 'https://push2ex.eastmoney.com/getTopicZTPool'
      + `?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=300`
      + `&sort=${encodeURIComponent('fbt:asc')}&date=${reqDate}&_=${Date.now()}`;
    const body = await this.fetchJson(url);
    const pool = body && body.data && body.data.pool;
    const list = Array.isArray(pool) ? pool : [];

    const data = {
      // 用请求日期作为数据日期：接口 qdate 始终返回当天，不能作为历史数据日期
      date: reqDate,
      total: (body && body.data && body.data.tc) || list.length,
      list: list.map(p => ({
        code: p.c,
        name: p.n,
        market: p.m === 1 ? 'SH' : 'SZ',
        price: (p.p || 0) / 1000,
        changePercent: p.zdp,
        amount: p.amount,
        boardCount: p.lbc || 1,
        firstTime: p.fbt,
        lastTime: p.lbt,
        industry: p.hybk || '',
        fund: p.fund,
        brokenCount: p.zbc || 0,
        floatCap: toNum(p.ltsz), // 流通市值（元）
        totalCap: toNum(p.tshare), // 总市值（元）
        turnover: toNum(p.hs), // 换手率 %
      })),
    };
    poolCache.set(cacheKey, { time: Date.now(), data });
    return data;
  }

  /**
   * 找到最近一个有涨停数据的交易日：从当天往前逐日回退（最多 7 天）。
   * 盘前/开盘初当天涨停池为空时，自动落到上一交易日（如周一回退到周五）。
   */
  async fetchLatestNonEmptyPool() {
    const today = this.tradeDate();
    for (let back = 0; back < 7; back++) {
      const d = this.shiftDate(today, -back);
      const pool = await this.fetchLimitPool(d).catch(() => null);
      if (pool && pool.list && pool.list.length > 0) {
        return { ...pool, requestedDate: today, isFallback: back > 0 };
      }
    }
    // 一周内都没有数据，返回当天空池
    const empty = await this.fetchLimitPool(today).catch(() => ({ date: today, total: 0, list: [] }));
    return { ...empty, requestedDate: today, isFallback: false };
  }

  /** 单只个股所属板块（东财口径，带板块涨跌幅与涨速） */
  async fetchStockBoards(code, market) {
    const m = market === 'SH' ? 1 : 0;
    const url = 'https://push2.eastmoney.com/api/qt/slist/get'
      + `?spt=3&fltt=2&invt=2&fields=f12,f13,f14,f3,f11,f22,f24,f62,f128,f140,f136`
      + `&secid=${m}.${code}&pn=1&pz=80&po=1`;
    const json = await this.fetchJson(url);
    const diff = json && json.data && json.data.diff;
    if (!diff) return [];
    const list = Array.isArray(diff) ? diff : Object.keys(diff).map(k => diff[k]);
    return list
      .filter(x => x && x.f12 && x.f14 && !FEATURE_BOARD_RE.test(x.f14))
      .map(x => ({
        code: x.f12,
        name: x.f14,
        changePercent: toNum(x.f3),
        speed: toNum(x.f22),
        change5m: toNum(x.f11),
        change60d: toNum(x.f24),
        mainInflow: toNum(x.f62),
        leader: x.f128 || '',
        leaderCode: x.f140 || '',
        leaderChange: toNum(x.f136),
      }));
  }

  /**
   * 反查涨停股所属板块 → 聚合出「今日主线」「大盘异动」的板块口径
   * cacheKey 用于区分不同交易日的数据，避免历史与当天互相污染
   */
  async aggregateBoards(zList, cacheKey) {
    const key = cacheKey ? `agg_${cacheKey}` : 'agg';
    // 涨停池 30 秒一刷新，反查结果按同一节奏缓存，避免每次请求都重跑 80 次反查
    const cached = poolCache.get(key);
    if (cached && Date.now() - cached.time < POOL_TTL) return cached.data;

    const target = zList.slice(0, 80);
    const perStock = new Array(target.length);
    let idx = 0;
    const limit = 8;
    const workers = new Array(Math.min(limit, target.length)).fill(0).map(async () => {
      while (idx < target.length) {
        const i = idx++;
        const s = target[i];
        const boards = await this.fetchStockBoards(s.code, s.market).catch(() => []);
        perStock[i] = { stock: s, boards };
      }
    });
    await Promise.all(workers);

    const boardMap = new Map();
    perStock.forEach(({ stock, boards }) => {
      (boards || []).forEach(b => {
        if (!boardMap.has(b.code)) {
          boardMap.set(b.code, {
            code: b.code, name: b.name, changePercent: b.changePercent,
            speed: b.speed, change5m: b.change5m, change60d: b.change60d,
            mainInflow: b.mainInflow, leader: b.leader, leaderCode: b.leaderCode,
            leaderChange: b.leaderChange, limitUpCount: 0, maxBoard: 0, stocks: [],
          });
        }
        const agg = boardMap.get(b.code);
        agg.limitUpCount++;
        if ((stock.boardCount || 1) > agg.maxBoard) agg.maxBoard = stock.boardCount || 1;
        agg.stocks.push({
          code: stock.code, name: stock.name, market: stock.market,
          boardCount: stock.boardCount, price: stock.price,
          changePercent: stock.changePercent, firstTime: stock.firstTime,
          lastTime: stock.lastTime, amount: stock.amount,
          fund: stock.fund, floatCap: stock.floatCap, totalCap: stock.totalCap,
          turnover: stock.turnover, industry: stock.industry,
        });
      });
    });

    const boards = Array.from(boardMap.values());
    boards.forEach(b => {
      b.stocks.sort((x, y) => (y.boardCount - x.boardCount) || ((y.firstTime || 0) - (x.firstTime || 0)));
      b.leaders = b.stocks.slice(0, 3).map(s => ({
        code: s.code, name: s.name, market: s.market, boardCount: s.boardCount,
        price: s.price, changePercent: s.changePercent,
      }));
      if (!b.leader && b.stocks[0]) {
        b.leader = b.stocks[0].name;
        b.leaderCode = b.stocks[0].code;
        b.leaderChange = b.stocks[0].changePercent;
      }
    });
    poolCache.set(key, { time: Date.now(), data: boards });
    return boards;
  }

  // ---------- 聚合 ----------

  /**
   * 炒什么主接口
   *
   * 跨天规则（重要）：
   *   1. 请求日期已有快照 → 直接返回该快照，绝不重新抓取覆盖（用户已有数据优先）；
   *   2. 请求日期是历史日且没有快照 → 按该日涨停池重建，行情类字段标记为不可信，不落盘；
   *   3. 未指定日期 / 当天：实时构建；若涨停池回退到历史日，优先用那一日的快照，不覆盖；
   *   4. 只有「行情日期 == 数据日期」的当天数据才允许写入快照。
   */
  async theme(query = {}) {
    const reqDate = String(query.date || '').trim();
    const today = this.tradeDate();

    // ---- 指定历史日期：只读快照 ----
    if (reqDate && /^\d{8}$/.test(reqDate) && reqDate !== today) {
      const dates = this.listSnapshotDates();
      const snap = this.readSnapshot(reqDate);
      if (snap) {
        return {
          code: 1,
          data: { ...this.sanitizeSnapshot(snap), fromSnapshot: true, availableDates: dates },
        };
      }
      // 无快照：按该日涨停池重建（不落盘，避免污染历史）
      const rebuilt = await this.buildThemeForDate(reqDate).catch(() => null);
      if (rebuilt) {
        return { code: 1, data: { ...rebuilt, fromSnapshot: false, availableDates: dates } };
      }
      return {
        code: 1,
        data: {
          date: reqDate, fromSnapshot: true, availableDates: dates, empty: true,
          strongest: null, mainLines: [], moves: [],
          industries: [], concepts: [], regions: [], limitUpTotal: 0,
        },
      };
    }

    // ---- 当天 / 未指定日期：实时构建 ----
    const result = await this.buildTheme();
    const dataDate = /^\d{8}$/.test(String(result.date)) ? String(result.date) : today;

    // 跨天回退（涨停池还是上一交易日的）：优先用那一日已有的快照，不拿新查的数据覆盖
    if (dataDate !== today) {
      const dates = this.listSnapshotDates();
      const snap = this.readSnapshot(dataDate);
      if (snap) {
        return {
          code: 1,
          data: { ...this.sanitizeSnapshot(snap), fromSnapshot: true, availableDates: dates },
        };
      }
      // 该日没有快照：返回回退数据（行情字段已清空），不落盘
      return { code: 1, data: { ...result, fromSnapshot: false, availableDates: dates } };
    }

    // 当天数据：允许覆盖当天快照（盘中行情会变化）
    this.writeSnapshot(today, result);
    const dates = this.listSnapshotDates();
    return { code: 1, data: { ...result, fromSnapshot: false, availableDates: dates } };
  }

  /**
   * 读取快照后的清洗
   *
   * 老快照 / 跨天拼装出来的快照里，板块行情（涨幅、涨速、主力、领涨股）并不是该日的真实值，
   * 这类字段一律清空，避免展示 0.00% 这类假数据；涨停口径（家数、连板、龙头、异动）仍然可用。
   */
  sanitizeSnapshot(snap) {
    if (!snap) return snap;
    const trusted = this.snapshotQuotesTrusted(snap.date, snap._savedAt, snap.quotesDate);
    if (trusted) {
      const ok = { ...snap };
      delete ok._savedAt;
      return ok; // 行情与日期一致，无需处理
    }

    const strip = b => this.stripBoardQuotes(b);
    const resort = arr => arr.slice().sort((a, b) => (b.limitUpCount || 0) - (a.limitUpCount || 0));

    const industries = resort((snap.industries || []).map(strip));
    const concepts = resort((snap.concepts || []).map(strip));
    const regions = resort((snap.regions || []).map(strip));
    [ industries, concepts, regions ].forEach(list => list.forEach((b, i) => { b.strengthRank = i + 1; }));

    // 最强板块：涨幅不可信 → 按涨停家数 / 最高连板选
    const all = [ ...industries, ...concepts ];
    let strongest = snap.strongest ? strip(snap.strongest) : null;
    if (all.length) {
      const pick = all.reduce((a, b) => {
        if (!a) return b;
        if ((b.limitUpCount || 0) !== (a.limitUpCount || 0)) {
          return (b.limitUpCount || 0) > (a.limitUpCount || 0) ? b : a;
        }
        return (b.maxBoard || 0) > (a.maxBoard || 0) ? b : a;
      }, null);
      // 涨停明细与领涨股从 mainLines 里找回（mainLines 保留了当日的涨停成员）
      const hit = (snap.mainLines || []).find(m => m.code === pick.code);
      const members = (hit && hit.members) || [];
      const top = members.slice().sort((a, b) => (b.boardCount || 1) - (a.boardCount || 1))[0];
      strongest = {
        ...pick,
        limitUpStocks: members,
        leader: top ? top.name : '',
        leaderCode: top ? top.code : '',
        leaderChange: top ? top.changePercent : null,
        leaderMarket: top ? top.market : null,
      };
    }

    const out = {
      ...snap,
      quotesStale: true,
      industries,
      concepts,
      regions,
      strongest,
      mainLines: (snap.mainLines || []).map(m => ({
        ...m,
        changePercent: null,
        speed: null,
        mainInflow: null,
      })),
    };
    delete out._savedAt;
    return out;
  }

  /**
   * 主线 / 支线分析
   *
   * 量化口径：
   *   板块强度分 = 涨停家数×40 + 最高连板×8 + 板块涨幅×1.5 + 主力净流入(亿)×0.6
   *                + 涨停封单额(亿)×0.4 + 涨停家数占比×20
   *   主线：强度分最高且达到阈值（涨停≥2家 或 有连板）的板块，通常 1~2 条
   *   支线：有涨停但强度明显低于主线的题材
   *   龙头：板块内连板最高者；同板数时取首封最早、封单最大者
   *   中军：板块内市值大、成交活跃、涨幅跟随但未涨停的权重股（机构票）
   */
  async analyzeLines(query = {}) {
    const reqDate = String(query.date || '').trim();
    const today = this.tradeDate();

    // 历史日期：读当日快照；无快照则按该日涨停池重算并落盘
    if (reqDate && /^\d{8}$/.test(reqDate) && reqDate !== today) {
      const snap = this.readLinesSnapshot(reqDate);
      if (snap) {
        return { code: 1, data: { ...this.sanitizeLines(snap), date: reqDate, fromSnapshot: true } };
      }
      try {
        return await this.buildLinesForDate(reqDate);
      } catch (e) {
        this.ctx.logger.warn('[stock_theme.analyzeLines] 历史重算失败 %s: %s', reqDate, e.message);
        return { code: 1, data: { date: reqDate, fromSnapshot: true, empty: true, mainLines: [], subLines: [] } };
      }
    }

    const cached = linesCache.get('data');
    if (cached && Date.now() - cached.time < LINES_TTL) {
      return { code: 1, data: { ...cached.data, fromSnapshot: false } };
    }

    try {
      const data = await this.buildLines();
      linesCache.set('data', { time: Date.now(), data });
      const snapDate = /^\d{8}$/.test(String(data.date)) ? data.date : today;

      // 跨天回退：那一日已有快照就绝不覆盖（用户数据优先）
      if (snapDate !== today) {
        const snap = this.readLinesSnapshot(snapDate);
        if (snap) {
          return { code: 1, data: { ...this.sanitizeLines(snap), date: snapDate, fromSnapshot: true } };
        }
        // 该日没有快照：返回回退结果，不落盘
        return { code: 1, data: { ...data, fromSnapshot: false } };
      }

      // 当天数据：允许覆盖当天快照
      this.writeLinesSnapshot(snapDate, data);
      return { code: 1, data: { ...data, fromSnapshot: false } };
    } catch (e) {
      this.ctx.logger.warn('[stock_theme.analyzeLines] %s', e.message);
      if (cached) return { code: 1, data: { ...cached.data, fromSnapshot: false } };
      return { code: -1, msg: '主线分析失败：' + e.message };
    }
  }

  /**
   * 读取主线快照后的清洗：跨天拼装的快照里板块涨幅/主力属于「今天」，清空
   */
  sanitizeLines(snap) {
    if (!snap) return snap;
    const trusted = this.snapshotQuotesTrusted(snap.date, snap._savedAt, snap.quotesDate);
    if (trusted) {
      const ok = { ...snap };
      delete ok._savedAt;
      return ok;
    }
    const strip = l => ({
      ...l,
      changePercent: null,
      speed: null,
      mainInflow: null,
      middleArmy: l.middleArmy ? { ...l.middleArmy, changePercent: null, amount: null } : null,
      middleArmies: (l.middleArmies || []).map(x => ({ ...x, changePercent: null, amount: null })),
    });
    const out = {
      ...snap,
      quotesStale: true,
      mainLines: (snap.mainLines || []).map(strip),
      subLines: (snap.subLines || []).map(strip),
    };
    delete out._savedAt;
    return out;
  }

  /**
   * 历史日期的主线分析：按该日涨停池重算（涨停池支持按日回溯约 3 周），
   * 算完落盘，后续直接读快照。
   */
  async buildLinesForDate(date) {
    const pool = await this.fetchLimitPool(date).catch(() => ({ date, total: 0, list: [] }));
    if (!pool.list || !pool.list.length) {
      return { code: 1, data: { date, fromSnapshot: false, empty: true, mainLines: [], subLines: [] } };
    }
    const data = await this.buildLines({ pool, poolKey: `zt_${date}` });
    this.writeLinesSnapshot(date, data);
    return { code: 1, data: { ...data, date, fromSnapshot: false, historicalRebuild: true } };
  }

  /** 实时构建主线 / 支线结构 */
  async buildLines(opts = {}) {
    const pool = opts.pool || await this.fetchLatestNonEmptyPool().catch(() => ({ date: '', total: 0, list: [], isFallback: false }));
    const ztList = pool.list || [];
    const today = this.tradeDate();
    const dataDate = /^\d{8}$/.test(String(pool.date)) ? String(pool.date) : today;
    // 跨天：涨停池是历史日的，板块行情只有「此刻」的值
    const crossDay = dataDate !== today;

    const boards = await this.fetchAllBoards().catch(() => ({ industries: [], concepts: [], regions: [], total: 0 }));
    const emBoardsRaw = await this.aggregateBoards(ztList, opts.poolKey || (crossDay ? dataDate : null)).catch(() => []);
    // 跨天时清空板块行情，避免用今天的涨幅/主力给历史日打分
    const emBoards = crossDay ? emBoardsRaw.map(b => this.stripBoardQuotes(b)) : emBoardsRaw;

    // 板块行情表：code → {涨幅, 主力净流入, 涨速}
    const quoteMap = new Map();
    [ ...(boards.industries || []), ...(boards.concepts || []) ].forEach(b => {
      quoteMap.set(b.code, {
        changePercent: crossDay ? null : b.changePercent,
        speed: crossDay ? null : b.speed,
        mainInflow: crossDay ? null : b.mainInflow,
        change60d: crossDay ? null : b.change60d,
        type: b.type,
        cat: b.cat,
      });
    });

    const totalLimitUp = Math.max(1, ztList.length);

    // ---- 逐板块打分 ----
    const scored = emBoards
      .filter(b => b.limitUpCount > 0)
      .map(b => {
        const q = quoteMap.get(b.code) || {};
        const changePercent = b.changePercent != null ? b.changePercent : q.changePercent;
        const mainInflow = b.mainInflow != null ? b.mainInflow : q.mainInflow;
        // 板块内涨停股的封单总额（亿）
        const fundSum = (b.stocks || []).reduce((s, x) => s + (x.fund || 0), 0) / 1e8;
        const ratio = b.limitUpCount / totalLimitUp; // 涨停家数占比
        const score =
          b.limitUpCount * 40
          + b.maxBoard * 8
          + (changePercent || 0) * 1.5
          + (mainInflow || 0) / 1e8 * 0.6
          + fundSum * 0.4
          + ratio * 20;
        return {
          ...b,
          changePercent: changePercent != null ? changePercent : null,
          mainInflow: mainInflow != null ? mainInflow : null,
          speed: q.speed != null ? q.speed : (b.speed != null ? b.speed : null),
          type: q.type || 'concept',
          cat: q.cat || '概念',
          ratio,
          fundSum,
          score: +score.toFixed(2),
        };
      })
      .sort((a, b) => (b.score - a.score)
        || (b.limitUpCount - a.limitUpCount)
        || (b.maxBoard - a.maxBoard));

    // ---- 主线：强度分最高者（分数接近的并列主线） ----
    const top = scored[0];
    const mainLines = [];
    const subLines = [];
    if (top) {
      // 主线阈值：最高分的 78%（取 62% 时支线与主线分数过于接近，分层不明显）
      const threshold = Math.max(20, top.score * 0.78);
      for (const b of scored) {
        const isMain = mainLines.length < 2
          && b.score >= threshold
          && (b.limitUpCount >= 2 || b.maxBoard >= 2);
        if (isMain) mainLines.push(b);
        else if (b.limitUpCount >= 1 && subLines.length < 6) subLines.push(b);
      }
      // 主线不足 1 条时，强制取最强的一条
      if (!mainLines.length) mainLines.push(top);
    }

    // ---- 龙头 / 中军 ----
    const decorate = async (b) => {
      const members = await this.fetchBoardMembers(b.code).catch(() => []);
      return this.decorateBoard(b, members);
    };

    const mainDecorated = await Promise.all(mainLines.map(decorate));
    const subDecorated = await Promise.all(subLines.map(decorate));

    const pack = (b, rank, tier) => {
      const leaders = (b.leaders || []).map((l, i) => ({
        role: [ '龙一', '龙二', '龙三' ][i] || `龙${i + 1}`,
        code: l.code, name: l.name, market: l.market,
        boardCount: l.boardCount, changePercent: l.changePercent,
        firstTime: l.firstTime != null ? this.formatTime(l.firstTime) : null,
        fund: l.fund, amount: l.amount,
        floatCap: l.floatCap, totalCap: l.totalCap,
        reason: l.reason,
      }));
      // 跨天时中军来自实时行情，涨幅/成交额不是当日的值 → 清空
      const army = crossDay
        ? { ...(b.middleArmy || {}), changePercent: null, amount: null }
        : b.middleArmy;
      const armies = crossDay
        ? (b.middleArmies || []).map(x => ({ ...x, changePercent: null, amount: null }))
        : (b.middleArmies || []);
      return {
        code: b.code,
        name: b.name,
        type: b.type,
        cat: b.cat,
        tier,
        rank,
        score: b.score,
        changePercent: b.changePercent,
        speed: b.speed,
        mainInflow: b.mainInflow,
        limitUpCount: b.limitUpCount,
        maxBoard: b.maxBoard,
        ratio: +(b.ratio * 100).toFixed(1),
        fundSum: +b.fundSum.toFixed(2),
        leader: leaders[0] || null,
        leaders,
        middleArmy: army || null,
        middleArmies: armies,
        stocks: (b.stocks || []).slice(0, 12).map(s => ({
          code: s.code, name: s.name, market: s.market,
          boardCount: s.boardCount, changePercent: s.changePercent,
          firstTime: s.firstTime != null ? this.formatTime(s.firstTime) : null,
          fund: s.fund, amount: s.amount, floatCap: s.floatCap,
        })),
        memberCount: b.memberCount,
      };
    };

    return {
      date: dataDate,
      quotesDate: today,
      quotesStale: crossDay,
      isFallback: !!pool.isFallback || crossDay,
      updatedAt: Date.now(),
      limitUpTotal: pool.total,
      mainLines: mainDecorated.map((b, i) => pack(b, i + 1, 'main')),
      subLines: subDecorated.map((b, i) => pack(b, i + 1, 'sub')),
      criteria: LINE_CRITERIA,
    };
  }

  /**
   * 给板块打上「龙头 / 中军」标签
   * 龙头：连板最高 → 同板数取首封早、封单大
   * 中军：非涨停的成分股中，市值大 + 成交额大 + 涨幅跟随板块（未涨停）
   */
  decorateBoard(board, members) {
    const stocks = (board.stocks || []).slice().sort((a, b) => {
      if ((b.boardCount || 1) !== (a.boardCount || 1)) return (b.boardCount || 1) - (a.boardCount || 1);
      // 同板数：首封早的更强（firstTime 数值小 = 早）
      const fa = a.firstTime || 999999;
      const fb = b.firstTime || 999999;
      if (fa !== fb) return fa - fb;
      return (b.fund || 0) - (a.fund || 0);
    });

    const leaders = stocks.slice(0, 3).map((s, i) => ({
      code: s.code, name: s.name, market: s.market,
      boardCount: s.boardCount, changePercent: s.changePercent,
      firstTime: s.firstTime, fund: s.fund, amount: s.amount,
      floatCap: s.floatCap, totalCap: s.totalCap,
      reason: i === 0
        ? `${s.boardCount || 1}板 · ${s.firstTime ? this.formatTime(s.firstTime) : '--:--'} 封板${s.fund ? ` · 封单 ${(s.fund / 1e8).toFixed(2)} 亿` : ''}`
        : `${s.boardCount || 1}板 · ${s.firstTime ? this.formatTime(s.firstTime) : '--:--'} 封板`,
    }));

    // ---- 中军：板块成分股（非涨停）中找市值大、成交活跃、涨幅跟随的权重股 ----
    const limitUpCodes = new Set(stocks.map(s => s.code));
    const boardChange = board.changePercent || 0;
    const cands = (members || [])
      .filter(m => m && m.code && !limitUpCodes.has(m.code))
      .filter(m => m.changePercent != null && m.changePercent > 0)
      .filter(m => m.floatCap != null && m.floatCap > 0);
    // 涨幅跟随板块（不低于板块涨幅的 40%），但不能是涨停
    const follows = cands.filter(m => m.changePercent <= 9.8
      && m.changePercent >= boardChange * 0.4);
    const pool = follows.length >= 2 ? follows : cands;
    const maxCap = Math.max(...pool.map(m => m.floatCap || 0), 1);
    const maxAmt = Math.max(...pool.map(m => m.amount || 0), 1);
    const ranked = pool.map(m => ({
      code: m.code, name: m.name, market: m.market,
      changePercent: m.changePercent, amount: m.amount,
      floatCap: m.floatCap, totalCap: m.totalCap, turnover: m.turnover,
      // 权重股评分：市值 60% + 成交额 30% + 涨幅 10%
      score: (m.floatCap || 0) / maxCap * 60
        + (m.amount || 0) / maxAmt * 30
        + Math.min(Math.max(m.changePercent, 0), 10) * 1,
    })).sort((a, b) => b.score - a.score);

    const middleArmies = ranked.slice(0, 2).map(m => ({
      code: m.code, name: m.name, market: m.market,
      changePercent: m.changePercent,
      amount: m.amount,
      floatCap: m.floatCap,
      totalCap: m.totalCap,
      turnover: m.turnover,
      reason: `流通市值 ${m.floatCap ? (m.floatCap / 1e8).toFixed(0) : '--'} 亿`
        + ` · 成交额 ${m.amount ? (m.amount / 1e8).toFixed(1) : '--'} 亿`
        + ` · 涨幅 ${m.changePercent}%`,
    }));

    return {
      ...board,
      leaders,
      middleArmy: middleArmies[0] || null,
      middleArmies,
      memberCount: (members || []).length,
    };
  }

  /**
   * 清空板块行情字段
   * 板块涨幅/涨速/主力净流入/领涨股都来自实时接口，跨天时属于「今天」，
   * 放到历史日期里就是错的数据，这里一律置空（前端显示为 --）。
   */
  stripBoardQuotes(b) {
    if (!b) return b;
    return {
      ...b,
      changePercent: null,
      speed: null,
      change60d: null,
      mainInflow: null,
      leader: '',
      leaderCode: '',
      leaderChange: null,
    };
  }

  /** 批量清空三类板块的行情字段 */
  stripBoardsQuotes(boards) {
    const strip = arr => (arr || []).map(b => this.stripBoardQuotes(b));
    return {
      industries: strip(boards && boards.industries),
      concepts: strip(boards && boards.concepts),
      regions: strip(boards && boards.regions),
      total: (boards && boards.total) || 0,
    };
  }

  /**
   * 实时构建主题数据（原 theme 主体）
   *
   * 跨天保护：
   *   涨停池有真实日期，板块行情只有「此刻」的值。
   *   当数据日期 != 今天时，板块行情不能冒充该日数据 —— 优先复用该日已有快照
   *   里的行情；没有就把涨幅类字段清空（quotesStale），避免出现 0.00% 这种假数据。
   */
  async buildTheme(opts = {}) {
    const pool = opts.pool || await this.fetchLatestNonEmptyPool()
      .catch(() => ({ date: '', total: 0, list: [], isFallback: false }));

    const ztList = pool.list || [];
    const today = this.tradeDate();
    const dataDate = /^\d{8}$/.test(String(pool.date)) ? String(pool.date) : today;
    const crossDay = dataDate !== today;

    const rawBoards = await this.fetchAllBoards()
      .catch(() => ({ industries: [], concepts: [], regions: [], total: 0 }));

    // ---- 板块行情来源：当天用实时；跨天优先用该日快照 ----
    let boards = rawBoards;
    let quotesDate = today;
    if (crossDay) {
      const snap = this.readSnapshot(dataDate);
      if (snap && this.snapshotQuotesTrusted(dataDate, snap._savedAt, snap.quotesDate)) {
        // 该日快照本身行情与日期一致，可直接复用
        boards = {
          industries: snap.industries || [],
          concepts: snap.concepts || [],
          regions: snap.regions || [],
          total: snap.total || 0,
        };
        quotesDate = dataDate;
      } else {
        // 没有可信快照：行情清空，绝不用今天的实时值冒充历史
        boards = this.stripBoardsQuotes(rawBoards);
      }
    }

    // ---- 反查涨停股所属板块 → 板块口径的主线 / 异动 ----
    const emBoardsRaw = await this.aggregateBoards(ztList, opts.poolKey || (crossDay ? dataDate : null)).catch(() => []);
    const emBoards = quotesDate === dataDate
      ? emBoardsRaw
      : emBoardsRaw.map(b => this.stripBoardQuotes(b));

    // 按涨停家数排主线；家数相同按最高连板数、板块涨幅
    const mainLines = emBoards
      .filter(b => b.limitUpCount > 0)
      .sort((a, b) => (b.limitUpCount - a.limitUpCount)
        || (b.maxBoard - a.maxBoard)
        || ((b.changePercent || 0) - (a.changePercent || 0)))
      .slice(0, 8)
      .map(b => ({
        code: b.code,
        name: b.name,
        type: 'eastmoney',
        changePercent: b.changePercent,
        speed: b.speed,
        limitUpCount: b.limitUpCount,
        maxBoard: b.maxBoard,
        leaders: b.leaders,
        mainInflow: b.mainInflow,
        members: b.stocks.slice(0, 12),
      }));

    // ---- 回填涨停家数 ----
    const emByCode = new Map(emBoards.map(b => [b.code, b]));
    const attach = arr => arr.map(b => {
      const hit = emByCode.get(b.code);
      if (!hit) return b;
      return { ...b, limitUpCount: hit.limitUpCount, maxBoard: hit.maxBoard };
    });
    let industries = attach(boards.industries || []);
    let concepts = attach(boards.concepts || []);
    let regions = attach(boards.regions || []);

    // 行情不可信时（跨天），板块排行改按涨停家数排序，避免按假涨幅排名
    if (quotesDate !== dataDate) {
      const byLimitUp = arr => arr.slice().sort((a, b) => (b.limitUpCount || 0) - (a.limitUpCount || 0));
      industries = byLimitUp(industries);
      concepts = byLimitUp(concepts);
      regions = byLimitUp(regions);
    }

    // 强度排名（涨幅在同类别中的位次）
    industries.forEach((b, i) => { b.strengthRank = i + 1; });
    concepts.forEach((b, i) => { b.strengthRank = i + 1; });
    regions.forEach((b, i) => { b.strengthRank = i + 1; });

    const allBoards = [ ...industries, ...concepts ];
    // 最强板块：优先按涨幅；涨幅不可信时退化为按涨停家数 / 最高连板
    const strongest = allBoards.length ? allBoards.reduce((a, b) => {
      if (a == null) return b;
      const ac = a.changePercent != null ? a.changePercent : null;
      const bc = b.changePercent != null ? b.changePercent : null;
      if (ac != null && bc != null && bc !== ac) return bc > ac ? b : a;
      if (ac != null && bc == null) return a;
      if (ac == null && bc != null) return b;
      if ((b.limitUpCount || 0) !== (a.limitUpCount || 0)) {
        return (b.limitUpCount || 0) > (a.limitUpCount || 0) ? b : a;
      }
      return (b.maxBoard || 0) > (a.maxBoard || 0) ? b : a;
    }, null) : null;
    const strongestHit = strongest ? emByCode.get(strongest.code) : null;
    const strongestLeader = strongestHit && strongestHit.stocks
      ? strongestHit.stocks.find(s => s.code === strongest.leaderCode) : null;

    // ---- 大盘异动：按首封时间轴聚合 ----
    const moves = this.buildMoves(ztList, emBoards);

    return {
      date: dataDate,
      quotesDate,
      quotesStale: quotesDate !== dataDate,
      isFallback: !!pool.isFallback || crossDay,
      updatedAt: Date.now(),
      strongest: strongest ? {
        code: strongest.code,
        name: strongest.name,
        type: strongest.type,
        cat: strongest.cat,
        changePercent: strongest.changePercent,
        speed: strongest.speed,
        change60d: strongest.change60d,
        strengthRank: strongest.strengthRank,
        rankTotal: strongest.type === 'industry' ? industries.length : concepts.length,
        limitUpCount: strongest.limitUpCount,
        limitUpStocks: strongestHit ? strongestHit.stocks : [],
        leader: strongest.leader,
        leaderCode: strongest.leaderCode,
        leaderMarket: strongestLeader ? strongestLeader.market : null,
        leaderChange: strongest.leaderChange,
        mainInflow: strongest.mainInflow,
      } : null,
      mainLines,
      moves,
      industries,
      concepts,
      regions,
      total: boards.total,
      limitUpTotal: pool.total,
    };
  }

  /**
   * 指定历史日期重建（涨停口径取该日，板块行情不可信则清空）
   */
  async buildThemeForDate(date) {
    const pool = await this.fetchLimitPool(date).catch(() => ({ date, total: 0, list: [] }));
    if (!pool.list || !pool.list.length) {
      return {
        date, quotesDate: this.tradeDate(), quotesStale: true, isFallback: true,
        empty: true, strongest: null, mainLines: [], moves: [],
        industries: [], concepts: [], regions: [], limitUpTotal: 0,
      };
    }
    const result = await this.buildTheme({ pool, poolKey: `zt_${date}` });
    return { ...result, date };
  }

  /**
   * 大盘异动：把涨停个股按「首封时间 + 板块」聚合成异动事件流
   */
  buildMoves(ztList, emBoards) {
    // 个股 → 所属板块（用于给异动事件打板块标签）
    const stockBoards = new Map();
    const boardMeta = new Map();
    emBoards.forEach(b => {
      boardMeta.set(b.name, { name: b.name, changePercent: b.changePercent, speed: b.speed });
      (b.stocks || []).forEach(s => {
        if (!stockBoards.has(s.code)) stockBoards.set(s.code, []);
        stockBoards.get(s.code).push(b.name);
      });
    });

    const events = [];
    ztList.forEach(s => {
      if (!s.firstTime) return;
      const boards = stockBoards.get(s.code) || [];
      events.push({
        time: this.formatTime(s.firstTime),
        timeRaw: s.firstTime,
        sector: boards[0] || s.industry || '',
        boards: boards.slice(0, 4).map(n => boardMeta.get(n) || { name: n, changePercent: null, speed: null }),
        code: s.code,
        name: s.name,
        market: s.market,
        boardCount: s.boardCount,
        changePercent: s.changePercent,
      });
    });
    events.sort((a, b) => (b.timeRaw - a.timeRaw));

    // 相邻数分钟内同板块合并成一条「板块异动」
    const merged = [];
    events.forEach(e => {
      const prev = merged[merged.length - 1];
      if (prev && prev.sector === e.sector && Math.abs(prev.timeRaw - e.timeRaw) <= 300) {
        prev.stocks.push({ code: e.code, name: e.name, market: e.market, changePercent: e.changePercent });
        prev.count++;
        const seen = new Set(prev.boards.map(b => b.name));
        e.boards.forEach(b => { if (!seen.has(b.name)) { seen.add(b.name); prev.boards.push(b); } });
        prev.boards = prev.boards.slice(0, 4);
        return;
      }
      merged.push({
        time: e.time,
        timeRaw: e.timeRaw,
        sector: e.sector,
        boards: e.boards,
        count: 1,
        stocks: [ { code: e.code, name: e.name, market: e.market, changePercent: e.changePercent } ],
      });
    });
    return merged.slice(0, 30);
  }

  /**
   * 板块成分股（点击板块查看）
   */
  async boardStocks(query = {}) {
    const code = String(query.code || '').trim().toUpperCase();
    if (!/^BK\d{4}$/.test(code)) return { code: -1, msg: '板块代码格式不正确' };
    const list = await this.fetchBoardMembers(code).catch(() => []);
    return { code: 1, data: list };
  }

  /** 板块成分股（东财 F10） */
  async fetchBoardMembers(code) {
    const url = 'https://datacenter.eastmoney.com/securities/api/data/get'
      + `?type=RPT_F10_CORETHEME_BOARDTYPE&sty=ALL`
      + `&filter=${encodeURIComponent(`(NEW_BOARD_CODE="${code}")`)}`
      + '&p=1&ps=200&source=HSF10&client=PC'
      + '&columns=SECURITY_CODE%2CSECURITY_NAME_ABBR%2CBOARD_NAME';
    const json = await this.fetchJson(url);
    const rows = json && json.result && json.result.data;
    if (!Array.isArray(rows)) return [];

    // 叠加实时行情（腾讯行情一次可取多只）
    const codes = rows.map(r => r.SECURITY_CODE).filter(Boolean);
    const quotes = await this.fetchQuotes(codes);

    const seen = new Set();
    const data = [];
    rows.forEach(r => {
      const c = r.SECURITY_CODE;
      if (!c || seen.has(c)) return;
      seen.add(c);
      const q = quotes[c] || {};
      const mkt = q.market || (/^(920|4|8)/.test(c) ? 'BJ' : (/^(6|9)/.test(c) ? 'SH' : 'SZ'));
      data.push({
        code: c,
        name: r.SECURITY_NAME_ABBR,
        market: mkt,
        price: q.price,
        changePercent: q.changePercent,
        amount: q.amount,
        turnover: q.turnover,
        floatCap: q.floatCap,
        totalCap: q.totalCap,
      });
    });
    data.sort((a, b) => (b.changePercent || -99) - (a.changePercent || -99));
    return data;
  }

  /** 腾讯行情批量取价（自动分批，每批 60 只） */
  async fetchQuotes(codes) {
    const out = {};
    const uniq = Array.from(new Set((codes || []).filter(Boolean)));
    if (!uniq.length) return out;
    const batchSize = 60;
    const batches = [];
    for (let i = 0; i < uniq.length; i += batchSize) batches.push(uniq.slice(i, i + batchSize));
    await Promise.all(batches.map(b => this.fetchQuoteBatch(b, out)));
    return out;
  }

  /** 单批腾讯行情 */
  async fetchQuoteBatch(batch, out) {
    const symbols = batch.map(c => {
      if (/^(920|4|8)/.test(c)) return `bj${c}`;
      if (/^(6|9)/.test(c)) return `sh${c}`;
      return `sz${c}`;
    });
    const url = `https://qt.gtimg.cn/q=${symbols.join(',')}`;
    try {
      const res = await this.ctx.curl(url, { timeout: 12000, headers: { Referer: 'https://gu.qq.com/' } });
      const body = res.data;
      const text = Buffer.isBuffer(body) ? body.toString('binary') : String(body || '');
      let gbk = text;
      try { gbk = new TextDecoder('gbk').decode(Buffer.from(text, 'binary')); } catch (e) { /* 用原始文本 */ }
      gbk.split(';').forEach(chunk => {
        const m = chunk.match(/v_([a-z]{2}\d{6})="([^"]*)"/);
        if (!m) return;
        const code = m[1].slice(2);
        const f = m[2].split('~');
        if (f.length < 40) return;
        const pre = m[1].slice(0, 2).toUpperCase();
        out[code] = {
          market: pre === 'SH' ? 'SH' : (pre === 'BJ' ? 'BJ' : 'SZ'),
          price: toNum(f[3]),
          changePercent: toNum(f[32]),
          amount: toNum(f[37]) != null ? toNum(f[37]) * 10000 : null, // 成交额（元）
          turnover: toNum(f[38]), // 换手率 %
          floatCap: toNum(f[44]) != null ? toNum(f[44]) * 1e8 : null, // 流通市值（元）
          totalCap: toNum(f[45]) != null ? toNum(f[45]) * 1e8 : null, // 总市值（元）
        };
      });
    } catch (e) {
      /* 单批失败不影响整体 */
    }
  }

  // ---------- 按天快照 ----------

  /** 主线分析快照文件路径 */
  linesSnapshotFile(date) {
    return path.join(LINES_SNAPSHOT_DIR, `${date}.json`);
  }

  /** 读取某天主线分析快照 */
  readLinesSnapshot(date) {
    if (!/^\d{8}$/.test(String(date))) return null;
    try {
      const text = fs.readFileSync(this.linesSnapshotFile(date), 'utf8');
      const json = JSON.parse(text);
      if (!json || !json.data) return null;
      return { ...json.data, _savedAt: json.savedAt };
    } catch (e) {
      return null;
    }
  }

  /** 写入某天主线分析快照 */
  writeLinesSnapshot(date, data) {
    if (!/^\d{8}$/.test(String(date))) return false;
    // 跨天保护：历史日已有快照就不覆盖，避免用新抓的实时数据把已有结果改坏
    if (date !== this.tradeDate() && fs.existsSync(this.linesSnapshotFile(date))) return false;
    try {
      if (!fs.existsSync(LINES_SNAPSHOT_DIR)) fs.mkdirSync(LINES_SNAPSHOT_DIR, { recursive: true });
      const tmp = this.linesSnapshotFile(date) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), data }), 'utf8');
      fs.renameSync(tmp, this.linesSnapshotFile(date));
      return true;
    } catch (e) { return false; /* 落盘失败不影响本次查询 */ }
  }

  /** 快照文件路径（date 为 YYYYMMDD） */
  snapshotFile(date) {
    return path.join(SNAPSHOT_DIR, `${date}.json`);
  }

  /** 确保快照目录存在 */
  ensureSnapshotDir() {
    try {
      if (!fs.existsSync(SNAPSHOT_DIR)) fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    } catch (e) { /* 目录创建失败则跳过落盘 */ }
  }

  /** 读取某天快照，失败返回 null */
  readSnapshot(date) {
    if (!/^\d{8}$/.test(String(date))) return null;
    try {
      const text = fs.readFileSync(this.snapshotFile(date), 'utf8');
      const json = JSON.parse(text);
      if (!json || !json.data) return null;
      return { ...json.data, _savedAt: json.savedAt };
    } catch (e) {
      return null;
    }
  }

  /**
   * 判断快照里的板块行情是否真的属于该数据日期
   *
   * - 新快照带 quotesDate：直接比对；
   * - 老快照没有 quotesDate：用保存时间反推 —— 必须落在这一个交易日的
   *   交易时段内（当日 09:15 之后 ~ 次日 09:15 之前），否则行情是别的时点的，不能用。
   */
  snapshotQuotesTrusted(date, savedAt, quotesDate) {
    const d = String(date || '');
    if (!/^\d{8}$/.test(d)) return false;
    if (quotesDate) return String(quotesDate) === d;
    if (!savedAt) return false;
    const bj = new Date(Number(savedAt) + 8 * 3600 * 1000);
    const day = String(bj.getUTCFullYear())
      + String(bj.getUTCMonth() + 1).padStart(2, '0')
      + String(bj.getUTCDate()).padStart(2, '0');
    const mins = bj.getUTCHours() * 60 + bj.getUTCMinutes();
    if (day === d) return mins >= 9 * 60 + 15;                 // 当日 09:15 之后
    if (day === this.shiftDate(d, 1)) return mins < 9 * 60 + 15; // 次日 09:15 之前（收盘后）
    return false;
  }

  /**
   * 写入某天快照
   *
   * 跨天保护：
   *   1. 行情日期与数据日期不一致（跨天拼装）→ 一律不落盘；
   *   2. 历史日已有快照 → 不覆盖（当天已有数据，不要用新查的数据盖掉）；
   *   3. 当天 → 允许覆盖（盘中行情本来就在变）。
   */
  writeSnapshot(date, data) {
    if (!/^\d{8}$/.test(String(date))) return false;
    if (data && data.quotesDate && data.quotesDate !== date) return false;
    const today = this.tradeDate();
    if (date !== today) {
      // 历史日已有快照 → 不覆盖（当天已有数据，不要用新查的数据盖掉）
      if (fs.existsSync(this.snapshotFile(date))) return false;
    } else if (fs.existsSync(this.snapshotFile(date)) && !this.inTradingWindow()) {
      // 当天收盘后快照已定稿 → 不再覆盖
      return false;
    }
    this.ensureSnapshotDir();
    try {
      const tmp = this.snapshotFile(date) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), data }), 'utf8');
      fs.renameSync(tmp, this.snapshotFile(date));
      return true;
    } catch (e) { return false; /* 落盘失败不影响本次查询 */ }
  }

  /** 是否处于交易时段（09:15-11:30 / 13:00-15:05，北京时间） */
  inTradingWindow() {
    const bj = new Date(Date.now() + 8 * 3600 * 1000);
    const day = bj.getUTCDay();
    if (day === 0 || day === 6) return false;
    const mins = bj.getUTCHours() * 60 + bj.getUTCMinutes();
    return (mins >= 9 * 60 + 15 && mins <= 11 * 60 + 30)
      || (mins >= 13 * 60 && mins <= 15 * 60 + 5);
  }

  /** 列出所有可用快照日期（倒序），并清理超过一周的旧快照 */
  listSnapshotDates() {
    this.ensureSnapshotDir();
    let files = [];
    try {
      files = fs.readdirSync(SNAPSHOT_DIR).filter(f => /^\d{8}\.json$/.test(f));
    } catch (e) { return []; }
    const dates = files.map(f => f.slice(0, 8)).sort().reverse();
    // 清理超过一周（自然日）的快照
    const cutoff = this.shiftDate(this.tradeDate(), -(SNAPSHOT_KEEP_DAYS - 1));
    dates.forEach(d => {
      if (d < cutoff) {
        try { fs.unlinkSync(this.snapshotFile(d)); } catch (e) { /* ignore */ }
      }
    });
    return dates.filter(d => d >= cutoff);
  }

  /** YYYYMMDD 加减天数 */
  shiftDate(dateStr, days) {
    const y = Number(dateStr.slice(0, 4));
    const m = Number(dateStr.slice(4, 6)) - 1;
    const d = Number(dateStr.slice(6, 8));
    const t = new Date(Date.UTC(y, m, d + days));
    return String(t.getUTCFullYear())
      + String(t.getUTCMonth() + 1).padStart(2, '0')
      + String(t.getUTCDate()).padStart(2, '0');
  }

  // ---------- 工具 ----------

  /** 当前交易日（YYYYMMDD），周末回退到周五 */
  tradeDate() {
    const d = new Date();
    const bj = new Date(d.getTime() + 8 * 3600 * 1000);
    const day = bj.getUTCDay();
    const back = day === 0 ? 2 : (day === 6 ? 1 : 0);
    const t = new Date(Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate() - back));
    return String(t.getUTCFullYear())
      + String(t.getUTCMonth() + 1).padStart(2, '0')
      + String(t.getUTCDate()).padStart(2, '0');
  }

  formatTime(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '--:--';
    const hh = Math.floor(n / 10000);
    const mm = Math.floor((n % 10000) / 100);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  /** 抓取 JSON */
  async fetchJson(url) {
    try {
      const res = await this.ctx.curl(url, {
        dataType: 'json',
        timeout: 12000,
        headers: { Referer: 'https://quote.eastmoney.com/' },
      });
      return res.data;
    } catch (e) {
      return null;
    }
  }
}

module.exports = StockThemeService;
