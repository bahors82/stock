'use strict';

const { Service } = require('egg');
const tdx = require('../../common/tdx_parser');
const pool = require('../../common/stock_pool');
const klineCache = require('../../common/kline');

/**
 * 内置公式的强制筛选口径（后端兜底，与前端 FORMULA_PRESETS 保持一致）。
 * - minKlineDays：该公式所需的最少K线根数，不足则自动提高（否则长窗口函数口径失真）
 * - board：固定板块过滤；'MAIN_ONLY' = 仅沪深主板（剔除创业板/科创板/北交所）
 * - excludeSt：是否剔除 ST
 * - maxBias：固定乖离率上限；0 = 不限制
 */
const FORMULA_PRESETS = {
  // minKlineDays 250：COUNT(天量事件,120) 统计半年内出现次数时，
  // 每个事件的判定需回看 120 天，K线不足 241 根会导致次数严重失真（实测 130 根时次数虚高到 21）。
  天量战法: { board: 'MAIN_ONLY', excludeSt: true, minKlineDays: 250, maxBias: 0 },
};

/**
 * 公式选股引擎
 * - 公式 CRUD（MongoDB）
 * - 异步选股任务：筛选股票池 -> 逐只拉日K -> 跑通达信公式 -> 收集命中
 * - 进度存内存，供前端轮询
 */
class StockScreenerService extends Service {

  constructor(props) {
    super(props);
    this.Formula = this.ctx.model.StockFormula;
  }

  // ---------- 公式 CRUD ----------
  async formulaList() {
    const list = await this.Formula.find().sort({ builtin: -1, createdAt: -1 }).lean();
    return { code: 1, data: list };
  }

  async formulaCreate(body) {
    const name = String(body.name || '').trim();
    const formula = String(body.formula || '').trim();
    if (!name) return { code: -1, msg: '请输入公式名称' };
    if (!formula) return { code: -1, msg: '请输入公式内容' };
    // 校验公式语法
    try { tdx.compile(formula); } catch (e) { return { code: -2, msg: '公式语法错误：' + e.message }; }
    if (await this.Formula.findOne({ name })) return { code: -3, msg: '公式名称已存在' };
    const doc = await this.Formula.create({ name, formula, description: body.description || '', builtin: false });
    return { code: 1, msg: '公式已保存', data: doc };
  }

  async formulaUpdate(id, body) {
    const name = String(body.name || '').trim();
    const formula = String(body.formula || '').trim();
    if (!name || !formula) return { code: -1, msg: '名称和公式不能为空' };
    try { tdx.compile(formula); } catch (e) { return { code: -2, msg: '公式语法错误：' + e.message }; }
    const dup = await this.Formula.findOne({ name, _id: { $ne: id } });
    if (dup) return { code: -3, msg: '公式名称已存在' };
    await this.Formula.updateOne({ _id: id }, { $set: { name, formula, description: body.description || '' } });
    return { code: 1, msg: '更新成功' };
  }

  async formulaDestroy(id) {
    const doc = await this.Formula.findOne({ _id: id }).lean();
    if (doc && doc.builtin) return { code: -1, msg: '内置示例公式不可删除' };
    await this.Formula.deleteOne({ _id: id });
    return { code: 1, msg: '删除成功' };
  }

  // ---------- 股票池 ----------
  async poolInfo() {
    const info = pool.cacheInfo();
    return { code: 1, data: info };
  }

  async refreshPool() {
    try {
      const list = await pool.getPool(this.ctx, true);
      return { code: 1, msg: '股票池已更新', count: list.length };
    } catch (e) {
      return { code: -1, msg: '股票池更新失败：' + e.message };
    }
  }

  // 清空K线缓存（手动刷新行情用）
  clearKlineCache() {
    const n = klineCache.cacheClear();
    return { code: 1, msg: `已清空 ${n} 条K线缓存` };
  }

  // ---------- 异步选股 ----------
  startScreening(opts) {
    const taskId = 'task_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    const task = {
      id: taskId, status: 'running', progress: 0, total: 0, scanned: 0,
      hits: [], error: null, startedAt: Date.now(), opts,
    };
    getTasks()[taskId] = task;
    // 不 await，后台执行
    this.runScreening(task).catch(e => {
      task.status = 'error'; task.error = e.message;
      this.ctx.logger.error('[screening] 失败: %s', e.stack || e.message);
    });
    return { code: 1, data: { taskId } };
  }

  async runScreening(task) {
    const { formulaId, board, excludeSt, minCap, maxCap, klineDays = 80, maxBias = 0 } = task.opts;
    // 乖离率上限（%）：C 相对 MA20 偏离超过此值则剔除，避免选出暴涨后远离均线的票。
    // 0 或空表示不启用过滤。
    const biasLimit = Math.max(0, Number(maxBias) || 0);
    task.biasLimit = biasLimit;
    task.biasFiltered = 0;
    const formula = await this.Formula.findOne({ _id: formulaId }).lean();
    if (!formula) throw new Error('公式不存在');
    const compiled = tdx.compile(formula.formula);

    // 内置公式的强制口径（后端兜底，避免前端漏配导致选出口径不对的票）：
    // - 天量战法需要半年(120交易日)量能窗口，K线天数不足 130 会导致 HHV 窗口不全；
    // - 该战法按定义剔除 ST / 创业板 / 科创板 / 北交所，故固定按「仅沪深主板 + 排除ST」过滤。
    const preset = FORMULA_PRESETS[formula.name];
    let effBoard = board;
    let effExcludeSt = excludeSt;
    let effKlineDays = Number(klineDays) || 80;
    let effBiasLimit = biasLimit;
    if (preset) {
      if (preset.minKlineDays && effKlineDays < preset.minKlineDays) effKlineDays = preset.minKlineDays;
      if (preset.board) effBoard = preset.board;
      if (preset.excludeSt != null) effExcludeSt = preset.excludeSt;
      // 天量战法强制关闭乖离率上限：天量股当天暴涨、股价天然远离 MA20，
      // 沿用默认 15% 上限会系统性误杀该战法的目标票。
      if (preset.maxBias != null) effBiasLimit = preset.maxBias;
      task.presetApplied = {
        ...preset, board: effBoard, excludeSt: effExcludeSt,
        klineDays: effKlineDays, maxBias: effBiasLimit,
      };
    }
    task.klineDays = effKlineDays;
    task.biasLimit = effBiasLimit;

    let list = await pool.getPool(this.ctx);
    list = pool.filterPool(list, { board: effBoard, excludeSt: effExcludeSt, minCap, maxCap });
    task.total = list.length;
    task.scanned = 0;
    task.cacheHits = 0;
    task.netFetches = 0;
    task.concurrency = 0;

    // 并发度：默认10（实测并发10比串行快2.3倍），范围 2~20。
    // 连续请求失败（疑似反爬限流）时集体退避降速，恢复后逐步收敛回全速。
    const conc = Math.max(2, Math.min(20, Number(task.opts.concurrency) || 10));
    task.concurrency = conc;
    let failStreak = 0;
    let backoff = 0; // 当前退避毫秒数，所有 worker 共享
    const hits = [];
    let cursor = 0;
    const sleep = ms => new Promise(r => setTimeout(r, ms));

    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= list.length) return;
        if (backoff > 0) await sleep(backoff);
        const stock = list[idx];
        try {
          const kline = await this.fetchKline(stock.code, stock.market, effKlineDays, task);
          if (kline && kline.close.length >= 20) {
            failStreak = 0;
            backoff = Math.max(0, backoff - 20); // 成功则逐步收敛退避
            // 传入名称/代码，供 NAMELIKE/CODELIKE 判定涨停阈值（ST/创业板/北交所）
            const res = tdx.evaluate(compiled, kline, { name: stock.name, code: stock.code });
            if (res.signal) {
              // 实时价在开盘前可能为 0，用K线最新收盘价回填并算涨跌幅
              const closes = kline.close;
              const lastPrice = closes[closes.length - 1];
              const prevPrice = closes[closes.length - 2];
              // 乖离率过滤：C 相对 MA20 的偏离超过上限则剔除（暴涨后远离均线的形态）
              let overBias = false;
              if (effBiasLimit > 0 && closes.length >= 20) {
                let sum = 0;
                for (let i = closes.length - 20; i < closes.length; i++) sum += closes[i];
                const ma20 = sum / 20;
                const bias = ma20 > 0 ? (lastPrice - ma20) / ma20 * 100 : 0;
                if (Math.abs(bias) > effBiasLimit) {
                  task.biasFiltered++;
                  overBias = true;
                }
              }
              if (!overBias) {
                const price = stock.price > 0 ? stock.price : lastPrice;
                const changePercent = stock.changePercent || (prevPrice > 0
                  ? Number(((lastPrice - prevPrice) / prevPrice * 100).toFixed(2)) : null);
                hits.push({
                  code: stock.code, name: stock.name, market: stock.market, board: stock.board,
                  price, changePercent, marketCap: stock.marketCap, isSt: stock.isSt,
                });
              }
            }
          } else {
            // 拉取失败：连续失败累加退避（上限1.5s），等效降低有效并发
            failStreak++;
            if (failStreak >= 5) {
              backoff = Math.min(1500, backoff + 80);
              if (failStreak % 10 === 0) {
                this.ctx.logger.warn('[screening] 连续失败 %d，退避 %dms', failStreak, backoff);
              }
            }
          }
        } catch (e) { /* 单只失败不影响整体 */ }
        task.scanned++;
        task.progress = task.total ? Math.round(task.scanned / task.total * 100) : 100;
      }
    };
    // 固定 worker 池，退避机制动态调节实际请求速率
    const workers = [];
    for (let i = 0; i < Math.min(conc, list.length); i++) workers.push(worker());
    await Promise.all(workers);

    // 按市值降序
    hits.sort((a, b) => (b.marketCap || 0) - (a.marketCap || 0));
    task.hits = hits;
    task.progress = 100;
    task.status = 'done';
    task.finishedAt = Date.now();
  }

  /**
   * 日K数据：返回 {close,open,high,low,volume,amount,dates}
   * 主源新浪（与股票池同域，反爬风险低），腾讯作为备用。
   */
  async fetchKline(code, market, days = 80, task) {
    // 缓存优先：命中则跳过网络请求（当日有效，跨日/TTL 自动失效）
    const ck = klineCache.cacheKey(code, market, days);
    const cached = klineCache.cacheGet(ck);
    if (cached) {
      if (task) task.cacheHits++;
      return cached;
    }
    if (task) task.netFetches++;
    const result = await this._fetchKlineRemote(code, market, days);
    if (result && result.close && result.close.length >= 20) klineCache.cacheSet(ck, result);
    return result;
  }

  /** 实际从公开接口拉取日K（新浪主源 / 腾讯备用） */
  async _fetchKlineRemote(code, market, days = 80) {
    // 北交所 920 段强制识别，忽略可能传错的 market
    const codeStr = String(code || '');
    const prefix = /^(920|8|4)/.test(codeStr) ? 'bj'
      : (market === 'SH' ? 'sh' : market === 'BJ' ? 'bj' : 'sz');
    // 主源：新浪
    try {
      const url = 'https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData'
        + '?symbol=' + prefix + code + '&scale=240&ma=no&datalen=' + days;
      const res = await this.ctx.curl(url, {
        dataType: 'json', timeout: 12000,
        headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://finance.sina.com.cn' },
      });
      const rows = res.data;
      if (Array.isArray(rows) && rows.length) {
        const out = { close: [], open: [], high: [], low: [], volume: [], amount: [], dates: [] };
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
    } catch (e) { /* 降级到备用源 */ }

    // 备用源：腾讯（返回 HTML 时即被反爬，跳过）
    try {
      const url = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param='
        + prefix + code + ',day,,,' + days + ',qfq';
      const res = await this.ctx.curl(url, {
        dataType: 'text', timeout: 12000,
        headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://gu.qq.com/' },
      });
      const text = String(res.data || '');
      if (text.trim().startsWith('<!DOCTYPE') || text.indexOf('qfqday') === -1) return null;
      const json = JSON.parse(text);
      const node = json.data && json.data[prefix + code];
      const rows = node && (node.qfqday || node.day) || [];
      if (!rows.length) return null;
      const out = { close: [], open: [], high: [], low: [], volume: [], amount: [], dates: [] };
      // 腾讯字段顺序：[日期, 开, 收, 高, 低, 成交量]
      for (const r of rows) {
        out.dates.push(r[0]); out.open.push(toNum(r[1])); out.close.push(toNum(r[2]));
        out.high.push(toNum(r[3])); out.low.push(toNum(r[4])); out.volume.push(toNum(r[5]));
        out.amount.push(toNum(r[5]) * toNum(r[2]));
      }
      return out;
    } catch (e) { return null; }
  }

  taskStatus(id) {
    const task = getTasks()[id];
    if (!task) return { code: -1, msg: '任务不存在或已过期' };
    return {
      code: 1,
      data: {
        id: task.id, status: task.status, progress: task.progress,
        total: task.total, scanned: task.scanned,
        count: task.hits.length, hits: task.status === 'done' ? task.hits : [],
        error: task.error,
        cacheHits: task.cacheHits || 0,
        netFetches: task.netFetches || 0,
        concurrency: task.concurrency || 0,
        biasLimit: task.biasLimit || 0,
        biasFiltered: task.biasFiltered || 0,
        klineDays: task.klineDays || 0,
        presetApplied: task.presetApplied || null,
        elapsedMs: (task.finishedAt || Date.now()) - (task.startedAt || Date.now()),
      },
    };
  }

  /** 把选中的股票批量加入自选行情列表 */
  async addToWatchlist(codes, group) {
    const list = Array.isArray(codes) ? codes : [];
    if (!list.length) return { code: -1, msg: '请先选择股票' };
    const groupName = await this.service.operate.stock.ensureGroup(group);
    const added = [];
    const skipped = [];
    for (const item of list) {
      const code = String(item.code || item).trim();
      if (!/^\d{6}$/.test(code)) continue;
      if (await this.StockQuote.findOne({ code })) { skipped.push(code); continue; }
      let quote = null;
      try { quote = await this.service.operate.stock.fetchQuote(code, item.market); } catch (e) { /* ignore */ }
      await this.StockQuote.create({
        code, name: item.name || (quote && quote.name) || '',
        market: item.market || (quote && quote.market) || (code.startsWith('6') ? 'SH' : 'SZ'),
        group: groupName,
        price: quote ? quote.price : (toNum(item.price)),
        change: quote ? quote.change : null,
        changePercent: quote ? quote.changePercent : toNum(item.changePercent),
        updatedAt: new Date(),
      });
      added.push(code);
    }
    return { code: 1, msg: '已加入自选', added, skipped };
  }

  get StockQuote() { return this.ctx.model.StockQuote; }
}

function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

// 任务存内存（进程级），定期清理超过 1 小时的
const TASKS = {};
function getTasks() {
  const now = Date.now();
  for (const k of Object.keys(TASKS)) {
    if (now - (TASKS[k].startedAt || 0) > 60 * 60 * 1000) delete TASKS[k];
  }
  return TASKS;
}

module.exports = StockScreenerService;
