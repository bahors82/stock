'use strict';

const { Service } = require('egg');

/**
 * 个股资料服务：行业 / 板块 / 概念 / 财务 / 估值
 *
 * 数据来源（均为公开接口）：
 *   1. 东方财富 F10 公司概况   → 行业分类、上市信息、注册资本、经营范围
 *   2. 东方财富 datacenter    → 所属板块（含板块类型、入选理由）、主要财务指标
 *   3. 东方财富 push2 slist   → 板块行情（涨跌幅、主力净流入、领涨股）
 *   4. 腾讯行情（复用 stock 服务）→ PE / PB / 市值 / 换手率等估值指标
 *
 * 结果按「市场+代码」缓存 30 分钟，财务与板块变动不频繁，无需频繁回源。
 */

const UA_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  Referer: 'https://emweb.securities.eastmoney.com/',
};

const CACHE_TTL = 30 * 60 * 1000;
const cache = new Map();

function toNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeMarket(market, code) {
  const m = String(market || '').trim().toUpperCase();
  if ([ 'SH', 'SZ', 'BJ' ].includes(m)) return m;
  // 北交所：920xxx 为换发新号，另有 43/83/87/88 开头的老号
  if (/^(920|4|8)/.test(code)) return 'BJ';
  if (/^(6|9)/.test(code)) return 'SH';
  return 'SZ';
}

// push2 市场号：沪市 1，深市/北交所 0
function push2Market(market) {
  return market === 'SH' ? 1 : 0;
}

// 指数成分 / 交易特征类板块（不是真正的概念题材，单独归类）
const FEATURE_BOARD_RE = /首亏|首盈|连续亏损|连续盈利|近期新高|百日新高|创新高|昨日|近期|股东户数|减持|增持|龙虎榜|高送转|预盈|预亏|股权转让|ST股|次新股|破净|高股息|机构重仓|社保|QFII|沪股通|深股通|融资融券|转融券|标普|富时|MSCI|道琼斯|沪深|中证|上证|深证|创业板|科创|北证|同花顺|东方财富|机构|基金|专精特新|独角兽|壳资源|破发|高负债/;

class StockProfileService extends Service {

  /**
   * 个股资料聚合
   * @param {Object} query { market, code }
   */
  async profile(query = {}) {
    const codeStr = String(query.code || '').trim();
    if (!/^\d{6}$/.test(codeStr)) return { code: -1, msg: '股票代码格式不正确' };
    const market = normalizeMarket(query.market, codeStr);
    const cacheKey = `${market}${codeStr}`;

    const cached = cache.get(cacheKey);
    if (cached && Date.now() - cached.time < CACHE_TTL) {
      return { code: 1, data: cached.data, cached: true };
    }

    let target = { code: codeStr, market };
    let [ boardRows, boardQuotes, financeRows, survey, coreConcept, quote ] = await this.fetchAll(target);

    // 北交所换发新号（430/83/87/88 → 920xxx）：老号查不到 F10 时自动换新号重试
    if (market === 'BJ' && (!financeRows.length || !survey)) {
      const newCode = await this.resolveCurrentCode(codeStr);
      if (newCode) {
        const retry = { code: newCode, market };
        const [ b2, q2, f2, s2, c2 ] = await this.fetchAll(retry);
        if (f2.length || s2) {
          target = retry;
          boardRows = b2; boardQuotes = q2; financeRows = f2; survey = s2; coreConcept = c2;
        }
      }
    }

    const data = this.buildProfile({
      code: target.code, market: target.market,
      boardRows, boardQuotes, financeRows, survey, coreConcept, quote,
    });
    cache.set(cacheKey, { time: Date.now(), data });
    return { code: 1, data };
  }

  /** 并行拉取全部数据源 */
  async fetchAll({ code, market }) {
    const secucode = `${code}.${market}`;
    return Promise.all([
      this.fetchBoards(secucode),
      this.fetchBoardQuotes(code, market),
      this.fetchFinance(secucode),
      this.fetchSurvey(market, code),
      this.fetchCoreConcept(market, code),
      this.ctx.service.operate.stock.fetchQuote(code, market).catch(() => null),
    ]);
  }

  /** 通过东财 suggest 查当前有效代码（北交所换号用） */
  async resolveCurrentCode(code) {
    const url = 'https://searchapi.eastmoney.com/api/suggest/get'
      + `?input=${code}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=5`;
    const json = await this.fetchJson(url);
    const rows = (json && json.QuotationCodeTable && json.QuotationCodeTable.Data) || [];
    const hit = rows.find(r => /^\d{6}$/.test(r.Code || '') && r.Code !== code);
    return hit ? hit.Code : null;
  }

  // ---------- 数据源 ----------

  /** 所属板块（含类型与入选理由） */
  async fetchBoards(secucode) {
    const url = 'https://datacenter.eastmoney.com/securities/api/data/get'
      + `?type=RPT_F10_CORETHEME_BOARDTYPE&sty=ALL`
      + `&filter=${encodeURIComponent(`(SECUCODE="${secucode}")`)}`
      + '&p=1&ps=80&sr=-1&st=BOARD_RANK&source=HSF10&client=PC';
    const json = await this.fetchJson(url);
    const rows = json && json.result && json.result.data;
    return Array.isArray(rows) ? rows : [];
  }

  /** 板块行情：涨跌幅 / 主力净流入 / 领涨股 */
  async fetchBoardQuotes(code, market) {
    const url = 'https://push2.eastmoney.com/api/qt/slist/get'
      + `?spt=3&fltt=2&invt=2&fields=f12,f13,f14,f3,f62,f128,f140,f136`
      + `&secid=${push2Market(market)}.${code}&pn=1&pz=80&po=1`;
    const json = await this.fetchJson(url);
    const diff = json && json.data && json.data.diff;
    if (!diff) return {};
    const list = Array.isArray(diff) ? diff : Object.keys(diff).map(k => diff[k]);
    const map = {};
    list.forEach(item => {
      if (!item || !item.f12) return;
      map[item.f12] = {
        changePercent: toNum(item.f3),
        mainInflow: toNum(item.f62),
        leader: item.f128 || '',
        leaderCode: item.f140 || '',
        leaderChange: toNum(item.f136),
      };
    });
    return map;
  }

  /** 主要财务指标（近 6 期） */
  async fetchFinance(secucode) {
    const url = 'https://datacenter.eastmoney.com/securities/api/data/get'
      + `?type=RPT_F10_FINANCE_MAINFINADATA&sty=APP_F10_MAINFINADATA`
      + `&filter=${encodeURIComponent(`(SECUCODE="${secucode}")`)}`
      + '&p=1&ps=6&sr=-1&st=REPORT_DATE&source=HSF10&client=PC';
    const json = await this.fetchJson(url);
    const rows = json && json.result && json.result.data;
    return Array.isArray(rows) ? rows : [];
  }

  /** F10 公司概况 */
  async fetchSurvey(market, code) {
    const url = `https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/PageAjax?code=${market}${code}`;
    const json = await this.fetchJson(url);
    const jbzl = json && json.jbzl && json.jbzl[0];
    const fxxg = json && json.fxxg && json.fxxg[0];
    if (!jbzl && !fxxg) return null;
    return { jbzl: jbzl || {}, fxxg: fxxg || {} };
  }

  /** F10 核心题材（长文本要点） */
  async fetchCoreConcept(market, code) {
    const url = `https://emweb.securities.eastmoney.com/PC_HSF10/CoreConception/PageAjax?code=${market}${code}`;
    const json = await this.fetchJson(url);
    const hxtc = json && json.hxtc;
    if (!Array.isArray(hxtc)) return [];
    return hxtc.map(x => ({
      keyword: x.KEYWORD || '',
      content: String(x.MAINPOINT_CONTENT || '').replace(/\s+/g, ' ').trim(),
    })).filter(x => x.content);
  }

  /** 统一请求 + 解析（失败不抛错，返回 null） */
  async fetchJson(url) {
    try {
      const res = await this.ctx.curl(url, {
        dataType: 'json',
        timeout: 12000,
        headers: UA_HEADERS,
      });
      return res && res.data;
    } catch (e) {
      this.ctx.logger.warn('[stockProfile] 拉取失败 %s: %s', url.slice(0, 90), e.message);
      return null;
    }
  }

  // ---------- 组装 ----------

  buildProfile({ code, market, boardRows, boardQuotes, financeRows, survey, coreConcept, quote }) {
    const jbzl = (survey && survey.jbzl) || {};
    const fxxg = (survey && survey.fxxg) || {};

    // ---- 板块分类 ----
    const industries = [];
    const regions = [];
    const concepts = [];
    const indexes = [];
    boardRows.forEach(r => {
      const name = r.BOARD_NAME || '';
      if (!name) return;
      const q = boardQuotes[r.NEW_BOARD_CODE] || {};
      const item = {
        name,
        code: r.NEW_BOARD_CODE || '',
        rank: toNum(r.BOARD_RANK),
        reason: String(r.SELECTED_BOARD_REASON || '').replace(/\s+/g, ' ').trim(),
        changePercent: q.changePercent != null ? q.changePercent : null,
        mainInflow: q.mainInflow != null ? q.mainInflow : null,
        leader: q.leader || '',
        leaderCode: q.leaderCode || '',
      };
      const type = r.BOARD_TYPE;
      if (type === '行业') industries.push(item);
      else if (type === '板块') regions.push(item);
      // 无类型时：名称像交易特征/指数成分 → 归入该组；否则（有入选理由）视为概念题材
      else if (FEATURE_BOARD_RE.test(name)) indexes.push(item);
      else if (item.reason) concepts.push(item);
      else indexes.push(item);
    });
    const byRank = (a, b) => (a.rank || 999) - (b.rank || 999);
    industries.sort(byRank);
    regions.sort(byRank);
    concepts.sort(byRank);
    indexes.sort(byRank);

    // ---- 行业分类 ----
    const emChain = jbzl.EM2016 ? String(jbzl.EM2016).split('-').map(s => s.trim()).filter(Boolean) : [];
    const industry = {
      em: emChain,
      emName: emChain[emChain.length - 1] || '',
      csrc: jbzl.INDUSTRYCSRC1 || '',
      csrcName: jbzl.INDUSTRYCSRC1 ? String(jbzl.INDUSTRYCSRC1).split('-').pop().trim() : '',
      province: jbzl.PROVINCE || '',
      boards: industries.map(i => i.name),
    };

    // ---- 财务 ----
    const pickFinance = row => ({
      reportDate: row.REPORT_DATE_NAME || '',
      reportDateISO: row.REPORT_DATE ? String(row.REPORT_DATE).slice(0, 10) : '',
      reportType: row.REPORT_TYPE || '',
      revenue: toNum(row.TOTALOPERATEREVE),
      revenueYoy: toNum(row.TOTALOPERATEREVETZ),
      netProfit: toNum(row.PARENTNETPROFIT),
      netProfitYoy: toNum(row.PARENTNETPROFITTZ),
      deductProfit: toNum(row.KCFJCXSYJLR),
      eps: toNum(row.EPSJB),
      bps: toNum(row.BPS),
      roe: toNum(row.ROEJQ),
      roic: toNum(row.ROIC),
      grossMargin: toNum(row.XSMLL),
      netMargin: toNum(row.XSJLL),
      debtRatio: toNum(row.ZCFZL),
      ocfPerShare: toNum(row.MGJYXJJE),
      revenuePerShare: toNum(row.MGZBGJ),
      staffNum: toNum(row.STAFF_NUM),
    });
    const history = (financeRows || []).map(pickFinance);
    const finance = history[0] || null;

    // ---- 公司概况 ----
    const company = {
      name: jbzl.SECURITY_NAME_ABBR || (quote && quote.name) || '',
      fullName: jbzl.ORG_NAME || '',
      type: jbzl.SECURITY_TYPE || '',
      market: jbzl.TRADE_MARKET || '',
      listDate: fxxg.LISTING_DATE ? String(fxxg.LISTING_DATE).slice(0, 10) : '',
      issuePrice: toNum(fxxg.ISSUE_PRICE),
      issuePe: toNum(fxxg.AFTER_ISSUE_PE),
      raiseFund: toNum(fxxg.TOTAL_FUNDS),
      regCapital: jbzl.REG_CAPITAL || '',
      employeeNum: toNum(jbzl.EMP_NUM),
      president: jbzl.PRESIDENT || '',
      address: jbzl.ADDRESS || '',
      businessScope: String(jbzl.BUSINESS_SCOPE || '').replace(/\s+/g, ' ').trim(),
    };

    // ---- 估值（腾讯行情）----
    const valuation = quote ? {
      pe: toNum(quote.pe),
      pb: toNum(quote.pb),
      totalCap: toNum(quote.totalCap),
      floatCap: toNum(quote.floatCap),
      turnover: toNum(quote.turnover),
      volumeRatio: toNum(quote.volumeRatio),
    } : {};

    return {
      code,
      market,
      name: company.name,
      company,
      industry,
      boards: { industries, regions, concepts, indexes },
      concepts,
      coreConcept,
      finance,
      financeHistory: history,
      valuation,
      updatedAt: Date.now(),
    };
  }
}

module.exports = StockProfileService;
