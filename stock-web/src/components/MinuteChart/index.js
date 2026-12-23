import React, { Component } from 'react';

/**
 * 当日分时图（纯 SVG，无第三方依赖）
 * props: data = { times, prices, avgPrices, volumes, preClose, date, name }
 * 横轴固定为 09:30-11:30 / 13:00-15:00（共240分钟），价格轴以昨收为中心对称。
 * 红涨绿跌（成交量与涨跌数字），分时线蓝、均价线黄，支持十字光标。
 */

const H = 440;
const PLOT_L = 48, PLOT_RIGHT_PAD = 56;
const PRICE_T = 10, PRICE_B = 300;
const VOL_T = 312, VOL_B = 396;
const PRICE_H = PRICE_B - PRICE_T;
const VOL_H = VOL_B - VOL_T;
const TOTAL_MIN = 240;

function minuteIndex(time) {
  const parts = String(time || '').split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]), m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  const mins = h * 60 + m;
  if (mins <= 11 * 60 + 30) return Math.max(0, Math.min(120, mins - (9 * 60 + 30)));
  if (mins >= 13 * 60) return 120 + Math.min(120, mins - 13 * 60);
  return null;
}

const fmt = v => (v == null || !Number.isFinite(Number(v)) ? '--' : Number(v).toFixed(2));
const fmtVol = v => (v == null ? '--' : (v >= 10000 ? (v / 10000).toFixed(1) + '万' : String(Math.round(v))));

export default class MinuteChart extends Component {
  state = { hover: null, width: 860 };

  componentDidMount() {
    this.observeWrap();
    this.updateWidth();
    if (typeof window !== 'undefined') window.addEventListener('resize', this.updateWidth);
  }

  componentDidUpdate(prevProps) {
    // 分时数据异步到达时，容器节点会替换，需要重新观察
    if (prevProps.data !== this.props.data) {
      this.observeWrap();
      this.updateWidth();
    }
  }

  componentWillUnmount() {
    this.disconnectObserver();
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.updateWidth);
  }

  disconnectObserver = () => {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  };

  observeWrap = () => {
    this.disconnectObserver();
    if (typeof ResizeObserver !== 'undefined' && this.wrap) {
      this.resizeObserver = new ResizeObserver(entries => {
        const width = Math.round(entries[0].contentRect.width);
        if (width > 0) this.setState({ width });
      });
      this.resizeObserver.observe(this.wrap);
    }
  };

  updateWidth = () => {
    const width = this.wrap && Math.round(this.wrap.clientWidth);
    if (width > 0 && width !== this.state.width) this.setState({ width });
  };

  handleMove = e => {
    const data = this.props.data;
    if (!data || !data.prices.length) return;
    const rect = this.svg.getBoundingClientRect();
    const width = this.state.width;
    const plotRight = width - PLOT_RIGHT_PAD;
    const plotW = plotRight - PLOT_L;
    const px = (e.clientX - rect.left) / rect.width * width;
    let best = null, bestD = Infinity;
    for (let i = 0; i < data.prices.length; i++) {
      const mi = minuteIndex(data.times[i]);
      if (mi == null) continue;
      const xi = PLOT_L + mi / TOTAL_MIN * plotW;
      const d = Math.abs(xi - px);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best !== this.state.hover) this.setState({ hover: best });
  };

  handleLeave = () => this.setState({ hover: null });

  render() {
    const data = this.props.data;
    const { hover, width } = this.state;
    const W = width;
    const PLOT_R = W - PLOT_RIGHT_PAD;
    const PLOT_W = PLOT_R - PLOT_L;
    if (!data || !Array.isArray(data.prices) || !data.prices.length) {
      return <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>暂无分时数据</div>;
    }
    const { times, prices, avgPrices, volumes, preClose, date } = data;
    const n = prices.length;
    const base = Number(preClose) > 0 ? Number(preClose) : prices[0];
    let maxDev = 0;
    for (let i = 0; i < n; i++) {
      maxDev = Math.max(maxDev, Math.abs(prices[i] - base));
      if (avgPrices[i] != null) maxDev = Math.max(maxDev, Math.abs(avgPrices[i] - base));
    }
    maxDev = Math.max(maxDev, base * 0.005, 0.01) * 1.08;
    const hi = base + maxDev, lo = base - maxDev;
    const yP = v => PRICE_B - (v - lo) / (hi - lo) * PRICE_H;
    const x = i => {
      const mi = minuteIndex(times[i]);
      return PLOT_L + (mi == null ? 0 : mi) / TOTAL_MIN * PLOT_W;
    };

    let volMax = 0;
    for (let i = 0; i < n; i++) volMax = Math.max(volMax, volumes[i] || 0);
    volMax = volMax || 1;
    const yV = v => VOL_B - (v / volMax) * VOL_H;

    const linePoints = arr => arr.map((v, i) => (v == null ? null : x(i) + ',' + yP(v))).filter(Boolean).join(' ');
    const ticks = [];
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * k / 4;
      const pct = (v - base) / base * 100;
      ticks.push({ v, y: yP(v), pct });
    }
    const timeLabels = [
      { mi: 0, text: '09:30' }, { mi: 60, text: '10:30' },
      { mi: 120, text: '11:30/13:00' }, { mi: 180, text: '14:00' }, { mi: 240, text: '15:00' },
    ];
    const tx = mi => PLOT_L + mi / TOTAL_MIN * PLOT_W;

    const h = hover;
    const hoverY = h != null ? yP(prices[h]) : null;
    const hoverPct = h != null ? (prices[h] - base) / base * 100 : null;

    return (
      <div ref={el => { this.wrap = el; }} style={{ position: 'relative', width: '100%' }}>
        <svg
          ref={el => { this.svg = el; }}
          width={W} height={H} viewBox={`0 0 ${W} ${H}`}
          style={{ display: 'block', background: '#fff', cursor: 'crosshair', border: '1px solid #f0f0f0' }}
          onMouseMove={this.handleMove}
          onMouseLeave={this.handleLeave}
        >
          {/* 网格 + 左侧涨跌幅 + 右侧价格 */}
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={PLOT_L} y1={t.y} x2={PLOT_R} y2={t.y} stroke={i === 2 ? '#ccc' : '#eee'} strokeDasharray={i === 2 ? '4 3' : undefined} />
              <text x={PLOT_L - 6} y={t.y + 4} fontSize="10" fill={t.pct > 0.001 ? '#f5222d' : t.pct < -0.001 ? '#52c41a' : '#999'} textAnchor="end">
                {(t.pct > 0 ? '+' : '') + t.pct.toFixed(2) + '%'}
              </text>
              <text x={PLOT_R + 6} y={t.y + 4} fontSize="11" fill="#999">{fmt(t.v)}</text>
            </g>
          ))}
          <line x1={PLOT_L} y1={VOL_T - 6} x2={PLOT_R} y2={VOL_T - 6} stroke="#eee" />
          {/* 午休分隔线 */}
          <line x1={tx(120)} y1={PRICE_T} x2={tx(120)} y2={VOL_B} stroke="#e8e8e8" strokeDasharray="2 4" />

          {/* 成交量柱（红涨绿跌，相对昨收） */}
          {Array.from({ length: n }).map((_, i) => {
            const v = volumes[i] || 0;
            if (v <= 0) return null;
            const color = prices[i] >= base ? '#f5222d' : '#52c41a';
            return (
              <rect key={'v' + i} x={x(i) - 1} y={yV(v)} width={2} height={Math.max(0.5, VOL_B - yV(v))} fill={color} opacity="0.55" />
            );
          })}

          {/* 均价线（黄） */}
          <polyline points={linePoints(avgPrices)} fill="none" stroke="#faad14" strokeWidth="1.3" />
          {/* 分时线（蓝） */}
          <polyline points={linePoints(prices)} fill="none" stroke="#1890ff" strokeWidth="1.4" />

          {/* 时间轴 */}
          {timeLabels.map((t, i) => (
            <text key={i} x={tx(t.mi)} y={H - 8} fontSize="10" fill="#999" textAnchor={i === 0 ? 'start' : i === timeLabels.length - 1 ? 'end' : 'middle'}>
              {t.text}
            </text>
          ))}

          {/* 十字光标 */}
          {h != null && (
            <g pointerEvents="none">
              <line x1={x(h)} y1={PRICE_T} x2={x(h)} y2={VOL_B} stroke="#666" strokeDasharray="3 3" />
              <line x1={PLOT_L} y1={hoverY} x2={PLOT_R} y2={hoverY} stroke="#666" strokeDasharray="3 3" />
              <rect x={PLOT_R + 2} y={hoverY - 9} width={52} height={18} fill="#333" rx="2" />
              <text x={PLOT_R + 28} y={hoverY + 4} fontSize="10" fill="#fff" textAnchor="middle">{fmt(prices[h])}</text>
            </g>
          )}
        </svg>

        {/* 图例 */}
        <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
          <span style={{ color: '#1890ff' }}>分时</span>　
          <span style={{ color: '#faad14' }}>均价</span>　
          <span>昨收 {fmt(base)}</span>
          <span style={{ float: 'right' }}>{date} · 共 {n} 分钟 · 鼠标悬停查看明细</span>
        </div>

        {/* 悬停明细 */}
        {h != null && (
          <div style={{
            position: 'absolute', top: 6, left: 60, background: 'rgba(255,255,255,0.96)',
            border: '1px solid #ddd', borderRadius: 4, padding: '6px 10px', fontSize: 12,
            lineHeight: '18px', pointerEvents: 'none', boxShadow: '0 2px 6px rgba(0,0,0,.08)',
          }}>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>{times[h]}</div>
            <div>价格 <b style={{ color: hoverPct >= 0 ? '#f5222d' : '#52c41a' }}>{fmt(prices[h])}</b>　
              涨跌 <b style={{ color: hoverPct >= 0 ? '#f5222d' : '#52c41a' }}>{(hoverPct > 0 ? '+' : '') + hoverPct.toFixed(2) + '%'}</b></div>
            <div>均价 <b style={{ color: '#faad14' }}>{fmt(avgPrices[h])}</b>　分钟量 <b>{fmtVol(volumes[h])}</b></div>
          </div>
        )}
      </div>
    );
  }
}
