/**
 * 看盘：大盘指数 + 涨停/跌停/炸板池 + 知名游资（原生渲染）
 */
import React, { Component } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { C } from '../theme';
import { get, pctColor, fmtPct, fmtAmount } from '../api';
import { Card, SectionHead, Pill, StateBox } from '../ui';

const POOLS = [
  { key: 'limitUp', title: '涨停池' },
  { key: 'limitDown', title: '跌停池' },
  { key: 'brokenBoard', title: '炸板池' },
  { key: 'hotmoney', title: '知名游资' },
];

export default class WatchPage extends Component {
  constructor(props) {
    super(props);
    this.state = {
      indices: [],
      poolType: 'limitUp',
      pool: null,
      hotmoney: null,
      loading: true,
      error: '',
    };
  }

  componentDidMount() {
    this.load();
  }

  load = async () => {
    this.setState({ loading: true, error: '' });
    try {
      const indices = await get('/operate/stock/indices').catch(() => []);
      this.setState({ indices: indices || [], loading: false });
      this.loadPool(this.state.poolType);
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  loadPool = async (type) => {
    this.setState({ poolType: type, error: '' });
    if (type === 'hotmoney') {
      if (this.state.hotmoney) return;
      try {
        const hm = await get('/operate/hotmoney');
        this.setState({ hotmoney: hm });
      } catch (e) {
        this.setState({ error: e.message });
      }
      return;
    }
    try {
      const pool = await get(`/operate/stock/sentiment/pool?type=${type}`);
      this.setState({ pool });
    } catch (e) {
      this.setState({ error: e.message });
    }
  };

  openStock = (r) => {
    if (r && r.code) {
      this.props.onOpenStock({ code: r.code, name: r.name, market: r.market });
    }
  };

  renderIndices() {
    const list = this.state.indices || [];
    if (!list.length) return null;
    return (
      <View>
        <SectionHead title="大盘指数" />
        <View style={s.idxGrid}>
          {list.map(it => (
            <View key={it.code} style={s.idxCard}>
              <Text style={s.idxName}>{it.name}</Text>
              <Text style={[s.idxPrice, { color: pctColor(it.changePercent) }]}>{Number(it.price || 0).toFixed(2)}</Text>
              <Text style={[s.idxPct, { color: pctColor(it.changePercent) }]}>{fmtPct(it.changePercent, true)}</Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  renderPool() {
    const { poolType, pool, hotmoney } = this.state;
    if (poolType === 'hotmoney') {
      const list = (hotmoney && hotmoney.list) || [];
      return (
        <View>
          <SectionHead title="知名游资" extra={<Text style={s.count}>{list.length} 位</Text>} />
          {list.length ? list.slice(0, 30).map((r, i) => (
            <Card key={r.id || i} style={s.seatCard}>
              <View style={s.seatTop}>
                <Text style={s.seatName}>{r.name}</Text>
                {r.tag ? <Text style={s.seatTag}>{r.tag}</Text> : null}
                {r.style ? <Text style={s.seatStyle}>{r.style}</Text> : null}
              </View>
              <Text style={s.seatDesc}>{r.desc || ''}</Text>
            </Card>
          )) : <StateBox compact empty="暂无游资数据" />}
        </View>
      );
    }
    const list = (pool && pool.list) || [];
    return (
      <View>
        <SectionHead title={(pool && pool.title) || '个股池'} extra={<Text style={s.count}>{list.length} 只</Text>} />
        {list.length ? (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {list.slice(0, 60).map((r, i) => (
              <TouchableOpacity
                key={r.code || i}
                style={[s.row, i % 2 === 1 ? s.rowAlt : null]}
                onPress={() => this.openStock(r)}
              >
                <View style={{ flex: 1.5 }}>
                  <Text style={s.name}>{r.name}</Text>
                  <Text style={s.code}>{r.code} · {r.industry || r.board + '板' || ''}</Text>
                </View>
                <Text style={[s.price, { color: pctColor(r.changePercent) }]}>{Number(r.price || 0).toFixed(2)}</Text>
                <Text style={[s.pct, { color: pctColor(r.changePercent) }]}>{fmtPct(r.changePercent, true)}</Text>
              </TouchableOpacity>
            ))}
          </Card>
        ) : <StateBox compact empty={pool ? '暂无个股' : '加载中…'} />}
      </View>
    );
  }

  render() {
    const { loading, error } = this.state;
    return (
      <ScrollView style={s.root} contentContainerStyle={s.content}>
        <View style={s.headRow}>
          <Text style={s.pageTitle}>看盘</Text>
          <Text style={s.subTitle}>指数 · 涨停池 · 游资</Text>
        </View>
        {loading ? <StateBox loading compact /> : error ? <StateBox error={error} onRetry={this.load} compact /> : null}
        {this.renderIndices()}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.tabs}>
          {POOLS.map(p => (
            <Pill key={p.key} text={p.title} active={this.state.poolType === p.key} onPress={() => this.loadPool(p.key)} />
          ))}
        </ScrollView>
        {this.renderPool()}
      </ScrollView>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 12, paddingBottom: 24 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  pageTitle: { color: C.text, fontSize: 18, fontWeight: '700' },
  subTitle: { color: C.dim, fontSize: 11 },
  idxGrid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  idxCard: {
    width: '48%', marginRight: '2%', marginBottom: 8,
    backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingVertical: 10, paddingHorizontal: 12,
  },
  idxName: { color: C.sub, fontSize: 11 },
  idxPrice: { fontSize: 20, fontWeight: '700', marginTop: 4 },
  idxPct: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  tabs: { flexDirection: 'row', marginBottom: 10 },
  count: { color: C.dim, fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 11, borderBottomWidth: 1, borderBottomColor: C.line },
  rowAlt: { backgroundColor: 'rgba(255,255,255,0.015)' },
  name: { color: C.text, fontSize: 13, fontWeight: '600' },
  code: { color: C.dim, fontSize: 10, marginTop: 2 },
  price: { fontSize: 13, fontWeight: '700', width: 62, textAlign: 'right' },
  pct: { fontSize: 12, fontWeight: '700', width: 66, textAlign: 'right' },
  seatCard: { padding: 11 },
  seatTop: { flexDirection: 'row', alignItems: 'center' },
  seatName: { color: C.gold, fontSize: 14, fontWeight: '700', flex: 1 },
  seatTag: { color: C.red, fontSize: 10, borderWidth: 1, borderColor: C.red, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, marginRight: 5 },
  seatStyle: { color: C.sub, fontSize: 10 },
  seatDesc: { color: C.sub, fontSize: 11, lineHeight: 17, marginTop: 6 },
});
