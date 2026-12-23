import React, { Component } from 'react';

/**
 * 轻量 K 线蜡烛图（纯 SVG，无第三方依赖）
 * props: data = { close, open, high, low, volume, dates }, period
 * 红涨绿跌（中国习惯），含 MA5/MA10/MA20、成交量副图、MACD 副图，支持十字光标。
 *
 * 响应式：按容器实际宽度绘制（viewBox 与像素 1:1），容器变宽时图表向右延伸，
 *         蜡烛与文字不会被横向拉伸变形。
 */

const H = 540;
const PAD_L = 8;          // 左侧留白
const PAD_R = 56;         // 右侧留给价格刻度
const PRICE_T = 10, PRICE_B = 292;
const VOL_T = 304, VOL_B = 374;
const MACD_T = 390, MACD_B = 486;
const MIN_W = 480;        // 最小绘制宽度
const DEFAULT_W = 860;    // 未测量到容器宽度时的兜底

function ma(arr, N) {
  const out = new Array(arr.length).fill(null);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) { sum = 0; continue; }
    sum += v;
    if (i >= N) sum -= arr[i - N] || 0;
    if (i >= N - 1) out[i] = sum / N;
  }
  return out;
}

// 指数移动平均（EMA）：首值取首个有效值，之后按 2/(N+1) 平滑
function ema(arr, N) {
  const k = 2 / (N + 1);
  const out = [];
  let prev = null;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i] == null ? (prev == null ? 0 : prev) : arr[i];
    prev = i === 0 || prev == null ? v : v * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

// MACD(12,26,9)：DIF=EMA12-EMA26, DEA=DIF的9日EMA, 柱=2*(DIF-DEA)
function calcMACD(close) {
  const e12 = ema(close, 12), e26 = ema(close, 26);
  const dif = close.map((_, i) => e12[i] - e26[i]);
  const dea = ema(dif, 9);
  const bar = dif.map((v, i) => 2 * (v - dea[i]));
  return { dif, dea, bar };
}

const fmt = v => (v == null || !Number.isFinite(Number(v)) ? '--' : Number(v).toFixed(2));
const fmtVol = v => (v == null ? '--' : (v >= 10000 ? (v / 10000).toFixed(1) + '万' : String(Math.round(v))));

export default class KLineChart extends Component {
  state = { hover: null, width: DEFAULT_W };

  componentDidMount() {
    this.measure();
    // 容器宽度变化时重绘（左侧菜单折叠、窗口缩放等）
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.measure());
      if (this.box) this.ro.observe(this.box);
    } else {
      this.onResize = () => this.measure();
      window.addEventListener('resize', this.onResize);
    }
  }

  componentWillUnmount() {
    if (this.ro) this.ro.disconnect();
    if (this.onResize) window.removeEventListener('resize', this.onResize);
  }

  // 测量容器宽度（去掉 padding 影响，按内容盒宽度绘制）
  measure = () => {
    const el = this.box;
    if (!el) return;
    const w = Math.round(el.clientWidth || el.getBoundingClientRect().width || 0);
    if (w > 0 && w !== this.state.width) {
      this.setState({ width: Math.max(MIN_W, w) });
    }
  };

  // 当前绘图几何：宽度随容器变化，绘图区随之向右延伸
  geom() {
    const W = Math.max(MIN_W, this.state.width || DEFAULT_W);
    const PLOT_R = W - PAD_R;
    return { W, PLOT_R, PLOT_W: PLOT_R - PAD_L };
  }

  handleMove = e => {
    const data = this.props.data;
    if (!data || !Array.isArray(data.close) || !data.close.length) return;
    const rect = this.svg.getBoundingClientRect();
    if (!rect.width) return;
    const { W, PLOT_W } = this.geom();
    const px = (e.clientX - rect.left) / rect.width * W;
    const n = data.close.length;
    const step = PLOT_W / n;
    let idx = Math.floor((px - PAD_L) / step);
    if (idx < 0) idx = 0;
    if (idx >= n) idx = n - 1;
    if (idx !== this.state.hover) this.setState({ hover: idx });
  };

  handleLeave = () => this.setState({ hover: null });

  render() {
    const data = this.props.data;
    const { hover } = this.state;
    if (!data || !Array.isArray(data.close) || !data.close.length) {
      return <div style={{ padding: 40, textAlign: 'center', color: '#999' }}>暂无K线数据</div>;
    }
    const { close, open, high, low, volume, dates } = data;
    const { W, PLOT_R, PLOT_W } = this.geom();
    const n = close.length;
    const step = PLOT_W / n;
    // 蜡烛宽度随绘图区变化，但保持与间距的比例关系
    const candleW = Math.max(1, Math.min(14, step * 0.62));

    // 价格范围
    let hi = -Infinity, lo = Infinity;
    for (let i = 0; i < n; i++) {
      if (high[i] != null) hi = Math.max(hi, high[i]);
      if (low[i] != null) lo = Math.min(lo, low[i]);
    }
    if (!isFinite(hi) || !isFinite(lo)) { hi = 1; lo = 0; }
    const pad = (hi - lo) * 0.06 || hi * 0.02 || 1;
    hi += pad; lo -= pad;
    const yP = v => PRICE_B - (v - lo) / (hi - lo) * (PRICE_B - PRICE_T);
    const x = i => PAD_L + step * (i + 0.5);

    // 成交量
    let volMax = 0;
    for (let i = 0; i < n; i++) volMax = Math.max(volMax, volume[i] || 0);
    volMax = volMax || 1;
    const yV = v => VOL_B - (v / volMax) * (VOL_B - VOL_T);

    // 均线
    const ma5 = ma(close, 5), ma10 = ma(close, 10), ma20 = ma(close, 20);
    const polyline = arr => arr.map((v, i) => (v == null ? null : x(i) + ',' + yP(v))).filter(Boolean).join(' ');

    // MACD(12,26,9)
    const { dif, dea, bar } = calcMACD(close);
    let mMax = 0;
    for (let i = 0; i < n; i++) {
      mMax = Math.max(mMax, Math.abs(dif[i] || 0), Math.abs(dea[i] || 0), Math.abs(bar[i] || 0));
    }
    mMax = mMax || 1;
    const mZero = (MACD_T + MACD_B) / 2;
    const mHalf = (MACD_B - MACD_T) / 2;
    const yM = v => mZero - (v / mMax) * mHalf;
    const difLine = dif.map((v, i) => x(i) + ',' + yM(v)).join(' ');
    const deaLine = dea.map((v, i) => x(i) + ',' + yM(v)).join(' ');

    // 价格轴刻度
    const ticks = [];
    for (let k = 0; k <= 4; k++) {
      const v = lo + (hi - lo) * k / 4;
      ticks.push({ v, y: yP(v) });
    }

    // 日期标签（最多约 8 个）
    const labelEvery = Math.max(1, Math.ceil(n / 8));

    const h = hover;
    const hoverPrice = h != null ? yP(close[h]) : null;

    return (
      <div ref={el => { this.box = el; }} style={{ position: 'relative', width: '100%' }}>
        <svg
          ref={el => { this.svg = el; }}
          width={W} height={H} viewBox={`0 0 ${W} ${H}`}
          style={{ display: 'block', boxSizing: 'border-box', background: '#fff', cursor: 'crosshair', border: '1px solid #f0f0f0' }}
          onMouseMove={this.handleMove}
          onMouseLeave={this.handleLeave}
        >
          {/* 网格与价格轴 */}
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={PAD_L} y1={t.y} x2={PLOT_R} y2={t.y} stroke="#eee" strokeWidth="1" />
              <text x={PLOT_R + 6} y={t.y + 4} fontSize="11" fill="#999">{fmt(t.v)}</text>
            </g>
          ))}
          {/* 成交量区上边界 */}
          <line x1={PAD_L} y1={VOL_T - 6} x2={PLOT_R} y2={VOL_T - 6} stroke="#eee" />
          {/* MACD 区上边界 + 零轴 */}
          <line x1={PAD_L} y1={MACD_T - 6} x2={PLOT_R} y2={MACD_T - 6} stroke="#eee" />
          <line x1={PAD_L} y1={mZero} x2={PLOT_R} y2={mZero} stroke="#ddd" strokeDasharray="4 3" />
          <text x={PLOT_R + 6} y={mZero + 4} fontSize="10" fill="#999">0.00</text>

          {/* K线蜡烛 + 成交量 */}
          {Array.from({ length: n }).map((_, i) => {
            const o = open[i], c = close[i], hg = high[i], lg = low[i];
            if (o == null || c == null) return null;
            const up = c >= o;
            const color = up ? '#f5222d' : '#52c41a';
            const bodyTop = yP(Math.max(o, c));
            const bodyH = Math.max(1, Math.abs(yP(o) - yP(c)));
            return (
              <g key={i}>
                <line x1={x(i)} y1={yP(hg)} x2={x(i)} y2={yP(lg)} stroke={color} strokeWidth="1" />
                <rect x={x(i) - candleW / 2} y={bodyTop} width={candleW} height={bodyH} fill={up ? '#fff' : color} stroke={color} strokeWidth="1" />
                <rect x={x(i) - candleW / 2} y={yV(volume[i] || 0)} width={candleW} height={Math.max(0.5, VOL_B - yV(volume[i] || 0))} fill={color} opacity="0.55" />
              </g>
            );
          })}

          {/* MACD 柱（红涨绿跌） */}
          {Array.from({ length: n }).map((_, i) => {
            const v = bar[i] || 0;
            const color = v >= 0 ? '#f5222d' : '#52c41a';
            const top = Math.min(yM(v), mZero);
            const height = Math.max(0.5, Math.abs(yM(v) - mZero));
            return <rect key={'m' + i} x={x(i) - candleW / 2} y={top} width={candleW} height={height} fill={color} opacity="0.7" />;
          })}
          {/* MACD 双线 */}
          <polyline points={difLine} fill="none" stroke="#1890ff" strokeWidth="1.2" />
          <polyline points={deaLine} fill="none" stroke="#faad14" strokeWidth="1.2" />

          {/* 均线 */}
          <polyline points={polyline(ma5)} fill="none" stroke="#fa8c16" strokeWidth="1.3" />
          <polyline points={polyline(ma10)} fill="none" stroke="#1890ff" strokeWidth="1.3" />
          <polyline points={polyline(ma20)} fill="none" stroke="#9254de" strokeWidth="1.3" />

          {/* 日期 */}
          {Array.from({ length: n }).map((_, i) => (i % labelEvery === 0 || i === n - 1) ? (
            <text key={i} x={x(i)} y={H - 8} fontSize="10" fill="#999" textAnchor="middle">
              {String(dates[i] || '').slice(2, 10)}
            </text>
          ) : null)}

          {/* 十字光标 */}
          {h != null && (
            <g pointerEvents="none">
              <line x1={x(h)} y1={PRICE_T} x2={x(h)} y2={MACD_B} stroke="#666" strokeDasharray="3 3" strokeWidth="1" />
              <line x1={PAD_L} y1={hoverPrice} x2={PLOT_R} y2={hoverPrice} stroke="#666" strokeDasharray="3 3" strokeWidth="1" />
              <rect x={PLOT_R + 2} y={hoverPrice - 9} width={52} height={18} fill="#333" rx="2" />
              <text x={PLOT_R + 28} y={hoverPrice + 4} fontSize="10" fill="#fff" textAnchor="middle">{fmt(close[h])}</text>
            </g>
          )}
        </svg>

        {/* 图例 */}
        <div style={{ fontSize: 12, color: '#888', marginTop: 4 }}>
          <span style={{ color: '#fa8c16' }}>MA5</span>　
          <span style={{ color: '#1890ff' }}>MA10</span>　
          <span style={{ color: '#9254de' }}>MA20</span>
          <span style={{ marginLeft: 12, color: '#1890ff' }}>DIF</span>　
          <span style={{ color: '#faad14' }}>DEA</span>
          <span style={{ color: '#f5222d' }}>MACD(12,26,9)</span>
          <span style={{ float: 'right' }}>共 {n} 根 · 鼠标悬停查看明细</span>
        </div>

        {/* 悬停明细 */}
        {h != null && (
          <div style={{
            position: 'absolute', top: 6, left: 12, background: 'rgba(255,255,255,0.96)',
            border: '1px solid #ddd', borderRadius: 4, padding: '6px 10px', fontSize: 12,
            lineHeight: '18px', pointerEvents: 'none', boxShadow: '0 2px 6px rgba(0,0,0,.08)',
          }}>
            <div style={{ fontWeight: 600, marginBottom: 2 }}>{dates[h]}</div>
            <div>开 <b>{fmt(open[h])}</b>　高 <b style={{ color: '#f5222d' }}>{fmt(high[h])}</b>　低 <b style={{ color: '#52c41a' }}>{fmt(low[h])}</b>　收 <b>{fmt(close[h])}</b></div>
            <div>成交量 <b>{fmtVol(volume[h])}</b>　MA5 {fmt(ma5[h])}　MA10 {fmt(ma10[h])}　MA20 {fmt(ma20[h])}</div>
            <div>DIF <b style={{ color: '#1890ff' }}>{fmt(dif[h])}</b>　DEA <b style={{ color: '#faad14' }}>{fmt(dea[h])}</b>　MACD <b style={{ color: bar[h] >= 0 ? '#f5222d' : '#52c41a' }}>{fmt(bar[h])}</b></div>
          </div>
        )}
      </div>
    );
  }
}
