import React from 'react';
import moment from 'moment';
import { Card, Col, Row, Spin, Button, Tag, Table, message, Icon, Modal, DatePicker, Empty, Tooltip } from 'antd';
import * as api from '../../services/stock';
import { withQuery } from '../../utils/nav';
import { isPathActive, onActiveChange } from '../../utils/tabBus';

// 情绪周期：涨停/跌停/连板/情绪温度可视化
// 涨=红 跌=绿（A股习惯）
const fmtDate = d => (String(d || '').length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d);
const shortDate = d => (String(d || '').length === 8 ? `${d.slice(4, 6)}/${d.slice(6, 8)}` : d);

// 「量化口径说明」展开状态本地记忆（默认收起）
const SPEC_OPEN_KEY = 'stock_sentiment_spec_open_v1';

// 北京时间周一至周五 09:15-11:30、13:00-15:00（与「炒什么」一致）
function isTradingTime() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return (mins >= 9 * 60 + 15 && mins <= 11 * 60 + 30) || (mins >= 13 * 60 && mins <= 15 * 60);
}

// 温度环形进度（SVG 自绘，无第三方依赖）
function TempGauge({ value, color }) {
  const size = 132;
  const stroke = 11;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value || 0));
  const dash = c * pct / 100;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f0f0f0" strokeWidth={stroke} />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
        strokeDasharray={`${dash} ${c - dash}`} strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray .6s ease' }}
      />
      <text x="50%" y="46%" textAnchor="middle" fontSize="34" fontWeight="700" fill={color}>{value}</text>
      <text x="50%" y="64%" textAnchor="middle" fontSize="11" fill="#999">情绪温度</text>
    </svg>
  );
}

// 情绪温度趋势：涨停/跌停/最高板近10日
// 圆点可点击 → 查看该交易日的相关个股
function TrendChart({ trend, onPointClick }) {
  const W = 900;
  const H = 220;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const n = trend.length;
  if (!n) return null;
  const maxZt = Math.max(20, ...trend.map(x => x.limitUp || 0));
  const maxDt = Math.max(10, ...trend.map(x => (x.limitDown == null ? 0 : x.limitDown)));
  const maxV = Math.max(maxZt, maxDt) * 1.15;
  const x = i => padL + (n === 1 ? (W - padL - padR) / 2 : i * (W - padL - padR) / (n - 1));
  const y = v => padT + (1 - (v || 0) / maxV) * (H - padT - padB);
  const line = key => trend.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
  const area = key => `${line(key)} L${x(n - 1).toFixed(1)},${(H - padB)} L${x(0).toFixed(1)},${(H - padB)} Z`;
  const gridLines = 4;

  return (
    <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="ztGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f5222d" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#f5222d" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: gridLines + 1 }, (_, i) => {
        const gy = padT + i * (H - padT - padB) / gridLines;
        const gv = Math.round(maxV * (1 - i / gridLines));
        return (
          <g key={i}>
            <line x1={padL} y1={gy} x2={W - padR} y2={gy} stroke="#f0f0f0" strokeWidth="1" />
            <text x={padL - 6} y={gy + 3} textAnchor="end" fontSize="10" fill="#bbb">{gv}</text>
          </g>
        );
      })}
      <path d={area('limitUp')} fill="url(#ztGrad)" />
      <path d={line('limitUp')} fill="none" stroke="#f5222d" strokeWidth="2" />
      <path d={line('limitDown')} fill="none" stroke="#52c41a" strokeWidth="2" />
      {trend.map((d, i) => (
        <g key={i} style={{ cursor: onPointClick ? 'pointer' : 'default' }} onClick={() => onPointClick && onPointClick(d)}>
          <circle cx={x(i)} cy={y(d.limitUp)} r="3" fill="#fff" stroke="#f5222d" strokeWidth="2" />
          <circle cx={x(i)} cy={y(d.limitDown)} r="2.5" fill="#fff" stroke="#52c41a" strokeWidth="1.5" />
          <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="#999">{shortDate(d.date)}</text>
          <text x={x(i)} y={y(d.limitUp) - 8} textAnchor="middle" fontSize="9" fill="#f5222d">{d.limitUp}</text>
          <text x={x(i)} y={y(d.maxBoard)} textAnchor="middle" fontSize="9" fill="#fa8c16">{d.maxBoard}板</text>
        </g>
      ))}
    </svg>
  );
}

// 周期时间轴：每个交易日一格，颜色=周期阶段，柱高=情绪温度
function CycleTimeline({ timeline, onPick, activeDate }) {
  if (!timeline || !timeline.length) {
    return <div style={{ padding: 24, textAlign: 'center', color: '#bbb' }}>暂无周期样本</div>;
  }
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, flexWrap: 'wrap' }}>
        {timeline.map(d => {
          const h = 10 + Math.round((d.temperature || 0) / 100 * 44);
          const active = activeDate && String(activeDate) === String(d.date);
          return (
            <Tooltip
              key={d.date}
              title={
                <div style={{ fontSize: 12, lineHeight: 1.7 }}>
                  <div>{fmtDate(d.date)} · {d.stageName}</div>
                  <div>命中规则：{d.stageRule}</div>
                  <div>温度 {d.temperature} · 涨停 {d.limitUp} · 跌停 {d.limitDown} · 炸板 {d.brokenBoard}</div>
                  <div>最高板 {d.maxBoard} · 昨日溢价 {d.premium == null ? '--' : d.premium + '%'}</div>
                </div>
              }
            >
              <div
                onClick={() => onPick && onPick(d)}
                style={{ width: 30, cursor: onPick ? 'pointer' : 'default', textAlign: 'center' }}
              >
                <div style={{
                  height: h, background: d.stageColor, borderRadius: 3, opacity: active ? 1 : 0.8,
                  border: active ? '2px solid #1890ff' : '1px solid rgba(0,0,0,.06)',
                }}
                />
                <div style={{ fontSize: 10, color: active ? '#1890ff' : '#999', marginTop: 2 }}>{shortDate(d.date)}</div>
              </div>
            </Tooltip>
          );
        })}
      </div>
      <div style={{ marginTop: 8, fontSize: 11, color: '#bbb' }}>
        柱高 = 情绪温度，颜色 = 周期阶段，鼠标悬停看当日明细，点击可切到该交易日快照
      </div>
    </div>
  );
}

export default class StockSentimentPage extends React.Component {
  state = {
    loading: true,
    data: null,
    err: null,
    queryDate: null, // 当前查询日期 YYYYMMDD，null=最新
    // 周期定位（进入时间 / 第几天 / 典型持续）
    cycle: null, cycleLoading: false, cycleErr: null,
    // 量化口径说明默认收起（可在标题处展开，用户选择本地记忆）
    showSpec: false,
    // 各阶段持续统计表默认收起
    showStats: false,
    // 相关个股弹窗
    poolVisible: false,
    poolLoading: false,
    poolData: null,
    poolTitle: '',
  };

  componentDidMount() {
    // 恢复「量化口径说明」的展开状态（默认收起）
    let open = false;
    try { open = localStorage.getItem(SPEC_OPEN_KEY) === '1'; } catch (e) { open = false; }
    this.setState({ showSpec: open });
    this.load();
    this.loadCycle();
    this.unsub = onActiveChange(() => {
      if (this.isVisible()) this.startTimer();
      else this.stopTimer();
    });
    this.startTimer();
  }

  // 量化口径说明：默认收起，用户的展开/收起选择本地记忆
  toggleSpec = () => {
    const next = !this.state.showSpec;
    this.setState({ showSpec: next });
    try { localStorage.setItem(SPEC_OPEN_KEY, next ? '1' : '0'); } catch (e) { /* ignore */ }
  };

  // 各阶段持续统计表：默认收起
  toggleStats = () => this.setState({ showStats: !this.state.showStats });

  componentWillUnmount() {
    if (this.unsub) this.unsub();
    this.stopTimer();
  }

  isVisible = () => isPathActive('/stock/sentiment');

  // 交易时段自动刷新：仅「最新」模式生效，历史快照模式不轮询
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
      if (queryDate || loading) return;
      this.load(undefined, true);
    }, 30000);
  };

  stopRefreshTimer = () => {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  };

  stopTimer = () => {
    this.stopRefreshTimer();
    if (this.ticker) { clearInterval(this.ticker); this.ticker = null; }
  };

  load = async (date, silent = false, manual = false) => {
    const q = date ? { date } : undefined;
    if (!silent) this.setState({ loading: true, err: null, queryDate: date || null });
    try {
      const { data } = await api.sentiment(q);
      if (data.code === 1) {
        if (silent) {
          const prev = this.state.data;
          if (prev && String(prev.date) === String(data.data.date)
            && prev.temperature === data.data.temperature
            && prev.updatedAt === data.data.updatedAt) return;
          this.setState({ data: data.data });
        } else {
          this.setState({ data: data.data, err: null, loading: false });
        }
      } else if (!silent) {
        this.setState({ err: data.msg || '加载失败', loading: false });
      }
    } catch (e) {
      if (!silent) this.setState({ err: '情绪数据加载失败', loading: false });
    }
    if (manual) message.success('已刷新');
  };

  /** 周期定位分析（阶段进入时间 / 第几天 / 各阶段持续统计） */
  loadCycle = async () => {
    this.setState({ cycleLoading: true });
    try {
      const { data } = await api.sentimentCycle();
      if (data.code === 1) this.setState({ cycle: data.data, cycleLoading: false, cycleErr: null });
      else this.setState({ cycleLoading: false, cycleErr: data.msg || '周期分析加载失败' });
    } catch (e) {
      this.setState({ cycleLoading: false, cycleErr: '周期分析加载失败' });
    }
  };

  /** 时间轴点击：切到该交易日快照（无快照则提示） */
  pickCycleDay = d => {
    const { data } = this.state;
    const dates = ((data && data.availableDates) || []).map(String);
    if (dates.indexOf(String(d.date)) >= 0) this.load(d.date);
    else message.info(`${fmtDate(d.date)} 暂无快照（快照仅保留最近一周，且从首次查询当天开始记录）`);
  };

  /** 在可用快照里前后切换（availableDates 倒序，最新在前） */
  shiftDate = step => {
    const { data } = this.state;
    const list = (data && data.availableDates) || [];
    const cur = data && data.date ? String(data.date) : null;
    const target = list[list.indexOf(cur) + step];
    if (target) this.load(target);
  };

  /** 相关个股弹窗参数带上当前快照日期，保证历史回看时点击维度仍是当天数据 */
  withDate = params => {
    const { data } = this.state;
    if (params.date || !data || !data.date) return params;
    return { ...params, date: String(data.date) };
  };

  // ---------- 点击联动：查看某维度下的相关个股 ----------
  // params: { type, date, board, industry }
  openPool = async (params, title) => {
    const finalParams = this.withDate(params);
    this.setState({ poolVisible: true, poolLoading: true, poolData: null, poolTitle: title || '相关个股' });
    try {
      const { data } = await api.sentimentPool(finalParams);
      if (data.code === 1) {
        this.setState({ poolData: data.data, poolLoading: false });
      } else {
        this.setState({ poolLoading: false });
        message.error(data.msg || '相关个股获取失败');
      }
    } catch (e) {
      this.setState({ poolLoading: false });
      message.error('相关个股获取失败');
    }
  };

  closePool = () => this.setState({ poolVisible: false });

  // 个股点击 → 跳转 K 线详情页（带上名称与行情，返回时回到本页）
  // 注意：hash history 不支持 location.state，参数统一走 URL query
  gotoKline = record => {
    if (!record || !record.code) return;
    const market = record.market || (/^(920|4|8)/.test(String(record.code)) ? 'BJ' : (record.code.startsWith('6') ? 'SH' : 'SZ'));
    this.setState({ poolVisible: false });
    this.props.history.push(withQuery(`/stock/kline/${market}/${record.code}`, {
      from: '/stock/sentiment',
      name: record.name,
      price: record.price,
      changePercent: record.changePercent,
    }));
  };

  renderHeader = () => {
    const { data, queryDate } = this.state;
    const availableDates = (data && data.availableDates) || [];
    const curDate = data && data.date ? String(data.date) : null;
    const dateIdx = availableDates.indexOf(curDate);
    const hasPrev = dateIdx >= 0 && dateIdx < availableDates.length - 1;
    const hasNext = dateIdx > 0;
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div className="page-title" style={{ marginBottom: 2 }}>情绪周期</div>
          <span style={{ color: '#999', fontSize: 12 }}>
            {data ? `数据日期 ${fmtDate(data.date)}` : ''}
            {data && data.prevDate ? ` · 对比 ${fmtDate(data.prevDate)}` : ''}
            {data && data.updatedAt && !data.empty && ` · 更新于 ${new Date(data.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}`}
          </span>
          {data && data.fromSnapshot && !data.empty ? (
            <Tag color="orange" style={{ marginLeft: 10 }}>历史快照</Tag>
          ) : null}
          {data && data.isFallback && !data.empty ? (
            <Tag color="blue" style={{ marginLeft: 10 }}>当天数据未出 · 显示上一交易日</Tag>
          ) : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
            style={{ width: 128 }}
            placeholder="选择日期"
            format="YYYY-MM-DD"
            value={curDate ? moment(curDate, 'YYYYMMDD') : null}
            disabledDate={d => d && d > moment().endOf('day')}
            onChange={d => { if (d) this.load(d.format('YYYYMMDD')); }}
          />
          <Button size="small" icon="reload" loading={this.state.loading} onClick={() => this.load(queryDate, false, true)}>
            刷新数据
          </Button>
        </div>
      </div>
    );
  };

  render() {
    const { loading, data, err, cycle, cycleLoading, cycleErr, showSpec, showStats, poolVisible, poolLoading, poolData, poolTitle } = this.state;
    if (loading && !data) {
      return <div style={{ textAlign: 'center', padding: 120 }}><Spin size="large" tip="正在加载情绪数据..." /></div>;
    }
    if (!data) {
      return (
        <div style={{ padding: 16 }}>
          {this.renderHeader()}
          <div style={{ textAlign: 'center', padding: 120, color: '#999' }}>
            <Icon type="warning" style={{ fontSize: 32, marginBottom: 12 }} />
            <div>{err || '暂无情绪数据'}</div>
            <Button style={{ marginTop: 16 }} onClick={() => this.load(this.state.queryDate)}>重试</Button>
          </div>
        </div>
      );
    }
    if (data.empty) {
      return (
        <div style={{ padding: 16 }}>
          {this.renderHeader()}
          <Card style={{ marginTop: 12 }}>
            <Empty description={`${fmtDate(data.date)} 暂无缓存快照（快照仅保留最近一周，且从首次查询当天开始记录）`} />
          </Card>
        </div>
      );
    }

    const { stats, temperature, factors, stage, leaders, industries, trend } = data;
    // 可点击的指标卡：点击后打开对应个股明细
    const metric = (label, value, cls, hint, onClick) => (
      <Card
        size="small"
        bodyStyle={{ padding: '12px 14px' }}
        hoverable={!! onClick}
        onClick={onClick}
        style={onClick ? { cursor: 'pointer' } : null}
      >
        <div style={{ color: '#888', fontSize: 12 }}>
          {label}
          {onClick && <Icon type="right" style={{ fontSize: 10, color: '#ccc', marginLeft: 4 }} />}
        </div>
        <div className={cls || ''} style={{ fontSize: 24, fontWeight: 600, fontVariantNumeric: 'tabular-nums', lineHeight: 1.4 }}>
          {value}
        </div>
        {hint && <div style={{ color: '#bbb', fontSize: 11 }}>{hint}</div>}
      </Card>
    );
    const leadersColumns = [
      { title: '名称', dataIndex: 'name', key: 'name', render: (v, r) => (
        <span
          style={{ fontWeight: 600, color: '#1890ff', cursor: 'pointer' }}
          onClick={() => this.gotoKline(r)}
          title="点击查看K线"
        >
          {v}<span style={{ color: '#999', fontSize: 11, marginLeft: 6 }}>{r.code}</span>
        </span>
      ) },
      { title: '连板', dataIndex: 'board', key: 'board', width: 70, align: 'center', render: v => <Tag color={v >= 4 ? '#f5222d' : '#fa8c16'}>{v}连板</Tag> },
      { title: '所属行业', dataIndex: 'industry', key: 'industry', render: (v, r) => (
        <span style={{ color: '#666', cursor: 'pointer' }} onClick={() => this.openPool({ type: 'industry', industry: v }, `${v || '其他'}·涨停个股`)}>
          {v || '--'}
        </span>
      ) },
      { title: '封单(万)', dataIndex: 'fund', key: 'fund', width: 96, align: 'right', render: v => (v == null ? '--' : (v / 10000).toFixed(0)) },
      { title: '开板次数', dataIndex: 'openTimes', key: 'openTimes', width: 84, align: 'center', render: v => (v || 0) },
      { title: '首封', dataIndex: 'firstSeal', key: 'firstSeal', width: 70, align: 'center', render: v => v || '--' },
      { title: '操作', key: 'op', width: 76, align: 'center', render: (v, r) => (
        <Button size="small" type="link" style={{ padding: 0, height: 'auto' }} onClick={() => this.gotoKline(r)}>K线</Button>
      ) },
    ];
    const maxIndustry = Math.max(1, ...industries.map(x => x.count));

    return (
      <div>
        {this.renderHeader()}

        {/* 周期阶段 + 温度 + 策略 */}
        <Card size="small" style={{ marginTop: 12 }} bodyStyle={{ padding: 16 }}>
          <Row gutter={16} align="middle">
            <Col xs={24} sm={8} style={{ textAlign: 'center' }}>
              <TempGauge value={temperature} color={stage.color} />
              <div style={{ marginTop: 4, fontSize: 13, color: '#666' }}>
                温度 <b style={{ color: stage.color }}>{temperature}</b> / 100
              </div>
            </Col>
            <Col xs={24} sm={16}>
              <div style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 22, fontWeight: 700, color: stage.color }}>{stage.name}</span>
                <Tag color={stage.color} style={{ marginLeft: 10, verticalAlign: 'middle' }}>当前阶段</Tag>
                {stage.rule ? (
                  <span style={{ marginLeft: 8, fontSize: 12, color: '#999' }}>命中规则：{stage.rule}</span>
                ) : null}
              </div>
              <div style={{ color: '#666', fontSize: 13, lineHeight: 1.8 }}>{stage.desc}</div>
              <div style={{
                marginTop: 10, padding: '8px 12px', background: '#fafafa',
                borderLeft: `3px solid ${stage.color}`, borderRadius: 3, fontSize: 13, color: '#444', lineHeight: 1.7,
              }}
              >
                <b>操作策略：</b>{stage.strategy}
              </div>
              <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
                {(factors || []).map(f => (
                  <span key={f.name} style={{ fontSize: 11, color: '#999' }}>
                    {f.name} <b style={{ color: '#595959' }}>{f.score}</b>/{f.max}
                  </span>
                ))}
              </div>
            </Col>
          </Row>
        </Card>

        {/* 周期定位：什么时候进入当前阶段 / 当前第几天 / 一般持续多久 */}
        <Card
          size="small"
          title="周期定位"
          style={{ marginTop: 10 }}
          bodyStyle={{ padding: '12px 16px' }}
          extra={<Button size="small" icon="reload" loading={cycleLoading} onClick={this.loadCycle}>刷新周期</Button>}
        >
          <Spin spinning={cycleLoading} tip="正在分析情绪周期...">
            {cycleErr ? (
              <div style={{ textAlign: 'center', color: '#999', padding: '20px 0' }}>{cycleErr}</div>
            ) : !cycle || !cycle.cycle ? (
              <div style={{ textAlign: 'center', color: '#bbb', padding: '20px 0' }}>暂无周期样本</div>
            ) : (
              <div>
                <Row gutter={16}>
                  <Col xs={24} md={9}>
                    <div style={{ fontSize: 22, fontWeight: 700, color: cycle.cycle.color }}>
                      {cycle.cycle.stageName}
                      <span style={{ fontSize: 13, fontWeight: 400, color: '#999', marginLeft: 8 }}>
                        第 {cycle.cycle.dayIndex} 天
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>命中规则：{cycle.cycle.rule}</div>
                    <div style={{ marginTop: 10, fontSize: 13, color: '#555', lineHeight: 2 }}>
                      进入时间：<b>{fmtDate(cycle.cycle.entryDate)}</b><br />
                      持续天数：<b style={{ color: cycle.cycle.color }}>{cycle.cycle.dayIndex} 天</b>（连续同阶段）<br />
                      实测平均：<b>{cycle.cycle.avgDays}</b> 天（近 {cycle.sampleDays} 个交易日共 {cycle.cycle.sampleRuns} 段样本）<br />
                      经验区间：<b>{cycle.cycle.typical ? `${cycle.cycle.typical.typicalMin}-${cycle.cycle.typical.typicalMax} 天` : '--'}</b>
                    </div>
                    <div style={{ marginTop: 8, fontSize: 12, color: '#888', lineHeight: 1.8 }}>{cycle.cycle.desc}</div>
                  </Col>
                  <Col xs={24} md={15}>
                    <CycleTimeline timeline={cycle.timeline} onPick={this.pickCycleDay} activeDate={data && data.date} />
                  </Col>
                </Row>
                <div
                  onClick={this.toggleStats}
                  style={{
                    marginTop: 12, fontSize: 12, color: '#999', cursor: 'pointer', userSelect: 'none',
                  }}
                >
                  <Icon type={showStats ? 'down' : 'right'} style={{ marginRight: 6, fontSize: 11 }} />
                  各阶段持续统计（出现次数 / 平均持续 / 经验区间）
                  <span style={{ marginLeft: 8, color: '#bbb' }}>{showStats ? '点击收起' : '点击展开'}</span>
                </div>
                {showStats ? (
                  <Table
                    style={{ marginTop: 8 }}
                    rowKey="stage"
                    size="small"
                    pagination={false}
                    dataSource={cycle.durationStats}
                    columns={[
                      {
                        title: '阶段',
                        dataIndex: 'stageName',
                        width: 90,
                        render: (v, r) => <Tag color={r.color}>{v}</Tag>,
                      },
                      { title: '出现次数', dataIndex: 'runsCount', width: 80, align: 'center' },
                      { title: '平均持续', dataIndex: 'avgDays', width: 80, align: 'center', render: v => `${v} 天` },
                      { title: '中位', dataIndex: 'medianDays', width: 60, align: 'center', render: v => `${v} 天` },
                      {
                        title: '最短-最长',
                        key: 'range',
                        width: 90,
                        align: 'center',
                        render: (_, r) => `${r.minDays}-${r.maxDays} 天`,
                      },
                      {
                        title: '经验区间',
                        key: 'typical',
                        width: 90,
                        align: 'center',
                        render: (_, r) => (r.typicalMin ? `${r.typicalMin}-${r.typicalMax} 天` : '-'),
                      },
                      { title: '特征', dataIndex: 'note' },
                    ]}
                  />
                ) : null}
              </div>
            )}
          </Spin>
        </Card>

        {/* 量化口径说明（默认收起，点击标题展开） */}
        <Card
          size="small"
          style={{ marginTop: 10 }}
          bodyStyle={{ padding: '12px 16px' }}
          title={
            <span style={{ cursor: 'pointer', userSelect: 'none' }} onClick={this.toggleSpec}>
              <Icon type={showSpec ? 'down' : 'right'} style={{ marginRight: 6, fontSize: 12, color: '#999' }} />
              量化口径说明
              <span style={{ fontSize: 12, color: '#bbb', fontWeight: 400, marginLeft: 8 }}>
                {showSpec ? '点击收起' : '点击展开（温度公式 / 阶段判定条件）'}
              </span>
            </span>
          }
        >
          {showSpec ? (
            <div style={{ fontSize: 12, color: '#666', lineHeight: 2 }}>
              <div>
                <b>情绪温度（0-100）</b> ＝ 涨跌停强度 30 分 ＋ 封板健康 15 分 ＋ 昨日溢价 15 分 ＋ 连板热度 15 分 ＋ 空间高度 25 分
              </div>
              <div style={{ color: '#999' }}>
                涨跌停强度 = clamp(涨停家数 − 跌停家数×2, 0~30)；封板健康 = 封板率×15%；昨日溢价 = 上一交易日涨停股当日平均涨幅×1.5（上限 15）；
                连板热度 = 连板家数×1.5（上限 15）；空间高度 = 最高连板数×4（上限 25）
              </div>
              <div style={{ marginTop: 6 }}>
                <b>周期阶段判定</b>（按顺序短路匹配，命中即停）：冰点 → 退潮 → 高潮 → 发酵 → 启动（默认）
              </div>
              <div style={{ marginTop: 6 }}>
                <b>周期定位口径</b>：进入时间 = 连续处于同一阶段的第一个交易日；第 N 天 = 连续同阶段交易日数；
                实测平均 = 该阶段在回溯窗口内各段持续天数的均值；经验区间为 A 股短线情绪周期的常见规律
              </div>
              <div style={{ marginTop: 6, color: '#999' }}>
                数据来源：东方财富涨停 / 跌停 / 炸板池；昨日溢价取上一交易日涨停股当日平均涨幅（历史日用前复权日 K 推算、当日用实时行情）。
                回溯窗口受涨停池历史长度限制（当前约 {cycle && cycle.sampleDays ? cycle.sampleDays : '--'} 个交易日）
              </div>
              {(cycle && cycle.stages || []).length ? (
                <Table
                  style={{ marginTop: 10 }}
                  rowKey="key"
                  size="small"
                  pagination={false}
                  dataSource={cycle.stages}
                  columns={[
                    {
                      title: '阶段',
                      dataIndex: 'name',
                      width: 80,
                      render: (v, r) => <Tag color={r.color}>{v}</Tag>,
                    },
                    { title: '判定条件', dataIndex: 'rule' },
                    { title: '特征', dataIndex: 'desc' },
                  ]}
                />
              ) : null}
            </div>
          ) : null}
        </Card>

        {/* 核心指标（点击查看对应个股） */}
        <Row gutter={10} style={{ marginTop: 10 }}>
          <Col xs={12} sm={8} md={6} lg={4}>
            {metric('涨停家数', stats.limitUp, 'up', '收盘封板',
              () => this.openPool({ type: 'limitUp' }, '涨停个股'))}
          </Col>
          <Col xs={12} sm={8} md={6} lg={4}>
            {metric('跌停家数', stats.limitDown, 'down', '收盘跌停',
              () => this.openPool({ type: 'limitDown' }, '跌停个股'))}
          </Col>
          <Col xs={12} sm={8} md={6} lg={4}>
            {metric('炸板家数', stats.brokenBoard, '', '冲板未封住',
              () => this.openPool({ type: 'broken' }, '炸板个股'))}
          </Col>
          <Col xs={12} sm={8} md={6} lg={4}>
            {metric('封板率', stats.sealRate + '%', stats.sealRate >= 70 ? 'up' : '', '涨停/(涨停+炸板)',
              () => this.openPool({ type: 'limitUp' }, '封板个股（涨停）'))}
          </Col>
          <Col xs={12} sm={8} md={6} lg={4}>
            {metric('最高连板', stats.maxBoard + '板', 'up', '空间高度',
              () => this.openPool({ type: 'board', board: stats.maxBoard }, `${stats.maxBoard}连板个股`))}
          </Col>
          <Col xs={12} sm={8} md={6} lg={4}>
            {metric('昨日涨停今日', (stats.premium == null ? '--' : (stats.premium > 0 ? '+' : '') + stats.premium + '%'),
              stats.premium == null ? '' : (stats.premium > 0 ? 'up' : stats.premium < 0 ? 'down' : ''), '赚钱效应',
              () => this.openPool({ type: 'premium' }, '昨日涨停今日表现'))}
          </Col>
        </Row>

        {/* 趋势图 + 连板梯队 */}
        <Row gutter={10} style={{ marginTop: 10 }}>
          <Col xs={24} lg={16}>
            <Card size="small" title="情绪趋势（近 10 个交易日）" bodyStyle={{ padding: '8px 8px 4px' }}>
              <div style={{ display: 'flex', gap: 14, fontSize: 11, color: '#999', marginBottom: 4, paddingLeft: 8 }}>
                <span><i style={{ display: 'inline-block', width: 10, height: 3, background: '#f5222d', verticalAlign: 'middle', marginRight: 4 }} />涨停</span>
                <span><i style={{ display: 'inline-block', width: 10, height: 3, background: '#52c41a', verticalAlign: 'middle', marginRight: 4 }} />跌停</span>
                <span><i style={{ display: 'inline-block', width: 8, height: 8, background: '#fa8c16', borderRadius: '50%', verticalAlign: 'middle', marginRight: 4 }} />最高板</span>
                <span style={{ marginLeft: 'auto' }}>点击任意交易日查看当日涨停个股</span>
              </div>
              <TrendGaurdSafe trend={trend} onPointClick={d => this.openPool({ type: 'limitUp', date: d.date }, `${fmtDate(d.date)} 涨停个股`)} />
            </Card>
          </Col>
          <Col xs={24} lg={8}>
            <Card size="small" title="连板梯队" bodyStyle={{ padding: '10px 14px' }}>
              {(stats.ladder || []).slice().reverse().map(row => (
                <div
                  key={row.board}
                  onClick={() => this.openPool({ type: 'board', board: row.board }, (row.board === 1 ? '首板' : row.board + '连板') + '个股')}
                  style={{ display: 'flex', alignItems: 'center', marginBottom: 8, cursor: 'pointer' }}
                  title="点击查看该档位个股"
                >
                  <span style={{ width: 48, fontSize: 12, color: row.board >= 4 ? '#f5222d' : '#666' }}>
                    {row.board === 1 ? '首板' : row.board + '连板'}
                  </span>
                  <div style={{ flex: 1, background: '#f5f5f5', borderRadius: 3, height: 16, overflow: 'hidden' }}>
                    <div style={{
                      width: (row.count / Math.max(1, ...(stats.ladder || []).map(x => x.count)) * 100) + '%',
                      height: '100%', background: row.board >= 4 ? '#f5222d' : row.board >= 2 ? '#fa8c16' : '#ffa940',
                    }}
                    />
                  </div>
                  <span style={{ width: 28, textAlign: 'right', fontSize: 12, color: '#444' }}>{row.count}</span>
                  <Icon type="right" style={{ fontSize: 10, color: '#ccc', marginLeft: 4 }} />
                </div>
              ))}
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed #eee', fontSize: 12, color: '#888' }}>
                连板家数 <b className="up">{stats.lianbanCount}</b> · 最高 <b className="up">{stats.maxBoard}板</b>
              </div>
            </Card>
          </Col>
        </Row>

        {/* 高标梯队 + 热门行业 */}
        <Row gutter={10} style={{ marginTop: 10 }}>
          <Col xs={24} lg={16}>
            <Card size="small" title="连板高标梯队" bodyStyle={{ padding: 0 }}>
              <Table
                rowKey="code" size="small" columns={leadersColumns} dataSource={leaders}
                pagination={false} scroll={{ y: 260 }}
              />
            </Card>
          </Col>
          <Col xs={24} lg={8}>
            <Card size="small" title="涨停行业分布" bodyStyle={{ padding: '12px 16px' }}>
              {(industries || []).map(item => (
                <div
                  key={item.name}
                  onClick={() => this.openPool({ type: 'industry', industry: item.name }, `${item.name}·涨停个股`)}
                  style={{ display: 'flex', alignItems: 'center', marginBottom: 9, cursor: 'pointer' }}
                  title="点击查看该行业涨停个股"
                >
                  <span style={{ width: 84, fontSize: 12, color: '#555', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.name}
                  </span>
                  <div style={{ flex: 1, background: '#f5f5f5', borderRadius: 3, height: 14, overflow: 'hidden' }}>
                    <div style={{
                      width: (item.count / maxIndustry * 100) + '%', height: '100%', background: '#f5222d', opacity: 0.75,
                    }}
                    />
                  </div>
                  <span style={{ width: 24, textAlign: 'right', fontSize: 12, color: '#f5222d' }}>{item.count}</span>
                  <Icon type="right" style={{ fontSize: 10, color: '#ccc', marginLeft: 4 }} />
                </div>
              ))}
              <div style={{ marginTop: 8, fontSize: 11, color: '#bbb' }}>按涨停家数排序 · 点击行业查看个股</div>
            </Card>
          </Col>
        </Row>

        <div style={{ marginTop: 14, fontSize: 11, color: '#bbb', textAlign: 'center' }}>
          数据来源：公开行情接口 · 情绪温度与阶段为量化参考，不构成投资建议
        </div>

        {/* 相关个股弹窗：点击指标/梯队/行业/趋势点打开，个股点击跳 K 线 */}
        <Modal
          title={poolTitle}
          visible={poolVisible}
          onCancel={this.closePool}
          footer={null}
          width={760}
          destroyOnClose
        >
          <Spin spinning={poolLoading} tip="正在加载相关个股...">
            {poolData && poolData.list && poolData.list.length ? (
              <Table
                rowKey="code"
                size="small"
                dataSource={poolData.list}
                columns={this.poolColumns()}
                pagination={{ pageSize: 12, showTotal: t => `共 ${t} 只` }}
                scroll={{ y: 420 }}
                onRow={record => ({
                  onClick: () => this.gotoKline(record),
                  style: { cursor: 'pointer' },
                })}
              />
            ) : (
              <div style={{ padding: '40px 0', textAlign: 'center', color: '#999' }}>
                {poolLoading ? '正在加载相关个股...' : '暂无相关个股'}
              </div>
            )}
          </Spin>
        </Modal>
      </div>
    );
  }

  // 弹窗内个股表格列（不同维度显示不同字段）
  poolColumns = () => {
    const { poolData } = this.state;
    const type = poolData ? poolData.type : '';
    const base = [
      { title: '名称', dataIndex: 'name', key: 'name', render: (v, r) => (
        <span style={{ fontWeight: 600 }}>{v}<span style={{ color: '#999', fontSize: 11, marginLeft: 6 }}>{r.code}</span></span>
      ) },
      { title: '最新价', dataIndex: 'price', key: 'price', width: 78, align: 'right', render: (v, r) => (
        <span className={r.changePercent > 0 ? 'up' : r.changePercent < 0 ? 'down' : ''}>
          {v == null ? '--' : Number(v).toFixed(2)}
        </span>
      ) },
      { title: '涨跌幅', dataIndex: 'changePercent', key: 'changePercent', width: 82, align: 'right', render: v => (
        <span className={v > 0 ? 'up' : v < 0 ? 'down' : ''}>
          {v == null ? '--' : (v > 0 ? '+' : '') + Number(v).toFixed(2) + '%'}
        </span>
      ) },
    ];
    if (type === 'limitDown') {
      base.push(
        { title: '连续跌停', dataIndex: 'limitDownDays', key: 'limitDownDays', width: 84, align: 'center', render: v => (v ? `${v}天` : '--') },
        { title: '所属行业', dataIndex: 'industry', key: 'industry', render: v => v || '--' }
      );
    } else if (type === 'broken') {
      base.push(
        { title: '开板次数', dataIndex: 'openTimes', key: 'openTimes', width: 84, align: 'center', render: v => v || 0 },
        { title: '首封时间', dataIndex: 'firstSeal', key: 'firstSeal', width: 84, align: 'center', render: v => v || '--' },
        { title: '所属行业', dataIndex: 'industry', key: 'industry', render: v => v || '--' }
      );
    } else {
      base.push(
        { title: '连板', dataIndex: 'board', key: 'board', width: 66, align: 'center', render: v => (
          <Tag color={v >= 4 ? '#f5222d' : v >= 2 ? '#fa8c16' : 'default'}>{v}板</Tag>
        ) },
        { title: '所属行业', dataIndex: 'industry', key: 'industry', render: v => v || '--' },
        { title: '封单(万)', dataIndex: 'fund', key: 'fund', width: 88, align: 'right', render: v => (v == null ? '--' : (v / 10000).toFixed(0)) },
        { title: '开板', dataIndex: 'openTimes', key: 'openTimes', width: 60, align: 'center', render: v => v || 0 },
        { title: '首封', dataIndex: 'firstSeal', key: 'firstSeal', width: 66, align: 'center', render: v => v || '--' }
      );
    }
    base.push({
      title: '操作', key: 'op', width: 70, align: 'center', render: (v, r) => (
        <Button size="small" type="link" style={{ padding: 0, height: 'auto' }} onClick={e => { e.stopPropagation(); this.gotoKline(r); }}>K线</Button>
      ),
    });
    return base;
  }
}

// 小包装：数据量为空时不渲染 SVG
function TrendGaurdSafe({ trend, onPointClick }) {
  return trend && trend.length
    ? <TrendChart trend={trend} onPointClick={onPointClick} />
    : <div style={{ padding: 40, textAlign: 'center', color: '#bbb' }}>暂无趋势数据</div>;
}
