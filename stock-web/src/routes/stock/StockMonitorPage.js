import React, { Component } from 'react';
import {
  Card, Col, Input, Button, Select, Icon, Tag, message, Spin, Modal, Table, Popconfirm, Dropdown, Menu,
} from 'antd';
import * as api from '../../services/stock';
import KLineChart from '../../components/KLineChart';
import MinuteChart from '../../components/MinuteChart';
import { fullPath } from '../../utils/nav';
import { isPathActive } from '../../utils/tabBus';

const Option = Select.Option;

// 「ALL」和「全部」是同一个分组，展示时统一为「全部」，请求时统一为「ALL」
const isAllGroup = name => name === 'ALL' || name === '全部';
const groupKey = name => (isAllGroup(name) ? 'ALL' : name);
const groupLabel = name => (isAllGroup(name) ? '全部' : name);
// 按规范 key 去重：ALL/全部 合并，同名分组只保留第一个
function normalizeGroups(groups) {
  const seen = {};
  const result = [];
  (groups || []).forEach(g => {
    const key = groupKey(g.name);
    if (seen[key]) return;
    seen[key] = true;
    result.push({ ...g, key, label: groupLabel(g.name) });
  });
  return result;
}

const PERIODS = [
  { k: 'minute', t: '分时' },
  { k: 'day', t: '日K' },
  { k: 'week', t: '周K' },
  { k: 'month', t: '月K' },
];

// 指数占位（接口返回前也能显示名称）
const INDEX_META = [
  { code: '000001', name: '上证指数' },
  { code: '399001', name: '深证成指' },
  { code: '399006', name: '创业板指' },
  { code: '000688', name: '科创50' },
  { code: '000300', name: '沪深300' },
];

// 自动刷新频率：用户选择后存本地，下次进入沿用；默认 1 秒
const REFRESH_INTERVAL_KEY = 'stock_monitor_refresh_interval';
const DEFAULT_REFRESH_INTERVAL = 1;
const REFRESH_OPTIONS = [0, 1, 5, 10, 30, 60];
function loadRefreshInterval() {
  try {
    const raw = localStorage.getItem(REFRESH_INTERVAL_KEY);
    if (raw === null || raw === '') return DEFAULT_REFRESH_INTERVAL;
    const n = Number(raw);
    return REFRESH_OPTIONS.indexOf(n) >= 0 ? n : DEFAULT_REFRESH_INTERVAL;
  } catch (e) {
    return DEFAULT_REFRESH_INTERVAL;
  }
}

const num = v => (v === null || v === undefined ? '--' : Number(v).toFixed(2));
// 成交额（万元）转万/亿显示
const money = v => {
  if (v === null || v === undefined) return '--';
  const w = Number(v);
  return w >= 10000 ? (w / 10000).toFixed(2) + '亿' : w.toFixed(0) + '万';
};
// 成交量（手）转万手显示
const volText = v => (v === null || v === undefined ? '--' : (v >= 10000 ? (v / 10000).toFixed(2) + '万手' : Math.round(v) + '手'));
const dirClass = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
// 开/高/低相对昨收着色（A股：红涨绿跌）
const cmpClass = (v, base) => (v == null || base == null ? '' : dirClass(v - base));
const dirText = v => (v === null || v === undefined ? '--' : (v > 0 ? '+' : '') + Number(v).toFixed(2));

// 北京时间交易时段：周一至周五 09:30-11:30、13:00-15:00
function isTradingTime() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return (mins >= 9 * 60 + 30 && mins <= 11 * 60 + 30) || (mins >= 13 * 60 && mins <= 15 * 60);
}

export default class StockMonitorPage extends Component {
  state = {
    indices: [],
    list: [], total: 0, listLoading: false,
    groups: [], activeGroup: 'ALL', keyword: '',
    // 排序/置顶：置顶仅本地 localStorage；排序为前端列排序，不落库
    sortKey: null, sortOrder: 'desc', pinnedCodes: api.getPinnedCodes(),
    selected: null, quoteData: null, detailData: [],
    period: 'day', chartData: null, chartLoading: false,
    addVisible: false, searchKeyword: '', searchResult: [],
    searching: false, searched: false, addingCode: '', addGroup: api.DEFAULT_GROUP,
    // 实时刷新：默认每 1 秒拉一次指数与个股行情；0 表示关闭
    // 频率选择后存 localStorage，下次进入沿用
    // 注意：刷新状态不放 state，避免定时切换 triggering 图标/按钮 loading 造成界面闪烁
    refreshInterval: loadRefreshInterval(),
    metricsExpanded: false, bookTab: 'book',
  };

  componentDidMount() {
    this.loadIndices();
    this.loadGroups();
    this.setupAutoRefresh();
  }

  componentWillUnmount() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (this.refreshTimer) clearInterval(this.refreshTimer);
  }

  // 按所选频率启动/重启自动刷新定时器
  setupAutoRefresh = () => {
    if (this.refreshTimer) { clearInterval(this.refreshTimer); this.refreshTimer = null; }
    const sec = Number(this.state.refreshInterval) || 0;
    if (sec > 0) {
      this.refreshTimer = setInterval(() => this.refreshQuotes(false), sec * 1000);
    }
  };

  changeRefreshInterval = sec => {
    try {
      localStorage.setItem(REFRESH_INTERVAL_KEY, String(sec));
    } catch (e) {
      // 本地存储不可用时仍按本次选择生效
    }
    this.setState({ refreshInterval: sec }, this.setupAutoRefresh);
  };

  // ---------- 顶部指数 ----------
  loadIndices = async () => {
    try {
      const { data } = await api.indices();
      if (data.code === 1) this.setState({ indices: data.data || [] });
    } catch (e) {
      // 指数失败不影响个股看盘
    }
  };

  // ---------- 左侧个股列表 ----------
  loadGroups = async () => {
    try {
      const { data } = await api.groups();
      if (data.code === 1) this.setState({ groups: data.data || [] }, this.loadList);
      else this.loadList();
    } catch (e) { this.loadList(); }
  };

  loadList = async () => {
    const { activeGroup, keyword } = this.state;
    this.setState({ listLoading: true });
    try {
      const { data } = await api.getAll({ page: 0, size: 100, keyword, group: activeGroup });
      if (data.code === 1) {
        const { sortKey, sortOrder, pinnedCodes } = this.state;
        const list = this.sortStocks(data.data.list || [], sortKey, sortOrder, pinnedCodes);
        this.setState({ list, total: data.data.total }, () => {
          const { selected } = this.state;
          if (!selected || !list.some(x => x.code === selected.code)) {
            if (list.length) this.selectStock(list[0]);
            else this.setState({ selected: null, chartData: null });
          }
        });
      }
    } catch (e) {
      message.error('个股列表加载失败');
    }
    this.setState({ listLoading: false });
  };

  switchGroup = name => {
    const target = isAllGroup(name) ? 'ALL' : name;
    this.setState({ activeGroup: target }, this.loadList);
  };

  // hover 弹出的完整分组菜单（ALL/全部 合并为一项，避免重复）
  renderGroupMenu = () => {
    const { groups, activeGroup } = this.state;
    const normalized = normalizeGroups(groups);
    return (
      <Menu className="monitor-group-menu" selectedKeys={[groupKey(activeGroup)]} onClick={({ key }) => this.switchGroup(key)}>
        <Menu.Item key="ALL"><Icon type="appstore" />全部</Menu.Item>
        {normalized.filter(g => g.key !== 'ALL').map(g => (
          <Menu.Item key={g.key}><Icon type={g.isDefault ? 'star' : 'folder'} />{g.label}</Menu.Item>
        ))}
      </Menu>
    );
  };

  // 右侧常驻快捷分组：ALL/全部 只保留「全部」，同名分组去重
  quickGroups = () => {
    const { groups, activeGroup } = this.state;
    const normalized = normalizeGroups(groups);
    return [{ key: 'ALL', name: 'ALL', label: '全部' }]
      .concat(normalized.filter(g => g.key !== 'ALL').map(g => ({ key: g.key, name: g.key, label: g.label })))
      .filter(x => x.key !== groupKey(activeGroup))
      .slice(0, 4);
  };

  handleSearch = () => this.loadList();

  // ---------- 实时刷新 ----------
  // 静默刷新：并发锁用实例变量（不进 state，避免按钮/图标反复渲染闪烁）；
  // 只有数据真正变化时才 setState；指数与个股行情并行拉取。
  refreshQuotes = async (manual = true) => {
    // 非交易时段不自动刷新（手动点“立即刷新”仍可用）
    if (!manual && !isTradingTime()) return;
    // 页面被切到后台标签时暂停轮询，避免隐藏标签还在打接口
    if (!manual && !isPathActive(fullPath(this.props.location))) return;
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const { activeGroup, keyword, sortKey, sortOrder, pinnedCodes } = this.state;
      const [idxResp] = await Promise.all([
        api.indices().catch(() => null),
        api.refresh().catch(() => null),
      ]);
      // 指数：内容有变化才更新，避免每秒无意义重渲染
      if (idxResp && idxResp.data && idxResp.data.code === 1) {
        const next = idxResp.data.data || [];
        if (JSON.stringify(next) !== JSON.stringify(this.state.indices)) {
          this.setState({ indices: next });
        }
      }
      const { data } = await api.getAll({ page: 0, size: 100, keyword, group: activeGroup });
      if (data.code === 1) {
        const list = this.sortStocks(data.data.list || [], sortKey, sortOrder, pinnedCodes);
        // 列表仅在行情数据变化时更新；价格未变则不 setState，杜绝整树重绘闪烁
        if (!this.sameList(this.state.list, list)) {
          this.setState({ list, total: data.data.total });
        }
        // 静默刷新当前选中股的盘口与逐笔明细（随时间变化）
        const { selected } = this.state;
        if (selected) {
          this.loadQuote(selected, true);
          this.loadDetails(selected, true);
        }
        // 更新时间通过 ref 直接写 DOM，不触发 React 重渲染
        this.setRefreshTime(new Date());
      }
      if (manual) message.success('行情已刷新');
    } catch (e) {
      if (manual) message.error('刷新失败，请稍后重试');
    } finally {
      this.refreshing = false;
    }
  };

  // 列表是否等价（价格/涨跌/代码一致即视为无变化）
  sameList = (a, b) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i].code !== b[i].code || a[i].price !== b[i].price
        || a[i].change !== b[i].change || a[i].changePercent !== b[i].changePercent) return false;
    }
    return true;
  };

  // 更新时间用 DOM ref 写入，避免 lastRefresh 进 state 引起全局渲染
  setRefreshTime = date => {
    if (this.refreshTimeRef) {
      this.refreshTimeRef.textContent = `更新于 ${date.toLocaleTimeString('zh-CN', { hour12: false })}`;
    }
  };

  // ---------- 排序 / 置顶 / 删除 ----------
  // 置顶股始终在前（按置顶先后），其余按所选列排序，默认代码升序
  sortStocks = (rows, sortKey, sortOrder, pinnedCodes) => {
    const rank = code => {
      const i = (pinnedCodes || []).indexOf(code);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    const mul = sortOrder === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const pinDiff = rank(a.code) - rank(b.code);
      if (pinDiff !== 0) return pinDiff;
      if (sortKey) {
        const av = a[sortKey], bv = b[sortKey];
        if (av == null && bv == null) return String(a.code).localeCompare(String(b.code));
        if (av == null) return 1;
        if (bv == null) return -1;
        const diff = (Number(av) - Number(bv)) * mul;
        if (diff !== 0) return diff;
      }
      return String(a.code).localeCompare(String(b.code));
    });
  };

  // 点击列头：首次降序，再次点击切换升降
  changeSort = key => {
    const { sortKey, sortOrder } = this.state;
    const nextKey = key;
    const nextOrder = sortKey === key && sortOrder === 'desc' ? 'asc' : 'desc';
    this.setState({ sortKey: nextKey, sortOrder: nextOrder }, () => {
      const { list, pinnedCodes } = this.state;
      this.setState({ list: this.sortStocks(list, nextKey, nextOrder, pinnedCodes) });
    });
  };

  togglePin = record => {
    const pinnedCodes = api.getPinnedCodes();
    const code = record.code;
    const isPinned = pinnedCodes.indexOf(code) >= 0;
    const next = isPinned
      ? pinnedCodes.filter(c => c !== code)
      : [code].concat(pinnedCodes);
    api.setPinnedCodes(next);
    this.setState({ pinnedCodes: next }, () => {
      const { list, sortKey, sortOrder } = this.state;
      this.setState({ list: this.sortStocks(list, sortKey, sortOrder, next) });
    });
    message.success(isPinned ? '已取消置顶' : '已置顶');
  };

  handleDelete = async record => {
    try {
      const { data } = await api.remove(record._id);
      if (data.code === 1) {
        message.success('已从自选中删除');
        this.loadGroups();
      } else message.error(data.msg || '删除失败');
    } catch (e) {
      message.error('删除失败，请稍后重试');
    }
  };

  // ---------- 搜索并加入 ----------
  openAdd = () => {
    const target = this.state.activeGroup === 'ALL' ? api.DEFAULT_GROUP : this.state.activeGroup;
    this.setState({
      addVisible: true, searchKeyword: '', searchResult: [], searched: false,
      addingCode: '', addGroup: target,
    });
  };

  closeAdd = () => {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.setState({ addVisible: false });
  };

  onSearchInput = e => {
    const value = e.target.value;
    this.setState({ searchKeyword: value });
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const kw = value.trim();
    if (!kw) { this.setState({ searchResult: [], searched: false }); return; }
    this.searchTimer = setTimeout(() => this.doSearch(value), 400);
  };

  doSearch = async value => {
    const kw = String(value === undefined ? this.state.searchKeyword : value).trim();
    if (!kw) return;
    this.setState({ searching: true, searched: true });
    try {
      const { data } = await api.search(kw);
      if (data.code === 1) this.setState({ searchResult: data.data || [] });
      else message.error(data.msg || '搜索失败');
    } catch (e) {
      message.error('搜索服务暂时不可用');
    }
    this.setState({ searching: false });
  };

  handleAdd = async item => {
    this.setState({ addingCode: item.code });
    try {
      const { data } = await api.add({
        code: item.code, name: item.name, market: item.market, group: this.state.addGroup,
      });
      if (data.code === 1) {
        message.success(`已加入「${this.state.addGroup}」`);
        this.setState(prev => ({
          searchResult: prev.searchResult.map(x => x.code === item.code ? { ...x, added: true } : x),
        }));
        this.loadGroups();
      } else message.error(data.msg || '加入失败');
    } catch (e) {
      message.error('加入失败，请稍后重试');
    }
    this.setState({ addingCode: '' });
  };

  // ---------- 右侧：盘口 + K 线 ----------
  selectStock = record => {
    this.setState({ selected: record, quoteData: null, detailData: [], period: 'day' }, () => {
      this.loadQuote(record);
      this.loadDetails(record);
      this.loadChart('day');
    });
  };

  // 加载选中个股的盘口详情（五档 + 关键指标）
  loadQuote = async (record, silent = false) => {
    const stock = record || this.state.selected;
    if (!stock) return;
    try {
      const { data } = await api.quote({ code: stock.code, market: stock.market });
      if (data.code === 1) {
        const q = data.data;
        const prev = this.state.quoteData;
        // 静默刷新时仅在数据变化才更新，避免整树重绘闪烁
        if (!silent || !prev || JSON.stringify(prev) !== JSON.stringify(q)) {
          this.setState({ quoteData: q });
        }
      }
    } catch (e) {
      // 盘口失败不影响图表
    }
  };

  // 加载逐笔成交明细（静默刷新时仅变化才更新，避免闪烁）
  loadDetails = async (record, silent = false) => {
    const stock = record || this.state.selected;
    if (!stock) return;
    try {
      const { data } = await api.details({ code: stock.code, market: stock.market });
      if (data.code === 1) {
        const rows = data.data || [];
        if (!silent || JSON.stringify(this.state.detailData) !== JSON.stringify(rows)) {
          this.setState({ detailData: rows });
        }
      }
    } catch (e) {
      // 明细失败不影响其他区域
    }
  };

  loadChart = async periodArg => {
    const period = periodArg || this.state.period;
    const { selected } = this.state;
    if (!selected) return;
    const seq = (this.chartSeq || 0) + 1;
    this.chartSeq = seq;
    this.setState({ chartLoading: true, chartData: null });
    try {
      const resp = period === 'minute'
        ? await api.timeline({ code: selected.code, market: selected.market })
        : await api.kline({ code: selected.code, market: selected.market, period, days: 120 });
      const payload = resp.data;
      if (seq !== this.chartSeq) return;
      if (payload.code === 1) this.setState({ chartData: payload.data, period });
      else message.error(payload.msg || '行情加载失败');
    } catch (e) {
      if (seq === this.chartSeq) message.error('行情数据加载失败');
    }
    if (seq === this.chartSeq) this.setState({ chartLoading: false });
  };

  changePeriod = period => this.setState({ period }, () => this.loadChart(period));

  render() {
    const {
      indices, list, total, listLoading, groups, activeGroup, keyword,
      sortKey, sortOrder, pinnedCodes,
      selected, quoteData, detailData, period, chartData, chartLoading,
      addVisible, searchKeyword, searchResult, searching, searched, addingCode, addGroup,
      refreshInterval, metricsExpanded, bookTab,
    } = this.state;
    const trading = isTradingTime();

    // 选中个股盘口数据
    const q = quoteData || {};
    const book = q.book || [];
    const bids = book.filter(x => x.side === 'bid');   // 买一~买五
    const asks = book.filter(x => x.side === 'ask');   // 卖一~卖五
    const maxBookVol = Math.max(1, ...book.map(x => x.volume || 0));
    // 委比/委差：买盘总量与卖盘总量之比，反映买卖力量
    const bidSum = bids.reduce((s, x) => s + (x && x.volume ? x.volume : 0), 0);
    const askSum = asks.reduce((s, x) => s + (x && x.volume ? x.volume : 0), 0);
    const weicha = bidSum - askSum;
    const weibi = (bidSum + askSum) > 0 ? (weicha / (bidSum + askSum) * 100) : 0;
    const metric = (label, value, cls) => (
      <div style={{ flex: '1 1 20%', minWidth: 88, padding: '3px 6px' }}>
        <div style={{ color: '#999', fontSize: 11 }}>{label}</div>
        <div className={cls || ''} style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</div>
      </div>
    );
    const bookRow = (level, item, side) => {
      const color = side === 'bid' ? '#f5222d' : '#52c41a';
      const w = item && item.volume ? Math.max(2, (item.volume / maxBookVol) * 100) : 0;
      return (
        <div key={`${side}-${level}`} style={{ display: 'flex', alignItems: 'center', fontSize: 12, height: 20, position: 'relative' }}>
          <div style={{
            position: 'absolute', right: 0, top: 1, bottom: 1, width: w + '%',
            background: side === 'bid' ? 'rgba(245,34,45,.12)' : 'rgba(82,196,26,.12)',
          }} />
          <span style={{ width: 34, color: '#999', zIndex: 1 }}>{side === 'bid' ? '买' : '卖'}{level}</span>
          <span style={{ flex: 1, textAlign: 'right', color, zIndex: 1 }}>{item ? num(item.price) : '--'}</span>
          <span style={{ width: 54, textAlign: 'right', color: '#666', zIndex: 1 }}>
            {item && item.volume ? Math.round(item.volume) : '--'}
          </span>
        </div>
      );
    };

    const indexList = INDEX_META.map(meta => {
      const hit = indices.find(x => x.code === meta.code);
      return hit ? { ...meta, ...hit } : meta;
    });

    const rowStyle = {
      display: 'flex', alignItems: 'center', padding: '6px 8px',
      borderBottom: '1px solid #f0f0f0', cursor: 'pointer',
    };
    const colName = { flex: 1, minWidth: 0, overflow: 'hidden' };
    const colNum = { width: 64, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };
    const colAction = { width: 44, textAlign: 'center' };
    // 可排序列头：显示 caret 指示当前排序方向
    const sortHeader = (key, label) => (
      <span
        onClick={() => this.changeSort(key)}
        title={`点击按${label}排序`}
        style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
      >
        {label}
        <Icon
          type={sortKey === key ? (sortOrder === 'asc' ? 'caret-up' : 'caret-down') : 'sort'}
          style={{ marginLeft: 3, color: sortKey === key ? '#1890ff' : '#bbb' }}
        />
      </span>
    );

    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div className="page-title" style={{ marginBottom: 0 }}>看盘</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#999' }}>
            <Icon
              type={refreshInterval > 0 && trading ? 'sync' : 'pause'}
              style={{ color: trading ? '#52c41a' : '#999' }}
            />
            <span>
              {refreshInterval === 0
                ? '自动刷新已关闭'
                : trading
                  ? `交易中 · 每 ${refreshInterval} 秒刷新`
                  : '非交易时段 · 已暂停自动刷新'}
            </span>
            <Select size="small" value={refreshInterval} onChange={this.changeRefreshInterval} style={{ width: 92 }}>
              <Option value={0}>关闭</Option>
              <Option value={1}>1 秒</Option>
              <Option value={5}>5 秒</Option>
              <Option value={10}>10 秒</Option>
              <Option value={30}>30 秒</Option>
              <Option value={60}>60 秒</Option>
            </Select>
            <Button size="small" icon="reload" onClick={() => this.refreshQuotes(true)}>立即刷新</Button>
            <span ref={el => { this.refreshTimeRef = el; }} />
          </div>
        </div>

        {/* 顶部：大盘指数 */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
          {indexList.map(idx => (
            <div key={idx.code} style={{ flex: '1 1 175px', minWidth: 175 }}>
              <Card size="small" hoverable bodyStyle={{ padding: '8px 12px' }} style={{ background: '#fafafa' }}>
                <div style={{ color: '#666', fontSize: 12, marginBottom: 2 }}>{idx.name}</div>
                <div style={{ fontSize: 19, fontWeight: 600, fontVariantNumeric: 'tabular-nums', lineHeight: 1.3 }}>
                  {num(idx.price)}
                </div>
                <div style={{ marginTop: 2, fontSize: 12 }}>
                  <span className={dirClass(idx.change)}>{dirText(idx.change)}</span>
                  <span className={dirClass(idx.changePercent)} style={{ marginLeft: 10 }}>
                    {dirText(idx.changePercent)}%
                  </span>
                </div>
                <div style={{
                  marginTop: 2, fontSize: 11, color: '#999',
                  display: 'flex', gap: 8, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                }}
                >
                  <span>开 <b className={cmpClass(idx.open, idx.preClose)} style={{ fontWeight: 500 }}>{num(idx.open)}</b></span>
                  <span>高 <b className={cmpClass(idx.high, idx.preClose)} style={{ fontWeight: 500 }}>{num(idx.high)}</b></span>
                  <span>低 <b className={cmpClass(idx.low, idx.preClose)} style={{ fontWeight: 500 }}>{num(idx.low)}</b></span>
                </div>
              </Card>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* 左侧：自选个股列表 */}
          <div style={{ flex: '1 1 340px', minWidth: 320 }}>
            <Card
              size="small"
              bodyStyle={{ padding: 0 }}
              title={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Dropdown overlay={this.renderGroupMenu()} trigger={['hover']} placement="bottomLeft">
                    <span className="monitor-group-trigger" title="鼠标悬停切换分组">
                      <Icon type="appstore" style={{ marginRight: 4 }} />
                      {groupLabel(activeGroup)}
                      <Icon type="down" style={{ marginLeft: 4, fontSize: 10 }} />
                    </span>
                  </Dropdown>
                  {/* 右边常驻前几个分组，点击直接切换 */}
                  {this.quickGroups().map(x => (
                    <span
                      key={x.key}
                      className="monitor-group-quick"
                      onClick={() => this.switchGroup(x.name)}
                    >
                      {x.label}
                    </span>
                  ))}
                  <span style={{ color: '#999', fontSize: 12 }}>{total} 只</span>
                </span>
              }
              extra={
                <span>
                  <Button size="small" icon="plus" onClick={this.openAdd}>加入</Button>
                  <Button size="small" icon="reload" style={{ marginLeft: 6 }} onClick={this.loadList} />
                </span>
              }
            >
              <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                <Input
                  size="small" placeholder="列表内搜索：代码 / 名称"
                  value={keyword}
                  onChange={e => this.setState({ keyword: e.target.value })}
                  onPressEnter={this.handleSearch}
                  style={{ flex: 1 }}
                />
                <Button size="small" onClick={this.handleSearch}>查询</Button>
              </div>
              <div style={{
                display: 'flex', padding: '6px 8px', color: '#999', fontSize: 12,
                borderBottom: '1px solid #e8e8e8', background: '#fafafa',
              }}>
                <span style={{ flex: 1 }}>名称 / 代码</span>
                <span style={{ ...colNum, textAlign: 'right' }}>{sortHeader('price', '最新价')}</span>
                <span style={{ ...colNum, textAlign: 'right' }}>{sortHeader('changePercent', '涨跌幅')}</span>
                <span style={{ ...colNum, textAlign: 'right' }}>{sortHeader('change', '涨跌额')}</span>
                <span style={colAction}>操作</span>
              </div>
              <Spin spinning={listLoading}>
                <div style={{ maxHeight: 470, overflowY: 'auto' }}>
                  {list.length === 0 && !listLoading && (
                    <div style={{ padding: 32, textAlign: 'center', color: '#999' }}>
                      暂无个股，点击「加入」搜索添加
                    </div>
                  )}
                  {list.map(item => {
                    const active = selected && selected.code === item.code;
                    const isPinned = pinnedCodes.indexOf(item.code) >= 0;
                    return (
                      <div
                        key={item._id}
                        onClick={() => this.selectStock(item)}
                        style={{
                          ...rowStyle,
                          background: active ? '#e6f7ff' : 'transparent',
                          borderLeft: active ? '3px solid #1890ff' : '3px solid transparent',
                        }}
                      >
                        <div style={colName}>
                          <div style={{ fontWeight: active ? 600 : 400, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {isPinned && <Icon type="pushpin" style={{ color: '#f5222d', marginRight: 4 }} title="已置顶" />}
                            {item.name || item.code}
                          </div>
                          <div style={{ color: '#999', fontSize: 11 }}>{item.code}</div>
                        </div>
                        <span style={colNum}>{num(item.price)}</span>
                        <span className={dirClass(item.changePercent)} style={colNum}>
                          {dirText(item.changePercent)}%
                        </span>
                        <span className={dirClass(item.change)} style={colNum}>
                          {dirText(item.change)}
                        </span>
                        <span style={colAction} onClick={e => e.stopPropagation()}>
                          <Icon
                            type="pushpin"
                            title={isPinned ? '取消置顶' : '置顶'}
                            onClick={() => this.togglePin(item)}
                            style={{ cursor: 'pointer', color: isPinned ? '#f5222d' : '#999', marginRight: 6 }}
                          />
                          <Popconfirm
                            title="从自选中删除?"
                            onConfirm={() => this.handleDelete(item)}
                            okText="删除" cancelText="取消"
                          >
                            <Icon type="delete" title="删除" style={{ cursor: 'pointer', color: '#999' }} />
                          </Popconfirm>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Spin>
            </Card>
          </div>

          {/* 右侧：K 线 / 分时 */}
          <div style={{ flex: '2 1 560px', minWidth: 480 }}>
            <Card
              size="small"
              bodyStyle={{ padding: '8px 12px' }}
              title={
                selected ? (
                  <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{selected.name || selected.code}</span>
                    <Tag color={selected.market === 'SH' ? 'blue' : 'green'} style={{ margin: 0 }}>{selected.market}</Tag>
                    <span style={{ color: '#999', fontSize: 12 }}>{selected.code}</span>
                    {q.price != null && (
                      <span style={{ marginLeft: 6 }}>
                        <b className={dirClass(q.changePercent)} style={{ fontSize: 19 }}>{num(q.price)}</b>
                        <span className={dirClass(q.changePercent)} style={{ fontSize: 13, marginLeft: 10 }}>
                          {dirText(q.change)}　{dirText(q.changePercent)}%
                        </span>
                      </span>
                    )}
                  </span>
                ) : 'K线行情'
              }
              extra={
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Button.Group size="small">
                    {PERIODS.map(p => (
                      <Button
                        key={p.k}
                        type={period === p.k ? 'primary' : 'default'}
                        onClick={() => this.changePeriod(p.k)}
                      >
                        {p.t}
                      </Button>
                    ))}
                  </Button.Group>
                  <Button size="small" icon="reload" loading={chartLoading} onClick={() => this.loadChart()}>
                    刷新
                  </Button>
                </span>
              }
            >
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                {/* 左侧：关键指标 + 图表（K线紧跟指标顶上去） */}
                <div style={{ flex: '1 1 0', minWidth: 0 }}>
                  {selected && (
                    <div style={{ background: '#fafafa', borderRadius: 4, padding: '6px 10px', marginBottom: 8, position: 'relative' }}>
                      {/* 核心行：与参考图一致，默认展示 */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', paddingRight: 24 }}>
                        {metric('成交量', volText(q.volume))}
                        {metric('成交额', money(q.amount))}
                        {metric('换手率', q.turnover == null ? '--' : num(q.turnover) + '%')}
                        {metric('今开', num(q.open), cmpClass(q.open, q.preClose))}
                        {metric('最高', num(q.high), cmpClass(q.high, q.preClose))}
                      </div>
                      {/* 展开箭头：控制更多指标显隐（参考图右上角 ⌄） */}
                      <div
                        onClick={() => this.setState({ metricsExpanded: !metricsExpanded })}
                        title={metricsExpanded ? '收起更多指标' : '展开更多指标'}
                        style={{
                          position: 'absolute', top: 4, right: 6, cursor: 'pointer',
                          color: '#1890ff', fontSize: 16, lineHeight: 1,
                        }}
                      >
                        <Icon type={metricsExpanded ? 'up' : 'down'} />
                      </div>
                      {metricsExpanded && (
                        <div style={{ borderTop: '1px dashed #e8e8e8', paddingTop: 4, marginTop: 2 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap' }}>
                            {metric('最低', num(q.low), cmpClass(q.low, q.preClose))}
                            {metric('昨收', num(q.preClose))}
                            {metric('均价', num(q.avg))}
                            {metric('量比', num(q.volumeRatio))}
                            {metric('振幅', q.amplitude == null ? '--' : num(q.amplitude) + '%')}
                          </div>
                        </div>
                      )}
                      {metricsExpanded && (
                        <div style={{ borderTop: '1px dashed #e8e8e8', paddingTop: 4, marginTop: 2 }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap' }}>
                            {metric('涨停', num(q.limitUp), 'up')}
                            {metric('跌停', num(q.limitDown), 'down')}
                            {metric('市盈TTM', num(q.pe))}
                            {metric('市净', num(q.pb))}
                            {metric('流通市值', q.floatCap == null ? '--' : num(q.floatCap) + '亿')}
                            {metric('总市值', q.totalCap == null ? '--' : num(q.totalCap) + '亿')}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <Spin spinning={chartLoading} tip="正在加载行情数据...">
                    {chartData ? (
                      period === 'minute'
                        ? <MinuteChart data={chartData} />
                        : <KLineChart data={chartData} period={period} />
                    ) : (
                      <div style={{
                        height: 320, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: '#999', flexDirection: 'column',
                      }}>
                        <Icon type="line-chart" style={{ fontSize: 36, marginBottom: 12 }} />
                        {selected ? (chartLoading ? '正在加载行情数据...' : '暂无行情数据') : '请从左侧选择一只个股'}
                      </div>
                    )}
                  </Spin>
                </div>

                {/* 右侧：盘口（独占一列） */}
                {selected && (
                  <div style={{ flex: '0 0 200px', background: '#fff', border: '1px solid #f0f0f0', borderRadius: 4, padding: '6px 10px' }}>
                    {/* 盘口标题 */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f0f0f0', marginBottom: 6, paddingBottom: 4 }}>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>五档盘口</span>
                      <Icon type="sliders" style={{ color: '#bbb', fontSize: 13 }} title="盘口设置" />
                    </div>
                    {/* 委比 / 委差 */}
                    <div style={{ display: 'flex', gap: 16, fontSize: 11, color: '#999', marginBottom: 5 }}>
                      <span>委比 <b className={weibi >= 0 ? 'up' : 'down'}>{(weibi > 0 ? '+' : '') + weibi.toFixed(2)}%</b></span>
                      <span>委差 <b className={weicha >= 0 ? 'up' : 'down'}>{(weicha > 0 ? '+' : '') + Math.round(weicha)}</b></span>
                    </div>
                    {/* 五档盘口（始终显示） */}
                    <div>
                      {[5, 4, 3, 2, 1].map(lv => bookRow(lv, asks[lv - 1], 'ask'))}
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        borderTop: '1px solid #eee', borderBottom: '1px solid #eee', margin: '3px 0', padding: '3px 0',
                      }}
                      >
                        <span className={dirClass(q.changePercent)} style={{ fontSize: 16, fontWeight: 600 }}>
                          {num(q.price != null ? q.price : selected.price)}
                        </span>
                        <span className={dirClass(q.changePercent)} style={{ fontSize: 12 }}>
                          {dirText(q.change)}　{dirText(q.changePercent)}%
                        </span>
                      </div>
                      {[1, 2, 3, 4, 5].map(lv => bookRow(lv, bids[lv - 1], 'bid'))}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: 6, paddingTop: 5, borderTop: '1px solid #f0f0f0', color: '#999' }}>
                      <span>外盘 <b className="up">{q.outer == null ? '--' : volText(q.outer)}</b></span>
                      <span>内盘 <b className="down">{q.inner == null ? '--' : volText(q.inner)}</b></span>
                    </div>

                    {/* 逐笔成交明细（填充下方空白区） */}
                    <div style={{ marginTop: 6, borderTop: '1px solid #f0f0f0', paddingTop: 4 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#999', marginBottom: 2 }}>
                        <span>逐笔明细</span>
                        <span>时间 / 价格 / 手数</span>
                      </div>
                      <div style={{ maxHeight: 168, overflowY: 'auto' }}>
                        {detailData.length ? detailData.map((d, i) => {
                          const cls = d.direction === 'B' ? 'up' : d.direction === 'S' ? 'down' : '';
                          return (
                            <div key={i} style={{ display: 'flex', alignItems: 'center', fontSize: 11, padding: '1px 0', fontVariantNumeric: 'tabular-nums' }}>
                              <span style={{ width: 54, color: '#999' }}>{d.time}</span>
                              <span className={cls} style={{ flex: 1, textAlign: 'right' }}>{num(d.price)}</span>
                              <span style={{ width: 44, textAlign: 'right', color: cls || '#666' }}>{d.volume}</span>
                            </div>
                          );
                        }) : (
                          <div style={{ fontSize: 11, color: '#bbb', textAlign: 'center', padding: '10px 0' }}>暂无逐笔数据</div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>

        {/* 搜索并加入 */}
        <Modal
          title="搜索并加入自选" visible={addVisible} onCancel={this.closeAdd}
          footer={null} width={720} destroyOnClose
        >
          <div style={{ marginBottom: 12, display: 'flex', gap: 8 }}>
            <Input
              placeholder="代码 / 中文 / 拼音首字母 / 全拼，如 600519、茅台、GZMT、maotai"
              value={searchKeyword} onChange={this.onSearchInput}
              onPressEnter={() => this.doSearch()} autoFocus
            />
            <Button type="primary" icon="search" onClick={() => this.doSearch()} loading={searching}>搜索</Button>
            <Select style={{ width: 150 }} value={addGroup} onChange={v => this.setState({ addGroup: v })}>
              <Option value={api.DEFAULT_GROUP}>{api.DEFAULT_GROUP}</Option>
              {normalizeGroups(groups).filter(g => g.key !== 'ALL' && g.name !== api.DEFAULT_GROUP).map(g => (
                <Option key={g.key} value={g.name}>{g.label}</Option>
              ))}
            </Select>
          </div>
          <div style={{ color: '#999', fontSize: 12, marginBottom: 8 }}>
            <Icon type="info-circle" /> 输入即搜 · 加入后在左侧列表展示并可直接看盘
          </div>
          {searched ? (
            <Table
              rowKey="code"
              columns={[
                { title: '代码', dataIndex: 'code', width: 100 },
                { title: '名称', dataIndex: 'name', width: 150 },
                { title: '市场', dataIndex: 'market', width: 90, render: v => <Tag color={v === 'SH' ? 'blue' : 'green'}>{v}</Tag> },
                { title: '拼音', dataIndex: 'pinyin', width: 100, render: v => v || '--' },
                {
                  title: '操作', width: 110,
                  render: (_, r) => r.added
                    ? <Button size="small" disabled>已加入</Button>
                    : <Button size="small" type="primary" loading={addingCode === r.code} onClick={() => this.handleAdd(r)}>加入</Button>,
                },
              ]}
              dataSource={searchResult} loading={searching} pagination={false} size="small"
              locale={{ emptyText: '未找到匹配的股票，换个关键词试试' }}
            />
          ) : (
            <div style={{ textAlign: 'center', padding: '40px 0', color: '#999' }}>
              <Icon type="search" style={{ fontSize: 32, display: 'block', marginBottom: 12 }} />
              输入股票代码或名称开始搜索
            </div>
          )}
        </Modal>
      </div>
    );
  }
}
