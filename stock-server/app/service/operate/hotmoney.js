'use strict';

/**
 * 游资追踪 Service
 *
 * 数据来源：东方财富龙虎榜每日成交明细（公开接口）
 *   RPT_BILLBOARD_DAILYDETAILSBUY  买入前五席位
 *   RPT_BILLBOARD_DAILYDETAILSSELL 卖出前五席位
 * 每条记录含：营业部名称、买入额、卖出额、净额、当日成交额、上榜原因。
 *
 * 核心逻辑：
 *   1) 用「券商名 + 路段」双条件把营业部映射到知名游资，避免同名路段误命中
 *      （例如「国泰海通南京太平南路」是作手新一，「华泰证券太仓太平南路」不是）
 *   2) 计算介入度：游资净买入额 / 该股当日总成交额（东财 ACCUM_AMOUNT）
 *   3) 汇总每个游资近 N 个交易日的介入明细：股票、时间、介入度、买卖净额
 */

const { Service } = require('egg');
const iconv = require('iconv-lite');
const { STYLE, BUILTIN_HOT_MONEY } = require('./hotmoney_builtin');

/**
 * 游资席位规则（内存缓存，以数据库为准，内置常量兜底）
 * 缓存 5 分钟；席位增删改后调用 clearRuleCache 立即失效。
 */
let SEAT_RULES = BUILTIN_HOT_MONEY.map(h => ({
  id: '',
  name: h.name,
  style: h.style,
  tag: h.tag,
  desc: h.desc,
  rules: h.seat,
  pinned: false,
  sort: 0,
}));

let RULE_CACHE_TS = 0;
const RULE_CACHE_TTL = 5 * 60 * 1000;

/** 营业部名称是否命中某游资席位 */
function matchSeat(deptName, rule) {
  const name = String(deptName || '');
  for (const [broker, road] of rule.rules) {
    if (name.indexOf(broker) >= 0 && name.indexOf(road) >= 0) return true;
  }
  return false;
}

/** 反查营业部名称对应的游资名（一个席位可能同时归属多个游资，取首个） */
function resolveDepts(deptNames) {
  const map = {};
  for (const dept of deptNames) {
    for (const rule of SEAT_RULES) {
      if (matchSeat(dept, rule)) {
        map[dept] = rule.name;
        break;
      }
    }
  }
  return map;
}

class HotMoneyService extends Service {

  constructor(props) {
    super(props);
  }

  // ---------- 席位规则加载（数据库为准，内置常量兜底） ----------

  /**
   * 从数据库加载游资席位规则。
   * 首次运行（表为空）时用内置常量自动初始化，之后完全以数据库为准。
   * 任何异常都回退到内置常量，保证功能可用。
   */
  async loadRules(force = false) {
    const now = Date.now();
    if (!force && RULE_CACHE_TS && now - RULE_CACHE_TS < RULE_CACHE_TTL) {
      return SEAT_RULES;
    }
    try {
      const Model = this.ctx.model.HotMoneySeat;
      let docs = await Model.find({ enabled: true }).sort({ pinned: -1, sort: 1, name: 1 }).lean();

      // 首次运行：数据库为空则写入内置席位
      if (!docs.length) {
        const count = await Model.countDocuments();
        if (!count) {
          await Model.insertMany(BUILTIN_HOT_MONEY.map((h, i) => ({
            name: h.name,
            style: h.style,
            tag: h.tag,
            desc: h.desc,
            seat: h.seat.map(([broker, road]) => ({ broker, road })),
            enabled: true,
            builtin: true,
            pinned: false,
            sort: i,
          })));
          this.ctx.logger.info('[hotmoney] 初始化内置游资席位 %d 条', BUILTIN_HOT_MONEY.length);
          docs = await Model.find({ enabled: true }).sort({ pinned: -1, sort: 1, name: 1 }).lean();
        }
      }

      if (docs.length) {
        SEAT_RULES = docs.map(d => ({
          id: String(d._id),
          name: d.name,
          style: d.style,
          tag: d.tag,
          desc: d.desc,
          rules: (d.seat || []).map(s => [s.broker, s.road]),
          pinned: !!d.pinned,
          sort: d.sort || 0,
        }));
        RULE_CACHE_TS = now;
      }
    } catch (e) {
      this.ctx.logger.warn('[hotmoney.loadRules] 席位规则加载失败，使用内置数据: %s', e.message);
    }
    return SEAT_RULES;
  }

  /** 席位增删改后清空缓存，使下一次读取立即生效 */
  clearRuleCache() {
    RULE_CACHE_TS = 0;
    this._listCache = null;
    this._detailCache = null;
  }

  // ---------- 游资席位管理（增删改查） ----------

  /** 席位配置列表（含未启用的） */
  async seatList() {
    await this.loadRules();
    try {
      const Model = this.ctx.model.HotMoneySeat;
      const docs = await Model.find().sort({ pinned: -1, sort: 1, name: 1 }).lean();
      return {
        code: 1,
        data: {
          total: docs.length,
          list: docs.map(d => ({
            id: String(d._id),
            name: d.name,
            style: d.style,
            tag: d.tag,
            desc: d.desc,
            seat: (d.seat || []).map(s => ({ broker: s.broker, road: s.road })),
            enabled: !!d.enabled,
            builtin: !!d.builtin,
            pinned: !!d.pinned,
            sort: d.sort || 0,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
          })),
        },
      };
    } catch (e) {
      return { code: -1, msg: '席位列表获取失败：' + e.message };
    }
  }

  /** 新增游资席位 */
  async seatCreate(payload = {}) {
    const name = String(payload.name || '').trim();
    if (!name) return { code: -1, msg: '请填写游资名称' };
    const seat = normalizeSeatInput(payload.seat);
    if (!seat.length) return { code: -1, msg: '请至少配置一条席位规则（券商关键词 + 路段关键词）' };
    try {
      const Model = this.ctx.model.HotMoneySeat;
      const exist = await Model.findOne({ name });
      if (exist) return { code: -1, msg: `游资「${name}」已存在` };
      const doc = await Model.create({
        name,
        style: String(payload.style || '顶级游资').trim(),
        tag: String(payload.tag || payload.style || '顶级游资').trim(),
        desc: String(payload.desc || '').trim(),
        seat,
        enabled: payload.enabled !== false,
        builtin: false,
        pinned: !!payload.pinned,
        sort: Number(payload.sort) || 0,
      });
      this.clearRuleCache();
      return { code: 1, msg: '添加成功', data: { id: String(doc._id), name: doc.name } };
    } catch (e) {
      return { code: -1, msg: '添加失败：' + e.message };
    }
  }

  /** 更新游资席位 */
  async seatUpdate(id, payload = {}) {
    try {
      const Model = this.ctx.model.HotMoneySeat;
      const doc = await Model.findById(id);
      if (!doc) return { code: -1, msg: '未找到该游资' };

      if (payload.name != null) {
        const name = String(payload.name).trim();
        if (!name) return { code: -1, msg: '游资名称不能为空' };
        const dup = await Model.findOne({ name, _id: { $ne: id } });
        if (dup) return { code: -1, msg: `游资「${name}」已存在` };
        doc.name = name;
      }
      if (payload.style != null) doc.style = String(payload.style).trim();
      if (payload.tag != null) doc.tag = String(payload.tag).trim();
      if (payload.desc != null) doc.desc = String(payload.desc).trim();
      if (payload.seat != null) {
        const seat = normalizeSeatInput(payload.seat);
        if (!seat.length) return { code: -1, msg: '请至少配置一条席位规则（券商关键词 + 路段关键词）' };
        doc.seat = seat;
      }
      if (payload.enabled != null) doc.enabled = !!payload.enabled;
      if (payload.pinned != null) doc.pinned = !!payload.pinned;
      if (payload.sort != null) doc.sort = Number(payload.sort) || 0;

      await doc.save();
      this.clearRuleCache();
      return { code: 1, msg: '保存成功', data: { id: String(doc._id), name: doc.name } };
    } catch (e) {
      return { code: -1, msg: '保存失败：' + e.message };
    }
  }

  /** 删除游资席位 */
  async seatDestroy(id) {
    try {
      const Model = this.ctx.model.HotMoneySeat;
      const doc = await Model.findById(id);
      if (!doc) return { code: -1, msg: '未找到该游资' };
      await doc.deleteOne();
      this.clearRuleCache();
      return { code: 1, msg: '删除成功' };
    } catch (e) {
      return { code: -1, msg: '删除失败：' + e.message };
    }
  }

  /** 置顶/取消置顶 */
  async seatPin(id, pinned) {
    return this.seatUpdate(id, { pinned: !!pinned });
  }

  // ---------- 游资列表（按近期活跃度排序） ----------
  // days: 回溯交易日数；返回游资基础信息 + 近期介入概览
  async list(query = {}) {
    const days = Math.min(60, Math.max(5, Number(query.days) || 20));
    const now = Date.now();
    if (this._listCache && now - this._listCache.ts < 10 * 60 * 1000
      && this._listCache.days === days) {
      return this._listCache.data;
    }
    try {
      await this.loadRules();
      const data = await this.buildList(days);
      this._listCache = { ts: now, days, data };
      return data;
    } catch (e) {
      this.ctx.logger.warn('[hotmoney.list] 构建失败: %s', e.message);
      return { code: -1, msg: '游资数据获取失败：' + e.message };
    }
  }

  async buildList(days) {
    const { records, tradingDates } = await this.fetchBoardRecords(days);
    const grouped = this.groupByHotMoney(records);

    const list = SEAT_RULES.map(rule => {
      const items = grouped[rule.name] || [];
      const stats = this.summarize(items);
      return {
        id: rule.id || '',
        name: rule.name,
        style: rule.style,
        tag: rule.tag,
        desc: rule.desc,
        pinned: !!rule.pinned,
        seatCount: new Set(items.map(i => i.dept)).size,
        stockCount: stats.stockCount,
        tradeCount: stats.tradeCount,
        netBuy: stats.netBuy,
        buyAmount: stats.buyAmount,
        sellAmount: stats.sellAmount,
        avgDegree: stats.avgDegree,
        maxDegree: stats.maxDegree,
        lastDate: items.length ? items[0].date : null,
        active: items.length > 0,
      };
    });

    // 置顶的排最前；其次有介入记录的排前面，按净买入额降序；无记录的按名称排后面
    list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.active !== b.active) return a.active ? -1 : 1;
      if (a.active && b.active) {
        if (b.netBuy !== a.netBuy) return b.netBuy - a.netBuy;
        return b.tradeCount - a.tradeCount;
      }
      return a.name.localeCompare(b.name);
    });

    return {
      code: 1,
      data: {
        days,
        from: tradingDates[0] || null,
        to: tradingDates[tradingDates.length - 1] || null,
        total: list.length,
        activeCount: list.filter(x => x.active).length,
        list,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  // ---------- 单个游资的介入明细 ----------
  // name: 游资名；days: 回溯交易日数
  async detail(query = {}) {
    const name = String(query.name || '').trim();
    if (!name) return { code: -1, msg: '请指定游资名称' };
    await this.loadRules();
    const rule = SEAT_RULES.find(r => r.name === name);
    if (!rule) return { code: -1, msg: '未找到该游资' };
    const days = Math.min(60, Math.max(5, Number(query.days) || 20));

    const now = Date.now();
    const cacheKey = `${name}|${days}`;
    if (this._detailCache && this._detailCache.key === cacheKey
      && now - this._detailCache.ts < 5 * 60 * 1000) {
      return this._detailCache.data;
    }

    try {
      const data = await this.buildDetail(rule, days);
      this._detailCache = { key: cacheKey, ts: now, data };
      return data;
    } catch (e) {
      this.ctx.logger.warn('[hotmoney.detail] 构建失败: %s', e.message);
      return { code: -1, msg: '游资介入明细获取失败：' + e.message };
    }
  }

  async buildDetail(rule, days) {
    const { records, tradingDates } = await this.fetchBoardRecords(days);
    const items = this.groupByHotMoney(records)[rule.name] || [];
    const stats = this.summarize(items);

    // 补充实时行情（现价/涨跌幅）
    const unique = [];
    const seen = new Set();
    for (const it of items) {
      if (seen.has(it.code)) continue;
      seen.add(it.code);
      unique.push({ code: it.code, market: it.market });
    }
    let quotes = {};
    try {
      quotes = await this.fetchHotMoneyQuotes(unique);
    } catch (e) {
      this.ctx.logger.warn('[hotmoney.detail] 行情补充失败: %s', e.message);
    }

    // 可转债等腾讯行情无覆盖的品种，用东财搜索补全名称
    const missing = unique.filter(u => !quotes[u.code] || !quotes[u.code].name).map(u => u.code);
    if (missing.length) {
      try {
        const names = await this.fetchNamesBySearch(missing);
        for (const code of missing) {
          if (names[code]) {
            quotes[code] = quotes[code] || {};
            quotes[code].name = names[code];
          }
        }
      } catch (e) {
        this.ctx.logger.warn('[hotmoney.detail] 名称补全失败: %s', e.message);
      }
    }

    // 封板时间：用涨停池还原游资介入的具体时点
    let sealMap = {};
    try {
      sealMap = await this.fetchSealTimes(Array.from(new Set(items.map(i => i.date))));
    } catch (e) {
      this.ctx.logger.warn('[hotmoney.detail] 封板时间获取失败: %s', e.message);
    }

    const list = items.map(it => {
      const q = quotes[it.code] || {};
      const seal = sealMap[it.code] || {};
      return {
        code: it.code,
        name: it.name || q.name || it.code,
        market: it.market,
        date: it.date,
        // 介入时点：优先首封板时间，其次最后封板时间
        time: seal.firstSeal || seal.lastSeal || '',
        firstSeal: seal.firstSeal || '',
        lastSeal: seal.lastSeal || '',
        board: seal.board || 0,
        openTimes: seal.openTimes || 0,
        dept: it.dept,
        explanation: it.explanation,
        buy: it.buy,
        sell: it.sell,
        net: it.net,
        amount: it.amount,
        // 介入度：该席位净买入额占该股当日总成交额的比例
        degree: it.degree,
        close: it.close,
        changeRate: it.changeRate,
        price: q.price != null ? q.price : it.close,
        changePercent: q.changePercent != null ? q.changePercent : it.changeRate,
        turnover: q.turnover != null ? q.turnover : null,
      };
    });

    return {
      code: 1,
      data: {
        name: rule.name,
        style: rule.style,
        tag: rule.tag,
        desc: rule.desc,
        days,
        from: tradingDates[0] || null,
        to: tradingDates[tradingDates.length - 1] || null,
        stats,
        total: list.length,
        list,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  // ---------- 龙虎榜数据拉取与聚合 ----------

  /**
   * 拉取最近 days 个交易日的龙虎榜买卖席位明细。
   * 按日期区间分页拉取（每页 500 条上限），并发抓取后本地去重。
   */
  async fetchBoardRecords(days) {
    const ctx = this.ctx;
    const now = Date.now();
    const cacheKey = days;
    if (this._boardCache && this._boardCache.key === cacheKey
      && now - this._boardCache.ts < 5 * 60 * 1000) {
      return this._boardCache.data;
    }

    // 1. 确定日期区间：从今天往前推 days 个交易日（按自然日多推，避免假期误差）
    const end = new Date(Date.now() + 8 * 3600 * 1000);
    const start = new Date(end.getTime() - (days + 8) * 86400 * 1000);
    const fmt = d => d.toISOString().slice(0, 10);
    const filter = `(TRADE_DATE>='${fmt(start)}')(TRADE_DATE<='${fmt(end)}')`;

    // 2. 分别探测买/卖两表的页数（每页上限 500 条），再并发拉取全部分页
    const buyFirst = await this.fetchBoardPage('RPT_BILLBOARD_DAILYDETAILSBUY', filter, 1);
    if (!buyFirst.rows.length) throw new Error('龙虎榜数据为空');
    const sellFirst = await this.fetchBoardPage('RPT_BILLBOARD_DAILYDETAILSSELL', filter, 1);

    const jobs = [];
    for (let p = 2; p <= Math.min(buyFirst.pages, 40); p++) {
      jobs.push(this.fetchBoardPage('RPT_BILLBOARD_DAILYDETAILSBUY', filter, p));
    }
    for (let p = 2; p <= Math.min(sellFirst.pages, 40); p++) {
      jobs.push(this.fetchBoardPage('RPT_BILLBOARD_DAILYDETAILSSELL', filter, p));
    }
    const results = await Promise.all(jobs);

    // 3. 合并买卖双方数据
    // 说明：买/卖两表的行本身都携带完整的 BUY/SELL 字段（缺一为 null），
    // 因此直接按「日期+营业部+股票」合并，取两侧最大值即可得到该席位的真实买卖额。
    const all = [];
    const pushRows = rows => {
      for (const r of rows) all.push(this.normalizeRow(r));
    };
    pushRows(buyFirst.rows);
    pushRows(sellFirst.rows);
    for (const res of results) {
      if (res) pushRows(res.rows);
    }

    // 4. 按「日期+营业部+股票」去重合并买卖金额
    const merged = new Map();
    for (const r of all) {
      const key = `${r.date}|${r.dept}|${r.code}`;
      const prev = merged.get(key);
      if (!prev) {
        merged.set(key, { ...r });
        continue;
      }
      // 同一席位在买/卖两表各出现一次时字段互补，取最大值避免重复累加
      prev.buy = Math.max(prev.buy, r.buy);
      prev.sell = Math.max(prev.sell, r.sell);
      if (!prev.amount && r.amount) prev.amount = r.amount;
      if (!prev.close && r.close) prev.close = r.close;
      if (prev.changeRate == null && r.changeRate != null) prev.changeRate = r.changeRate;
      if (!prev.explanation && r.explanation) prev.explanation = r.explanation;
    }

    // 5. 计算净额与介入度
    const records = [];
    const tradingDates = new Set();
    for (const r of merged.values()) {
      tradingDates.add(r.date);
      const net = (r.buy || 0) - (r.sell || 0);
      const amount = r.amount || 0;
      // 介入度 = 净买入额 / 当日该股总成交额（东财 ACCUM_AMOUNT 为元）
      const degree = amount > 0 ? +(net / amount * 100).toFixed(3) : null;
      records.push({ ...r, net, degree });
    }
    records.sort((a, b) => (b.date.localeCompare(a.date)) || (b.net - a.net));

    const data = {
      records,
      tradingDates: Array.from(tradingDates).sort(),
    };
    this._boardCache = { key: cacheKey, ts: now, data };
    return data;
  }

  /** 拉取龙虎榜单页 */
  async fetchBoardPage(report, filter, page) {
    const ctx = this.ctx;
    const url = 'https://datacenter-web.eastmoney.com/api/data/v1/get'
      + `?reportName=${report}&columns=ALL&filter=${encodeURIComponent(filter)}`
      + `&pageSize=500&pageNumber=${page}&sortColumns=TRADE_DATE&sortTypes=-1&source=WEB&client=WEB`;
    try {
      const res = await ctx.curl(url, {
        dataType: 'json',
        timeout: 15000,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'Referer': 'https://data.eastmoney.com/',
        },
      });
      const body = res.data;
      if (!body || !body.result || !Array.isArray(body.result.data)) {
        return { report, rows: [], pages: 0 };
      }
      return { report, rows: body.result.data, pages: body.result.pages || 1 };
    } catch (e) {
      this.ctx.logger.warn('[hotmoney.fetchBoardPage] %s p%s 失败: %s', report, page, e.message);
      return { report, rows: [], pages: 0 };
    }
  }

  /** 归一化东财龙虎榜原始行 */
  normalizeRow(r) {
    const date = String(r.TRADE_DATE || '').slice(0, 10).replace(/-/g, '');
    const code = String(r.SECURITY_CODE || '');
    return {
      date,
      code,
      name: '',
      market: inferMarket(code),
      dept: String(r.OPERATEDEPT_NAME || ''),
      explanation: String(r.EXPLANATION || ''),
      buy: toNum(r.BUY) || 0,
      sell: toNum(r.SELL) || 0,
      amount: toNum(r.ACCUM_AMOUNT) || 0,
      close: toNum(r.CLOSE_PRICE),
      changeRate: toNum(r.CHANGE_RATE),
      time: '',
    };
  }

  /** 把记录按游资分组（只保留命中知名席位的记录） */
  groupByHotMoney(records) {
    const groups = {};
    for (const r of records) {
      for (const rule of SEAT_RULES) {
        if (matchSeat(r.dept, rule)) {
          if (!groups[rule.name]) groups[rule.name] = [];
          groups[rule.name].push(r);
          break;
        }
      }
    }
    return groups;
  }

  /** 汇总统计 */
  summarize(items) {
    let buyAmount = 0;
    let sellAmount = 0;
    let netBuy = 0;
    let degreeSum = 0;
    let degreeCount = 0;
    let maxDegree = null;
    const stocks = new Set();
    const dates = new Set();
    for (const it of items) {
      buyAmount += it.buy || 0;
      sellAmount += it.sell || 0;
      netBuy += it.net || 0;
      if (it.degree != null) {
        degreeSum += it.degree;
        degreeCount++;
        if (maxDegree == null || it.degree > maxDegree) maxDegree = it.degree;
      }
      stocks.add(it.code);
      dates.add(it.date);
    }
    return {
      tradeCount: items.length,
      stockCount: stocks.size,
      dayCount: dates.size,
      buyAmount: Math.round(buyAmount),
      sellAmount: Math.round(sellAmount),
      netBuy: Math.round(netBuy),
      avgDegree: degreeCount ? +(degreeSum / degreeCount).toFixed(2) : null,
      maxDegree: maxDegree != null ? +maxDegree.toFixed(2) : null,
    };
  }

  /** 腾讯行情补充（现价/涨跌幅/换手/名称） */
  async fetchHotMoneyQuotes(stocks) {
    const result = {};
    const list = (stocks || []).filter(s => /^\d{6}$/.test(String(s.code)));
    if (!list.length) return result;
    // 北交所 920 段按代码强制识别，忽略可能传错的 market
    const prefixOf = s => (/^(920|8|4)/.test(String(s.code || '')) ? 'bj'
      : (s.market === 'SH' ? 'sh' : s.market === 'BJ' ? 'bj' : 'sz'));
    const codes = list.map(s => prefixOf(s) + s.code);
    for (let i = 0; i < codes.length; i += 50) {
      const batch = codes.slice(i, i + 50);
      const url = 'https://qt.gtimg.cn/q=' + batch.join(',');
      try {
        const res = await this.ctx.curl(url, { dataType: 'buffer', timeout: 10000 });
        const text = iconv.decode(Buffer.from(res.data), 'gbk');
        for (const line of text.split('\n')) {
          const m = /v_(sh|sz|bj)(\d{6})="([^"]*)"/.exec(line);
          if (!m) continue;
          const f = m[3].split('~');
          const price = toNum(f[3]);
          if (!Number.isFinite(price)) continue;
          const numOrNull = v => (v === '' || v == null ? null : toNum(v));
          result[m[2]] = {
            name: f[1],
            price,
            change: toNum(f[31]),
            changePercent: toNum(f[32]),
            turnover: numOrNull(f[38]),
          };
        }
      } catch (e) {
        this.ctx.logger.warn('[hotmoney.fetchHotMoneyQuotes] 拉取失败: %s', e.message);
      }
    }
    return result;
  }

  /**
   * 用东财搜索补全股票名称（腾讯行情未覆盖的可转债等品种）
   */
  async fetchNamesBySearch(codes) {
    const result = {};
    const list = (codes || []).filter(c => /^\d{6}$/.test(String(c)));
    const results = await Promise.all(list.map(async code => {
      try {
        const url = 'https://searchapi.eastmoney.com/api/suggest/get'
          + `?input=${code}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=5`;
        const res = await this.ctx.curl(url, {
          dataType: 'json', timeout: 10000,
          headers: { 'User-Agent': 'Mozilla/5.0' },
        });
        const rows = res.data && res.data.QuotationCodeTable && res.data.QuotationCodeTable.Data;
        const hit = Array.isArray(rows) ? rows.find(r => String(r.Code) === code) : null;
        return hit ? { code, name: hit.Name } : null;
      } catch (e) {
        return null;
      }
    }));
    for (const r of results) {
      if (r) result[r.code] = r.name;
    }
    return result;
  }

  /**
   * 从涨停池补充「介入时间」：游资上榜日该股的首封板时间 / 最后封板时间。
   * 龙虎榜只有日期、没有时分，用封板时间还原介入时点。
   */
  async fetchSealTimes(dates) {
    const map = {};
    const list = (dates || []).filter(d => /^\d{8}$/.test(String(d)));
    if (!list.length) return map;
    const results = await Promise.all(list.map(async date => {
      try {
        const url = `https://push2ex.eastmoney.com/getTopicZTPool?ut=7eea3edcaed734bea9cbfc24409ed989`
          + `&dpt=wz.ztzt&Pageindex=0&pagesize=300&sort=fbt%3Aasc&date=${date}&_=1`;
        const res = await this.ctx.curl(url, {
          dataType: 'json', timeout: 10000, headers: { Referer: 'https://quote.eastmoney.com/' },
        });
        const body = res.data;
        if (!body || body.rc !== 0 || !body.data) return null;
        return { date, pool: body.data.pool || [] };
      } catch (e) {
        return null;
      }
    }));
    for (const r of results) {
      if (!r) continue;
      for (const s of r.pool) {
        const code = String(s.c || '');
        if (!code) continue;
        if (!map[code]) map[code] = {};
        map[code].firstSeal = fmtTime(s.fbt);
        map[code].lastSeal = fmtTime(s.lbt);
        map[code].openTimes = s.zbc || 0;
        map[code].board = s.lbc || 1;
      }
    }
    return map;
  }
}

/**
 * 归一化席位规则输入：接受 [{broker, road}] 或 [[broker, road]] 或字符串
 */
function normalizeSeatInput(seat) {
  const out = [];
  const list = Array.isArray(seat) ? seat : [];
  for (const item of list) {
    let broker = '';
    let road = '';
    if (Array.isArray(item)) {
      broker = String(item[0] || '').trim();
      road = String(item[1] || '').trim();
    } else if (item && typeof item === 'object') {
      broker = String(item.broker || '').trim();
      road = String(item.road || '').trim();
    } else if (typeof item === 'string') {
      const parts = item.split(/[|,，/]/).map(x => x.trim()).filter(Boolean);
      broker = parts[0] || '';
      road = parts[1] || '';
    }
    if (broker && road) out.push({ broker, road });
  }
  return out;
}

function toNum(v) {  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function inferMarket(code) {
  code = String(code || '');
  if (/^(60|68|9)/.test(code)) return 'SH';
  if (/^(8|4)/.test(code)) return 'BJ';
  return 'SZ';
}

// 东财封板时间 92500 -> 09:25
function fmtTime(v) {
  const s = String(v == null ? '' : v).padStart(6, '0');
  if (!/^\d{6}$/.test(s)) return '';
  return s.slice(0, 2) + ':' + s.slice(2, 4);
}

module.exports = HotMoneyService;
