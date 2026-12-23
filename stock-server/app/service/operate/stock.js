'use strict';

const { Service } = require('egg');
const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');
const { pinyin } = require('pinyin-pro');
const klineUtil = require('../../common/kline');
const timelineUtil = require('../../common/timeline');

const DEFAULT_GROUP = '默认分组';
const SENTIMENT_SNAPSHOT_KEEP_DAYS = 7;
const SENTIMENT_SNAPSHOT_DIR = path.join(__dirname, 'data', 'sentiment_snapshots');
const SENTIMENT_CYCLE_DIR = path.join(__dirname, 'data', 'sentiment_cycles');

// 自选列表实时行情缓存：key = 本次返回的代码集合，TTL 8 秒
// 库里存的是「加入自选那一刻」的价格快照，直接返回会一直显示过期价格
const LIST_QUOTE_TTL = 8 * 1000;
const listQuoteCache = new Map();

// 看盘页顶部展示的大盘指数
const INDICES = [
  { code: '000001', market: 'SH', name: '上证指数' },
  { code: '399001', market: 'SZ', name: '深证成指' },
  { code: '399006', market: 'SZ', name: '创业板指' },
  { code: '000688', market: 'SH', name: '科创50' },
  { code: '000300', market: 'SH', name: '沪深300' },
];

/**
 * 示例业务 Service：股票行情
 * 数据源接入公开行情接口：
 *   搜索 —— 东方财富 suggest（代码 / 名称 / 拼音）
 *   行情 —— 腾讯 qt.gtimg.cn（实时价格 / 涨跌）
 * 本地只保存用户“加入”的股票，价格通过公开接口拉取与刷新。
 */
class StockService extends Service {

  constructor(props) {
    super(props);
    this.StockQuote = this.ctx.model.StockQuote;
    this.StockGroup = this.ctx.model.StockGroup;
  }

  // ---------- 自选分组 ----------
  // 幂等确保分组存在；旧数据没有 group 字段时统一归入“默认分组”
  async ensureGroup(name) {
    const groupName = String(name || '').trim() || DEFAULT_GROUP;
    try {
      await this.StockGroup.updateOne(
        { name: groupName },
        { $setOnInsert: { name: groupName, sort: groupName === DEFAULT_GROUP ? 0 : Date.now() } },
        { upsert: true },
      );
    } catch (e) {
      if (e.code !== 11000) throw e; // 并发 upsert 撞唯一键可忽略
    }
    return groupName;
  }

  async groups() {
    await this.ensureGroup(DEFAULT_GROUP);
    const docs = await this.StockGroup.find().sort({ sort: 1, createdAt: 1 }).lean();
    const counts = await this.StockQuote.aggregate([
      { $group: { _id: { $ifNull: ['$group', DEFAULT_GROUP] }, count: { $sum: 1 } } },
    ]);
    const countMap = {};
    counts.forEach(c => { countMap[c._id] = c.count; });

    const byName = {};
    docs.forEach(d => { byName[d.name] = d; });
    // 兼容历史数据里出现过、但分组集合里没有的组名
    for (const name of Object.keys(countMap)) {
      if (name !== DEFAULT_GROUP && !byName[name]) await this.ensureGroup(name);
    }
    const all = await this.StockGroup.find().sort({ sort: 1, createdAt: 1 }).lean();
    const list = all.map(d => ({
      id: String(d._id),
      name: d.name,
      count: countMap[d.name] || 0,
      isDefault: d.name === DEFAULT_GROUP,
      sort: d.sort || 0,
    }));
    list.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.sort - b.sort || a.name.localeCompare(b.name);
    });
    return { code: 1, data: list };
  }

  async createGroup(body) {
    const name = String((body && body.name) || '').trim();
    if (!name) return { code: -1, msg: '请输入分组名称' };
    if (name === '全部') return { code: -1, msg: '“全部”是系统保留名称' };
    if (await this.StockGroup.findOne({ name })) return { code: -2, msg: '分组名称已存在' };
    const max = await this.StockGroup.find().sort({ sort: -1 }).limit(1).lean();
    const doc = await this.StockGroup.create({ name, sort: (max[0] && max[0].sort ? max[0].sort : 0) + 1 });
    return { code: 1, msg: '分组已创建', data: { id: String(doc._id), name, count: 0 } };
  }

  async renameGroup(id, body) {
    const name = String((body && body.name) || '').trim();
    if (!name) return { code: -1, msg: '请输入新的分组名称' };
    if (name === '全部') return { code: -1, msg: '“全部”是系统保留名称' };
    const doc = await this.StockGroup.findById(id);
    if (!doc) return { code: -1, msg: '分组不存在' };
    if (doc.name === DEFAULT_GROUP) return { code: -1, msg: '默认分组不能重命名' };
    if (doc.name !== name && await this.StockGroup.findOne({ name })) {
      return { code: -2, msg: '分组名称已存在' };
    }
    if (doc.name !== name) {
      await this.StockQuote.updateMany({ group: doc.name }, { $set: { group: name } });
      doc.name = name;
      await doc.save();
    }
    return { code: 1, msg: '分组已重命名' };
  }

  async destroyGroup(id) {
    const doc = await this.StockGroup.findById(id);
    if (!doc) return { code: -1, msg: '分组不存在' };
    if (doc.name === DEFAULT_GROUP) return { code: -1, msg: '默认分组不能删除' };
    await this.StockQuote.updateMany({ group: doc.name }, { $set: { group: DEFAULT_GROUP } });
    await this.StockGroup.deleteOne({ _id: id });
    return { code: 1, msg: '分组已删除，组内股票已移入默认分组' };
  }

  // ---------- 本地自选列表 ----------
  async list({ page = 0, size = 20, keyword, group } = {}) {
    await this.ensureGroup(DEFAULT_GROUP);
    const p = Math.max(0, parseInt(page, 10) || 0);
    const s = Math.min(100, Math.max(1, parseInt(size, 10) || 20));
    const query = {};
    if (group && group !== 'ALL') {
      // null 同时匹配“字段不存在”的旧数据，统一视为默认分组
      query.group = group === DEFAULT_GROUP ? { $in: [DEFAULT_GROUP, null, ''] } : group;
    }
    if (keyword) {
      query.$or = [
        { code: { $regex: keyword, $options: 'i' } },
        { name: { $regex: keyword, $options: 'i' } },
      ];
    }
    const data = await this.StockQuote.find(query)
      .sort({ code: 1 })
      .skip(p * s)
      .limit(s)
      .lean();
    const total = await this.StockQuote.countDocuments(query);
    // 合并实时行情（只影响返回值，不写库）：库里存的是加入自选那一刻的旧价快照
    const list = await this.mergeLiveQuotes(data);
    return { code: 1, data: { list, total } };
  }

  /**
   * 把实时行情合并进自选列表（只改返回值，不落库）。
   * 避免列表 / K 线页显示「加入自选那一刻」的陈旧价格。
   */
  async mergeLiveQuotes(rows) {
    if (!rows || !rows.length) return rows || [];
    const cacheKey = rows.map(r => r.code).join(',');
    const now = Date.now();
    let entry = listQuoteCache.get(cacheKey);
    if (!entry || now - entry.time > LIST_QUOTE_TTL) {
      const map = await this.fetchQuotes(rows.map(r => ({ code: r.code, market: r.market })));
      entry = { time: now, map: map || {} };
      listQuoteCache.set(cacheKey, entry);
      if (listQuoteCache.size > 40) {
        const oldest = listQuoteCache.keys().next().value;
        listQuoteCache.delete(oldest);
      }
    }
    const map = entry.map || {};
    return rows.map(r => {
      const q = map[r.code];
      if (!q || q.price == null || !Number.isFinite(q.price)) {
        return { ...r, quotesLive: false };
      }
      return {
        ...r,
        name: q.name || r.name,
        price: q.price,
        change: q.change,
        changePercent: q.changePercent,
        preClose: q.preClose != null ? q.preClose : r.preClose,
        quotesLive: true,
        quotesAt: entry.time,
      };
    });
  }

  async create(body) {
    if (body && body.code && await this.StockQuote.findOne({ code: body.code })) {
      return { code: -1, msg: '该股票已在列表中' };
    }
    const group = await this.ensureGroup(body && body.group);
    await this.StockQuote.create({ ...body, group });
    return { code: 1, msg: '创建成功' };
  }

  async update(_id, body) {
    const $set = { ...body };
    if (Object.prototype.hasOwnProperty.call($set, 'group')) {
      $set.group = await this.ensureGroup($set.group);
    }
    await this.StockQuote.updateOne({ _id }, { $set });
    return { code: 1, msg: '更新成功' };
  }

  async destroy(_id) {
    await this.StockQuote.deleteOne({ _id });
    return { code: 1, msg: '删除成功' };
  }

  // 批量把选中的股票移入指定分组
  async batchGroup({ ids, group } = {}) {
    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (!list.length) return { code: -1, msg: '请先选择股票' };
    const groupName = await this.ensureGroup(group);
    const ObjectId = this.ctx.app.mongoose.Types.ObjectId;
    const objectIds = list.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
    if (!objectIds.length) return { code: -1, msg: '股票 ID 无效' };
    const res = await this.StockQuote.updateMany(
      { _id: { $in: objectIds } },
      { $set: { group: groupName } },
    );
    return { code: 1, msg: '批量移动成功', updated: res.modifiedCount || res.nModified || objectIds.length, group: groupName };
  }

  // 批量删除选中的股票
  async batchRemove({ ids } = {}) {
    const list = Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
    if (!list.length) return { code: -1, msg: '请先选择股票' };
    const ObjectId = this.ctx.app.mongoose.Types.ObjectId;
    const objectIds = list.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
    if (!objectIds.length) return { code: -1, msg: '股票 ID 无效' };
    const res = await this.StockQuote.deleteMany({ _id: { $in: objectIds } });
    return { code: 1, msg: '批量删除成功', removed: res.deletedCount || objectIds.length };
  }

  // ---------- 公开行情数据 ----------
  // 从东方财富 suggest 拉取候选（只留 A 股）
  async suggest(kw, count = 50) {
    const url = 'https://searchapi.eastmoney.com/api/suggest/get'
      + '?input=' + encodeURIComponent(kw)
      + '&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=' + count;
    const res = await this.ctx.curl(url, { dataType: 'json', timeout: 10000 });
    const rows = (res.data && res.data.QuotationCodeTable && res.data.QuotationCodeTable.Data) || [];
    return rows.filter(r => /AStock/.test(r.Classify || '') && /^\d{6}$/.test(r.Code || ''));
  }

  /**
   * 智能搜索：代码 / 中文 / 拼音首字母 / 全拼，均支持模糊与前缀，按相关度排序。
   * 思路：suggest 对中文与完整首字母命中精准，但对全拼（如 maotai）返回空。
   * 因此字母输入时额外用首字母再查一次扩充候选池，再本地做多维打分过滤排序。
   */
  async search({ keyword = '' } = {}) {
    const raw = String(keyword || '').trim();
    if (!raw) return { code: 1, data: [] };
    const kw = raw.toLowerCase().replace(/\s+/g, '');
    const isDigit = /^\d+$/.test(kw);
    const isChinese = /[\u4e00-\u9fa5]/.test(kw);
    // 字母是否像全拼（>=5 且非纯首字母）→ 需要扩充候选
    const isLetters = /^[a-z]+$/.test(kw);

    try {
      let rows = await this.suggest(raw, 50);

      // 字母输入：用短首字母前缀再拉候选，扩大召回
      // 全拼(maotai)直接用原词查为空，但用其首字母片段(ma/mt)能带回目标候选，再本地按全拼匹配
      if (isLetters) {
        const prefixes = [];
        if (kw.length >= 2) prefixes.push(kw.slice(0, 2));
        if (kw.length >= 3) prefixes.push(kw.slice(0, 3));
        // 全拼首音节 + 末音节首字母，如 maotai -> m + t => mt
        const extra = [];
        for (const p of prefixes) {
          try { extra.push(...await this.suggest(p, 50)); } catch (_) { /* 忽略单批失败 */ }
        }
        const seen = new Set(rows.map(r => r.Code));
        extra.forEach(r => { if (!seen.has(r.Code)) { rows.push(r); seen.add(r.Code); } });
      }

      // 合并候选源：公开 suggest + 本地热门股（保证全拼也能命中主流股票）
      const seenCodes = new Set(rows.map(r => r.Code));
      for (const h of HOT_STOCKS) {
        if (!seenCodes.has(h.code)) { rows.push({ Code: h.code, Name: h.name, _local: h.market }); seenCodes.add(h.code); }
      }

      // 构建候选并计算相关度
      const candidates = rows.map(r => {
        const name = r.Name || '';
        const full = pinyin(name, { toneType: 'none', type: 'array', nonZh: 'consecutive' }).join('').toLowerCase();
        const initial = pinyin(name, { pattern: 'first', toneType: 'none', type: 'array', nonZh: 'consecutive' }).join('').toLowerCase();
        return {
          code: r.Code, name,
          market: r._local || marketOf(r),
          pinyin: initial,
          fullPinyin: full,
          _score: matchScore(kw, { code: r.Code.toLowerCase(), name: name.toLowerCase(), initial, full }),
        };
      }).filter(x => x._score > 0);

      // 热门股加权：短前缀命中时，让知名大盘股排在前面（示例权重表）
      for (const c of candidates) {
        if (HOT_CODES.has(c.code)) c._score += 6;
      }
      // 按相关度降序；同分按代码升序，保证稳定
      candidates.sort((a, b) => b._score - a._score || a.code.localeCompare(b.code));
      const list = candidates.slice(0, 30);

      const added = await this.StockQuote.find().select('code').lean();
      const addedSet = new Set(added.map(a => a.code));
      list.forEach(item => {
        item.added = addedSet.has(item.code);
        delete item._score;
        delete item.fullPinyin;
      });
      return { code: 1, data: list };
    } catch (e) {
      this.ctx.logger.warn('[stock.search] 搜索失败: %s', e.message);
      return { code: -1, msg: '搜索服务暂时不可用，请稍后重试' };
    }
  }

  // 按代码从公开行情拉取并加入本地自选
  async add({ code, name, market, group } = {}) {
    const codeStr = String(code || '').trim();
    if (!/^\d{6}$/.test(codeStr)) return { code: -1, msg: '股票代码格式不正确' };
    if (await this.StockQuote.findOne({ code: codeStr })) {
      return { code: -2, msg: '该股票已在自选中' };
    }
    const quote = await this.fetchQuote(codeStr, market);
    const groupName = await this.ensureGroup(group);
    await this.StockQuote.create({
      code: codeStr,
      name: (name || (quote && quote.name) || '').trim(),
      market: (market || (quote && quote.market) || inferMarket(codeStr)),
      group: groupName,
      price: quote ? quote.price : null,
      change: quote ? quote.change : null,
      changePercent: quote ? quote.changePercent : null,
      updatedAt: new Date(),
    });
    return { code: 1, msg: '已加入自选' };
  }

  // 刷新本地所有股票的最新行情
  async refresh() {
    const all = await this.StockQuote.find().lean();
    if (!all.length) return { code: 1, msg: '列表为空，无需刷新', updated: 0 };
    const quotes = await this.fetchQuotes(all.map(x => ({ code: x.code, market: x.market })));
    let updated = 0;
    for (const row of all) {
      const q = quotes[row.code];
      if (!q) continue;
      await this.StockQuote.updateOne({ _id: row._id }, {
        $set: {
          price: q.price, change: q.change, changePercent: q.changePercent,
          name: q.name || row.name, updatedAt: new Date(),
        },
      });
      updated++;
    }
    return { code: 1, msg: '行情已更新', updated };
  }

  // 腾讯行情：v_sh600519="1~名称~代码~现价~...~时间~涨跌额~涨跌幅~..."
  // 返回 GBK 编码，需转 UTF-8
  async fetchQuotes(stocks) {
    const result = {};
    const list = (stocks || []).filter(s => /^\d{6}$/.test(String(s.code)));
    if (!list.length) return result;
    const codes = list.map(s => prefixOf(s.code, s.market) + s.code);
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
          // 空串按空值处理（指数/停牌股部分档位为空，避免显示 0 误导）
          const numOrNull = v => (v === '' || v == null ? null : toNum(v));
          const book = [];
          // 买五档 f[9..18]：买一价/量、买二价/量……（价高到低，买一在最前）
          for (let i = 0; i < 5; i++) {
            book.push({ side: 'bid', price: numOrNull(f[9 + i * 2]), volume: numOrNull(f[10 + i * 2]) });
          }
          // 卖五档 f[19..28]：卖一价/量、卖二价/量……
          for (let i = 0; i < 5; i++) {
            book.push({ side: 'ask', price: numOrNull(f[19 + i * 2]), volume: numOrNull(f[20 + i * 2]) });
          }
          result[m[2]] = {
            name: f[1], code: m[2], price,
            change: toNum(f[31]), changePercent: toNum(f[32]),
            preClose: numOrNull(f[4]),
            // 腾讯字段：f[5] 今开 / f[33] 最高 / f[34] 最低 / f[51] 均价
            open: numOrNull(f[5]), high: numOrNull(f[33]), low: numOrNull(f[34]),
            avg: numOrNull(f[51]),
            // 量能：f[36] 成交量(手) / f[37] 成交额(万) / f[38] 换手 / f[49] 量比
            volume: numOrNull(f[36]), amount: numOrNull(f[37]),
            turnover: numOrNull(f[38]), volumeRatio: numOrNull(f[49]),
            // 估值/规模：f[39] 市盈TTM / f[46] 市净 / f[44] 流通市值(亿) / f[45] 总市值(亿)
            pe: numOrNull(f[39]), pb: numOrNull(f[46]),
            floatCap: numOrNull(f[44]), totalCap: numOrNull(f[45]),
            // 涨跌停：f[47] 涨停 / f[48] 跌停 / f[43] 振幅 / f[7] 外盘 / f[8] 内盘
            limitUp: numOrNull(f[47]), limitDown: numOrNull(f[48]),
            amplitude: numOrNull(f[43]), outer: numOrNull(f[7]), inner: numOrNull(f[8]),
            book,
            market: m[1].toUpperCase(),
          };
        }
      } catch (e) {
        this.ctx.logger.warn('[stock.fetchQuotes] 拉取失败: %s', e.message);
      }
    }
    return result;
  }

  async fetchQuote(code, market) {
    const map = await this.fetchQuotes([{ code, market }]);
    return map[String(code).trim()];
  }

  // 个股盘口详情：现价/开高低/均价/量能/估值/五档买卖盘，供看盘右侧展示
  async quote({ code, market } = {}) {
    const codeStr = String(code || '').trim();
    if (!/^\d{6}$/.test(codeStr)) return { code: -1, msg: '股票代码格式不正确' };
    try {
      const q = await this.fetchQuote(codeStr, market);
      if (!q) return { code: -1, msg: '暂无行情数据' };
      return { code: 1, data: q };
    } catch (e) {
      return { code: -1, msg: '行情获取失败' };
    }
  }

  // ---------- 逐笔成交明细（看盘页盘口下方） ----------
  // 腾讯逐笔：action=now 取总页数 → action=data&p=最后一页 取最新一批成交
  // 每条：序号/时间/价格/涨跌/成交量(手)/成交额(元)/方向(B买 S卖 M中性)
  async details({ code, market } = {}) {
    const codeStr = String(code || '').trim();
    if (!/^\d{6}$/.test(codeStr)) return { code: -1, msg: '股票代码格式不正确' };
    const symbol = prefixOf(codeStr, market) + codeStr;
    const now = Date.now();
    const cacheKey = symbol;
    // 缓存 1 秒：看盘按秒刷新，同秒内复用，避免每秒两次外网请求
    if (this._detailsCache && this._detailsCache[cacheKey]
      && now - this._detailsCache[cacheKey].ts < 1000) {
      return { code: 1, data: this._detailsCache[cacheKey].data };
    }
    try {
      // 第一步：取时间段列表，段数即总页数
      const nowUrl = `https://stock.gtimg.cn/data/index.php?appn=detail&action=now&c=${symbol}`;
      const nowRes = await this.ctx.curl(nowUrl, { dataType: 'buffer', timeout: 8000 });
      let nowText = iconv.decode(Buffer.from(nowRes.data), 'gbk');
      const segMatch = /"([^"]*)"/.exec(nowText);
      const pageCount = segMatch ? segMatch[1].split('|').filter(Boolean).length : 0;
      if (!pageCount) return { code: -1, msg: '暂无逐笔数据' };
      // 第二步：取最后一页（最新成交），失败则回退前一页
      let rows = [];
      for (const p of [pageCount - 1, pageCount - 2]) {
        if (p < 0) continue;
        const dataUrl = `https://stock.gtimg.cn/data/index.php?appn=detail&action=data&c=${symbol}&p=${p}`;
        const res = await this.ctx.curl(dataUrl, { dataType: 'buffer', timeout: 8000 });
        const text = iconv.decode(Buffer.from(res.data), 'gbk');
        const m = /=\[\d+,"([^"]*)"\]/.exec(text);
        if (!m || !m[1]) continue;
        rows = m[1].split('|').map(line => {
          const f = line.split('/');
          return {
            time: f[1], price: toNum(f[2]), change: toNum(f[3]),
            volume: toNum(f[4]), amount: toNum(f[5]),
            direction: f[6] || 'M',
          };
        }).filter(x => x.time);
        if (rows.length) break;
      }
      // 取最近 30 条，按时间倒序（最新在最上）
      const data = rows.slice(-30).reverse();
      if (!this._detailsCache) this._detailsCache = {};
      this._detailsCache[cacheKey] = { ts: now, data };
      return { code: 1, data };
    } catch (e) {
      this.ctx.logger.warn('[stock.details] 拉取失败: %s', e.message);
      // 失败时若有旧缓存仍返回，避免界面闪断
      if (this._detailsCache && this._detailsCache[cacheKey]) {
        return { code: 1, data: this._detailsCache[cacheKey].data, stale: true };
      }
      return { code: -1, msg: '逐笔明细获取失败' };
    }
  }

  // ---------- 情绪周期（看盘页） ----------
  // 聚合东财涨停/跌停/炸板池 + 昨日涨停溢价，计算情绪温度分与周期阶段。
  // 与「炒什么」一致：实时查询按交易日落盘快照，历史日期读快照（最多保留一周）。
  async sentiment(query = {}) {
    const reqDate = String(query.date || '').trim();
    const today = stockTradeDate();
    const availableDates = this.listSentimentSnapshotDates();

    // 指定历史日期：只读快照，未缓存则返回空壳（不实时伪造历史）
    if (reqDate && /^\d{8}$/.test(reqDate) && reqDate !== today) {
      const snap = this.readSentimentSnapshot(reqDate);
      if (snap) {
        return { code: 1, data: { ...snap, fromSnapshot: true, availableDates } };
      }
      return { code: 1, data: this.emptySentiment(reqDate, availableDates) };
    }

    // 实时模式：10 分钟进程缓存，避免频繁外网请求
    const now = Date.now();
    if (!reqDate && this._sentimentCache && now - this._sentimentCache.ts < 10 * 60 * 1000) {
      const hit = this._sentimentCache.data;
      return { ...hit, data: { ...hit.data, availableDates: this.listSentimentSnapshotDates() } };
    }

    try {
      const resp = await this.buildSentiment();
      if (!resp || resp.code !== 1) return resp || { code: -1, msg: '情绪数据获取失败' };
      // 用数据真实交易日作为快照 key（盘前/周一可能回退到上一交易日）
      const snapDate = /^\d{8}$/.test(String(resp.data.date)) ? String(resp.data.date) : today;
      this.writeSentimentSnapshot(snapDate, resp.data);
      const result = {
        ...resp,
        data: { ...resp.data, fromSnapshot: false, availableDates: this.listSentimentSnapshotDates() },
      };
      if (!reqDate) this._sentimentCache = { ts: now, data: result };
      return result;
    } catch (e) {
      this.ctx.logger.warn('[stock.sentiment] 构建失败: %s', e.message);
      if (this._sentimentCache) {
        const hit = this._sentimentCache.data;
        return { ...hit, data: { ...hit.data, availableDates: this.listSentimentSnapshotDates() } };
      }
      return { code: -1, msg: '情绪数据获取失败' };
    }
  }

  emptySentiment(date, availableDates) {
    return {
      date,
      fromSnapshot: true,
      availableDates,
      empty: true,
      prevDate: null,
      stats: { limitUp: 0, limitDown: 0, brokenBoard: 0, sealRate: 0, brokenRate: 0, maxBoard: 0, lianbanCount: 0, premium: null, ladder: [] },
      temperature: 0,
      factors: [],
      stage: { key: 'empty', name: '暂无数据', color: '#999', desc: '', strategy: '' },
      leaders: [], industries: [], trend: [],
    };
  }

  // ---------- 情绪周期按天快照 ----------

  sentimentSnapshotFile(date) {
    return path.join(SENTIMENT_SNAPSHOT_DIR, `${date}.json`);
  }

  ensureSentimentSnapshotDir() {
    try {
      if (!fs.existsSync(SENTIMENT_SNAPSHOT_DIR)) fs.mkdirSync(SENTIMENT_SNAPSHOT_DIR, { recursive: true });
    } catch (e) { /* 目录创建失败则跳过落盘 */ }
  }

  readSentimentSnapshot(date) {
    if (!/^\d{8}$/.test(String(date))) return null;
    try {
      const json = JSON.parse(fs.readFileSync(this.sentimentSnapshotFile(date), 'utf8'));
      return json && json.data ? json.data : null;
    } catch (e) {
      return null;
    }
  }

  writeSentimentSnapshot(date, data) {
    if (!/^\d{8}$/.test(String(date))) return;
    this.ensureSentimentSnapshotDir();
    try {
      const tmp = this.sentimentSnapshotFile(date) + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), data }), 'utf8');
      fs.renameSync(tmp, this.sentimentSnapshotFile(date));
    } catch (e) { /* 落盘失败不影响本次查询 */ }
  }

  /** 周期分析落盘（按数据日期，便于回看与排障） */
  writeCycleSnapshot(date, data) {
    if (!/^\d{8}$/.test(String(date))) return;
    try {
      if (!fs.existsSync(SENTIMENT_CYCLE_DIR)) fs.mkdirSync(SENTIMENT_CYCLE_DIR, { recursive: true });
      const file = path.join(SENTIMENT_CYCLE_DIR, `${date}.json`);
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ savedAt: Date.now(), data }), 'utf8');
      fs.renameSync(tmp, file);
    } catch (e) { /* 落盘失败不影响本次查询 */ }
  }

  listSentimentSnapshotDates() {
    this.ensureSentimentSnapshotDir();
    let files = [];
    try {
      files = fs.readdirSync(SENTIMENT_SNAPSHOT_DIR).filter(f => /^\d{8}\.json$/.test(f));
    } catch (e) { return []; }
    const dates = files.map(f => f.slice(0, 8)).sort().reverse();
    const cutoff = shiftDateStr(stockTradeDate(), -(SENTIMENT_SNAPSHOT_KEEP_DAYS - 1));
    dates.forEach(d => {
      if (d < cutoff) {
        try { fs.unlinkSync(this.sentimentSnapshotFile(d)); } catch (e) { /* ignore */ }
      }
    });
    return dates.filter(d => d >= cutoff);
  }

  async buildSentiment() {
    const ctx = this.ctx;
    // 1. 生成最近 15 个工作日候选日期（跳过周末），并发取涨停池，筛出真实交易日
    const candidates = tradingCandidates(15);
    const ztResults = await mapLimit(candidates, 6, d =>
      fetchEastPool(ctx, 'getTopicZTPool', d, 'fbt:asc').then(r => ({ date: d, pool: r })).catch(() => ({ date: d, pool: null })));
    const tradingDays = ztResults.filter(x => x.pool && x.pool.tc > 0).sort((a, b) => b.date.localeCompare(a.date));
    if (!tradingDays.length) return { code: -1, msg: '暂无情绪数据' };

    const cur = tradingDays[0];
    const prev = tradingDays[1] || null;
    const curDate = cur.date;
    const ztPool = cur.pool.pool || [];
    const limitUp = cur.pool.tc;
    const ladder = {};
    ztPool.forEach(s => { const b = s.lbc || 1; ladder[b] = (ladder[b] || 0) + 1; });
    const maxBoard = Math.max(1, ...Object.keys(ladder).map(Number));
    const lianbanCount = ztPool.filter(s => (s.lbc || 1) >= 2).length;

    // 2. 当日跌停数、炸板数（并发）
    const [dtPool, zbPool] = await Promise.all([
      fetchEastPool(ctx, 'getTopicDTPool', curDate, 'fund:asc').catch(() => null),
      fetchEastPool(ctx, 'getTopicZBPool', curDate, 'fbt:asc').catch(() => null),
    ]);
    const limitDown = dtPool ? dtPool.tc : 0;
    const brokenBoard = zbPool ? zbPool.tc : 0;

    // 3. 昨日涨停今日溢价：取上一交易日涨停股，查今日涨跌幅均值
    let premium = null;
    if (prev) {
      const prevCodes = (prev.pool.pool || []).map(s => (s.m === 1 ? 'sh' : s.m === 0 ? 'sz' : 'bj') + s.c);
      if (prevCodes.length) {
        const quotes = await this.ctx.curl('https://qt.gtimg.cn/q=' + prevCodes.slice(0, 60).join(','),
          { dataType: 'buffer', timeout: 8000 }).then(r => iconv.decode(Buffer.from(r.data), 'gbk')).catch(() => '');
        const changes = [];
        for (const line of quotes.split('\n')) {
          const m = /v_(?:sh|sz|bj)\d{6}="([^"]*)"/.exec(line);
          if (!m) continue;
          const f = m[1].split('~');
          const chg = toNum(f[32]);
          if (chg != null) changes.push(chg);
        }
        if (changes.length) premium = +(changes.reduce((a, b) => a + b, 0) / changes.length).toFixed(2);
      }
    }

    // 4. 情绪温度分（0-100）：涨跌停强度30 + 封板健康15 + 昨日溢价15 + 连板热度15 + 空间高度25
    const metrics = calcSentimentMetrics({
      limitUp, limitDown, brokenBoard, maxBoard, lianbanCount, premium,
    });
    const { temperature, sealRate, brokenRate, factors } = metrics;

    // 5. 周期阶段判断（温度 + 关键指标交叉验证）
    const stage = judgeStage({ temperature, limitUp, limitDown, maxBoard, brokenRate, premium });

    // 6. 连板梯队高标（按连板数降序）+ 热门行业分布
    const leaders = ztPool.slice().sort((a, b) => (b.lbc || 1) - (a.lbc || 1)).slice(0, 12).map(s => ({
      code: s.c, name: s.n, market: s.m === 1 ? 'SH' : 'SZ', board: s.lbc || 1,
      industry: s.hybk || '', fund: s.fund || 0, openTimes: s.zbc || 0,
      firstSeal: fmtTime(s.fbt), lastSeal: fmtTime(s.lbt),
    }));
    const industryMap = {};
    ztPool.forEach(s => { const h = s.hybk || '其他'; industryMap[h] = (industryMap[h] || 0) + 1; });
    const industries = Object.keys(industryMap).map(k => ({ name: k, count: industryMap[k] })).sort((a, b) => b.count - a.count).slice(0, 8);

    // 7. 历史趋势：最近 10 个交易日的涨停/跌停/最高板
    const histDays = tradingDays.slice(0, 10).reverse();
    const trend = await mapLimit(histDays, 6, async x => {
      const zt = x.pool;
      const ztLadder = zt.pool || [];
      const hMax = Math.max(1, ...ztLadder.map(s => s.lbc || 1));
      let dCount = null;
      try {
        const d = await fetchEastPool(ctx, 'getTopicDTPool', x.date, 'fund:asc');
        dCount = d ? d.tc : null;
      } catch (e) { /* 跌停历史失败留空 */ }
      return { date: x.date, limitUp: zt.tc, limitDown: dCount, maxBoard: hMax };
    });

    return {
      code: 1,
      data: {
        date: curDate, prevDate: prev ? prev.date : null,
        isFallback: curDate !== stockTradeDate(),
        stats: {
          limitUp, limitDown, brokenBoard, sealRate, brokenRate,
          maxBoard, lianbanCount, premium,
          ladder: Object.keys(ladder).map(Number).sort((a, b) => a - b).map(b => ({ board: b, count: ladder[b] })),
        },
        temperature,
        factors,
        stage, leaders, industries, trend,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  // ---------- 情绪周期定位（进入时间 / 第几天 / 典型持续） ----------

  async sentimentCycle(query = {}) {
    const now = Date.now();
    if (this._cycleCache && now - this._cycleCache.ts < 10 * 60 * 1000) return this._cycleCache.data;
    try {
      const data = await this.buildSentimentCycle();
      const result = { code: 1, data };
      this._cycleCache = { ts: now, data: result };
      return result;
    } catch (e) {
      this.ctx.logger.warn('[stock.sentimentCycle] 构建失败: %s', e.message);
      if (this._cycleCache) return this._cycleCache.data;
      return { code: -1, msg: '情绪周期分析失败' };
    }
  }

  async buildSentimentCycle() {
    const ctx = this.ctx;
    // 1. 近 25 个工作日候选，取有涨停数据的交易日（东财涨停池约可回溯 3 周）
    const candidates = tradingCandidates(25);
    const ztResults = await mapLimit(candidates, 6, d =>
      fetchEastPool(ctx, 'getTopicZTPool', d, 'fbt:asc')
        .then(r => ({ date: d, pool: r }))
        .catch(() => ({ date: d, pool: null })));
    const tradingDays = ztResults
      .filter(x => x.pool && x.pool.tc > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!tradingDays.length) {
      return { date: stockTradeDate(), empty: true, timeline: [], runs: [], durationStats: [], stages: STAGE_LIST };
    }

    // 2. 每个交易日：跌停池 / 炸板池 + 昨日涨停今日溢价
    const days = await mapLimit(tradingDays, 4, async (day, i) => {
      const zt = day.pool;
      const ztPool = zt.pool || [];
      const ladder = {};
      ztPool.forEach(s => { const b = s.lbc || 1; ladder[b] = (ladder[b] || 0) + 1; });
      const maxBoard = Math.max(1, ...Object.keys(ladder).map(Number));
      const lianbanCount = ztPool.filter(s => (s.lbc || 1) >= 2).length;

      const [dtPool, zbPool] = await Promise.all([
        fetchEastPool(ctx, 'getTopicDTPool', day.date, 'fund:asc').catch(() => null),
        fetchEastPool(ctx, 'getTopicZBPool', day.date, 'fbt:asc').catch(() => null),
      ]);
      const limitDown = dtPool ? dtPool.tc : 0;
      const brokenBoard = zbPool ? zbPool.tc : 0;

      // 昨日涨停今日溢价：历史日用腾讯日K推算，当天用实时行情
      const prev = tradingDays[i - 1];
      let premium = null;
      if (prev) {
        const prevStocks = prev.pool.pool || [];
        premium = day.date === stockTradeDate()
          ? await this.fetchRealtimePremium(prevStocks)
          : await this.fetchDayPremium(prevStocks, day.date);
      }

      const metrics = calcSentimentMetrics({
        limitUp: zt.tc, limitDown, brokenBoard, maxBoard, lianbanCount, premium,
      });
      const stage = judgeStage({
        temperature: metrics.temperature, limitUp: zt.tc, limitDown, maxBoard,
        brokenRate: metrics.brokenRate, premium,
      });
      return {
        date: day.date,
        limitUp: zt.tc, limitDown, brokenBoard,
        sealRate: metrics.sealRate, brokenRate: metrics.brokenRate,
        maxBoard, lianbanCount, premium,
        temperature: metrics.temperature,
        factors: metrics.factors,
        stage: stage.key, stageName: stage.name, stageColor: stage.color,
        stageDesc: stage.desc, stageStrategy: stage.strategy, stageRule: stage.rule,
      };
    });

    // 3. 连续段（同一阶段连续出现的天数）
    const runs = [];
    days.forEach(d => {
      const last = runs[runs.length - 1];
      if (last && last.stage === d.stage) {
        last.days.push(d);
        last.end = d.date;
      } else {
        runs.push({
          stage: d.stage, stageName: d.stageName, color: d.stageColor,
          start: d.date, end: d.date, days: [d],
        });
      }
    });

    // 4. 当前阶段：进入日期 + 当前是第几天
    const current = runs[runs.length - 1] || null;
    const durationStats = this.buildDurationStats(runs);
    const currentStat = current ? durationStats.find(s => s.stage === current.stage) : null;
    const cycle = current ? {
      stage: current.stage,
      stageName: current.stageName,
      color: current.color,
      entryDate: current.start,
      lastDate: current.end,
      dayIndex: current.days.length,
      days: current.days.map(d => d.date),
      typical: STAGE_PROFILE[current.stage] || null,
      avgDays: currentStat ? currentStat.avgDays : null,
      sampleRuns: currentStat ? currentStat.runsCount : 0,
      desc: current.days[current.days.length - 1].stageDesc,
      strategy: current.days[current.days.length - 1].stageStrategy,
      rule: current.days[current.days.length - 1].stageRule,
    } : null;

    const last = days[days.length - 1];
    const result = {
      date: last.date,
      windowStart: days[0].date,
      windowEnd: last.date,
      sampleDays: days.length,
      timeline: days,
      runs: runs.map(r => ({
        stage: r.stage, stageName: r.stageName, color: r.color,
        start: r.start, end: r.end, days: r.days.length,
      })),
      durationStats,
      cycle,
      stages: STAGE_LIST,
      updatedAt: new Date().toISOString(),
    };
    this.writeCycleSnapshot(last.date, result);
    return result;
  }

  /** 各阶段历史持续天数统计（实测样本） */
  buildDurationStats(runs) {
    const grouped = {};
    runs.forEach(r => {
      if (!grouped[r.stage]) grouped[r.stage] = [];
      grouped[r.stage].push(r.days.length);
    });
    return Object.keys(grouped).map(stage => {
      const arr = grouped[stage].slice().sort((a, b) => a - b);
      const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
      const mid = arr[Math.floor(arr.length / 2)];
      const prof = STAGE_PROFILE[stage] || {};
      const meta = runs.find(r => r.stage === stage);
      return {
        stage,
        stageName: meta ? meta.stageName : stage,
        color: meta ? meta.color : '#999',
        runsCount: arr.length,
        avgDays: +avg.toFixed(1),
        medianDays: mid,
        minDays: arr[0],
        maxDays: arr[arr.length - 1],
        typicalMin: prof.typicalMin || null,
        typicalMax: prof.typicalMax || null,
        note: prof.note || '',
      };
    }).sort((a, b) => a.avgDays - b.avgDays);
  }

  /** 历史某日「昨日涨停今日表现」：取前一日涨停池样本的当日涨幅（腾讯日K） */
  async fetchDayPremium(stocks, date) {
    const list = (stocks || []).slice(0, 30);
    if (!list.length) return null;
    const changes = await mapLimit(list, 8, s => this.fetchStockDayChange(s.c, date));
    const vals = changes.filter(v => v != null);
    if (!vals.length) return null;
    return +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
  }

  /** 单只股票在指定交易日的涨跌幅：新浪日K 为主、腾讯前复权日K 兜底 */
  async fetchStockDayChange(code, date) {
    const sym = prefixOf(code) + code;
    const target = `${String(date).slice(0, 4)}-${String(date).slice(4, 6)}-${String(date).slice(6, 8)}`;
    const bySina = await this.fetchSinaDayChange(sym, target);
    if (bySina != null) return bySina;
    return this.fetchTencentDayChange(sym, target);
  }

  /** 新浪日K：返回指定交易日的涨跌幅（%） */
  async fetchSinaDayChange(sym, target) {
    const urls = [
      'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData'
        + `?symbol=${sym}&scale=240&ma=no&datalen=45`,
      'https://quotes.sina.cn/cn/api/openapi.php/CN_MarketDataService.getKLineData'
        + `?symbol=${sym}&scale=240&ma=no&datalen=45`,
    ];
    for (const url of urls) {
      const rows = await this.fetchSinaKline(url);
      if (!rows || !rows.length) continue;
      const idx = rows.findIndex(r => String(r.day) === target);
      if (idx < 0) continue;
      const close = Number(rows[idx].close);
      const prevClose = idx > 0 ? Number(rows[idx - 1].close) : null;
      if (!Number.isFinite(prevClose) || prevClose === 0) continue;
      return +(((close - prevClose) / prevClose) * 100).toFixed(2);
    }
    return null;
  }

  /** 抓取新浪日K（兼容数组与 openapi 包装两种返回） */
  async fetchSinaKline(url) {
    try {
      const res = await this.ctx.curl(url, {
        dataType: 'text', timeout: 9000, headers: { Referer: 'https://finance.sina.com.cn/' },
      });
      const text = res && res.data;
      if (!text) return null;
      const json = JSON.parse(text);
      if (Array.isArray(json)) return json;
      if (json && json.result && Array.isArray(json.result.data)) return json.result.data;
      return null;
    } catch (e) {
      return null;
    }
  }

  /** 腾讯前复权日K：返回指定交易日的涨跌幅（%），作为新浪的兜底 */
  async fetchTencentDayChange(sym, target) {
    const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${sym},day,,,60,qfq`;
    try {
      const res = await this.ctx.curl(url, {
        dataType: 'json', timeout: 8000, headers: { Referer: 'https://gu.qq.com/' },
      });
      const json = res && res.data;
      const holder = json && json.data && json.data[sym];
      const rows = holder && (holder.qfqday || holder.day);
      if (!rows || !rows.length) return null;
      const idx = rows.findIndex(r => String(r[0]) === target);
      if (idx < 0) return null;
      const close = Number(rows[idx][2]);
      const prevClose = idx > 0 ? Number(rows[idx - 1][2]) : null;
      if (!Number.isFinite(prevClose) || prevClose === 0) return null;
      return +(((close - prevClose) / prevClose) * 100).toFixed(2);
    } catch (e) {
      return null;
    }
  }

  /** 当日「昨日涨停今日表现」：用实时行情（腾讯批量）取平均涨跌幅 */
  async fetchRealtimePremium(stocks) {
    const list = (stocks || []).slice(0, 60).map(s => ({ code: s.c, market: inferMarket(s.c) }));
    if (!list.length) return null;
    const quotes = await this.fetchQuotes(list);
    const vals = list.map(s => quotes[s.code] && quotes[s.code].changePercent)
      .filter(v => v != null && Number.isFinite(v));
    if (!vals.length) return null;
    return +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
  }

  // ---------- 情绪周期相关个股（点击指标/梯队/行业查看个股明细） ----------
  // type: limitUp 涨停 / limitDown 跌停 / broken 炸板 / board 指定连板档位
  //       industry 指定行业 / premium 昨日涨停今日表现
  // date 可指定交易日（YYYYMMDD），用于查看历史某日的相关个股
  async sentimentPool(query = {}) {
    const type = String(query.type || 'limitUp');
    const date = /^\d{8}$/.test(String(query.date || '')) ? String(query.date) : '';
    const board = query.board != null && query.board !== '' ? Number(query.board) : null;
    const industry = query.industry ? String(query.industry) : '';
    const key = `${type}|${date}|${board || ''}|${industry}`;
    const now = Date.now();
    if (this._poolCache && this._poolCache.key === key && now - this._poolCache.ts < 5 * 60 * 1000) {
      return this._poolCache.data;
    }
    try {
      const data = await this.buildSentimentPool(type, { date, board, industry });
      this._poolCache = { key, ts: now, data };
      return data;
    } catch (e) {
      this.ctx.logger.warn('[stock.sentimentPool] 构建失败: %s', e.message);
      return { code: -1, msg: '相关个股获取失败' };
    }
  }

  async buildSentimentPool(type, { date, board, industry }) {
    const ctx = this.ctx;
    // 1. 确定基准交易日与前一交易日
    let baseDate = date;
    let prevDate = null;
    if (!baseDate) {
      const senti = await this.sentiment();
      if (!senti || senti.code !== 1) return { code: -1, msg: '暂无情绪数据' };
      baseDate = senti.data.date;
      prevDate = senti.data.prevDate;
    }
    // 指定历史日期时，往前找最近有涨停池数据的交易日作为"上一交易日"
    if (!prevDate) {
      const cands = tradingCandidates(20).filter(d => d < baseDate).reverse();
      for (const d of cands) {
        const p = await fetchEastPool(ctx, 'getTopicZTPool', d, 'fbt:asc').catch(() => null);
        if (p && p.tc > 0) { prevDate = d; break; }
      }
    }

    // 2. 按类型取池
    let poolApi = 'getTopicZTPool';
    let poolDate = baseDate;
    let title = '涨停个股';
    if (type === 'limitDown') {
      poolApi = 'getTopicDTPool';
      title = '跌停个股';
    } else if (type === 'broken') {
      poolApi = 'getTopicZBPool';
      title = '炸板个股';
    } else if (type === 'premium') {
      // 昨日涨停今日表现：取上一交易日涨停池，用今日行情算涨跌幅
      if (!prevDate) return { code: 1, data: { type, date: baseDate, title: '昨日涨停今日表现', total: 0, list: [] } };
      poolApi = 'getTopicZTPool';
      poolDate = prevDate;
      title = '昨日涨停今日表现';
    }

    // 注意：炸板池必须用 fbt:asc 排序（fund:asc 时东财返回空 pool）
    const pool = await fetchEastPool(ctx, poolApi, poolDate, type === 'limitDown' ? 'fund:asc' : 'fbt:asc');
    if (!pool) return { code: -1, msg: '相关个股数据获取失败' };
    let rows = pool.pool || [];

    // 3. 维度过滤
    if (type === 'board' && board) {
      rows = rows.filter(s => (s.lbc || 1) === board);
      title = (board === 1 ? '首板' : board + '连板') + '个股';
    } else if (type === 'industry' && industry) {
      rows = rows.filter(s => (s.hybk || '') === industry);
      title = industry + '·涨停个股';
    }

    // 4. 补实时行情（腾讯），池内字段作为兜底
    const stocks = rows.map(s => ({
      code: s.c,
      name: s.n,
      market: inferMarket(s.c),
    }));
    let quotes = {};
    try {
      quotes = await this.fetchQuotes(stocks);
    } catch (e) {
      this.ctx.logger.warn('[stock.sentimentPool] 行情补充失败: %s', e.message);
    }

    const list = rows.map((s, i) => {
      const q = quotes[s.c] || {};
      const st = stocks[i];
      return {
        code: st.code,
        name: st.name,
        market: st.market,
        price: q.price != null ? q.price : poolPrice(s.p),
        changePercent: q.changePercent != null ? q.changePercent : round2(s.zdp),
        change: q.change != null ? q.change : null,
        turnover: q.turnover != null ? q.turnover : round2(s.hs),
        amount: q.amount != null ? q.amount : null,
        // 连板：涨停池有 lbc；炸板池用 zttj.ct（几板）
        board: s.lbc || (s.zttj && s.zttj.ct) || 1,
        industry: s.hybk || '',
        fund: s.fund || 0,
        openTimes: s.zbc || 0,
        firstSeal: fmtTime(s.fbt),
        lastSeal: fmtTime(s.lbt),
        // 跌停池：连续跌停天数
        limitDownDays: s.days || 0,
      };
    });

    // 涨停/连板按板数降序，其余按涨跌幅排序
    if (type === 'limitUp' || type === 'board' || type === 'premium') {
      list.sort((a, b) => (b.board - a.board) || ((b.changePercent || 0) - (a.changePercent || 0)));
    } else if (type === 'limitDown') {
      list.sort((a, b) => (a.changePercent || 0) - (b.changePercent || 0));
    } else {
      list.sort((a, b) => (b.openTimes - a.openTimes) || ((b.changePercent || 0) - (a.changePercent || 0)));
    }

    return {
      code: 1,
      data: {
        type,
        date: type === 'premium' ? prevDate : baseDate,
        today: baseDate,
        title,
        total: list.length,
        list,
      },
    };
  }

  // ---------- 大盘指数（看盘页顶部） ----------
  // 腾讯行情 v_sh000001 等，字段与个股一致：f[3]点位 / f[31]涨跌额 / f[32]涨跌幅
  async indices() {
    const now = Date.now();
    // 看盘按秒刷新，缓存 1 秒（同秒内不重复请求，失败时仍可回退）
    if (this._indicesCache && now - this._indicesCache.ts < 1000) {
      return { code: 1, data: this._indicesCache.data };
    }
    try {
      const map = await this.fetchQuotes(INDICES);
      const list = INDICES.map(meta => {
        const q = map[meta.code];
        return {
          code: meta.code,
          name: (q && q.name) || meta.name,
          price: q && q.price != null ? q.price : null,
          change: q && q.change != null ? q.change : null,
          changePercent: q && q.changePercent != null ? q.changePercent : null,
          preClose: q && q.preClose != null ? q.preClose : null,
          open: q && q.open != null ? q.open : null,
          high: q && q.high != null ? q.high : null,
          low: q && q.low != null ? q.low : null,
        };
      });
      this._indicesCache = { ts: now, data: list };
      return { code: 1, data: list };
    } catch (e) {
      if (this._indicesCache) return { code: 1, data: this._indicesCache.data };
      return { code: -1, msg: '指数行情获取失败' };
    }
  }

  // K线数据：日线（默认）/ 周线 / 月线，供选股结果“查看行情”使用
  async kline({ code, market, period = 'day', days = 120 } = {}) {
    const codeStr = String(code || '').trim();
    if (!/^\d{6}$/.test(codeStr)) return { code: -1, msg: '股票代码格式不正确' };
    const p = ['day', 'week', 'month'].indexOf(period) >= 0 ? period : 'day';
    try {
      // 周/月线需要更多日线数据来聚合，放大拉取天数
      const fetchDays = p === 'day' ? days : Math.min(500, Number(days) * 5 || 400);
      const daily = await klineUtil.fetchDaily(this.ctx, codeStr, market, fetchDays);
      if (!daily || daily.close.length < 20) return { code: -1, msg: '暂无K线数据' };

      // 兜底：日线源常滞后一个交易日（盘中/收盘后尤其明显），若缺当日则用分时合成一根，
      // 保证“今天”的日线一定显示。分时原始高低为分钟收盘价近似，量由手换算为股。
      const today = beijingDate();
      const lastDate = String(daily.dates[daily.dates.length - 1] || '').slice(0, 10);
      if (lastDate < today) {
        try {
          const tl = await timelineUtil.fetchTimeline(this.ctx, codeStr, market);
          if (tl && String(tl.date || '').slice(0, 10) === today && tl.prices.length > 10) {
            const prices = tl.prices;
            const highs = tl.highs || prices, lows = tl.lows || prices;
            const hiList = prices.concat(highs.filter(v => v != null));
            const loList = prices.concat(lows.filter(v => v != null));
            const closeP = prices[prices.length - 1];
            const volShares = (tl.volumes || []).reduce((a, b) => a + (b || 0), 0) * 100;
            daily.dates.push(today);
            daily.open.push(prices[0]);
            daily.high.push(Math.max.apply(null, hiList));
            daily.low.push(Math.min.apply(null, loList));
            daily.close.push(closeP);
            daily.volume.push(volShares);
            daily.amount.push(volShares * closeP);
          }
        } catch (e) { /* 分时兜底失败则保持原日线 */ }
      }

      const series = klineUtil.aggregate(daily, p);
      return { code: 1, data: { ...series, period: p, code: codeStr, market: inferMarket(codeStr) } };
    } catch (e) {
      return { code: -1, msg: 'K线数据获取失败：' + e.message };
    }
  }

  // 当日分时数据，供“查看行情 → 分时”使用
  async timeline({ code, market } = {}) {
    const codeStr = String(code || '').trim();
    if (!/^\d{6}$/.test(codeStr)) return { code: -1, msg: '股票代码格式不正确' };
    try {
      const data = await timelineUtil.fetchTimeline(this.ctx, codeStr, market);
      if (!data || data.prices.length < 10) return { code: -1, msg: '暂无分时数据' };
      // 分时源偶发不带昨收，用腾讯行情接口补齐（分时涨跌幅与基准线都依赖它）
      if (data.preClose == null) {
        const quote = await this.fetchQuote(codeStr, market);
        if (quote && quote.preClose != null) data.preClose = quote.preClose;
      }
      return {
        code: 1,
        data: { ...data, code: codeStr, market: inferMarket(codeStr) },
      };
    } catch (e) {
      return { code: -1, msg: '分时数据获取失败：' + e.message };
    }
  }
}

function beijingDate() {
  // 取北京时间（UTC+8）的自然日，作为“今天”兜底判定基准
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
function marketOf(r) {
  if (r.MarketType === '1' || r.MktNum === '1') return 'SH';
  if (r.MarketType === '0' || r.MktNum === '0') return 'SZ';
  return inferMarket(r.Code);
}
function inferMarket(code) {
  code = String(code || '');
  // 北交所：920 新号段（2024 起）+ 43/83/87/88 老号段，优先于沪市 9 段判定
  if (/^(920|8|4)/.test(code)) return 'BJ';
  if (/^(60|68|9)/.test(code)) return 'SH';
  return 'SZ';
}
function prefixOf(code, market) {
  // 按代码前缀强制识别北交所，避免前端传错 market（如 920953 被标成 SZ）
  const c = String(code || '').trim();
  if (/^(920|8|4)/.test(c)) return 'bj';
  if (market === 'SH') return 'sh';
  if (market === 'BJ') return 'bj';
  if (market === 'SZ') return 'sz';
  return inferMarket(c) === 'SH' ? 'sh' : inferMarket(c) === 'BJ' ? 'bj' : 'sz';
}
function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function round2(v) { const n = toNum(v); return n == null ? null : +n.toFixed(2); }

// 东财池内价格为放大 1000 倍的整数（13460 -> 13.46），统一还原成元
function poolPrice(v) {
  const n = toNum(v);
  if (n == null) return null;
  return +(n / 1000).toFixed(2);
}

// 东财涨停/跌停/炸板池：返回 { tc, pool }，tc 为总数
async function fetchEastPool(ctx, apiName, date, sort) {
  const url = `https://push2ex.eastmoney.com/${apiName}?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=300&sort=${encodeURIComponent(sort)}&date=${date}&_=1`;
  const res = await ctx.curl(url, { dataType: 'json', timeout: 10000, headers: { Referer: 'https://quote.eastmoney.com/' } });
  const body = res.data;
  if (!body || body.rc !== 0 || !body.data) return null;
  return body.data;
}

// YYYYMMDD 加减天数（UTC 计算，避免本地时区偏移）
function shiftDateStr(dateStr, days) {
  const s = String(dateStr || '');
  if (!/^\d{8}$/.test(s)) return '';
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(4, 6)) - 1;
  const d = Number(s.slice(6, 8));
  const t = new Date(Date.UTC(y, m, d + days));
  return String(t.getUTCFullYear())
    + String(t.getUTCMonth() + 1).padStart(2, '0')
    + String(t.getUTCDate()).padStart(2, '0');
}

// 当前交易日（北京时间，周末回退到周五）
function stockTradeDate() {
  const bj = new Date(Date.now() + 8 * 3600 * 1000);
  const day = bj.getUTCDay();
  const back = day === 0 ? 2 : (day === 6 ? 1 : 0);
  return shiftDateStr(
    String(bj.getUTCFullYear()) + String(bj.getUTCMonth() + 1).padStart(2, '0') + String(bj.getUTCDate()).padStart(2, '0'),
    -back,
  );
}

// 最近 n 个工作日候选日期（YYYYMMDD，跳过周末），按日期升序
function tradingCandidates(n) {
  const out = [];
  const d = new Date();
  // 以北京时间日历为准（ subtract 8h 偏移后再取 UTC 日期）
  const bj = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  const cur = new Date(Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate()));
  while (out.length < n) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) {
      out.push(String(cur.getUTCFullYear()) + String(cur.getUTCMonth() + 1).padStart(2, '0') + String(cur.getUTCDate()).padStart(2, '0'));
    }
    cur.setUTCDate(cur.getUTCDate() - 1);
  }
  return out.reverse();
}

// 并发限制执行器
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

// 东财封板时间 92500 -> 09:25
function fmtTime(v) {
  const s = String(v == null ? '' : v).padStart(6, '0');
  if (!/^\d{6}$/.test(s)) return '';
  return s.slice(0, 2) + ':' + s.slice(2, 4);
}

// 情绪温度分（0-100）：涨跌停强度30 + 封板健康15 + 昨日溢价15 + 连板热度15 + 空间高度25
function calcSentimentMetrics({
  limitUp = 0, limitDown = 0, brokenBoard = 0, maxBoard = 0, lianbanCount = 0, premium = null,
}) {
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  const sealed = limitUp + brokenBoard;
  const sealRate = sealed > 0 ? +(limitUp / sealed * 100).toFixed(1) : 0;
  const brokenRate = +(100 - sealRate).toFixed(1);
  const fStrength = clamp(limitUp - limitDown * 2, 30);
  const fSeal = clamp((sealRate / 100) * 15, 15);
  const fPremium = premium == null ? 0 : clamp(premium * 1.5, 15);
  const fLianban = clamp(lianbanCount * 1.5, 15);
  const fHeight = clamp(maxBoard * 4, 25);
  const temperature = Math.round(fStrength + fSeal + fPremium + fLianban + fHeight);
  return {
    sealRate, brokenRate, temperature,
    factors: [
      { name: '涨跌停强度', score: fStrength, max: 30 },
      { name: '封板健康', score: +fSeal.toFixed(1), max: 15 },
      { name: '昨日溢价', score: +fPremium.toFixed(1), max: 15 },
      { name: '连板热度', score: fLianban, max: 15 },
      { name: '空间高度', score: fHeight, max: 25 },
    ],
  };
}

// 各阶段的经验持续区间（A股短线情绪周期常见规律，用于参考对照）
const STAGE_PROFILE = {
  ice: { key: 'ice', name: '冰点', color: '#2f54eb', typicalMin: 1, typicalMax: 3, note: '跌停收敛、跌无可跌后转入启动，通常 1-3 天' },
  start: { key: 'start', name: '启动', color: '#eb2f96', typicalMin: 1, typicalMax: 3, note: '首板试错期，赚钱效应刚起步，1-3 天' },
  ferment: { key: 'ferment', name: '发酵', color: '#fa8c16', typicalMin: 2, typicalMax: 5, note: '梯队成型、赚钱效应扩散，主升阶段 2-5 天' },
  climax: { key: 'climax', name: '高潮', color: '#f5222d', typicalMin: 1, typicalMax: 3, note: '涨停潮、空间板打开，见顶特征，1-3 天' },
  ebb: { key: 'ebb', name: '退潮', color: '#52c41a', typicalMin: 2, typicalMax: 6, note: '亏钱效应蔓延，赚钱效应衰减，2-6 天' },
};

// 各阶段的判定规则（前端展示用，顺序即判定优先级）
const STAGE_LIST = [
  { key: 'ice', name: '冰点', color: '#2f54eb', rule: '温度 < 22，或 涨停 < 20 且 跌停 ≥ 涨停，或 最高连板 ≤ 2 且 涨停 < 30', desc: '涨停稀少、跌停增多、空间高度压缩，亏钱效应集中释放。' },
  { key: 'ebb', name: '退潮', color: '#52c41a', rule: '温度 < 40，或 炸板率 ≥ 45%，或 昨日涨停溢价 < 0', desc: '炸板率抬升、昨日涨停溢价转弱、高位股亏钱效应蔓延。' },
  { key: 'climax', name: '高潮', color: '#f5222d', rule: '温度 ≥ 75，或 涨停 ≥ 80 家且最高连板 ≥ 6', desc: '涨停潮、空间板打开、晋级率高位，情绪极度亢奋。' },
  { key: 'ferment', name: '发酵', color: '#fa8c16', rule: '温度 ≥ 55，或 最高连板 ≥ 4', desc: '板块梯队成型、2进3成功率提升、赚钱效应扩散。' },
  { key: 'start', name: '启动', color: '#eb2f96', rule: '以上条件均不满足时的默认阶段', desc: '首板与2板批量涌现、跌停收敛、炸板率回落，情绪试探性修复。' },
];

// 情绪周期阶段：温度 + 关键指标交叉判断
// 判定按顺序短路匹配：冰点 → 退潮 → 高潮 → 发酵 → 启动
// 每个阶段返回 rule（命中的具体规则），用于页面解释「为什么是这个阶段」
function judgeStage({ temperature, limitUp, limitDown, maxBoard, brokenRate, premium }) {
  // 冰点：情绪极冷，涨停稀少/跌停多于涨停/高度≤2
  if (temperature < 22) {
    return {
      key: 'ice', name: '冰点', color: '#2f54eb', rule: `温度 ${temperature} < 22`,
      desc: '涨停稀少、跌停增多、空间高度压缩，亏钱效应集中释放。',
      strategy: '左侧试错窗口，小仓位关注首板与破冰信号，等待跌停收敛、连板梯队重建。',
    };
  }
  if (limitUp < 20 && limitDown >= limitUp) {
    return {
      key: 'ice', name: '冰点', color: '#2f54eb', rule: `涨停 ${limitUp} 家 < 20 且 跌停 ${limitDown} 家 ≥ 涨停家数`,
      desc: '涨停稀少、跌停增多、空间高度压缩，亏钱效应集中释放。',
      strategy: '左侧试错窗口，小仓位关注首板与破冰信号，等待跌停收敛、连板梯队重建。',
    };
  }
  if (maxBoard <= 2 && limitUp < 30) {
    return {
      key: 'ice', name: '冰点', color: '#2f54eb', rule: `最高连板 ${maxBoard} ≤ 2 且 涨停 ${limitUp} 家 < 30`,
      desc: '涨停稀少、跌停增多、空间高度压缩，亏钱效应集中释放。',
      strategy: '左侧试错窗口，小仓位关注首板与破冰信号，等待跌停收敛、连板梯队重建。',
    };
  }
  // 退潮：炸板率高、溢价转负、高度回落
  if (temperature < 40) {
    return {
      key: 'ebb', name: '退潮', color: '#52c41a', rule: `温度 ${temperature} < 40`,
      desc: '炸板率抬升、昨日涨停溢价转弱、高位股亏钱效应蔓延。',
      strategy: '空仓或轻仓，回避高位接力与反包，只做逆势活口或低位首板套利。',
    };
  }
  if (brokenRate >= 45) {
    return {
      key: 'ebb', name: '退潮', color: '#52c41a', rule: `炸板率 ${brokenRate}% ≥ 45%`,
      desc: '炸板率抬升、昨日涨停溢价转弱、高位股亏钱效应蔓延。',
      strategy: '空仓或轻仓，回避高位接力与反包，只做逆势活口或低位首板套利。',
    };
  }
  if (premium != null && premium < 0) {
    return {
      key: 'ebb', name: '退潮', color: '#52c41a', rule: `昨日涨停今日溢价 ${premium}% < 0`,
      desc: '炸板率抬升、昨日涨停溢价转弱、高位股亏钱效应蔓延。',
      strategy: '空仓或轻仓，回避高位接力与反包，只做逆势活口或低位首板套利。',
    };
  }
  // 高潮：温度高、涨停多、空间板打开
  if (temperature >= 75) {
    return {
      key: 'climax', name: '高潮', color: '#f5222d', rule: `温度 ${temperature} ≥ 75`,
      desc: '涨停潮、空间板打开、晋级率高位，情绪极度亢奋。',
      strategy: '警惕一致转分歧，逐步减仓、卖出跟风股，不盲目追高。',
    };
  }
  if (limitUp >= 80 && maxBoard >= 6) {
    return {
      key: 'climax', name: '高潮', color: '#f5222d', rule: `涨停 ${limitUp} 家 ≥ 80 且最高连板 ${maxBoard} ≥ 6`,
      desc: '涨停潮、空间板打开、晋级率高位，情绪极度亢奋。',
      strategy: '警惕一致转分歧，逐步减仓、卖出跟风股，不盲目追高。',
    };
  }
  // 发酵：梯队成型、高度拓展
  if (temperature >= 55) {
    return {
      key: 'ferment', name: '发酵', color: '#fa8c16', rule: `温度 ${temperature} ≥ 55`,
      desc: '板块梯队成型、2进3成功率提升、赚钱效应扩散。',
      strategy: '聚焦龙头与板块中军，是短线进攻的主战场。',
    };
  }
  if (maxBoard >= 4) {
    return {
      key: 'ferment', name: '发酵', color: '#fa8c16', rule: `最高连板 ${maxBoard} ≥ 4`,
      desc: '板块梯队成型、2进3成功率提升、赚钱效应扩散。',
      strategy: '聚焦龙头与板块中军，是短线进攻的主战场。',
    };
  }
  // 启动/修复（默认）
  return {
    key: 'start', name: '启动', color: '#eb2f96', rule: `温度 ${temperature}，未触发其它阶段条件`,
    desc: '首板与2板批量涌现、跌停收敛、炸板率回落，情绪试探性修复。',
    strategy: '轻仓试错首个1进2，仓位可逐步提升，关注新题材节点票。',
  };
}

// 常见热门股：短前缀/全拼搜索时优先展示，提升“智能”体验
// 同时作为本地候选补充——公开 suggest 对全拼（如 maotai）常返回空，用本地全拼匹配兜底
const HOT_STOCKS = [
  { code: '600519', name: '贵州茅台', market: 'SH' }, { code: '000858', name: '五粮液', market: 'SZ' },
  { code: '601318', name: '中国平安', market: 'SH' }, { code: '000001', name: '平安银行', market: 'SZ' },
  { code: '300750', name: '宁德时代', market: 'SZ' }, { code: '600036', name: '招商银行', market: 'SH' },
  { code: '601899', name: '紫金矿业', market: 'SH' }, { code: '600030', name: '中信证券', market: 'SH' },
  { code: '002594', name: '比亚迪', market: 'SZ' }, { code: '601012', name: '隆基绿能', market: 'SH' },
  { code: '600900', name: '长江电力', market: 'SH' }, { code: '000333', name: '美的集团', market: 'SZ' },
  { code: '601888', name: '中国中免', market: 'SH' }, { code: '300059', name: '东方财富', market: 'SZ' },
  { code: '600276', name: '恒瑞医药', market: 'SH' }, { code: '002415', name: '海康威视', market: 'SZ' },
  { code: '601166', name: '兴业银行', market: 'SH' }, { code: '000651', name: '格力电器', market: 'SZ' },
  { code: '603259', name: '药明康德', market: 'SH' }, { code: '002475', name: '立讯精密', market: 'SZ' },
  { code: '600887', name: '伊利股份', market: 'SH' }, { code: '688981', name: '中芯国际', market: 'SH' },
  { code: '000725', name: '京东方A', market: 'SZ' }, { code: '601398', name: '工商银行', market: 'SH' },
  { code: '300124', name: '汇川技术', market: 'SZ' }, { code: '600028', name: '中国石化', market: 'SH' },
  { code: '000568', name: '泸州老窖', market: 'SZ' }, { code: '601857', name: '中国石油', market: 'SH' },
  { code: '300760', name: '迈瑞医疗', market: 'SZ' }, { code: '002230', name: '科大讯飞', market: 'SZ' },
  { code: '601988', name: '中国银行', market: 'SH' }, { code: '601881', name: '中国银河', market: 'SH' },
];
const HOT_CODES = new Set(HOT_STOCKS.map(s => s.code));

/**
 * 相关度打分：分数越高越靠前，0 表示不相关。
 * 维度：代码 / 中文名 / 拼音首字母 / 全拼，精确 > 前缀 > 包含。
 */
function matchScore(kw, f) {
  if (!kw) return 0;
  let best = 0;
  const fields = [
    { v: f.code, exact: 100, prefix: 80, contains: 40 },   // 代码：最高权重
    { v: f.name, exact: 95, prefix: 70, contains: 30 },    // 中文名
    { v: f.initial, exact: 90, prefix: 65, contains: 25 }, // 首字母
    { v: f.full, exact: 88, prefix: 60, contains: 20 },    // 全拼
  ];
  for (const item of fields) {
    const v = String(item.v || '').toLowerCase();
    if (!v) continue;
    if (v === kw) best = Math.max(best, item.exact);
    else if (v.startsWith(kw)) best = Math.max(best, item.prefix);
    else if (v.indexOf(kw) !== -1) best = Math.max(best, item.contains);
  }
  // 全拼前缀的额外加分：输入 maotai 命中 guizhoumaotai 的后缀也算强相关
  if (f.full && f.full.indexOf(kw) !== -1) best = Math.max(best, 20);
  return best;
}

module.exports = StockService;
