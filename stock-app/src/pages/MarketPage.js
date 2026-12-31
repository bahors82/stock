/**
 * 行情页：大盘指数 + 自选分组 + 自选股列表（原生渲染，接口直连）
 */
import React, { Component } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, TextInput,
} from 'react-native';
import { C } from '../theme';
import { get, post, pctColor, fmtNum, fmtPct } from '../api';
import { Card, SectionHead, Pill, StateBox, PctText } from '../ui';

export default class MarketPage extends Component {
  constructor(props) {
    super(props);
    this.state = {
      indices: [],
      groups: [],
      group: 'ALL',
      list: [],
      keyword: '',
      loading: true,
      error: '',
    };
    this.refreshing = false;
  }

  componentDidMount() {
    this.load();
  }

  load = async () => {
    this.setState({ loading: true, error: '' });
    try {
      const [indices, groups, stockData] = await Promise.all([
        get('/operate/stock/indices').catch(() => []),
        get('/operate/stock/groups').catch(() => []),
        get('/operate/stock'),
      ]);
      this.setState({
        indices: indices || [],
        groups: groups || [],
        list: (stockData && stockData.list) || [],
        loading: false,
      });
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  onRefresh = async () => {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const [indices, stockData] = await Promise.all([
        get('/operate/stock/indices').catch(() => []),
        get('/operate/stock'),
      ]);
      this.setState({ indices: indices || [], list: (stockData && stockData.list) || [], error: '' });
    } catch (e) {
      this.setState({ error: e.message });
    }
    this.refreshing = false;
  };

  renderIndices() {
    const { indices } = this.state;
    if (!indices.length) return null;
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[s.idxScroll, { flexGrow: 0 }]} contentContainerStyle={s.idxRow}>
        {indices.map(it => (
          <View key={it.code} style={s.idxItem}>
            <Text style={s.idxName}>{it.name}</Text>
            <Text style={[s.idxPrice, { color: pctColor(it.changePercent) }]}>{fmtNum(it.price)}</Text>
            <Text style={[s.idxPct, { color: pctColor(it.changePercent) }]}>{fmtPct(it.changePercent, true)}</Text>
          </View>
        ))}
      </ScrollView>
    );
  }

  renderList() {
    const { list, group, keyword } = this.state;
    const kw = keyword.trim().toLowerCase();
    const filtered = list.filter(r => {
      if (group !== 'ALL' && r.group !== group) return false;
      if (kw && !(String(r.code).indexOf(kw) >= 0 || String(r.name || '').toLowerCase().indexOf(kw) >= 0)) return false;
      return true;
    });
    if (!filtered.length) {
      return <StateBox compact empty={kw ? '没有匹配的股票' : '该分组暂无自选股，可在个股详情加入'} />;
    }
    return (
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <View style={s.th}>
          <Text style={[s.thCell, { flex: 1.7 }]}>名称 / 代码</Text>
          <Text style={[s.thCell, { flex: 1, textAlign: 'right' }]}>最新价</Text>
          <Text style={[s.thCell, { flex: 1.1, textAlign: 'right' }]}>涨跌幅</Text>
        </View>
        {filtered.map((r, i) => (
          <TouchableOpacity
            key={r.code + '_' + i}
            style={[s.row, i % 2 === 1 ? s.rowAlt : null]}
            onPress={() => this.props.onOpenStock(r)}
            activeOpacity={0.7}
          >
            <View style={{ flex: 1.7 }}>
              <Text style={s.name}>{r.name}</Text>
              <Text style={s.code}>{r.code} · {r.market}</Text>
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Text style={[s.price, { color: pctColor(r.changePercent) }]}>{fmtNum(r.price)}</Text>
              <Text style={[s.change, { color: pctColor(r.changePercent) }]}>{fmtPct(r.change, true)}</Text>
            </View>
            <View style={{ flex: 1.1, alignItems: 'flex-end' }}>
              <View style={[s.pctBadge, r.changePercent > 0 ? s.badgeUp : r.changePercent < 0 ? s.badgeDown : null]}>
                <Text style={[s.pctBadgeText, { color: pctColor(r.changePercent) }]}>{fmtPct(r.changePercent, true)}</Text>
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </Card>
    );
  }

  render() {
    const { groups, group, keyword, loading, error } = this.state;
    return (
      <ScrollView style={s.root} contentContainerStyle={s.content}>
        {this.renderIndices()}

        <View style={s.searchRow}>
          <View style={s.searchBox}>
            <Text style={s.searchIcon}>⌕</Text>
            <TextInput
              style={s.searchInput}
              placeholder="搜索代码 / 名称"
              placeholderTextColor={C.dim}
              value={keyword}
              onChangeText={keyword => this.setState({ keyword })}
              underlineColorAndroid="transparent"
            />
          </View>
          <TouchableOpacity style={s.refreshBtn} onPress={this.onRefresh}>
            <Text style={s.refreshText}>{this.refreshing ? '…' : '刷新'}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.chips}>
          <Pill text="全部" active={group === 'ALL'} onPress={() => this.setState({ group: 'ALL' })} />
          {groups.map(g => (
            <Pill
              key={g.id || g.name}
              text={`${g.name} ${g.count || 0}`}
              active={group === g.name}
              onPress={() => this.setState({ group: g.name })}
            />
          ))}
        </ScrollView>

        <SectionHead title="自选行情" extra={<Text style={s.countText}>共 {this.state.list.length} 只</Text>} />
        {loading ? <StateBox loading compact /> : error ? <StateBox error={error} onRetry={this.load} compact /> : this.renderList()}
      </ScrollView>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 12, paddingBottom: 24 },
  idxScroll: { marginBottom: 10 },
  idxRow: { paddingRight: 12 },
  idxItem: {
    width: 112,
    backgroundColor: C.card,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.line,
    paddingVertical: 9,
    paddingHorizontal: 10,
    marginRight: 8,
  },
  idxName: { color: C.sub, fontSize: 11 },
  idxPrice: { color: C.text, fontSize: 16, fontWeight: '700', marginTop: 3 },
  idxPct: { fontSize: 11, marginTop: 2, fontWeight: '600' },
  searchRow: { flexDirection: 'row', marginBottom: 10 },
  searchBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.card, borderRadius: 9, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 10, height: 38,
  },
  searchIcon: { color: C.gold, fontSize: 18, marginRight: 6 },
  searchInput: { flex: 1, color: C.text, fontSize: 13, paddingVertical: 0 },
  refreshBtn: {
    width: 62, marginLeft: 8, borderRadius: 9,
    backgroundColor: C.goldSoft, borderWidth: 1, borderColor: C.gold,
    alignItems: 'center', justifyContent: 'center',
  },
  refreshText: { color: C.gold, fontSize: 12, fontWeight: '600' },
  chips: { flexDirection: 'row', marginBottom: 10 },
  countText: { color: C.dim, fontSize: 11 },
  th: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 9, paddingHorizontal: 12,
    backgroundColor: C.cardHi,
    borderBottomWidth: 1, borderBottomColor: C.line,
  },
  thCell: { color: C.dim, fontSize: 11 },
  row: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 12,
    borderBottomWidth: 1, borderBottomColor: C.line,
  },
  rowAlt: { backgroundColor: 'rgba(255,255,255,0.015)' },
  name: { color: C.text, fontSize: 14, fontWeight: '600' },
  code: { color: C.dim, fontSize: 10, marginTop: 2 },
  price: { fontSize: 14, fontWeight: '700' },
  change: { fontSize: 10, marginTop: 2 },
  pctBadge: {
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5,
    backgroundColor: 'rgba(139,157,184,0.12)', minWidth: 68, alignItems: 'center',
  },
  badgeUp: { backgroundColor: 'rgba(240,82,82,0.14)' },
  badgeDown: { backgroundColor: 'rgba(29,185,129,0.14)' },
  pctBadgeText: { fontSize: 12, fontWeight: '700' },
});
