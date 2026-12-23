import React, { Component } from 'react';
import { Button, Card, Icon, InputNumber, Spin, Tag, Popconfirm, message } from 'antd';
import * as api from '../../services/stock';
import KLineChart from '../../components/KLineChart';
import MinuteChart from '../../components/MinuteChart';
import StockProfile from '../../components/StockProfile';
import StockOrderBook from '../../components/StockOrderBook';
import { readQuery, fullPath } from '../../utils/nav';
import { setDynamicTitle, resolveTabKey, splitPath } from '../../utils/pageTitle';
import { getNavStack, requestTabClose } from '../../utils/tabBus';

const PERIODS = [
  { k: 'minute', t: '分时' },
  { k: 'day', t: '日线' },
  { k: 'week', t: '周线' },
  { k: 'month', t: '月线' },
];

const changeClass = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const changeText = v => (v == null ? '' : (v > 0 ? '+' : '') + Number(v).toFixed(2) + '%');

// 按代码前缀规范化市场：920/4/8 为北交所，纠正历史 URL/跳转传入的错误 market
const normalizeMarket = (code, market) => {
  const c = String(code || '');
  if (/^(920|4|8)/.test(c)) return 'BJ';
  if (/^(6|9)/.test(c)) return 'SH';
  return 'SZ';
};

export default class StockKlinePage extends Component {
  state = {
    stock: null,
    period: 'day',
    days: 120,
    data: null,
    loading: false,
    // 自选状态：watchRecord 为 null 表示未加入；有 _id 时可直接取消
    watchRecord: null,
    watchLoading: false,
  };

  componentDidMount() {
    const { match, location } = this.props;
    const { code } = match.params;
    // 纠正历史 URL/跳转传入的错误市场（如 920953 曾被标成 SZ）
    const market = normalizeMarket(code, match.params.market);
    // hash history 不支持 location.state，参数统一从 query 读取（兼容旧 state）
    const q = readQuery(location);
    const passed = {
      from: q.from, group: q.group, name: q.name,
      price: q.price != null ? Number(q.price) : undefined,
      changePercent: q.changePercent != null ? Number(q.changePercent) : undefined,
    };
    this.setState({ stock: { ...passed, code, market } }, () => {
      this.loadInfo();
      this.loadData('day');
    });
    // 标签页标题先用一个占位，等名称拿到后再更新
    setDynamicTitle(`/stock/kline/${market}/${code}`, passed.name || code);
  }

  componentWillUnmount() {
    // 让未完成的请求失效，避免卸载后 setState
    this.seq = (this.seq || 0) + 1;
  }

  // 统一取规范化市场，供接口请求与展示使用
  getMarket = () => {
    const { code, market } = this.props.match.params;
    return normalizeMarket(code, market);
  };

  // 补齐名称/行情：优先用实时行情接口（情绪周期等页面跳转来的个股未必在自选中），
  // 自选列表作为补充；直接刷新页面也能显示标题
  loadInfo = async () => {
    const { code } = this.props.match.params;
    const market = this.getMarket();
    // 1. 实时行情（名称/现价/涨跌幅）
    let live = null;
    try {
      const { data } = await api.quote({ code, market });
      if (data.code === 1 && data.data) {
        live = data.data;
        const resolvedName = data.data.name || (this.state.stock && this.state.stock.name);
        setDynamicTitle(`/stock/kline/${market}/${code}`, resolvedName || code);
        this.setState(prev => ({
          stock: {
            ...(prev.stock || {}),
            name: data.data.name || (prev.stock && prev.stock.name),
            price: data.data.price != null ? data.data.price : prev.stock && prev.stock.price,
            changePercent: data.data.changePercent != null ? data.data.changePercent : prev.stock && prev.stock.changePercent,
            code,
            market,
          },
        }));
      }
    } catch (e) {
      // 行情接口失败不影响图表
    }
    // 2. 自选列表补充（如有）
    try {
      const { data } = await api.getAll({ page: 0, size: 50, keyword: code });
      if (data.code === 1) {
        const hit = (data.data.list || []).find(x => x.code === code);
        if (hit) {
          this.setState(prev => ({
            stock: {
              ...(prev.stock || {}),
              // 自选记录只补充静态字段（名称/市场/分组/ID）
              name: hit.name || (prev.stock && prev.stock.name),
              market: hit.market || market,
              group: hit.group,
              _id: hit._id,
              // 行情字段以实时行情为准：自选里存的是「加入自选那一刻」的旧价快照，
              // 直接展开会覆盖掉实时价格（表现为盘口 13.77、头部却显示昨收 14.81 +10.03%）
              price: live && live.price != null
                ? live.price
                : (hit.price != null ? hit.price : prev.stock && prev.stock.price),
              changePercent: live && live.changePercent != null
                ? live.changePercent
                : (hit.changePercent != null ? hit.changePercent : prev.stock && prev.stock.changePercent),
              code,
            },
            watchRecord: hit,
          }));
        } else {
          this.setState({ watchRecord: null });
        }
      }
    } catch (e) {
      // 标题信息缺失不影响图表
    }
  };

  loadData = async (periodArg) => {
    const period = periodArg || this.state.period;
    const { code } = this.props.match.params;
    const market = this.getMarket();
    const seq = (this.seq || 0) + 1;
    this.seq = seq;
    this.setState({ loading: true, data: null });
    try {
      const resp = period === 'minute'
        ? await api.timeline({ code, market })
        : await api.kline({ code, market, period, days: this.state.days });
      const payload = resp.data;
      if (seq !== this.seq) return;
      if (payload.code === 1) {
        this.setState({ data: payload.data, period });
      } else {
        message.error(payload.msg || '行情加载失败');
      }
    } catch (e) {
      if (seq === this.seq) message.error('行情数据加载失败');
    }
    if (seq === this.seq) this.setState({ loading: false });
  };

  changePeriod = period => this.setState({ period }, () => this.loadData(period));

  changeDays = days => {
    if (days == null) return;
    this.setState({ days }, () => this.loadData(this.state.period));
  };

  reloadWatchRecord = async () => {
    const { code } = this.props.match.params;
    try {
      const { data } = await api.getAll({ page: 0, size: 50, keyword: code });
      const hit = data.code === 1 && (data.data.list || []).find(x => x.code === code);
      this.setState({ watchRecord: hit || null });
    } catch (e) {
      // 自选状态刷新失败不影响 K 线页面
    }
  };

  notifyWatchlistChanged = () => {
    try { window.dispatchEvent(new Event('stock-watchlist-changed')); } catch (e) { /* ignore */ }
  };

  /** 加入 / 取消自选 */
  toggleWatch = async () => {
    const { watchRecord, stock } = this.state;
    if (!stock || !stock.code) return;
    this.setState({ watchLoading: true });
    if (watchRecord) {
      try {
        const { data } = await api.remove(watchRecord._id);
        if (data.code === 1) {
          message.success('已取消自选');
          this.setState({ watchRecord: null });
          this.notifyWatchlistChanged();
        } else message.error(data.msg || '取消自选失败');
      } catch (e) {
        message.error('取消自选失败，请稍后重试');
      }
    } else {
      const group = api.getActiveGroup();
      try {
        const { data } = await api.add({
          code: stock.code,
          name: stock.name || stock.code,
          market: stock.market,
          group,
        });
        if (data.code === 1) {
          message.success(`已加入「${group}」`);
          await this.reloadWatchRecord();
          this.notifyWatchlistChanged();
        } else if (data.code === -2) {
          message.info('该股票已在自选中');
          await this.reloadWatchRecord();
        } else message.error(data.msg || '加入自选失败');
      } catch (e) {
        message.error('加入自选失败，请稍后重试');
      }
    }
    this.setState({ watchLoading: false });
  };

  // 从访问路径栈里找出「来源页」的完整路径（含 query），用于精确回到来源页的缓存实例
  findSourcePath = (stack, from) => {
    const fromPath = splitPath(from).pathname;
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (splitPath(stack[i]).pathname === fromPath) return stack[i];
    }
    return null;
  };

  goBack = () => {
    const { history, location } = this.props;
    const q = readQuery(location);
    const state = (location && location.state) || {};
    const from = q.from || state.from || '/stock/list';
    // 当前 K 线页对应的标签 key（K 线页按 pathname 去重，不含 query）
    const key = resolveTabKey(fullPath(location));

    const stack = getNavStack();
    const sourcePath = this.findSourcePath(stack, from);
    const prevPath = stack.length >= 2 ? stack[stack.length - 2] : '';

    if (sourcePath && prevPath === sourcePath && history.length > 1) {
      // 上一站就是来源页 → goBack 精确还原来源页 URL，直接复用 keep-alive 缓存实例：
      // 不刷新、不丢筛选条件和滚动位置。
      history.goBack();
    } else {
      // 来源页不在上一站（中间又开了别的页面）或历史栈太短 → 直接跳回来源页，
      // 用来源页的完整路径以复用同一个缓存实例。
      history.push(sourcePath || from);
    }

    // 返回的同时把当前 K 线标签一并关闭。
    // 延迟到路由切换完成后再关：否则会先释放掉正在显示的页面实例，导致闪空白。
    setTimeout(() => requestTabClose(key), 0);
  };

  backLabel = () => {
    const { location } = this.props;
    const q = readQuery(location);
    const state = (location && location.state) || {};
    const from = q.from || state.from || '/stock/list';
    // 按 pathname 比较，兼容带 query 的来源路径
    const p = splitPath(from).pathname;
    if (p === '/stock/sentiment') return '返回情绪周期';
    if (p === '/stock/hotmoney/detail') return '返回游资明细';
    if (p === '/stock/hotmoney') return '返回游资追踪';
    if (p === '/stock/monitor') return '返回看盘';
    if (p === '/stock/screener') return '返回选股结果';
    if (p === '/stock/theme') return '返回炒什么';
    if (/^\/stock\/kline\//.test(p)) {
      const seg = p.split('/').filter(Boolean);
      const nm = q.name || (seg.length >= 4 ? seg[3] : '');
      return nm ? `返回 ${nm}` : '返回K线';
    }
    return '返回行情列表';
  };

  render() {
    const { stock, period, days, data, loading, watchRecord, watchLoading } = this.state;
    const { code } = this.props.match.params;
    const market = this.getMarket();
    const name = (stock && stock.name) || code;
    const price = stock && stock.price;
    const changePercent = stock && stock.changePercent;

    return (
      <div>
        <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <Button icon="arrow-left" onClick={this.goBack}>{this.backLabel()}</Button>
          <span style={{ fontSize: 18, fontWeight: 600 }}>{name}</span>
          <Tag color={market === 'SH' ? 'blue' : 'green'}>{market}</Tag>
          <span style={{ color: '#888' }}>{code}</span>
          {watchRecord ? (
            <Popconfirm
              title={`确认从「${watchRecord.group || api.DEFAULT_GROUP}」移除自选？`}
              onConfirm={this.toggleWatch}
            >
              <Button icon="star" loading={watchLoading}>取消自选</Button>
            </Popconfirm>
          ) : (
            <Button icon="star-o" loading={watchLoading} onClick={this.toggleWatch}>加入自选</Button>
          )}
          {price != null && (
            <span style={{ color: '#666' }}>
              现价{' '}
              {/* 现价颜色跟随涨跌，避免「跌了却显示红色」 */}
              <b className={changeClass(changePercent)} style={{ fontSize: 16 }}>{Number(price).toFixed(2)}</b>
              <span className={changeClass(changePercent)} style={{ marginLeft: 8 }}>
                {changeText(changePercent)}
              </span>
            </span>
          )}
        </div>

        <Card
          title="K线行情"
          extra={
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Button.Group>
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
              {period !== 'minute' && (
                <span>
                  <span style={{ color: '#999', marginRight: 6 }}>天数</span>
                  <InputNumber min={30} max={250} value={days} onChange={this.changeDays} />
                </span>
              )}
              <Button icon="reload" loading={loading} onClick={() => this.loadData(period)}>刷新</Button>
            </div>
          }
        >
          {period === 'minute' ? (
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 600px', minWidth: 0 }}>
                <Spin spinning={loading} tip="正在加载行情数据...">
                  {data ? <MinuteChart data={data} /> : (
                    <div style={{ height: 420, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999' }}>
                      {loading ? '正在加载行情数据...' : <span><Icon type="line-chart" style={{ fontSize: 28, marginRight: 8 }} />暂无行情数据</span>}
                    </div>
                  )}
                </Spin>
              </div>
              {/* 分时右侧：五档盘口 + 逐笔成交明细 */}
              <div style={{ flex: '0 0 258px', minWidth: 240 }}>
                <StockOrderBook
                  code={code}
                  market={market}
                  stock={stock}
                  path={fullPath(this.props.location)}
                />
              </div>
            </div>
          ) : (
            <Spin spinning={loading} tip="正在加载行情数据...">
              {data ? <KLineChart data={data} period={period} /> : (
                <div style={{ height: 420, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999' }}>
                  {loading ? '正在加载行情数据...' : <span><Icon type="line-chart" style={{ fontSize: 28, marginRight: 8 }} />暂无行情数据</span>}
                </div>
              )}
            </Spin>
          )}
        </Card>

        {/* 个股资料：行业 / 板块 / 概念 / 财务 / 估值 */}
        <div style={{ marginTop: 16 }}>
          <StockProfile code={code} market={market} />
        </div>
      </div>
    );
  }
}
