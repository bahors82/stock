import React from 'react';
import moment from 'moment';
import { Card, Col, Row, Spin, Tag, Table, message, Icon, Modal, Button, Empty, DatePicker, Tabs } from 'antd';
import * as api from '../../services/stock';
import { withQuery } from '../../utils/nav';
import { isPathActive, onActiveChange } from '../../utils/tabBus';

// 炒什么：板块主线 / 大盘异动 / 板块排行
// 涨=红 跌=绿（A股习惯）

const UP = '#f5222d';
const DOWN = '#13c2c2';

const colorOf = v => (v > 0 ? UP : (v < 0 ? DOWN : '#888'));
const pct = v => (v == null || v === '' ? '-' : `${Number(v) > 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
const marketOf = code => (/^(920|4|8)/.test(String(code || '')) ? 'BJ' : (/^(6|9)/.test(String(code || '')) ? 'SH' : 'SZ'));

// 金额自适应：亿 / 万
function fmtAmount(v) {
  if (v == null) return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  if (Math.abs(n) >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (Math.abs(n) >= 1e4) return `${(n / 1e4).toFixed(0)}万`;
  return String(Math.round(n));
}

// 北京时间点：周一至周五 09:15-11:30、13:00-15:00（9:15 起含集合竞价，涨停池开始有数据）
function isTradingTime() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return (mins >= 9 * 60 + 15 && mins <= 11 * 60 + 30) || (mins >= 13 * 60 && mins <= 15 * 60);
}

// 统计小块：指标名 + 数值
function StatBox({ label, value, unit, color }) {
  return (
    <div
      style={{
        flex: '1 1 0', minWidth: 130, marginRight: 12, marginBottom: 8,
        background: '#fafafa', border: '1px solid #f0f0f0', borderRadius: 4, padding: '10px 14px',
      }}
    >
      <div style={{ fontSize: 12, color: '#999', marginBottom: 2 }}>{label}</div>
      <div>
        <span style={{ fontSize: 22, fontWeight: 700, color: color || '#333' }}>
          {value == null ? '-' : value}
        </span>
        {unit ? <span style={{ fontSize: 12, color: '#999', marginLeft: 4 }}>{unit}</span> : null}
      </div>
    </div>
  );
}

// 板块小标签：名称 + 涨跌幅（红涨绿跌）
function BoardChip({ name, changePercent, onClick, extra }) {
  return (
    <span
      onClick={onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 8px',
        margin: '0 8px 6px 0',
        border: '1px solid #f0f0f0',
        borderRadius: 3,
        background: '#fff',
        cursor: onClick ? 'pointer' : 'default',
        lineHeight: '19px',
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ color: '#555', marginRight: 5 }}>{name}</span>
      <span style={{ color: colorOf(changePercent), fontWeight: 600 }}>{pct(changePercent)}</span>
      {extra ? <span style={{ color: '#999', marginLeft: 5, fontSize: 12 }}>{extra}</span> : null}
    </span>
  );
}

// 今日主线卡：板块名 + 龙一/龙二/龙三
function MainLineCard({ item, onOpenStock, onOpenBoard }) {
  const leaders = (item.leaders || []).slice(0, 3);
  return (
    <div>
      <div
        onClick={() => onOpenBoard && onOpenBoard(item)}
        style={{ fontSize: 21, fontWeight: 700, color: colorOf(item.changePercent), marginBottom: 2, cursor: 'pointer' }}
      >
        {item.name}
      </div>
      <div style={{ fontSize: 12, color: '#999', marginBottom: 10 }}>
        涨停 {item.limitUpCount} 家 · 最高 {item.maxBoard} 板
        {item.changePercent != null ? ` · 板块 ${pct(item.changePercent)}` : ''}
      </div>
      {leaders.map((l, i) => (
        <div
          key={l.code}
          onClick={() => onOpenStock(l)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '5px 0',
            borderTop: i === 0 ? '1px solid #f5f5f5' : 'none',
            cursor: 'pointer',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
            <Tag color={ i === 0 ? 'red' : (i === 1 ? 'orange' : 'blue') } style={{ marginRight: 6 }}>
              龙{ [ '一', '二', '三' ][i] }
            </Tag>
            <span style={{ color: '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
            <span style={{ color: '#bbb', marginLeft: 6, fontSize: 12 }}>{l.boardCount}板</span>
          </span>
          <span style={{ color: colorOf(l.changePercent), fontWeight: 600, marginLeft: 8 }}>{pct(l.changePercent)}</span>
        </div>
      ))}
      {!leaders.length ? <div style={{ color: '#bbb', fontSize: 12 }}>暂无龙头数据</div> : null}
    </div>
  );
}

// 板块网格单元：名称 + 涨幅 + 领涨股
function BoardCell({ item, onOpenBoard }) {
  return (
    <div
      className="theme-board-cell"
      onClick={() => onOpenBoard(item)}
      style={{
        padding: '10px 4px 8px',
        textAlign: 'center',
        cursor: 'pointer',
        borderRadius: 4,
        transition: 'background .2s',
      }}
      onMouseEnter={e => { e.currentTarget.style.background = '#fafafa'; }}
      onMouseLeave={e => { e.currentTarget.style.background = '#fff'; }}
    >
      <div style={{ fontSize: 14, color: '#333', marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {item.name}
      </div>
      <div style={{ fontSize: 19, fontWeight: 700, color: colorOf(item.changePercent), lineHeight: '26px' }}>
        {pct(item.changePercent)}
      </div>
      <div style={{ fontSize: 12, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        <span style={{ color: '#999' }}>{item.leader || '—'}</span>
        {item.leaderChange != null ? (
          <span style={{ color: colorOf(item.leaderChange), marginLeft: 4 }}>{pct(item.leaderChange)}</span>
        ) : null}
      </div>
      {item.limitUpCount > 0 ? (
        <div style={{ marginTop: 4 }}>
          <Tag color="red" style={{ fontSize: 11, lineHeight: '16px', padding: '0 5px', margin: 0 }}>
            {item.limitUpCount}涨停
          </Tag>
        </div>
      ) : null}
    </div>
  );
}

// 主线 / 支线块（块内：左龙头 / 右中军）
// tier: main 主线 / sub 支线
function LineCard({ item, onOpenStock, onOpenBoard, tier }) {
  const isMain = tier === 'main';
  const accent = isMain ? '#f5222d' : '#fa8c16';
  const leaders = (item.leaders || []).slice(0, 3);
  const armies = (item.middleArmies || []).slice(0, 2);
  return (
    <div
      style={{
        border: '1px solid #f0f0f0',
        borderTop: `2px solid ${accent}`,
        borderRadius: 4,
        background: '#fff',
        padding: '9px 12px 8px',
        height: '100%',
      }}
    >
      {/* 标题行 */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
        <Tag
          color={isMain ? 'red' : 'orange'}
          style={{ marginRight: 8, fontSize: 12, lineHeight: '18px', padding: '0 6px' }}
        >
          {isMain ? '主线' : '支线'}
        </Tag>
        <span
          onClick={() => onOpenBoard && onOpenBoard(item)}
          style={{ fontSize: 17, fontWeight: 700, color: colorOf(item.changePercent), cursor: 'pointer' }}
        >
          {item.name}
        </span>
        {item.changePercent != null ? (
          <span style={{ fontSize: 14, fontWeight: 600, color: colorOf(item.changePercent), marginLeft: 6 }}>
            {pct(item.changePercent)}
          </span>
        ) : null}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#999', whiteSpace: 'nowrap' }}>
          强度 {item.score}
        </span>
      </div>

      {/* 指标行 */}
      <div style={{ fontSize: 12, color: '#999', margin: '3px 0 8px' }}>
        涨停 {item.limitUpCount} 家 · 最高 {item.maxBoard} 板
        {item.ratio != null ? ` · 占涨停 ${item.ratio}%` : ''}
      </div>

      <Row gutter={12}>
        {/* 左：龙头梯队 */}
        <Col span={12}>
          <div style={{ fontSize: 11, color: '#bbb', marginBottom: 3 }}>龙头</div>
          {leaders.length ? leaders.map(l => (
            <div
              key={l.code}
              onClick={() => onOpenStock(l)}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                lineHeight: '21px', cursor: 'pointer',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', minWidth: 0, overflow: 'hidden' }}>
                <Tag
                  color={ l.role === '龙一' ? 'red' : (l.role === '龙二' ? 'orange' : 'blue') }
                  style={{ marginRight: 5, fontSize: 11, lineHeight: '16px', padding: '0 5px' }}
                >
                  {l.role}
                </Tag>
                <span style={{ color: '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {l.name}
                </span>
                <span style={{ color: '#bbb', marginLeft: 4, fontSize: 11 }}>{l.boardCount}板</span>
              </span>
              <span style={{ color: colorOf(l.changePercent), fontWeight: 600, marginLeft: 6, fontSize: 13 }}>
                {pct(l.changePercent)}
              </span>
            </div>
          )) : <div style={{ color: '#bbb', fontSize: 12 }}>暂无</div>}
        </Col>

        {/* 右：中军 */}
        <Col span={12}>
          <div style={{ fontSize: 11, color: '#bbb', marginBottom: 3 }}>中军</div>
          {armies.length ? armies.map((x, i) => (
            <div
              key={x.code}
              onClick={() => onOpenStock(x)}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                lineHeight: '21px', cursor: 'pointer',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', minWidth: 0, overflow: 'hidden' }}>
                <Tag
                  color="blue"
                  style={{ marginRight: 5, fontSize: 11, lineHeight: '16px', padding: '0 5px' }}
                >
                  {i === 0 ? '中军' : '中军2'}
                </Tag>
                <span style={{ color: '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {x.name}
                </span>
                {x.floatCap ? (
                  <span style={{ color: '#bbb', marginLeft: 4, fontSize: 11 }}>
                    {(x.floatCap / 1e8).toFixed(0)}亿
                  </span>
                ) : null}
              </span>
              <span style={{ color: colorOf(x.changePercent), fontWeight: 600, marginLeft: 6, fontSize: 13 }}>
                {pct(x.changePercent)}
              </span>
            </div>
          )) : <div style={{ color: '#bbb', fontSize: 12 }}>暂无</div>}
        </Col>
      </Row>
    </div>
  );
}

export default class StockThemePage extends React.Component {

  state = {
    loading: true,
    data: null,
    err: null,
    queryDate: null,        // 当前查询日期 YYYYMMDD，null=最新
    mainTab: 'today',       // today 今天炒什么 / lines 主线支线分析 / moves 大盘异动
    tab: 'industry',        // industry 行业板块 / concept 概念板块 / region 地域板块
    moveLimit: 6,
    moveSector: null,       // 大盘异动：按板块筛选（null=全部）
    boardModal: null,       // { code, name }
    boardLoading: false,
    boardStocks: [],
    // 主线 / 支线分析
    lines: null,
    linesLoading: false,
    linesErr: null,
    showCriteria: false,    // 判定口径说明
  };

  componentDidMount() {
    this.load();
    this.loadLines();
    this.unsub = onActiveChange(() => {
      if (this.isVisible()) this.startTimer();
      else this.stopTimer();
    });
    this.startTimer();
  }

  componentWillUnmount() {
    if (this.unsub) this.unsub();
    this.stopTimer();
  }

  // 标签页是否为当前激活页（keep-alive 下隐藏页面不轮询）
  isVisible = () => isPathActive('/stock/theme');

  // 交易时段内每 30 秒静默刷新；仅"最新"模式（非历史快照/未选日期）才自动刷新，
  // 这样当天涨停数据一出来（9:15 后）会自动从上一交易日切到当天。
  // 用 1 分钟 ticker 检查交易时段，跨入 9:15 时无需刷新页面也能自动开始轮询。
  startTimer = () => {
    this.stopTimer();
    this.ticker = setInterval(() => {
      if (this.isVisible() && isTradingTime()) this.ensureRefreshTimer();
      else this.stopRefreshTimer();
    }, 60000);
    if (this.isVisible() && isTradingTime()) this.ensureRefreshTimer();
  };

  ensureRefreshTimer = () => {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (!this.isVisible() || !isTradingTime()) return;
      const { queryDate, loading } = this.state;
      if (queryDate || loading) return; // 历史快照模式或正在加载时跳过
      this.load(undefined, true);
      this.loadLines(undefined, true);
    }, 30000);
  };

  stopRefreshTimer = () => {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  };

  stopTimer = () => {
    this.stopRefreshTimer();
    if (this.ticker) { clearInterval(this.ticker); this.ticker = null; }
  };

  // silent=true 静默刷新：日期与涨停数与当前一致时不重绘，避免定时器反复闪烁
  load = async (date, silent = false) => {
    const q = date ? { date } : undefined;
    if (!silent) this.setState({ loading: true, err: null, queryDate: date || null, moveSector: null });
    try {
      const res = await api.stockTheme(q);
      const body = res && res.data ? res.data : res;
      if (!body || body.code !== 1) {
        if (!silent) this.setState({ loading: false, err: (body && body.msg) || '加载失败' });
        return;
      }
      if (silent) {
        const prev = this.state.data;
        if (prev && String(prev.date) === String(body.data.date)
          && prev.limitUpTotal === body.data.limitUpTotal
          && prev.updatedAt === body.data.updatedAt) return;
        this.setState({ data: body.data });
      } else {
        this.setState({ loading: false, data: body.data });
      }
    } catch (e) {
      if (!silent) this.setState({ loading: false, err: e.message || '网络异常' });
    }
  };

  /** 在可用快照里前后切换（availableDates 倒序，最新在前） */
  shiftDate = (step) => {
    const { data } = this.state;
    const list = (data && data.availableDates) || [];
    const cur = data && data.date ? String(data.date) : null;
    const i = list.indexOf(cur);
    const target = list[i + step];
    if (target) { this.load(target); this.loadLines(target); }
  };

  /** 加载主线 / 支线分析 */
  loadLines = async (date, silent = false) => {
    if (!silent) this.setState({ linesLoading: true, linesErr: null });
    try {
      const res = await api.stockThemeLines(date ? { date } : undefined);
      const body = res && res.data ? res.data : res;
      if (!body || body.code !== 1) {
        this.setState({ linesLoading: false, linesErr: (body && body.msg) || '主线分析加载失败' });
        return;
      }
      this.setState({ lines: body.data, linesLoading: false, linesErr: null });
    } catch (e) {
      if (!silent) this.setState({ linesLoading: false, linesErr: e.message || '网络异常' });
    }
  };

  /** 跳转 K 线 */
  openStock = (s) => {
    if (!s || !s.code) return;
    this.props.history.push(withQuery(`/stock/kline/${s.market || marketOf(s.code)}/${s.code}`, {
      name: s.name,
      from: '/stock/theme',
    }));
  };

  /** 打开板块成分股 */
  openBoard = async (item) => {
    if (!item || !item.code) return;
    this.setState({ boardModal: { code: item.code, name: item.name, mode: 'all' }, boardLoading: true, boardStocks: [] });
    try {
      const res = await api.stockThemeStocks({ code: item.code, limit: 200 });
      const body = res && res.data ? res.data : res;
      if (body && body.code === 1) this.setState({ boardStocks: body.data || [] });
      else message.warning((body && body.msg) || '暂无成分股数据');
    } catch (e) {
      message.error('成分股加载失败');
    } finally {
      this.setState({ boardLoading: false });
    }
  };

  formatMoveTime = v => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '-';
    const hh = Math.floor(n / 10000);
    const mm = Math.floor((n % 10000) / 100);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  };

  /** 最强板块：领涨股跳 K 线，优先用涨停明细补全代码与市场 */
  openStrongestLeader = () => {
    const strongest = this.state.data && this.state.data.strongest;
    if (!strongest || !strongest.leader) return;
    const hit = (strongest.limitUpStocks || []).find(s => s.name === strongest.leader);
    const code = (hit && hit.code) || strongest.leaderCode;
    if (!code) return;
    this.openStock({
      code,
      name: strongest.leader,
      market: (hit && hit.market) || strongest.leaderMarket || marketOf(code),
    });
  };

  /** 最强板块：查看该板块的涨停股 */
  openLimitStocks = (item) => {
    if (!item) return;
    const list = item.limitUpStocks || [];
    if (!list.length) { message.info('暂无涨停明细'); return; }
    this.setState({
      boardModal: { code: item.code, name: item.name, mode: 'limit' },
      boardLoading: false,
      boardStocks: list,
    });
  };

  closeBoard = () => this.setState({ boardModal: null, boardStocks: [] });

  renderMove(mv, idx) {
    const chips = (mv.boards || []).slice(0, 4);
    return (
      <div
        key={`${mv.time}-${mv.sector}-${mv.timeRaw}-${idx}`}
        style={{ display: 'flex', padding: '9px 0', borderBottom: '1px solid #fafafa' }}
      >
        {/* 时间轴左栏 */}
        <div style={{ width: 58, flex: '0 0 58px', position: 'relative', paddingRight: 14 }}>
          <span
            style={{
              position: 'absolute', right: -4, top: 5, width: 7, height: 7, borderRadius: '50%',
              background: '#f5222d', boxShadow: '0 0 0 3px rgba(245,34,45,.14)',
            }}
          />
          <span style={{ fontSize: 13, color: '#333', fontWeight: 600, fontVariant: 'tabular-nums' }}>
            {mv.time}
          </span>
        </div>
        {/* 时间轴右栏 */}
        <div style={{ flex: 1, minWidth: 0, borderLeft: '1px solid #f0f0f0', paddingLeft: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ color: '#333', fontWeight: 600, marginRight: 10 }}>
              {mv.sector || '综合异动'}
              {mv.count > 1 ? ` 异动拉升 (${mv.count}家)` : ' 异动拉升'}
            </span>
            {chips.map(c => (
              <BoardChip key={c.name} name={c.name} changePercent={c.changePercent} />
            ))}
          </div>
          <div style={{ marginTop: 5 }}>
            {(mv.stocks || []).slice(0, 8).map(s => (
              <a
                key={s.code}
                onClick={() => this.openStock({ code: s.code, name: s.name, market: s.market })}
                style={{ marginRight: 14, fontSize: 13 }}
              >
                <span style={{ color: '#333' }}>{s.name}</span>
                <span style={{ color: colorOf(s.changePercent), marginLeft: 4 }}>{pct(s.changePercent)}</span>
              </a>
            ))}
          </div>
        </div>
      </div>
    );
  }

  render() {
    const { loading, data, err, queryDate, mainTab, tab, moveLimit, moveSector, boardModal, boardLoading, boardStocks, lines, linesLoading, linesErr, showCriteria } = this.state;

    const availableDates = (data && data.availableDates) || [];
    const curDate = data && data.date ? String(data.date) : null;
    const dateIdx = availableDates.indexOf(curDate);
    const hasPrev = dateIdx >= 0 && dateIdx < availableDates.length - 1; // 更早
    const hasNext = dateIdx > 0; // 更新
    const fmtDate = v => {
      const s = String(v || '');
      return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s;
    };

    const strongest = data && data.strongest;
    const mainLines = (data && data.mainLines) || [];
    const moves = (data && data.moves) || [];
    const industries = (data && data.industries) || [];
    const concepts = (data && data.concepts) || [];
    const regions = (data && data.regions) || [];
    const boards = tab === 'industry' ? industries : (tab === 'concept' ? concepts : regions);

    // 大盘异动：按板块聚合热度（异动个股数 / 异动次数）
    const moveSectorMap = new Map();
    moves.forEach(mv => {
      const key = mv.sector || '综合异动';
      if (!moveSectorMap.has(key)) moveSectorMap.set(key, { name: key, count: 0, stockCount: 0 });
      const it = moveSectorMap.get(key);
      it.count += 1;
      it.stockCount += (mv.stocks || []).length;
    });
    const moveSectors = Array.from(moveSectorMap.values())
      .sort((a, b) => b.stockCount - a.stockCount || b.count - a.count);
    const moveStockTotal = moveSectors.reduce((s, x) => s + x.stockCount, 0);
    const shownMoves = moveSector ? moves.filter(mv => (mv.sector || '综合异动') === moveSector) : moves;

    // 主线 / 支线合计条数（用于标签页计数）
    const lineCount = lines && !lines.empty
      ? (lines.mainLines || []).length + (lines.subLines || []).length
      : 0;

    const boardColumns = [
      {
        title: '板块',
        dataIndex: 'name',
        width: 150,
        render: (v, r) => (
          <a onClick={() => this.openBoard(r)}>
            {v}
            {r.limitUpCount > 0 ? <Tag color="red" style={{ marginLeft: 6 }}>{r.limitUpCount}涨停</Tag> : null}
          </a>
        ),
      },
      {
        title: '涨跌幅',
        dataIndex: 'changePercent',
        width: 100,
        render: v => <span style={{ color: colorOf(v), fontWeight: 600 }}>{pct(v)}</span>,
      },
      {
        title: '涨速',
        dataIndex: 'speed',
        width: 90,
        render: v => (v == null ? '-' : <span style={{ color: colorOf(v) }}>{pct(v)}</span>),
      },
      {
        title: '60日',
        dataIndex: 'change60d',
        width: 90,
        render: v => (v == null ? '-' : <span style={{ color: colorOf(v) }}>{pct(v)}</span>),
      },
      { title: '强度排名', dataIndex: 'strengthRank', width: 90, render: v => (v ? `第 ${v} 名` : '-') },
      {
        title: '领涨股',
        dataIndex: 'leader',
        width: 160,
        render: (v, r) => (v ? (
          <span>
            <a
              onClick={() => this.openStock({ code: r.leaderCode, name: v, market: marketOf(r.leaderCode) })}
              style={{ color: '#333' }}
            >
              {v}
            </a>
            {r.leaderChange != null ? (
              <span style={{ color: colorOf(r.leaderChange), marginLeft: 4 }}>{pct(r.leaderChange)}</span>
            ) : null}
          </span>
        ) : '-'),
      },
      {
        title: '主力净流入',
        dataIndex: 'mainInflow',
        width: 110,
        render: v => (
          <span style={{ color: colorOf(v) }}>
            {v == null ? '-' : `${v > 0 ? '+' : ''}${fmtAmount(v)}`}
          </span>
        ),
      },
    ];

    const tabLabel = { industry: '行业板块', concept: '概念板块', region: '地域板块' };
    const modalIsLimit = boardModal && boardModal.mode === 'limit';

    return (
      <div style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>炒什么</h2>
          <span style={{ color: '#999', fontSize: 12, marginLeft: 12 }}>
            {data ? `${fmtDate(data.date)} · 涨停 ${data.limitUpTotal} 家 · 板块 ${industries.length + concepts.length + regions.length} 个` : ''}
          </span>
          {data && data.fromSnapshot ? (
            <Tag color="orange" style={{ marginLeft: 10 }}>历史快照</Tag>
          ) : null}
          {data && data.isFallback ? (
            <Tag color="blue" style={{ marginLeft: 10 }}>当天数据未出 · 显示上一交易日</Tag>
          ) : null}
          {data && data.quotesStale ? (
            <Tag color="orange" style={{ marginLeft: 10 }}>该日板块行情未留存 · 涨幅显示为 --</Tag>
          ) : null}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center' }}>
            <Button.Group>
              <Button size="small" disabled={!hasPrev} onClick={() => this.shiftDate(1)}>
                <Icon type="left" /> 前一天
              </Button>
              <Button size="small" disabled={!hasNext} onClick={() => this.shiftDate(-1)}>
                后一天 <Icon type="right" />
              </Button>
            </Button.Group>
            <DatePicker
              size="small"
              style={{ width: 128, marginLeft: 10 }}
              placeholder="选择日期"
              format="YYYY-MM-DD"
              value={curDate ? moment(curDate, 'YYYYMMDD') : null}
              disabledDate={d => d && d > moment().endOf('day')}
              onChange={d => { if (d) { this.load(d.format('YYYYMMDD')); this.loadLines(d.format('YYYYMMDD')); } }}
            />
            <Button
              type="link"
              size="small"
              onClick={() => { this.load(queryDate); this.loadLines(queryDate); }}
              style={{ marginLeft: 6 }}
            >
              <Icon type="reload" /> 刷新
            </Button>
          </div>
        </div>

        <Spin spinning={loading} tip="正在加载板块主线...">
          {err ? (
            <Card>
              <Empty description={err} />
            </Card>
          ) : !data ? null : data.empty ? (
            <Card>
              <Empty description={`${fmtDate(data.date)} 暂无缓存快照（快照仅保留最近一周，且从首次查询当天开始记录）`} />
            </Card>
          ) : (
<div>
              <Tabs
                activeKey={mainTab}
                onChange={k => this.setState({ mainTab: k })}
                type="card"
                tabBarStyle={{ marginBottom: 12 }}
              >
                {/* ============ 标签页一：今天炒什么 ============ */}
                <Tabs.TabPane
                  key="today"
                  tab={<span><Icon type="bulb" /> 今天炒什么</span>}
                >
                  <Row gutter={12}>
                    <Col xs={24} lg={8}>
                      <Card
                        title="最强板块"
                        bordered={false}
                        style={{ marginBottom: 12 }}
                        bodyStyle={{ padding: '14px 18px' }}
                      >
                        {strongest ? (
                          <div>
                            <div style={{ fontSize: 22, fontWeight: 700, color: colorOf(strongest.changePercent) }}>
                              <a onClick={() => this.openBoard(strongest)} style={{ color: 'inherit' }}>{strongest.name}</a>
                              <span style={{ fontSize: 20, marginLeft: 8 }}>{pct(strongest.changePercent)}</span>
                            </div>
                            <div style={{ marginTop: 10 }}>
                              <Tag color="blue" style={{ marginBottom: 6 }}>
                                板块强度第 {strongest.strengthRank} 名
                              </Tag>
                              {strongest.limitUpCount > 0 ? (
                                <a onClick={() => this.openLimitStocks(strongest)} style={{ color: 'inherit' }}>
                                  <Tag color="red" style={{ cursor: 'pointer' }}>{strongest.limitUpCount} 家涨停</Tag>
                                </a>
                              ) : null}
                              {strongest.speed != null && strongest.speed !== 0 ? (
                                <Tag color={ strongest.speed > 0 ? 'red' : 'green' }>
                                  涨速 {pct(strongest.speed)}
                                </Tag>
                              ) : null}
                            </div>
                            <div style={{ marginTop: 10, fontSize: 13, color: '#666' }}>
                              {strongest.change60d != null ? `60日 ${pct(strongest.change60d)} · ` : ''}
                              主力 {strongest.mainInflow == null ? '-' : fmtAmount(strongest.mainInflow)}
                            </div>
                            {strongest.leader ? (
                              <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #f5f5f5', fontSize: 13 }}>
                                <span style={{ color: '#999' }}>领涨 </span>
                                <a onClick={this.openStrongestLeader} style={{ color: '#333' }}>
                                  {strongest.leader}
                                </a>
                                {strongest.leaderChange != null ? (
                                  <span style={{ color: colorOf(strongest.leaderChange), marginLeft: 6 }}>
                                    {pct(strongest.leaderChange)}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        ) : <div style={{ color: '#bbb' }}>暂无数据</div>}
                      </Card>
                    </Col>

                    <Col xs={24} lg={16}>
                      <Card
                        title="今日主线"
                        bordered={false}
                        style={{ marginBottom: 12 }}
                        bodyStyle={{ padding: '14px 18px' }}
                      >
                        {mainLines.length ? (
                          <Row gutter={16}>
                            {mainLines.slice(0, 3).map(m => (
                              <Col xs={24} md={8} key={m.code}>
                                <MainLineCard item={m} onOpenStock={this.openStock} onOpenBoard={this.openBoard} />
                              </Col>
                            ))}
                          </Row>
                        ) : <div style={{ color: '#bbb' }}>今日暂无明显主线</div>}
                        {mainLines.length > 3 ? (
                          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #f5f5f5' }}>
                            <span style={{ color: '#999', fontSize: 12, marginRight: 8 }}>其他主线</span>
                            {mainLines.slice(3).map(m => (
                              <BoardChip
                                key={m.code}
                                name={m.name}
                                changePercent={m.changePercent}
                                extra={`${m.limitUpCount}涨停`}
                                onClick={() => this.openBoard(m)}
                              />
                            ))}
                          </div>
                        ) : null}
                      </Card>
                    </Col>
                  </Row>

                  {/* 板块排行 */}
                  <Card
                    title="板块排行"
                    bordered={false}
                    extra={(
                      <span>
                        { [ 'industry', 'concept', 'region' ].map(k => (
                          <a
                            key={k}
                            className={`theme-tab theme-tab-${k}`}
                            onClick={() => this.setState({ tab: k })}
                            style={{
                              marginRight: 16,
                              fontWeight: tab === k ? 700 : 400,
                              color: tab === k ? '#1890ff' : '#333',
                            }}
                          >
                            {tabLabel[k]}
                          </a>
                        )) }
                      </span>
                    )}
                  >
                    {/* 涨幅榜网格（前三行） */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', margin: '0 -4px' }}>
                      {boards.slice(0, 9).map(b => (
                        <div key={b.code} style={{ width: '33.33%', padding: '0 4px' }}>
                          <BoardCell item={b} onOpenBoard={this.openBoard} />
                        </div>
                      ))}
                    </div>

                    <Table
                      rowKey="code"
                      size="small"
                      columns={boardColumns}
                      dataSource={boards}
                      pagination={{ pageSize: 20, size: 'small', showSizeChanger: false }}
                      style={{ marginTop: 10 }}
                    />
                  </Card>
                </Tabs.TabPane>

                {/* ============ 标签页二：主线 · 支线分析 ============ */}
                <Tabs.TabPane
                  key="lines"
                  tab={<span><Icon type="deployment-unit" /> 主线支线分析{ lineCount ? ` (${lineCount})` : '' }</span>}
                >
                  <Spin spinning={linesLoading} tip="正在识别主线、支线与龙头中军...">
                    {linesErr ? (
                      <div style={{ color: '#999', padding: '12px 0' }}>{linesErr}</div>
                    ) : !lines || lines.empty ? (
                      <div style={{ color: '#bbb', padding: '12px 0' }}>
                        {lines ? `${fmtDate(lines.date)} 暂无主线分析快照` : '暂无数据'}
                      </div>
                    ) : (
                      <div>
                        {/* 顶部细条：日期 + 判定口径 + 刷新 */}
                        <div
                          style={{
                            display: 'flex', alignItems: 'center', flexWrap: 'wrap',
                            fontSize: 12, color: '#999', marginBottom: 8,
                          }}
                        >
                          <span>
                            数据日期 {fmtDate(lines.date)} · 全市场涨停 {lines.limitUpTotal} 家
                            {lines.fromSnapshot ? ' · 历史快照' : ''}
                            {lines.quotesStale ? ' · 该日板块行情未留存（涨幅显示为 --）' : ''}
                          </span>
                          <span
                            onClick={() => this.setState({ showCriteria: !this.state.showCriteria })}
                            style={{ marginLeft: 12, cursor: 'pointer', color: '#1890ff' }}
                          >
                            <Icon type={showCriteria ? 'down' : 'right'} /> 判定口径
                          </span>
                          <Button
                            size="small"
                            icon="reload"
                            loading={linesLoading}
                            onClick={() => this.loadLines(queryDate)}
                            style={{ marginLeft: 'auto' }}
                          >
                            刷新分析
                          </Button>
                        </div>

                        {showCriteria && lines.criteria ? (
                          <div
                            style={{
                              fontSize: 12, color: '#666', lineHeight: 1.9,
                              background: '#fafafa', border: '1px solid #f0f0f0',
                              borderRadius: 4, padding: '6px 12px', marginBottom: 10,
                            }}
                          >
                            <div><b>强度分</b>：{lines.criteria.score}</div>
                            <div><b>主线</b>：{lines.criteria.main}</div>
                            <div><b>支线</b>：{lines.criteria.sub}</div>
                            <div><b>龙头</b>：{lines.criteria.leader}</div>
                            <div><b>中军</b>：{lines.criteria.middleArmy}</div>
                          </div>
                        ) : null}

                        {/* 主线 */}
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#f5222d', marginBottom: 6 }}>
                          主线（{lines.mainLines.length}）
                        </div>
                        <Row gutter={[10, 10]}>
                          {lines.mainLines.length ? lines.mainLines.map(m => (
                            <Col xs={24} md={12} key={m.code}>
                              <LineCard
                                item={m}
                                tier="main"
                                onOpenStock={this.openStock}
                                onOpenBoard={this.openBoard}
                              />
                            </Col>
                          )) : (
                            <Col span={24}>
                              <div style={{ color: '#bbb', fontSize: 12 }}>今日无明确主线</div>
                            </Col>
                          )}
                        </Row>

                        {/* 支线 */}
                        {lines.subLines.length ? (
                          <div style={{ marginTop: 10 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: '#fa8c16', marginBottom: 6 }}>
                              支线（{lines.subLines.length}）
                            </div>
                            <Row gutter={[10, 10]}>
                              {lines.subLines.map(m => (
                                <Col xs={24} md={12} key={m.code}>
                                  <LineCard
                                    item={m}
                                    tier="sub"
                                    onOpenStock={this.openStock}
                                    onOpenBoard={this.openBoard}
                                  />
                                </Col>
                              ))}
                            </Row>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </Spin>
                </Tabs.TabPane>

                {/* ============ 标签页三：大盘异动 ============ */}
                <Tabs.TabPane
                  key="moves"
                  tab={<span><Icon type="thunderbolt" /> 大盘异动{ moves.length ? ` (${moves.length})` : '' }</span>}
                >
                  <div>
                    {/* 顶部细条 */}
                    <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
                      <span style={{ fontSize: 12, color: '#999' }}>
                        涨停池异动事件流 · 最新在前
                      </span>
                      <a
                        onClick={() => this.setState({ moveLimit: moveLimit >= shownMoves.length ? 6 : shownMoves.length })}
                        style={{ marginLeft: 'auto', fontSize: 12 }}
                      >
                        {moveLimit >= shownMoves.length ? '收起' : `展开全部(${shownMoves.length})`}
                      </a>
                    </div>

                    {/* 异动概览 */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', marginBottom: 12 }}>
                      <StatBox label="异动事件" value={moves.length} unit="次" color="#1890ff" />
                      <StatBox label="异动板块" value={moveSectors.length} unit="个" color="#fa8c16" />
                      <StatBox label="异动个股" value={moveStockTotal} unit="只" color="#f5222d" />
                    </div>

                    {/* 异动板块热度（点击可筛选下方时间轴） */}
                    {moveSectors.length ? (
                      <div style={{ marginBottom: 14 }}>
                        <div style={{ fontSize: 12, color: '#999', marginBottom: 6 }}>
                          异动板块热度（按异动个股数排序）
                          {moveSector ? (
                            <a onClick={() => this.setState({ moveSector: null })} style={{ marginLeft: 12 }}>
                              <Icon type="close-circle" /> 清除筛选「{moveSector}」
                            </a>
                          ) : null}
                        </div>
                        <div>
                          {moveSectors.slice(0, 18).map(s => {
                            const active = moveSector === s.name;
                            return (
                              <span
                                key={s.name}
                                onClick={() => this.setState({ moveSector: active ? null : s.name })}
                                style={{
                                  display: 'inline-flex', alignItems: 'center',
                                  padding: '2px 9px', margin: '0 8px 6px 0',
                                  border: `1px solid ${active ? '#1890ff' : '#f0f0f0'}`,
                                  borderRadius: 3,
                                  background: active ? '#e6f7ff' : '#fff',
                                  cursor: 'pointer',
                                  lineHeight: '20px',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                <span style={{ color: '#555', marginRight: 6 }}>{s.name}</span>
                                <span style={{ color: '#f5222d', fontWeight: 600 }}>{s.stockCount}</span>
                                <span style={{ color: '#bbb', marginLeft: 4, fontSize: 12 }}>
                                  只 · {s.count}次
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {/* 异动时间轴 */}
                    <div style={{ fontSize: 12, color: '#999', marginBottom: 6 }}>
                      异动时间轴（最新在前）
                      {moveSector ? ` · 已筛选「${moveSector}」` : ''}
                    </div>
                    {shownMoves.length ? (
                      shownMoves.slice(0, moveLimit).map((mv, i) => this.renderMove(mv, i))
                    ) : <div style={{ color: '#bbb', padding: '10px 0' }}>暂无异动</div>}
                  </div>
                </Tabs.TabPane>
              </Tabs>
            </div>
          )}
        </Spin>

        {/* 板块成分股弹窗 */}
        <Modal
          title={ boardModal ? `${boardModal.name} · ${boardModal.mode === 'limit' ? '涨停股' : '成分股'}` : '' }
          visible={!!boardModal}
          onCancel={this.closeBoard}
          footer={null}
          width={760}
        >
          <Spin spinning={boardLoading}>
            <Table
              rowKey="code"
              size="small"
              pagination={{ pageSize: 10, size: 'small' }}
              dataSource={boardStocks}
              columns={[
                { title: '代码', dataIndex: 'code', width: 90 },
                {
                  title: '名称',
                  dataIndex: 'name',
                  render: (v, r) => (
                    <a onClick={() => { this.closeBoard(); this.openStock({ code: r.code, name: v, market: r.market || marketOf(r.code) }); }}>{v}</a>
                  ),
                },
                ...(modalIsLimit ? [
                  {
                    title: '连板', dataIndex: 'boardCount', width: 70,
                    render: v => (v ? `${v}板` : '-'),
                  },
                  {
                    title: '首封', dataIndex: 'firstTime', width: 80,
                    render: v => (v ? this.formatMoveTime(v) : '-'),
                  },
                ] : []),
                {
                  title: '现价',
                  dataIndex: 'price',
                  width: 80,
                  render: v => (v == null ? '-' : Number(v).toFixed(2)),
                },
                {
                  title: '涨跌幅',
                  dataIndex: 'changePercent',
                  width: 90,
                  render: v => <span style={{ color: colorOf(v) }}>{pct(v)}</span>,
                },
                { title: '成交额', dataIndex: 'amount', width: 90, render: v => fmtAmount(v) },
                ...(modalIsLimit ? [] : [
                  { title: '换手率', dataIndex: 'turnover', width: 80, render: v => (v == null ? '-' : `${v.toFixed(2)}%`) },
                ]),
              ]}
            />
          </Spin>
        </Modal>
      </div>
    );
  }
}
