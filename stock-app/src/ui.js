/**
 * 通用原生 UI 组件与自绘图表
 */
import React, { Component } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, PanResponder } from 'react-native';
import { C } from './theme';
import { pctColor, fmtPct, fmtNum, fmtAmount } from './api';

export function SectionHead({ title, extra, accent }) {
  return (
    <View style={ui.secHead}>
      <View style={[ui.secAccent, accent ? { backgroundColor: accent } : null]} />
      <Text style={ui.secTitle}>{title}</Text>
      {extra ? <View style={{ flex: 1, alignItems: 'flex-end' }}>{extra}</View> : null}
    </View>
  );
}

export function Card({ children, style }) {
  return <View style={[ui.card, style]}>{children}</View>;
}

export function Pill({ text, active, onPress, color }) {
  const inner = (
    <Text style={[ui.pillText, active ? ui.pillTextOn : null, active && color ? { color } : null]}>
      {text}
    </Text>
  );
  if (!onPress) {
    return <View style={[ui.pill, active ? ui.pillOn : null]}>{inner}</View>;
  }
  return (
    <TouchableOpacity
      style={[ui.pill, active ? ui.pillOn : null]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      {inner}
    </TouchableOpacity>
  );
}

export function StateBox({ loading, error, empty, onRetry, compact }) {
  if (loading) {
    return (
      <View style={[ui.state, compact ? ui.stateCompact : null]}>
        <ActivityIndicator size="small" color={C.gold} />
        <Text style={ui.stateText}>加载中…</Text>
      </View>
    );
  }
  if (error) {
    return (
      <View style={[ui.state, compact ? ui.stateCompact : null]}>
        <Text style={[ui.stateText, { color: C.red }]}>{error}</Text>
        {onRetry ? (
          <TouchableOpacity style={ui.retryBtn} onPress={onRetry}>
            <Text style={ui.retryText}>重试</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }
  if (empty) {
    return (
      <View style={[ui.state, compact ? ui.stateCompact : null]}>
        <Text style={ui.stateText}>{typeof empty === 'string' ? empty : '暂无数据'}</Text>
      </View>
    );
  }
  return null;
}

export function StatTile({ label, value, color, onPress }) {
  const body = (
    <View style={ui.tile}>
      <Text style={ui.tileLabel}>{label}</Text>
      <Text style={[ui.tileValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
  if (!onPress) return body;
  return <TouchableOpacity style={ui.tileWrap} onPress={onPress} activeOpacity={0.75}>{body}</TouchableOpacity>;
}

export function PctText({ value, style, sign }) {
  return <Text style={[style, { color: pctColor(value) }]}>{fmtPct(value, sign)}</Text>;
}

/** 构建两点之间线段样式（绕中心旋转） */
function segStyle(x1, y1, x2, y2, color, thick) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;
  const t = thick || 1.5;
  return {
    position: 'absolute',
    left: (x1 + x2) / 2 - len / 2,
    top: (y1 + y2) / 2 - t / 2,
    width: len,
    height: t,
    backgroundColor: color,
    transform: [{ rotate: angle + 'deg' }],
  };
}

/** 分时 / 趋势折线图 */
export function LineChart({ values, baseline, width, height, color, secondary, fill, thick }) {
  const pts = (values || []).filter(v => v !== null && v !== undefined && isFinite(Number(v))).map(Number);
  if (pts.length < 2) return <View style={{ height: height || 120 }} />;
  const W = width || 340;
  const H = height || 120;
  const pad = 4;
  const min = Math.min.apply(null, baseline !== undefined ? pts.concat([baseline]) : pts);
  const max = Math.max.apply(null, baseline !== undefined ? pts.concat([baseline]) : pts);
  const span = Math.max(max - min, 0.01);
  const toY = v => pad + (H - pad * 2) * (1 - (v - min) / span);
  const toX = i => pad + (W - pad * 2) * (i / (pts.length - 1));
  const mainColor = color || C.gold;
  const lines = [];
  for (let i = 0; i < pts.length - 1; i++) {
    lines.push(
      <View key={'l' + i} style={segStyle(toX(i), toY(pts[i]), toX(i + 1), toY(pts[i + 1]), mainColor, thick || 1.6)} />
    );
  }
  let baseLine = null;
  if (baseline !== undefined && baseline !== null) {
    const y = toY(Number(baseline));
    baseLine = <View style={{ position: 'absolute', left: pad, top: y, width: W - pad * 2, height: 1, backgroundColor: C.line }} />;
  }
  let secLines = null;
  if (secondary && secondary.length > 1) {
    const smin = Math.min.apply(null, secondary);
    const smax = Math.max.apply(null, secondary);
    const sspan = Math.max(smax - smin, 0.01);
    const sy = v => pad + (H - pad * 2) * (1 - (v - smin) / sspan);
    secLines = [];
    for (let i = 0; i < secondary.length - 1; i++) {
      secLines.push(
        <View key={'s' + i} style={segStyle(toX(i), sy(secondary[i]), toX(i + 1), sy(secondary[i + 1]), C.blue, 1.2)} />
      );
    }
  }
  let fillView = null;
  if (fill) {
    const bottom = H - pad;
    fillView = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const x1 = toX(i), x2 = toX(i + 1), y1 = toY(pts[i]), y2 = toY(pts[i + 1]);
      const h = Math.max(bottom - Math.min(y1, y2), 1);
      fillView.push(
        <View key={'f' + i} style={{
          position: 'absolute', left: Math.min(x1, x2), top: Math.min(y1, y2),
          width: Math.max(Math.abs(x2 - x1), 1), height: h,
          backgroundColor: mainColor === C.red ? 'rgba(240,82,82,0.10)' : 'rgba(29,185,129,0.10)',
        }} />
      );
    }
  }
  return (
    <View style={{ width: W, height: H, position: 'relative' }}>
      {baseLine}
      {fillView}
      {secLines}
      {lines}
    </View>
  );
}

/** 时间 -> 分时槽位（09:30-11:30 / 13:00-15:00，共 241 分钟） */
function timeSlot(time, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time || '').trim());
  if (!m) return fallback == null ? null : Math.max(0, Math.min(240, fallback));
  const mins = Number(m[1]) * 60 + Number(m[2]);
  if (mins >= 570 && mins <= 690) return mins - 570;          // 09:30..11:30 -> 0..120
  if (mins >= 780 && mins <= 900) return 121 + (mins - 780);  // 13:00..15:00 -> 121..240
  return null; // 剔除集合竞价与 15:00 后盘后固定价
}

/** 虚线（水平或垂直） */
function dashLine(x, y, len, vertical, color, opacity) {
  const parts = [];
  const dash = 4, gap = 4;
  for (let p = 0; p < len; p += dash + gap) {
    const seg = Math.min(dash, len - p);
    parts.push(
      <View key={p} style={{
        position: 'absolute',
        left: vertical ? x : x + p,
        top: vertical ? y + p : y,
        width: vertical ? 1 : seg,
        height: vertical ? seg : 1,
        backgroundColor: color,
        opacity: opacity == null ? 0.45 : opacity,
      }} />
    );
  }
  return parts;
}

/**
 * 专业分时图：
 * - 以昨收为中心上下对称刻度（左涨跌幅%、右价格），昨收虚线居中
 * - 价格线（亮白）与均价线（金色）共用同一坐标系
 * - 横轴按真实交易时间映射到 241 分钟槽，盘中右侧留白，午休分隔
 * - 成交量柱与分时同宽对齐，红涨绿跌
 */
export function TimelineChart({ times, prices, avgPrices, volumes, preClose, width, height, volHeight }) {
  const W = width || 340;
  const H = height || 176;
  const VH = volHeight || 48;
  const SLOT = 241;
  const padL = 44;
  const padR = 44;
  const padT = 6;
  const padB = 2;
  const PW = W - padL - padR;
  const PH = H - padT - padB;
  const pArr = prices || [];
  const pre = Number(preClose) || (Number(pArr[0]) || 0);
  if (!pre || pArr.length < 2) return <View style={{ height: H + VH }} />;

  const slots = new Array(SLOT).fill(null);
  const tArr = times || [], aArr = avgPrices || [], vArr = volumes || [];
  for (let i = 0; i < pArr.length; i++) {
    const idx = timeSlot(tArr[i], i);
    const p = Number(pArr[i]);
    if (idx == null || !isFinite(p)) continue;
      const a = aArr[i] != null ? Number(aArr[i]) : null;
      // 均价异常（如单位缩小 100 倍）时不参与绘制与刻度计算
      const safeAvg = a != null && isFinite(a) && a > pre * 0.5 && a < pre * 1.5 ? a : null;
      slots[idx] = {
        p,
        a: safeAvg,
        v: Number(vArr[i]) || 0,
      };
  }

  let maxDev = pre * 0.01;
  for (let i = 0; i < SLOT; i++) {
    const s = slots[i];
    if (!s) continue;
    maxDev = Math.max(maxDev, Math.abs(s.p - pre));
    if (s.a != null) maxDev = Math.max(maxDev, Math.abs(s.a - pre));
  }
  const half = maxDev * 1.15;
  const top = pre + half;
  const bottom = pre - half;
  const toY = v => padT + PH * (1 - (v - bottom) / (top - bottom));
  const toX = idx => padL + PW * (idx / (SLOT - 1));
  const yPre = toY(pre);
  const yTop = toY(top);
  const yBot = toY(bottom);
  const pct = n => (n > 0 ? '+' : '') + n.toFixed(2) + '%';

  const grid = [
    ...dashLine(padL, yTop, PW, false, C.line, 0.6),
    ...dashLine(padL, yPre, PW, false, '#8A8E9E', 0.55),
    ...dashLine(padL, yBot, PW, false, C.line, 0.6),
    ...dashLine(toX(120), padT, PH, true, C.line, 0.55),
  ];

  const fills = [];
  const lines = [];
  const avgLines = [];
  let last = null;
  let maxVol = 0;
  for (let i = 0; i < SLOT; i++) {
    const s = slots[i];
    if (!s) continue;
    maxVol = Math.max(maxVol, s.v);
    if (last) {
      const x1 = toX(last.i), x2 = toX(i);
      const y1 = toY(last.p), y2 = toY(s.p);
      const up = (s.p + last.p) / 2 >= pre;
      // 填充：价格线与昨收线之间（不落到底部）
      const fTop = Math.min(y1, y2, yPre);
      const fBot = Math.max(y1, y2, yPre);
      fills.push(
        <View key={'f' + i} style={{
          position: 'absolute', left: x1, top: fTop,
          width: Math.max(x2 - x1, 1), height: Math.max(fBot - fTop, 1),
          backgroundColor: up ? 'rgba(240,82,82,0.14)' : 'rgba(29,185,129,0.14)',
        }} />
      );
      lines.push(<View key={'p' + i} style={segStyle(x1, y1, x2, y2, '#F3F5F9', 1.5)} />);
      if (last.a != null && s.a != null) {
        avgLines.push(<View key={'a' + i} style={segStyle(x1, toY(last.a), x2, toY(s.a), C.gold, 1.3)} />);
      }
    }
    last = { i, p: s.p, a: s.a };
  }

  const slotW = PW / SLOT;
  const bw = Math.max(1, slotW - 0.6);
  const bars = [];
  let prevP = pre;
  for (let i = 0; i < SLOT; i++) {
    const s = slots[i];
    if (!s || s.v <= 0) continue;
    const h = Math.max(1.5, (s.v / (maxVol || 1)) * (VH - 4));
    bars.push(
      <View key={'v' + i} style={{
        position: 'absolute', left: toX(i) - slotW / 2, top: VH - h,
        width: bw, height: h,
        backgroundColor: s.p >= prevP ? 'rgba(240,82,82,0.85)' : 'rgba(29,185,129,0.85)',
      }} />
    );
    prevP = s.p;
  }

  return (
    <View style={{ width: W, marginTop: 2 }}>
      <View style={{ width: W, height: H, position: 'relative' }}>
        {grid}
        {fills}
        {avgLines}
        {lines}
        <Text style={[ui.tlScale, { left: 2, top: yTop - 7 }]}>{pct(half / pre * 100)}</Text>
        <Text style={[ui.tlScale, { left: 2, top: yPre - 7 }]}>0.00%</Text>
        <Text style={[ui.tlScale, { left: 2, top: yBot - 7 }]}>{pct(-half / pre * 100)}</Text>
        <Text style={[ui.tlScale, { right: 2, top: yTop - 7 }]}>{top.toFixed(2)}</Text>
        <Text style={[ui.tlScale, { right: 2, top: yPre - 7 }]}>{pre.toFixed(2)}</Text>
        <Text style={[ui.tlScale, { right: 2, top: yBot - 7 }]}>{bottom.toFixed(2)}</Text>
      </View>
      <View style={{ width: W, height: VH, position: 'relative', marginTop: 2, borderTopWidth: 1, borderTopColor: C.line }}>
        {bars}
      </View>
      <View style={ui.tlTimes}>
        <Text style={ui.tlTime}>09:30</Text>
        <Text style={ui.tlTime}>11:30 / 13:00</Text>
        <Text style={ui.tlTime}>15:00</Text>
      </View>
    </View>
  );
}

/** 柱状图（成交量 / 情绪温度） */
export function BarChart({ values, colors, width, height, barColor }) {
  const arr = values || [];
  if (!arr.length) return <View style={{ height: height || 60 }} />;
  const W = width || 340;
  const H = height || 60;
  const max = Math.max.apply(null, arr.map(Number).filter(isFinite).concat([0.0001]));
  const gap = 2;
  const bw = Math.max(2, (W - gap * (arr.length - 1)) / arr.length);
  return (
    <View style={{ width: W, height: H, flexDirection: 'row', alignItems: 'flex-end' }}>
      {arr.map((v, i) => {
        const n = Number(v) || 0;
        const h = Math.max(2, Math.min(H, (n / max) * H));
        const col = (colors && colors[i]) || barColor || C.gold;
        return (
          <View
            key={i}
            style={{
              width: bw,
              height: h,
              backgroundColor: col,
              marginRight: i === arr.length - 1 ? 0 : gap,
              borderRadius: 1,
            }}
          />
        );
      })}
    </View>
  );
}

/** K 线蜡烛图（红涨绿跌） */
export function CandleChart({ open, close, high, low, width, height }) {
  const o = open || [], c = close || [], h = high || [], l = low || [];
  const n = Math.min(o.length, c.length, h.length, l.length);
  if (n < 2) return <View style={{ height: height || 180 }} />;
  const W = width || 340;
  const H = height || 180;
  const pad = 6;
  const min = Math.min.apply(null, l.slice(0, n));
  const max = Math.max.apply(null, h.slice(0, n));
  const span = Math.max(max - min, 0.01);
  const toY = v => pad + (H - pad * 2) * (1 - (v - min) / span);
  const slot = (W - pad * 2) / n;
  const bw = Math.max(2, Math.min(9, slot * 0.62));
  const bars = [];
  for (let i = 0; i < n; i++) {
    const up = Number(c[i]) >= Number(o[i]);
    const col = up ? C.red : C.green;
    const x = pad + i * slot + slot / 2;
    const yHigh = toY(h[i]);
    const yLow = toY(l[i]);
    const yO = toY(o[i]);
    const yC = toY(c[i]);
    const bodyTop = Math.min(yO, yC);
    const bodyH = Math.max(1.5, Math.abs(yO - yC));
    bars.push(
      <View key={'k' + i}>
        <View style={{ position: 'absolute', left: x - 0.5, top: yHigh, width: 1, height: Math.max(1, yLow - yHigh), backgroundColor: col }} />
        <View style={{ position: 'absolute', left: x - bw / 2, top: bodyTop, width: bw, height: bodyH, backgroundColor: col }} />
      </View>
    );
  }
  return <View style={{ width: W, height: H, position: 'relative' }}>{bars}</View>;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const touchDist = (a, b) => {
  const dx = a.x - b.x, dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
};

/**
 * 专业 K 线图（参考开盘啦 / 同花顺交互）
 * - 以双指中心或视图中心为锚点缩放，放大时当前K线不跳位
 * - 双指捏合缩放（slot 像素级连续缩放）、单指像素级平滑拖动
 * - 点击显示十字光标，悬浮工具条提供左移/放大/缩小/复位/右移
 * - MA5/10/20、成交量对齐、右侧价格刻度与最新价标签
 */
export class KlineChart extends Component {
  constructor(props) {
    super(props);
    this.state = { slot: 0, right: 0, cross: null };
    this.gesture = null;
    this.pan = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => false,
      onPanResponderTerminationRequest: () => true,
      onPanResponderGrant: (evt, gs) => {
        const ne = evt.nativeEvent || {};
        const touches = ne.touches || [];
        const st = this.viewState();
        const viewLeft = (ne.pageX != null ? ne.pageX : 0) - (gs.x0 || 0);
        this.gesture = {
          viewLeft,
          startRight: st.right,
          startSlot: st.slot,
          pinch: touches.length >= 2 ? this.pinchBase(touches, viewLeft, st) : null,
          moved: false,
        };
      },
      onPanResponderMove: (evt, gs) => {
        const g = this.gesture;
        if (!g) return;
        const touches = (evt.nativeEvent && evt.nativeEvent.touches) || [];
        const st = this.viewState();
        const geom = this.geometry();
        if (touches.length >= 2) {
          if (!g.pinch) {
            g.pinch = this.pinchBase(touches, g.viewLeft, st);
            return;
          }
          const b = g.pinch;
          const dist = touchDist(touches[0], touches[1]);
          const cx = (touches[0].pageX + touches[1].pageX) / 2 - g.viewLeft - geom.padL;
          const slot = clamp(b.slot * b.dist / Math.max(dist, 12), this.slotMin(), this.slotMax(geom));
          const right = this.anchoredRight(b.right, b.slot, slot, b.x, geom);
          g.moved = true;
          if (Math.abs(slot - st.slot) > 0.01 || Math.abs(right - st.right) > 0.01) {
            this.setState({ slot, right, cross: null });
          }
        } else {
          if (g.pinch) {
            g.pinch = null;
            g.startRight = st.right;
            g.startSlot = st.slot;
          }
          if (Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2) {
            g.moved = true;
            const right = clamp(g.startRight - gs.dx / st.slot, Math.min(st.visible, this.count()), this.count());
            if (Math.abs(right - st.right) > 0.01 || st.cross) {
              this.setState({ right, cross: null });
            }
          }
        }
      },
      onPanResponderRelease: (evt, gs) => {
        const g = this.gesture;
        this.gesture = null;
        if (!g || g.moved || g.pinch) return;
        const idx = this.indexAtX(gs.x0);
        if (idx == null) { this.setState({ cross: null }); return; }
        const prev = this.state.cross;
        this.setState({ cross: prev && prev.index === idx ? null : { index: idx } });
      },
      onPanResponderTerminate: () => { this.gesture = null; },
    });
  }

  componentWillReceiveProps(nextProps) {
    if (nextProps.close !== this.props.close || nextProps.dates !== this.props.dates) {
      this.setState({ slot: 0, right: 0, cross: null });
    }
  }

  count() {
    const p = this.props;
    return Math.min(
      (p.open || []).length, (p.close || []).length,
      (p.high || []).length, (p.low || []).length,
    );
  }

  geometry() {
    const W = this.props.width || 340;
    const H = this.props.height || 210;
    const VH = this.props.volHeight || 52;
    const padL = 2;
    const padR = 46;
    const padT = 6;
    const padB = 2;
    return { W, H, VH, padL, padR, padT, padB, PW: W - padL - padR, PH: H - padT - padB };
  }

  slotMin() { return 2.2; }
  slotMax(g) { return Math.min(this.props.maxSlot || 30, g.PW / 6); }

  defaultSlot(g) {
    const n = Math.max(1, this.count());
    return clamp(g.PW / Math.min(this.props.initialVisible || 42, n), this.slotMin(), this.slotMax(g));
  }

  /** 当前视口状态：slot=单根K线宽度(px)，right=视口右端索引(浮点)，start=左端索引 */
  viewState() {
    const g = this.geometry();
    const n = this.count();
    const slot = this.state.slot > 0
      ? clamp(this.state.slot, this.slotMin(), this.slotMax(g))
      : this.defaultSlot(g);
    const visible = g.PW / slot;
    const minRight = Math.min(visible, n);
    const rawRight = this.state.right > 0 ? this.state.right : n;
    const right = clamp(rawRight, minRight, n);
    return { slot, visible, right, start: right - visible };
  }

  pinchBase(touches, viewLeft, st) {
    const g = this.geometry();
    return {
      dist: touchDist(touches[0], touches[1]),
      x: (touches[0].pageX + touches[1].pageX) / 2 - viewLeft - g.padL,
      slot: st.slot,
      right: st.right,
    };
  }

  /** 缩放锚点：贴着最新K线时钉住右端；翻到历史区间时以锚点K线为中心 */
  anchoredRight(oldRight, oldSlot, newSlot, anchorX, g) {
    const n = this.count();
    const newVisible = g.PW / newSlot;
    if (oldRight >= n - 0.01) return n;
    const oldStart = oldRight - g.PW / oldSlot;
    const anchorIndex = oldStart + anchorX / oldSlot;
    const rawRight = anchorIndex - anchorX / newSlot + newVisible;
    return clamp(rawRight, Math.min(newVisible, n), n);
  }

  indexAtX(x) {
    const st = this.viewState();
    const g = this.geometry();
    const rel = x - g.padL;
    if (rel < 0 || rel > g.PW) return null;
    const idx = Math.floor(st.start + rel / st.slot);
    return idx >= 0 && idx < this.count() && idx >= st.start && idx < st.right ? idx : null;
  }

  zoom = (factor, anchorX) => {
    const g = this.geometry();
    const st = this.viewState();
    const slot = clamp(st.slot * factor, this.slotMin(), this.slotMax(g));
    const right = this.anchoredRight(st.right, st.slot, slot, anchorX, g);
    this.setState({ slot, right, cross: null });
  };

  zoomIn = () => this.zoom(1.35, this.geometry().PW / 2);
  zoomOut = () => this.zoom(1 / 1.35, this.geometry().PW / 2);
  shift = ratio => {
    const st = this.viewState();
    const n = this.count();
    const right = clamp(st.right + st.visible * ratio, Math.min(st.visible, n), n);
    this.setState({ right, cross: null });
  };
  reset = () => this.setState({
    slot: this.defaultSlot(this.geometry()),
    right: this.count(),
    cross: null,
  });

  ma(period, close, n) {
    const out = new Array(n).fill(null);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += Number(close[i]) || 0;
      if (i >= period) sum -= Number(close[i - period]) || 0;
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  render() {
    const p = this.props;
    const ws = p.wide ? uiWide : ui;
    const n = this.count();
    const g = this.geometry();
    if (n < 2) return <View style={{ height: g.H + g.VH }} />;

    const o = p.open, c = p.close, h = p.high, l = p.low, v = p.volume || [];
    const dates = p.dates || [];
    const st = this.viewState();
    const { slot, right, start, visible } = st;
    const bw = clamp(slot * 0.72, 1.5, 20);
    const xAt = i => g.padL + (i - start + 0.5) * slot;
    const i0 = Math.max(0, Math.floor(start));
    const i1 = Math.min(n - 1, Math.ceil(right));

    const ma5 = this.ma(5, c, n);
    const ma10 = this.ma(10, c, n);
    const ma20 = this.ma(20, c, n);

    let lo = Infinity, hi = -Infinity, maxVol = 0;
    for (let i = i0; i <= i1; i++) {
      lo = Math.min(lo, Number(l[i]) || 0);
      hi = Math.max(hi, Number(h[i]) || 0);
      [ma5[i], ma10[i], ma20[i]].forEach(m => {
        if (m != null) { lo = Math.min(lo, m); hi = Math.max(hi, m); }
      });
      maxVol = Math.max(maxVol, Number(v[i]) || 0);
    }
    if (!isFinite(lo) || !isFinite(hi)) return <View style={{ height: g.H + g.VH }} />;
    const padPx = Math.max((hi - lo) * 0.08, hi * 0.004, 0.02);
    const top = hi + padPx, bottom = lo - padPx;
    const spanP = top - bottom;
    const toY = val => g.padT + g.PH * (1 - (val - bottom) / spanP);

    // 水平网格与右侧价格刻度
    const grid = [];
    const scaleLabels = [];
    for (let k = 0; k <= 3; k++) {
      const y = g.padT + g.PH * (k / 3);
      const val = top - spanP * (k / 3);
      grid.push(...dashLine(g.padL, y, g.PW, false, C.line, 0.55));
      scaleLabels.push(
        <Text key={'p' + k} style={[ws.klScale, { top: y - 6 }]}>{val.toFixed(2)}</Text>
      );
    }

    // 均线折线
    const maLines = (arr, color) => {
      const segs = [];
      for (let i = Math.max(i0 + 1, 1); i <= i1; i++) {
        if (arr[i - 1] == null || arr[i] == null) continue;
        segs.push(
          <View key={color + i} style={segStyle(xAt(i - 1), toY(arr[i - 1]), xAt(i), toY(arr[i]), color, 1.1)} />
        );
      }
      return segs;
    };

    // K 线与成交量
    const candles = [];
    const vols = [];
    for (let i = i0; i <= i1; i++) {
      const up = Number(c[i]) >= Number(o[i]);
      const col = up ? C.red : C.green;
      const x = xAt(i);
      const yH = toY(Number(h[i]));
      const yL = toY(Number(l[i]));
      const yO = toY(Number(o[i]));
      const yC = toY(Number(c[i]));
      const bodyTop = Math.min(yO, yC);
      const bodyH = Math.max(1.5, Math.abs(yO - yC));
      candles.push(
        <View key={'k' + i}>
          <View style={{ position: 'absolute', left: x - 0.5, top: yH, width: 1, height: Math.max(1, yL - yH), backgroundColor: col }} />
          <View style={{ position: 'absolute', left: x - bw / 2, top: bodyTop, width: bw, height: bodyH, backgroundColor: col }} />
        </View>
      );
      const vn = Number(v[i]) || 0;
      const vh = maxVol > 0 ? Math.max(1.5, vn / maxVol * (g.VH - 5)) : 0;
      if (vh > 0) {
        vols.push(
          <View key={'v' + i} style={{
            position: 'absolute', left: x - bw / 2, top: g.VH - vh,
            width: bw, height: vh, backgroundColor: up ? 'rgba(240,82,82,0.8)' : 'rgba(29,185,129,0.8)',
          }} />
        );
      }
    }

    // 十字光标（价格区与成交量区分别绘制）
    const { cross } = this.state;
    const ci = cross && cross.index >= i0 && cross.index <= i1 ? cross.index : null;
    let crossPrice = null;
    let crossVol = null;
    if (ci != null) {
      const cx = xAt(ci);
      const cy = toY(Number(c[ci]));
      crossPrice = [
        ...dashLine(cx, 0, g.H, true, C.gold, 0.65),
        ...dashLine(g.padL, cy, g.PW, false, C.gold, 0.65),
        <View key="cp" style={[ws.klCrossTag, { top: cy - 8 }]}>
          <Text style={ws.klCrossText}>{Number(c[ci]).toFixed(2)}</Text>
        </View>,
      ];
      crossVol = [
        ...dashLine(cx, 0, g.VH, true, C.gold, 0.65),
        <View key="cd" style={[ws.klCrossDate, { left: clamp(cx - (p.wide ? 45 : 35), 2, g.PW - (p.wide ? 90 : 70)) }]}>
          <Text style={ws.klCrossDateText}>{String(dates[ci] || '').slice(0, 10)}</Text>
        </View>,
      ];
    }

    const infoIdx = ci != null ? ci : Math.min(n - 1, Math.max(0, Math.floor(right) - 1));
    const pct = Number(o[infoIdx]) ? (Number(c[infoIdx]) - Number(o[infoIdx])) / Number(o[infoIdx]) * 100 : 0;
    const infoColor = pctColor(pct);
    const maVal = arr => arr[infoIdx] != null ? arr[infoIdx].toFixed(2) : '--';
    const volText = v[infoIdx] ? fmtAmount(Number(v[infoIdx]) / 100) + '手' : '--';
    const edgeIdx = infoIdx;
    const edgeY = toY(Number(c[edgeIdx]));
    const atLatest = right >= n - 0.01;

    return (
      <View style={{ width: g.W }}>
        <View style={ws.klHead}>
          <Text style={ws.klTitle}>{p.title || 'K线'} · 共 {n} 根 · 可见 {Math.max(1, Math.round(visible))} 根</Text>
          <Text style={ws.klZoomLevel}>{Math.round(slot * 10) / 10}px/根</Text>
        </View>
        <View style={ws.klInfo}>
          <View style={ws.klInfoRow}>
            <Text style={[ws.klInfoTag, { color: ci != null ? C.gold : C.dim }]}>{ci != null ? '选中' : (atLatest ? '最新' : '末根')}</Text>
            <Text style={ws.klInfoDate}>{String(dates[infoIdx] || '').slice(0, 10)}</Text>
            <Text style={ws.klInfoVal}>开 {fmtNum(o[infoIdx])}</Text>
            <Text style={ws.klInfoVal}>高 {fmtNum(h[infoIdx])}</Text>
            <Text style={ws.klInfoVal}>低 {fmtNum(l[infoIdx])}</Text>
            <Text style={ws.klInfoVal}>收 {fmtNum(c[infoIdx])}</Text>
            <Text style={[ws.klInfoPct, { color: infoColor }]}>{fmtPct(pct, true)}</Text>
          </View>
        </View>
        <View {...this.pan.panHandlers} style={{ width: g.W, backgroundColor: C.bgDeep, borderRadius: 6 }}>
          <View style={{ width: g.W, height: g.H, position: 'relative', overflow: 'hidden' }}>
            {grid}
            {maLines(ma5, C.gold)}
            {maLines(ma10, '#6AA6FF')}
            {maLines(ma20, '#C78BE6')}
            {candles}
            <View style={ws.klMaBar} pointerEvents="none">
              <Text style={[ws.klMaText, { color: C.gold }]}>MA5 {maVal(ma5)}</Text>
              <Text style={[ws.klMaText, { color: '#6AA6FF' }]}>MA10 {maVal(ma10)}</Text>
              <Text style={[ws.klMaText, { color: '#C78BE6' }]}>MA20 {maVal(ma20)}</Text>
              <Text style={[ws.klMaText, { color: C.sub }]}>量 {volText}</Text>
            </View>
            {scaleLabels}
            {crossPrice || (
              <View key="lp" style={[ws.klLastTag, { top: clamp(edgeY - 8, 0, g.H - 16), backgroundColor: infoColor }]}>
                <Text style={ws.klCrossText}>{fmtNum(c[edgeIdx])}</Text>
              </View>
            )}
          </View>
          <View style={ui.klTools}>
            <TouchableOpacity style={ui.klToolBtn} onPress={() => this.shift(-0.4)}>
              <Text style={ui.klToolText}>‹</Text>
            </TouchableOpacity>
            <TouchableOpacity style={ui.klToolBtn} onPress={this.zoomOut}>
              <Text style={ui.klToolText}>−</Text>
            </TouchableOpacity>
            <TouchableOpacity style={ui.klToolBtn} onPress={this.zoomIn}>
              <Text style={ui.klToolText}>+</Text>
            </TouchableOpacity>
            <TouchableOpacity style={ui.klToolBtn} onPress={this.reset}>
              <Text style={ui.klToolText}>↻</Text>
            </TouchableOpacity>
            <TouchableOpacity style={ui.klToolBtn} onPress={() => this.shift(0.4)}>
              <Text style={ui.klToolText}>›</Text>
            </TouchableOpacity>
          </View>
          <View style={{ width: g.W, height: g.VH, position: 'relative', overflow: 'hidden', borderTopWidth: 1, borderTopColor: C.line }}>
            {vols}
            {crossVol}
          </View>
          <View style={ui.klDates}>
            <Text style={ws.klDateText}>{String(dates[clamp(Math.round(start), 0, n - 1)] || '').slice(0, 10)}</Text>
            <Text style={ws.klDateText}>{String(dates[clamp(Math.round((start + right) / 2), 0, n - 1)] || '').slice(0, 10)}</Text>
            <Text style={ws.klDateText}>{String(dates[clamp(Math.round(right) - 1, 0, n - 1)] || '').slice(0, 10)}</Text>
          </View>
        </View>
        {p.wide ? null : <Text style={ui.klHint}>双指捏合缩放 · 左右滑动 · 点击看详情</Text>}
      </View>
    );
  }
}

export const ui = StyleSheet.create({
  card: {
    backgroundColor: C.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    padding: 12,
    marginBottom: 10,
  },
  secHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    marginTop: 2,
  },
  secAccent: {
    width: 3,
    height: 15,
    borderRadius: 2,
    backgroundColor: C.gold,
    marginRight: 8,
  },
  secTitle: {
    color: C.text,
    fontSize: 15,
    fontWeight: '700',
  },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: C.cardHi,
    borderWidth: 1,
    borderColor: C.line,
    marginRight: 7,
  },
  pillOn: {
    backgroundColor: C.goldSoft,
    borderColor: C.gold,
  },
  pillText: {
    color: C.sub,
    fontSize: 12,
    fontWeight: '500',
  },
  pillTextOn: {
    color: C.gold,
    fontWeight: '700',
  },
  state: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
  },
  stateCompact: {
    paddingVertical: 16,
  },
  stateText: {
    color: C.dim,
    fontSize: 12,
    marginTop: 8,
  },
  retryBtn: {
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: C.gold,
  },
  retryText: {
    color: C.gold,
    fontSize: 12,
  },
  tileWrap: {
    flex: 1,
  },
  tile: {
    flex: 1,
    backgroundColor: C.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.line,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  tileLabel: {
    color: C.dim,
    fontSize: 11,
  },
  tileValue: {
    color: C.text,
    fontSize: 18,
    fontWeight: '700',
    marginTop: 5,
  },
  tlScale: {
    position: 'absolute',
    color: '#7E8392',
    fontSize: 9,
  },
  tlTimes: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 44,
    marginTop: 3,
  },
  tlTime: {
    color: '#7E8392',
    fontSize: 9,
  },
  klHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 5,
  },
  klTitle: {
    color: C.sub,
    fontSize: 11,
    flex: 1,
  },
  klZoomLevel: { color: C.dim, fontSize: 9 },
  klMaBar: {
    position: 'absolute', left: 4, top: 3, right: 48,
    flexDirection: 'row', flexWrap: 'nowrap',
  },
  klMaText: { fontSize: 9, marginRight: 7 },
  klLastTag: {
    position: 'absolute', right: 1, borderRadius: 3,
    paddingHorizontal: 3, paddingVertical: 1,
  },
  klTools: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingVertical: 5,
  },
  klToolBtn: {
    width: 30, height: 30, borderRadius: 15,
    marginHorizontal: 6, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(46,58,88,0.9)',
    borderWidth: 1, borderColor: C.line,
  },
  klToolText: { color: C.gold, fontSize: 16, fontWeight: '700', lineHeight: 18 },
  klInfo: {
    backgroundColor: C.bgDeep,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 5,
    marginBottom: 5,
  },
  klInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
  },
  klInfoTag: { fontSize: 9, fontWeight: '700', marginRight: 4 },
  klInfoDate: { color: C.sub, fontSize: 9, width: 62 },
  klInfoVal: { color: C.sub, fontSize: 9, flex: 1 },
  klInfoPct: { fontSize: 9, fontWeight: '700', width: 48, textAlign: 'right' },
  klMa: { fontSize: 9, flex: 1, marginTop: 3 },
  klMaVol: { color: C.sub, fontSize: 9, width: 74, textAlign: 'right', marginTop: 3 },
  klScale: {
    position: 'absolute',
    right: 3,
    color: '#7E8392',
    fontSize: 9,
    backgroundColor: 'rgba(18,24,38,0.72)',
    paddingHorizontal: 2,
  },
  klCrossTag: {
    position: 'absolute',
    right: 1,
    backgroundColor: C.gold,
    borderRadius: 3,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  klCrossText: { color: '#121826', fontSize: 9, fontWeight: '700' },
  klCrossDate: {
    position: 'absolute',
    bottom: 1,
    backgroundColor: C.gold,
    borderRadius: 3,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  klCrossDateText: { color: '#121826', fontSize: 9, fontWeight: '700' },
  klDates: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginTop: 3,
  },
  klDateText: { color: '#7E8392', fontSize: 9 },
  klHint: { color: '#6B7284', fontSize: 9, marginTop: 4, textAlign: 'center' },
});

/** 横屏大屏 K 线字号 */
const uiWide = StyleSheet.create({
  klHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  klTitle: { color: C.sub, fontSize: 13, flex: 1 },
  klZoomLevel: { color: C.dim, fontSize: 11 },
  klInfo: { backgroundColor: C.bgDeep, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 6 },
  klInfoRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'nowrap' },
  klInfoTag: { fontSize: 12, fontWeight: '700', marginRight: 6 },
  klInfoDate: { color: C.sub, fontSize: 12, width: 86 },
  klInfoVal: { color: C.sub, fontSize: 12, flex: 1 },
  klInfoPct: { fontSize: 12, fontWeight: '700', width: 68, textAlign: 'right' },
  klMaBar: { position: 'absolute', left: 6, top: 5, right: 60, flexDirection: 'row', flexWrap: 'nowrap' },
  klMaText: { fontSize: 11, marginRight: 12 },
  klScale: { position: 'absolute', right: 4, color: '#7E8392', fontSize: 11, backgroundColor: 'rgba(18,24,38,0.72)', paddingHorizontal: 3 },
  klLastTag: { position: 'absolute', right: 2, borderRadius: 3, paddingHorizontal: 5, paddingVertical: 2 },
  klCrossTag: { position: 'absolute', right: 2, backgroundColor: C.gold, borderRadius: 3, paddingHorizontal: 5, paddingVertical: 2 },
  klCrossText: { color: '#121826', fontSize: 11, fontWeight: '700' },
  klCrossDate: { position: 'absolute', bottom: 2, backgroundColor: C.gold, borderRadius: 3, paddingHorizontal: 6, paddingVertical: 2 },
  klCrossDateText: { color: '#121826', fontSize: 11, fontWeight: '700' },
  klDates: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, marginTop: 4 },
  klDateText: { color: '#7E8392', fontSize: 11 },
});
