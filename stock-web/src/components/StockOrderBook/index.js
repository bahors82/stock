import React, { Component } from 'react';
import { Icon } from 'antd';
import * as api from '../../services/stock';
import { isPathActive, onActiveChange } from '../../utils/tabBus';

/**
 * 五档盘口 + 逐笔成交明细（分时图右侧面板）
 * 数据来自后端 /operate/stock/quote（腾讯五档）与 /operate/stock/details（腾讯逐笔），
 * 与看盘页共用同一口径。交易时段每 3 秒静默刷新，非交易时段只加载一次。
 *
 * props:
 *   code / market  股票代码与市场
 *   stock          可选，行情兜底（现价/涨跌幅）
 *   active         可选，默认 true；切到非分时周期时传 false 停止刷新
 *   path           可选，当前页面 fullPath；标签页切到后台时暂停轮询
 */
const num = v => (v == null ? '--' : Number(v).toFixed(2));
const priceText = v => (v == null || !Number(v) ? '--' : Number(v).toFixed(2));
const volText = v => (v == null || !Number(v) ? '--' : (v >= 10000 ? (v / 10000).toFixed(2) + '万手' : Math.round(v) + '手'));
const dirClass = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const dirText = v => (v == null ? '--' : (v > 0 ? '+' : '') + Number(v).toFixed(2));

// 北京时间交易时段：周一至周五 09:30-11:30、13:00-15:00
function isTradingTime() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return (mins >= 9 * 60 + 30 && mins <= 11 * 60 + 30) || (mins >= 13 * 60 && mins <= 15 * 60);
}

export default class StockOrderBook extends Component {
  state = { quote: null, details: [] };

  // 标签页是否为当前激活页（keep-alive 下隐藏页面不应继续轮询）
  isVisible = () => {
    const { active, path } = this.props;
    if (active === false) return false;
    if (!path) return true;
    return isPathActive(path);
  };

  componentDidMount() {
    this.unsub = onActiveChange(() => {
      if (this.isVisible()) this.load(true);
    });
    if (this.props.active !== false) {
      this.load();
      this.startTimer();
    }
  }

  componentDidUpdate(prevProps) {
    const { code, market, active } = this.props;
    if (prevProps.code !== code || prevProps.market !== market) {
      this.seq = (this.seq || 0) + 1;
      this.setState({ quote: null, details: [] }, () => {
        if (active !== false) this.load();
      });
    }
    if (prevProps.active !== active) {
      if (active === false) this.stopTimer();
      else { this.load(); this.startTimer(); }
    }
  }

  componentWillUnmount() {
    if (this.unsub) this.unsub();
    this.stopTimer();
    this.seq = (this.seq || 0) + 1;
  }

  startTimer = () => {
    this.stopTimer();
    if (!isTradingTime()) return;
    this.timer = setInterval(() => {
      if (this.isVisible()) this.load(true);
    }, 3000);
  };

  stopTimer = () => {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  };

  // silent=true 时只在数据真正变化才 setState，避免定时器反复重绘造成闪烁
  load = async (silent = false) => {
    const { code, market } = this.props;
    if (!code) return;
    const seq = this.seq || 0;
    try {
      const { data } = await api.quote({ code, market });
      if (seq !== (this.seq || 0)) return;
      if (data.code === 1) {
        const q = data.data;
        this.setState(prev => (!silent || JSON.stringify(prev.quote) !== JSON.stringify(q)) ? { quote: q } : null);
      }
    } catch (e) { /* 盘口失败不影响分时图 */ }
    try {
      const { data } = await api.details({ code, market });
      if (seq !== (this.seq || 0)) return;
      if (data.code === 1) {
        const rows = data.data || [];
        this.setState(prev => (!silent || JSON.stringify(prev.details) !== JSON.stringify(rows)) ? { details: rows } : null);
      }
    } catch (e) { /* 逐笔失败不影响盘口 */ }
  };

  render() {
    const { quote, details } = this.state;
    const { stock } = this.props;
    const q = quote || {};
    const book = q.book || [];
    const bids = book.filter(x => x.side === 'bid');
    const asks = book.filter(x => x.side === 'ask');
    const maxBookVol = Math.max(1, ...book.map(x => x.volume || 0));

    const bidSum = bids.reduce((s, x) => s + (x && x.volume ? x.volume : 0), 0);
    const askSum = asks.reduce((s, x) => s + (x && x.volume ? x.volume : 0), 0);
    const weicha = bidSum - askSum;
    const weibi = (bidSum + askSum) > 0 ? (weicha / (bidSum + askSum) * 100) : 0;

    const price = q.price != null ? q.price : stock && stock.price;
    const changePercent = q.changePercent != null ? q.changePercent : stock && stock.changePercent;
    const change = q.change != null ? q.change : null;
    const priceCls = dirClass(changePercent);

    const bookRow = (level, item, side) => {
      const color = side === 'bid' ? '#f5222d' : '#52c41a';
      const w = item && item.volume > 0 ? Math.max(2, (item.volume / maxBookVol) * 100) : 0;
      return (
        <div key={`${side}-${level}`} style={{ display: 'flex', alignItems: 'center', fontSize: 12, height: 20, position: 'relative' }}>
          <div style={{
            position: 'absolute', right: 0, top: 1, bottom: 1, width: w + '%',
            background: side === 'bid' ? 'rgba(245,34,45,.12)' : 'rgba(82,196,26,.12)',
          }} />
          <span style={{ width: 30, color: '#999', zIndex: 1 }}>{side === 'bid' ? '买' : '卖'}{level}</span>
          <span style={{ flex: 1, textAlign: 'right', color, zIndex: 1, fontVariantNumeric: 'tabular-nums' }}>
            {item ? priceText(item.price) : '--'}
          </span>
          <span style={{ width: 48, textAlign: 'right', color: '#666', zIndex: 1, fontVariantNumeric: 'tabular-nums' }}>
            {item && item.volume > 0 ? Math.round(item.volume) : '--'}
          </span>
        </div>
      );
    };

    return (
      <div style={{
        width: '100%', background: '#fff', border: '1px solid #f0f0f0', borderRadius: 4,
        padding: '8px 10px', boxSizing: 'border-box',
      }}>
        {/* 标题 + 刷新状态 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f0f0f0', marginBottom: 6, paddingBottom: 5 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>盘口 · 成交明细</span>
          <span style={{ fontSize: 10, color: isTradingTime() ? '#52c41a' : '#bbb' }}>
            <Icon type={isTradingTime() ? 'sync' : 'pause'} style={{ marginRight: 3 }} />
            {isTradingTime() ? '实时' : '收盘'}
          </span>
        </div>

        {/* 委比 / 委差 */}
        <div style={{ display: 'flex', gap: 14, fontSize: 11, color: '#999', marginBottom: 5 }}>
          <span>委比 <b className={dirClass(weibi)}>{(weibi > 0 ? '+' : '') + weibi.toFixed(2)}%</b></span>
          <span>委差 <b className={dirClass(weicha)}>{(weicha > 0 ? '+' : '') + Math.round(weicha)}</b></span>
        </div>

        {/* 卖五 → 卖一 */}
        <div>{[5, 4, 3, 2, 1].map(lv => bookRow(lv, asks[lv - 1], 'ask'))}</div>

        {/* 现价 + 涨跌幅 */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          borderTop: '1px solid #eee', borderBottom: '1px solid #eee', margin: '3px 0', padding: '4px 0',
        }}>
          <span className={priceCls} style={{ fontSize: 17, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
            {num(price)}
          </span>
          <span className={priceCls} style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums' }}>
            {dirText(change)}　{dirText(changePercent)}%
          </span>
        </div>

        {/* 买一 → 买五 */}
        <div>{[1, 2, 3, 4, 5].map(lv => bookRow(lv, bids[lv - 1], 'bid'))}</div>

        {/* 外盘 / 内盘 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: 6, paddingTop: 5, borderTop: '1px solid #f0f0f0', color: '#999' }}>
          <span>外盘 <b className="up">{volText(q.outer)}</b></span>
          <span>内盘 <b className="down">{volText(q.inner)}</b></span>
        </div>

        {/* 逐笔成交明细 */}
        <div style={{ marginTop: 8, borderTop: '1px solid #f0f0f0', paddingTop: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#999', marginBottom: 3 }}>
            <span style={{ fontWeight: 600, color: '#666' }}>逐笔成交</span>
            <span>时间 / 价格 / 手数</span>
          </div>
          <div style={{ maxHeight: 182, overflowY: 'auto' }}>
            {details.length ? details.map((d, i) => {
              const cls = d.direction === 'B' ? 'up' : d.direction === 'S' ? 'down' : '';
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', fontSize: 11, padding: '1px 0', fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ width: 52, color: '#999' }}>{d.time}</span>
                  <span className={cls} style={{ flex: 1, textAlign: 'right' }}>{num(d.price)}</span>
                  <span style={{ width: 46, textAlign: 'right', color: cls || '#666' }}>{d.volume}</span>
                </div>
              );
            }) : (
              <div style={{ fontSize: 11, color: '#bbb', textAlign: 'center', padding: '12px 0' }}>暂无逐笔数据</div>
            )}
          </div>
        </div>
      </div>
    );
  }
}
