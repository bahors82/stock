/**
 * 异动提醒：严重异动 / 热门股偏离值 / 重点监控（原生渲染）
 * 数据源：/operate/stock/abnormal
 */
import React, { Component } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Dimensions,
} from 'react-native';
import { C } from '../theme';
import { get, pctColor, fmtPct, fmtDate, fmtNum } from '../api';
import { Card, SectionHead, Pill, StateBox } from '../ui';

const SUBS = [
  { key: 'severe', title: '严重异动' },
  { key: 'hot', title: '热门股偏离值' },
  { key: 'monitor', title: '重点监控' },
];
const SEVERE_FILTERS = [ '全部', '触发严重异动', '30日200%', '10日100%', '10日3次异动' ];
const W = Dimensions.get('window').width - 24;

function matchQuery(q, fields) {
  const key = String(q || '').trim().toLowerCase();
  if (!key) return true;
  return fields.some(f => String(f == null ? '' : f).toLowerCase().indexOf(key) >= 0);
}

function rowFields(r) {
  return [ r.name, r.code, r.rule, (r.boards || []).join(' '), r.limitTag, r.date,
    r.startDate, r.endDate, r.status ];
}

function stockName(row) {
  return (
    <View style={s.nameBox}>
      <Text style={s.stockName} numberOfLines={1}>{row.name}</Text>
      <Text style={s.stockCode}>{row.code}</Text>
      {row.limitTag ? <Text style={s.tag}>{row.limitTag}</Text> : null}
      {row.isBond ? <Text style={s.tagBond}>转债</Text> : null}
    </View>
  );
}

export default class AbnormalPage extends Component {
  constructor(props) {
    super(props);
    this.state = {
      sub: 'severe',
      filter: '全部',
      query: '',
      warning: true,
      date: '',
      data: null,
      loading: true,
      error: '',
    };
  }

  componentDidMount() {
    this.load();
  }

  load = async (date, force) => {
    this.setState({ loading: !this.state.data, error: '' });
    try {
      const q = [ date ? 'date=' + date : '', force ? 'force=1' : '' ].filter(Boolean).join('&');
      const data = await get('/operate/stock/abnormal' + (q ? '?' + q : ''));
      this.setState({
        data,
        date: String(data && data.date ? data.date : (date || '')),
        loading: false,
      });
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  filterRows(rows) {
    return (rows || []).filter(r => matchQuery(this.state.query, rowFields(r)));
  }

  renderTop() {
    const { data, date, warning } = this.state;
    const dates = (data && data.dates) || [];
    const idx = (data && data.index) || {};
    const cur = String(date || (data && data.date) || '');
    const pos = dates.indexOf(cur);
    const prev = pos >= 0 ? dates[pos + 1] : null;   // 日期倒序，下一个是前一天
    const next = pos > 0 ? dates[pos - 1] : null;
    return (
      <View style={s.top}>
        <View style={s.dateLine}>
          <TouchableOpacity
            style={[s.arrowBtn, !prev ? s.arrowOff : null]}
            disabled={!prev}
            onPress={() => prev && this.load(prev)}
          >
            <Text style={s.arrowText}>◀</Text>
          </TouchableOpacity>
          <Text style={s.dateText}>{fmtDate(cur) || '--'}</Text>
          <TouchableOpacity
            style={[s.arrowBtn, !next ? s.arrowOff : null]}
            disabled={!next}
            onPress={() => next && this.load(next)}
          >
            <Text style={s.arrowText}>▶</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.refreshBtn} onPress={() => this.load(null, true)}>
            <Text style={s.refreshText}>↻ 刷新</Text>
          </TouchableOpacity>
        </View>
        <View style={s.indexLine}>
          <Text style={s.idxName}>沪</Text>
          <Text style={s.idxPrice}>{fmtNum(idx.price)}</Text>
          <Text style={[s.idxChg, { color: pctColor(idx.changePercent) }]}>
            {fmtPct(idx.changePercent, true)}
          </Text>
          <TouchableOpacity
            style={[s.warnBtn, warning ? s.warnBtnOn : null]}
            onPress={() => this.setState({ warning: !warning })}
          >
            <Text style={[s.warnText, warning ? s.warnTextOn : null]}>
              预警 {warning ? '● 开' : '○ 关'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  renderSearch() {
    return (
      <View style={s.searchBar}>
        <TextInput
          style={s.searchInput}
          value={this.state.query}
          onChangeText={q => this.setState({ query: q })}
          placeholder="搜索股票 / 代码 / 规则 / 板块"
          placeholderTextColor={C.dim}
          underlineColorAndroid="transparent"
          autoCorrect={false}
        />
        {this.state.query ? (
          <TouchableOpacity style={s.clearBtn} onPress={() => this.setState({ query: '' })}>
            <Text style={s.clearText}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  renderImminent() {
    const rows = this.filterRows(this.state.data && this.state.data.imminent);
    return (
      <View style={s.block}>
        <SectionHead title="今日涨幅至涨停，能触发严重异动的个股" />
        <Card style={s.tableCard}>
          <View style={s.headRow}>
            <Text style={[s.headCell, { flex: 2.2 }]}>股票名称</Text>
            <Text style={[s.headCell, { flex: 1 }]}>涨幅</Text>
            <Text style={[s.headCell, { flex: 1.6 }]}>触发异动涨幅/价格</Text>
            <Text style={[s.headCell, { flex: 1.2, textAlign: 'right' }]}>偏离值空间</Text>
          </View>
          {!rows.length ? <Text style={s.emptyRow}>暂无可触发严重异动的个股</Text> : null}
          {rows.map(r => (
            <TouchableOpacity
              key={r.code}
              style={[s.row, this.state.warning && r.space <= 5 ? s.rowWarn : null]}
              onPress={() => this.props.onOpenStock && this.props.onOpenStock(r)}
            >
              <View style={s.rMain}>
                <View style={{ flex: 2.2 }}>{stockName(r)}</View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.num, { color: pctColor(r.changePercent) }]}>{fmtPct(r.changePercent, true)}</Text>
                  <Text style={s.sub}>{fmtNum(r.price)}</Text>
                </View>
                <View style={{ flex: 1.6 }}>
                  <Text style={[s.num, { color: C.gold }]}>{fmtPct(r.triggerPct, true)}</Text>
                  <Text style={s.sub}>{fmtNum(r.triggerPrice)}</Text>
                </View>
                <View style={{ flex: 1.2, alignItems: 'flex-end' }}>
                  <Text style={[s.num, { color: C.gold }]}>{fmtPct(r.space, true)}</Text>
                  <Text style={s.ruleTag}>{r.rule}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </Card>
      </View>
    );
  }

  renderSevere() {
    const all = (this.state.data && this.state.data.severe) || [];
    const f = this.state.filter;
    const base = f === '全部' ? all : f === '触发严重异动' ? all : all.filter(r => r.rule === f);
    const rows = this.filterRows(base).slice(0, 80);
    return (
      <View>
        {this.renderImminent()}
        <View style={s.block}>
          <SectionHead title="近期严重异动" extra={<Text style={s.hint}>共 {rows.length} 条</Text>} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ height: 38, flexGrow: 0 }} contentContainerStyle={s.filterRow}>
            {SEVERE_FILTERS.map(t => (
              <Pill key={t} text={t} active={this.state.filter === t} onPress={() => this.setState({ filter: t })} />
            ))}
          </ScrollView>
          <Card style={s.tableCard}>
            <View style={s.headRow}>
              <Text style={[s.headCell, { flex: 2 }]}>股票名称</Text>
              <Text style={[s.headCell, { flex: 1 }]}>异动日期</Text>
              <Text style={[s.headCell, { flex: 1.3 }]}>异动状态</Text>
              <Text style={[s.headCell, { flex: 0.9 }]}>次日涨幅</Text>
              <Text style={[s.headCell, { flex: 1.1 }]}>板块</Text>
              <Text style={[s.headCell, { flex: 0.9, textAlign: 'right' }]}>当日涨幅</Text>
            </View>
            {!rows.length ? <Text style={s.emptyRow}>暂无近期严重异动记录</Text> : null}
            {rows.map((r, i) => (
              <TouchableOpacity
                key={r.code + r.date + i}
                style={s.row}
                onPress={() => this.props.onOpenStock && this.props.onOpenStock(r)}
              >
                <View style={s.rMain}>
                  <View style={{ flex: 2 }}>{stockName(r)}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.num}>{fmtDate(r.date).slice(5)}</Text>
                  </View>
                  <View style={{ flex: 1.3 }}>
                    <Text style={[s.status, r.rule && r.rule.indexOf('3次') >= 0 ? null : s.statusStrong]}>{r.status}</Text>
                    <Text style={s.sub}>{r.rule}</Text>
                  </View>
                  <View style={{ flex: 0.9 }}>
                    <Text style={[s.num, { color: pctColor(r.nextPct) }]}>
                      {r.nextPct == null ? '--' : fmtPct(r.nextPct, true)}
                    </Text>
                  </View>
                  <View style={{ flex: 1.1 }}>
                    <Text style={s.board} numberOfLines={1}>{(r.boards || []).join(' / ') || '--'}</Text>
                  </View>
                  <View style={{ flex: 0.9, alignItems: 'flex-end' }}>
                    <Text style={[s.num, { color: pctColor(r.dayPct) }]}>{fmtPct(r.dayPct, true)}</Text>
                  </View>
                </View>
                <View style={s.rSub}>
                  <Text style={s.sub}>触发异动涨幅/价格</Text>
                  <Text style={[s.sub, { color: C.gold }]}>{fmtPct(r.triggerPct, true)} · {fmtNum(r.price)}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </Card>
        </View>
      </View>
    );
  }

  renderHot() {
    const rows = this.filterRows(this.state.data && this.state.data.hot);
    return (
      <View style={s.block}>
        <SectionHead title="热门股涨幅偏离值" extra={<Text style={s.hint}>共 {rows.length} 条</Text>} />
        <Card style={s.tableCard}>
          <View style={s.headRow}>
            <Text style={[s.headCell, { flex: 2.2 }]}>股票名称</Text>
            <Text style={[s.headCell, { flex: 1.1 }]}>涨幅</Text>
            <Text style={[s.headCell, { flex: 1.5 }]}>涨幅偏离值</Text>
            <Text style={[s.headCell, { flex: 1.3, textAlign: 'right' }]}>偏离值空间</Text>
          </View>
          {!rows.length ? <Text style={s.emptyRow}>暂无热门股偏离值数据</Text> : null}
          {rows.map(r => (
            <TouchableOpacity
              key={r.code}
              style={s.row}
              onPress={() => this.props.onOpenStock && this.props.onOpenStock(r)}
            >
              <View style={s.rMain}>
                <View style={{ flex: 2.2 }}>{stockName(r)}</View>
                <View style={{ flex: 1.1 }}>
                  <Text style={[s.num, { color: pctColor(r.changePercent) }]}>{fmtPct(r.changePercent, true)}</Text>
                  <Text style={s.limitTag}>{r.limitTag || ''}</Text>
                </View>
                <View style={{ flex: 1.5 }}>
                  <Text style={[s.num, { color: C.gold }]}>{fmtPct(r.bias, true)}</Text>
                  <Text style={s.sub}>{r.days}日</Text>
                </View>
                <View style={{ flex: 1.3, alignItems: 'flex-end' }}>
                  <Text style={[s.num, { color: r.space != null && r.space <= 5 ? C.gold : C.sub }]}>
                    {r.space == null ? '--' : fmtPct(r.space, true)}
                  </Text>
                  <Text style={s.ruleTag}>{r.rule || ''}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </Card>
      </View>
    );
  }

  renderMonitorList(title, rows) {
    return (
      <View style={s.block}>
        <SectionHead title={title} extra={<Text style={s.hint}>{rows.length} 只</Text>} />
        <Card style={s.tableCard}>
          <View style={s.headRow}>
            <Text style={[s.headCell, { flex: 2 }]}>股票名称</Text>
            <Text style={[s.headCell, { flex: 1.4 }]}>监控开始日期</Text>
            <Text style={[s.headCell, { flex: 1.4, textAlign: 'right' }]}>监控结束日期</Text>
          </View>
          {!rows.length ? <Text style={s.emptyRow}>暂无数据</Text> : null}
          {rows.map((r, i) => (
            <TouchableOpacity
              key={r.code + r.startDate + i}
              style={s.row}
              onPress={() => this.props.onOpenStock && this.props.onOpenStock(r)}
            >
              <View style={s.rMain}>
                <View style={{ flex: 2 }}>{stockName(r)}</View>
                <View style={{ flex: 1.4 }}>
                  <Text style={[s.num, r.active ? { color: C.red } : null]}>{fmtDate(r.startDate)}</Text>
                </View>
                <View style={{ flex: 1.4, alignItems: 'flex-end' }}>
                  <Text style={s.num}>{fmtDate(r.endDate)}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </Card>
      </View>
    );
  }

  renderMonitor() {
    const all = this.filterRows(this.state.data && this.state.data.monitor);
    const active = all.filter(x => x.active);
    const history = all.filter(x => !x.active);
    return (
      <View>
        {this.renderMonitorList('监管期证券', active)}
        {this.renderMonitorList('历史监管期证券', history.slice(0, 60))}
        {!all.length && !this.state.loading ? <StateBox empty="暂无重点监控证券" /> : null}
      </View>
    );
  }

  render() {
    const { sub, data, loading, error } = this.state;
    if (loading && !data) {
      return (
        <View style={s.root}>
          {this.renderTop()}
          <StateBox loading />
        </View>
      );
    }
    if (error && !data) {
      return (
        <View style={s.root}>
          {this.renderTop()}
          <StateBox error={error} onRetry={() => this.load(null, true)} />
        </View>
      );
    }
    return (
      <View style={s.root}>
        {this.renderTop()}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ height: 44, flexGrow: 0 }} contentContainerStyle={s.tabs}>
          {SUBS.map(t => (
            <Pill key={t.key} text={t.title} active={sub === t.key} onPress={() => this.setState({ sub: t.key })} />
          ))}
        </ScrollView>
        {this.renderSearch()}
        <ScrollView style={s.body} contentContainerStyle={s.content}>
          {sub === 'severe' ? this.renderSevere() :
            sub === 'hot' ? this.renderHot() : this.renderMonitor()}
        </ScrollView>
      </View>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  top: { backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line, paddingHorizontal: 12, paddingVertical: 8 },
  dateLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  arrowBtn: { paddingHorizontal: 10, paddingVertical: 4 },
  arrowOff: { opacity: 0.3 },
  arrowText: { color: C.gold, fontSize: 13 },
  dateText: { color: C.text, fontSize: 14, fontWeight: '700', minWidth: 92, textAlign: 'center' },
  refreshBtn: { position: 'absolute', right: 0, paddingHorizontal: 6, paddingVertical: 4 },
  refreshText: { color: C.gold, fontSize: 12 },
  indexLine: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  idxName: { color: C.sub, fontSize: 12, marginRight: 5 },
  idxPrice: { color: C.text, fontSize: 15, fontWeight: '700', marginRight: 8 },
  idxChg: { fontSize: 12, fontWeight: '700' },
  warnBtn: { marginLeft: 'auto', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 4, borderWidth: 1, borderColor: C.line },
  warnBtnOn: { borderColor: C.gold, backgroundColor: C.goldSoft },
  warnText: { color: C.dim, fontSize: 11 },
  warnTextOn: { color: C.gold, fontWeight: '700' },
  tabs: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, backgroundColor: C.bg, borderBottomWidth: 1, borderBottomColor: C.line },
  searchBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, marginHorizontal: 12, marginTop: 8, borderRadius: 6, borderWidth: 1, borderColor: C.line, height: 36, paddingHorizontal: 10 },
  searchInput: { flex: 1, color: C.text, fontSize: 12, height: 34 },
  clearBtn: { paddingHorizontal: 6 },
  clearText: { color: C.sub, fontSize: 12 },
  body: { flex: 1 },
  content: { padding: 12, paddingBottom: 28 },
  block: { marginBottom: 14 },
  hint: { color: C.dim, fontSize: 11, marginRight: 4 },
  filterRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  tableCard: { paddingHorizontal: 10, paddingVertical: 4, marginTop: 6 },
  headRow: { flexDirection: 'row', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: C.line },
  headCell: { color: C.sub, fontSize: 10 },
  row: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: 'rgba(36,51,79,0.55)' },
  rowWarn: { backgroundColor: 'rgba(246,185,76,0.06)' },
  rMain: { flexDirection: 'row', alignItems: 'flex-start' },
  rSub: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  nameBox: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  stockName: { color: C.text, fontSize: 12, fontWeight: '700', marginRight: 4 },
  stockCode: { color: C.dim, fontSize: 10, marginRight: 4 },
  tag: { color: C.gold, fontSize: 9, borderWidth: 1, borderColor: C.goldDeep, borderRadius: 3, paddingHorizontal: 3, marginRight: 3 },
  tagBond: { color: C.blue, fontSize: 9, borderWidth: 1, borderColor: C.blue, borderRadius: 3, paddingHorizontal: 3 },
  limitTag: { color: C.gold, fontSize: 9, marginTop: 2 },
  num: { color: C.text, fontSize: 11, fontWeight: '600' },
  sub: { color: C.dim, fontSize: 10, marginTop: 2 },
  board: { color: C.blue, fontSize: 10, marginTop: 1 },
  status: { color: C.red, fontSize: 10, fontWeight: '700' },
  statusStrong: { color: C.red },
  ruleTag: { color: C.gold, fontSize: 9, marginTop: 2 },
  emptyRow: { color: C.dim, fontSize: 11, textAlign: 'center', paddingVertical: 18 },
});
