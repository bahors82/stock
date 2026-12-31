/**
 * 龙虎榜：股票榜 / 机构榜 / 营业部榜 + 个股席位详情（原生渲染）
 */
import React, { Component } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput } from 'react-native';
import { C } from '../theme';
import { get, pctColor, fmtDate, fmtAmount, fmtPct } from '../api';
import { Card, SectionHead, StatTile, StateBox, Pill, BarChart } from '../ui';

const SUBS = [
  { key: 'stocks', title: '股票榜' },
  { key: 'org', title: '机构榜' },
  { key: 'depts', title: '营业部榜' },
];

const DEPT_TYPES = [ '全部', '营业部', '机构', '沪深股通', '知名游资' ];

function shortName(name, max) {
  const s = String(name || '');
  const n = max || 18;
  return s.length > n ? s.slice(0, n) + '…' : s;
}

function signedAmount(v) {
  const n = Number(v) || 0;
  return (n > 0 ? '+' : '') + fmtAmount(n);
}

function matchQuery(q, fields) {
  const key = String(q || '').trim().toLowerCase();
  if (!key) return true;
  return fields.some(f => String(f == null ? '' : f).toLowerCase().indexOf(key) >= 0);
}

export default class LhbPage extends Component {
  constructor(props) {
    super(props);
    this.state = {
      sub: 'stocks',
      sort: 'netBuy',
      deptType: '全部',
      deptSort: 'net',
      query: '',
      date: '',
      data: null,
      loading: true,
      error: '',
      detail: null,
      deptDetail: null,
    };
  }

  componentDidMount() {
    this.load();
  }

  load = async (date) => {
    this.setState({ loading: true, error: '' });
    try {
      const path = '/operate/stock/lhb' + (date ? '?date=' + date : '');
      const data = await get(path);
      this.setState({ data, date: data && data.date ? String(data.date) : (date || ''), loading: false });
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  openDetail = (code) => {
    const d = this.state.data || {};
    const stock = (d.stocks || []).find(x => x.code === code);
    if (!stock) return;
    const det = (d.details || {})[code] || {};
    this.setState({ detail: { stock, buyTop: det.buyTop || [], sellTop: det.sellTop || [], orgNet: det.orgNet || 0, tags: det.tags || [] } });
  };

  openDept = (dept) => {
    this.setState({ deptDetail: dept });
  };

  renderDates() {
    const { data } = this.state;
    const dates = (data && data.dates) || [];
    if (!dates.length) return null;
    return (
      <View style={s.dateBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dateRow}>
          {dates.map(d => (
            <Pill
              key={d}
              text={fmtDate(d).slice(5)}
              active={String(data.date) === String(d)}
              onPress={() => this.load(d)}
            />
          ))}
        </ScrollView>
      </View>
    );
  }

  renderStocks() {
    const { data, sort, query } = this.state;
    const list = ((data && data.stocks) || []).filter(x =>
      matchQuery(query, [x.name, x.code, x.explain, x.market, x.tags && x.tags.join(' ')]));
    if (sort === 'changeRate') list.sort((a, b) => b.changeRate - a.changeRate);
    else if (sort === 'amount') list.sort((a, b) => b.amount - a.amount);
    else list.sort((a, b) => b.netBuy - a.netBuy);

    const stats = (this.state.data && this.state.data.stats) || {};
    return (
      <View>
        <View style={s.tiles}>
          <StatTile label="上榜个股" value={String(stats.stockCount || list.length)} />
          <StatTile label="机构净买" value={signedAmount(stats.orgNet)} color={pctColor(stats.orgNet)} />
          <StatTile label="活跃席位" value={String(stats.deptCount || 0)} />
          <StatTile label="机构上榜" value={String(stats.orgCount || 0)} />
        </View>
        <View style={s.filterBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dateRow}>
            <Pill text="净买入" active={sort === 'netBuy'} onPress={() => this.setState({ sort: 'netBuy' })} />
            <Pill text="涨幅" active={sort === 'changeRate'} onPress={() => this.setState({ sort: 'changeRate' })} />
            <Pill text="成交额" active={sort === 'amount'} onPress={() => this.setState({ sort: 'amount' })} />
          </ScrollView>
        </View>
        {list.length ? (
          <Card style={s.listCard}>
            <View style={s.th}>
              <Text style={[s.thText, { flex: 2 }]}>个股 / 上榜原因</Text>
              <Text style={[s.thText, { flex: 1, textAlign: 'right' }]}>涨幅</Text>
              <Text style={[s.thText, { flex: 1.1, textAlign: 'right' }]}>净买入</Text>
            </View>
            {list.map((item, i) => (
              <TouchableOpacity key={item.code + '_' + i} style={s.stockRow} onPress={() => this.openDetail(item.code)} activeOpacity={0.7}>
                <View style={{ flex: 2, paddingRight: 6 }}>
                  <View style={s.rowTop}>
                    <Text style={s.stockName}>{item.name}</Text>
                    <Text style={s.stockCode}>{item.code}</Text>
                  </View>
                  <Text style={s.reason} numberOfLines={1}>{item.explain}</Text>
                  {item.tags && item.tags.length ? (
                    <Text style={s.tagLine} numberOfLines={1}>✦ {item.tags.slice(0, 3).join(' · ')}</Text>
                  ) : null}
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end', justifyContent: 'center' }}>
                  <Text style={[s.val, { color: pctColor(item.changeRate) }]}>{fmtPct(item.changeRate, true)}</Text>
                  <Text style={s.subVal}>{fmtAmount(item.amount)}</Text>
                </View>
                <View style={{ flex: 1.1, alignItems: 'flex-end', justifyContent: 'center' }}>
                  <Text style={[s.val, { color: pctColor(item.netBuy) }]}>{signedAmount(item.netBuy)}</Text>
                  <Text style={s.subVal}>买{item.buySeats} 卖{item.sellSeats}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </Card>
        ) : <StateBox empty={query ? `未找到与“${query.trim()}”相关的上榜个股` : '当日暂无上榜个股'} />}
      </View>
    );
  }

  renderOrg() {
    const org = (this.state.data && this.state.data.org) || {};
    const query = this.state.query;
    const list = (org.list || []).filter(x => matchQuery(query, [x.name, x.code, x.explain]));
    const sorted = list.slice().sort((a, b) => b.orgNet - a.orgNet);
    const top = sorted.slice(0, 6).concat(sorted.length > 6 ? sorted.slice(-6).reverse() : []);
    const bars = top.map(x => Math.abs(x.orgNet));
    const colors = top.map(x => x.orgNet >= 0 ? C.red : C.green);
    return (
      <View>
        <View style={s.tiles}>
          <StatTile label="机构净买" value={signedAmount(org.totalNet)} color={pctColor(org.totalNet)} />
          <StatTile label="上榜个股" value={String(org.count || 0)} />
          <StatTile label="净买个股" value={String(org.buyCount || 0)} color={C.red} />
          <StatTile label="净卖个股" value={String(org.sellCount || 0)} color={C.green} />
        </View>
        {top.length ? (
          <Card>
            <SectionHead title="机构净买 / 净卖" extra={<Text style={s.extra}>红净买 / 绿净卖</Text>} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingRight: 12 }}>
              <BarChart values={bars} colors={colors} width={Math.max(320, top.length * 26)} height={86} />
            </ScrollView>
          </Card>
        ) : null}
        <Card style={s.listCard}>
          <View style={s.th}>
            <Text style={[s.thText, { flex: 2 }]}>个股 / 机构席位</Text>
            <Text style={[s.thText, { flex: 0.9, textAlign: 'right' }]}>涨幅</Text>
            <Text style={[s.thText, { flex: 1.2, textAlign: 'right' }]}>机构净买</Text>
          </View>
          {list.map((item, i) => (
            <TouchableOpacity key={item.code + '_' + i} style={s.stockRow} onPress={() => this.openDetail(item.code)} activeOpacity={0.7}>
              <View style={{ flex: 2, paddingRight: 6 }}>
                <View style={s.rowTop}>
                  <Text style={s.stockName}>{item.name}</Text>
                  <Text style={s.stockCode}>{item.code}</Text>
                </View>
                <Text style={s.reason} numberOfLines={1}>{item.explain}</Text>
              </View>
              <View style={{ flex: 0.9, alignItems: 'flex-end', justifyContent: 'center' }}>
                <Text style={[s.val, { color: pctColor(item.changeRate) }]}>{fmtPct(item.changeRate, true)}</Text>
              </View>
              <View style={{ flex: 1.2, alignItems: 'flex-end', justifyContent: 'center' }}>
                <Text style={[s.val, { color: pctColor(item.orgNet) }]}>{signedAmount(item.orgNet)}</Text>
                <Text style={s.subVal}>{item.seats} 席 · {fmtAmount(item.amount)}</Text>
              </View>
            </TouchableOpacity>
          ))}
          {!list.length ? <StateBox compact empty={query ? `未找到与“${query.trim()}”相关的机构上榜` : '当日无机构专用席位上榜'} /> : null}
        </Card>
      </View>
    );
  }

  renderDepts() {
    const { data, deptType, deptSort, query } = this.state;
    let list = (data && data.depts && data.depts.list) || [];
    list = list.filter(x => matchQuery(query, [x.name, x.type, x.hot && x.hot.name, x.codes && x.codes.join(' ')]));
    const typeOf = x => (x.name === '机构' || x.type === '机构') ? '机构' : x.type;
    if (deptType === '知名游资') list = list.filter(x => x.hot && x.hot.name !== '机构专用');
    else if (deptType !== '全部') list = list.filter(x => typeOf(x) === deptType);
    list = list.slice();
    if (deptSort === 'buy') list.sort((a, b) => b.buy - a.buy);
    else if (deptSort === 'sell') list.sort((a, b) => b.sell - a.sell);
    else list.sort((a, b) => b.net - a.net);

    const all = (data && data.depts && data.depts.list) || [];
    const netSum = all.reduce((sum, x) => sum + (Number(x.net) || 0), 0);
    return (
      <View>
        <View style={s.tiles}>
          <StatTile label="活跃席位" value={String(all.length)} />
          <StatTile label="席位净买" value={signedAmount(netSum)} color={pctColor(netSum)} />
          <StatTile label="净买席位" value={String(all.filter(x => x.net > 0).length)} color={C.red} />
          <StatTile label="净卖席位" value={String(all.filter(x => x.net < 0).length)} color={C.green} />
        </View>
        <View style={s.filterBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dateRow}>
            {DEPT_TYPES.map(t => (
              <Pill key={t} text={t} active={deptType === t} onPress={() => this.setState({ deptType: t })} />
            ))}
          </ScrollView>
        </View>
        <View style={s.filterBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dateRow}>
            <Pill text="按净买" active={deptSort === 'net'} onPress={() => this.setState({ deptSort: 'net' })} />
            <Pill text="按买入" active={deptSort === 'buy'} onPress={() => this.setState({ deptSort: 'buy' })} />
            <Pill text="按卖出" active={deptSort === 'sell'} onPress={() => this.setState({ deptSort: 'sell' })} />
          </ScrollView>
        </View>
        <Card style={s.listCard}>
          {list.length ? list.map((item, i) => (
            <TouchableOpacity key={item.name + '_' + i} style={s.deptRow} onPress={() => this.openDept(item)} activeOpacity={0.7}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={s.deptName} numberOfLines={2}>{item.name}</Text>
                <View style={s.deptMeta}>
                  <Text style={s.deptType}>{item.hot ? '✦ ' + item.hot.name : typeOf(item)}</Text>
                  <Text style={s.deptDot}>·</Text>
                  <Text style={s.deptType}>{item.stockCount} 只</Text>
                  {item.winRate != null ? (
                    <Text style={s.deptType}> · 3日胜率 {item.winRate}%</Text>
                  ) : null}
                </View>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[s.val, { color: pctColor(item.net) }]}>{signedAmount(item.net)}</Text>
                <Text style={s.subVal}>买 {fmtAmount(item.buy)}</Text>
                <Text style={s.subVal}>卖 {fmtAmount(item.sell)}</Text>
              </View>
            </TouchableOpacity>
          )) : <StateBox compact empty={query ? `未找到与“${query.trim()}”相关的席位` : '该分类下暂无营业部'} />}
        </Card>
      </View>
    );
  }

  renderDetail() {
    const det = this.state.detail;
    const st = det.stock;
    return (
      <View style={s.root}>
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.navRow}>
            <TouchableOpacity style={s.backBtn} onPress={() => this.setState({ detail: null })}>
              <Text style={s.backText}>‹ 返回龙虎榜</Text>
            </TouchableOpacity>
            <Text style={s.navDate}>{fmtDate(this.state.data && this.state.data.date)}</Text>
          </View>
          <Card>
            <View style={s.detailHead}>
              <View>
                <Text style={s.detailName}>{st.name}</Text>
                <Text style={s.stockCode}>{st.code} · {st.market}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.detailPrice}>{st.close.toFixed(2)}</Text>
                <Text style={[s.val, { color: pctColor(st.changeRate) }]}>{fmtPct(st.changeRate, true)}</Text>
              </View>
            </View>
            <View style={s.tiles}>
              <StatTile label="龙虎净买" value={signedAmount(st.netBuy)} color={pctColor(st.netBuy)} />
              <StatTile label="买入总额" value={fmtAmount(st.buyAmt)} color={C.red} />
              <StatTile label="卖出总额" value={fmtAmount(st.sellAmt)} color={C.green} />
              <StatTile label="成交额" value={fmtAmount(st.amount)} />
            </View>
            <View style={s.reasonBox}>
              <Text style={s.reasonLabel}>上榜原因</Text>
              <Text style={s.reasonFull}>{st.explain}</Text>
              {st.extra ? <Text style={s.reasonExtra}>{st.extra}</Text> : null}
              {det.tags && det.tags.length ? (
                <Text style={s.tagLine}>✦ 涉及游资：{det.tags.join(' · ')}</Text>
              ) : null}
            </View>
          </Card>

          <Card>
            <SectionHead title="买入前五席位" accent={C.red} />
            {det.buyTop.map((x, i) => (
              <View key={'b' + i} style={s.seatRow}>
                <View style={{ flex: 1, paddingRight: 6 }}>
                  <View style={s.rowTop}>
                    <Text style={s.seatOrder}>买{i + 1}</Text>
                    <Text style={s.seatName} numberOfLines={1}>{x.name}</Text>
                  </View>
                  {x.hot ? <Text style={s.tagLine}>✦ {x.hot.name}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[s.val, { color: C.red }]}>{fmtAmount(x.buy)}</Text>
                  <Text style={s.subVal}>占比 {(x.ratio * 100).toFixed(1)}%</Text>
                </View>
              </View>
            ))}
            {!det.buyTop.length ? <StateBox compact empty="暂无买入明细" /> : null}
          </Card>

          <Card>
            <SectionHead title="卖出前五席位" accent={C.green} />
            {det.sellTop.map((x, i) => (
              <View key={'s' + i} style={s.seatRow}>
                <View style={{ flex: 1, paddingRight: 6 }}>
                  <View style={s.rowTop}>
                    <Text style={[s.seatOrder, { color: C.green }]}>卖{i + 1}</Text>
                    <Text style={s.seatName} numberOfLines={1}>{x.name}</Text>
                  </View>
                  {x.hot ? <Text style={s.tagLine}>✦ {x.hot.name}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[s.val, { color: C.green }]}>{fmtAmount(x.sell)}</Text>
                  <Text style={s.subVal}>占比 {(x.ratio * 100).toFixed(1)}%</Text>
                </View>
              </View>
            ))}
            {!det.sellTop.length ? <StateBox compact empty="暂无卖出明细" /> : null}
          </Card>

          <TouchableOpacity style={s.openStockBtn} onPress={() => this.props.onOpenStock && this.props.onOpenStock({ code: st.code, name: st.name, market: st.market })}>
            <Text style={s.openStockText}>查看个股行情与 K 线</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    );
  }

  renderDeptDetail() {
    const dept = this.state.deptDetail;
    const stocks = (this.state.data && this.state.data.stocks) || [];
    const byCode = {};
    stocks.forEach(x => { byCode[x.code] = x; });
    const codes = dept.codes || [];
    return (
      <View style={s.root}>
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.navRow}>
            <TouchableOpacity style={s.backBtn} onPress={() => this.setState({ deptDetail: null })}>
              <Text style={s.backText}>‹ 返回营业部榜</Text>
            </TouchableOpacity>
            <Text style={s.navDate}>{fmtDate(this.state.data && this.state.data.date)}</Text>
          </View>
          <Card>
            <Text style={s.deptDetailName}>{dept.name}</Text>
            <Text style={s.tagLine}>{dept.hot ? '✦ ' + dept.hot.name + ' · ' : ''}{dept.type} · 关联 {dept.stockCount} 只{dept.winRate != null ? ' · 3日胜率 ' + dept.winRate + '%' : ''}</Text>
            <View style={[s.tiles, { marginTop: 12 }]}>
              <StatTile label="净买入" value={signedAmount(dept.net)} color={pctColor(dept.net)} />
              <StatTile label="买入额" value={fmtAmount(dept.buy)} color={C.red} />
              <StatTile label="卖出额" value={fmtAmount(dept.sell)} color={C.green} />
            </View>
          </Card>
          <Card>
            <SectionHead title="关联上榜个股" />
            {codes.map((code, i) => {
              const st = byCode[code];
              return (
                <TouchableOpacity key={code + '_' + i} style={s.stockRow} onPress={() => st && this.openDetail(code)} activeOpacity={0.7}>
                  <View style={{ flex: 2 }}>
                    <View style={s.rowTop}>
                      <Text style={s.stockName}>{st ? st.name : code}</Text>
                      <Text style={s.stockCode}>{code}</Text>
                    </View>
                    <Text style={s.reason} numberOfLines={1}>{st ? st.explain : ''}</Text>
                  </View>
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    {st ? <Text style={[s.val, { color: pctColor(st.changeRate) }]}>{fmtPct(st.changeRate, true)}</Text> : null}
                    {st ? <Text style={[s.subVal, { color: pctColor(st.netBuy) }]}>{signedAmount(st.netBuy)}</Text> : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </Card>
        </ScrollView>
      </View>
    );
  }

  queryCount() {
    const { data, sub, query } = this.state;
    if (!query || !query.trim() || !data) return null;
    if (sub === 'stocks') return (data.stocks || []).filter(x =>
      matchQuery(query, [x.name, x.code, x.explain, x.market, x.tags && x.tags.join(' ')])).length;
    if (sub === 'org') return ((data.org && data.org.list) || []).filter(x =>
      matchQuery(query, [x.name, x.code, x.explain])).length;
    return ((data.depts && data.depts.list) || []).filter(x =>
      matchQuery(query, [x.name, x.type, x.hot && x.hot.name, x.codes && x.codes.join(' ')])).length;
  }

  renderSearch() {
    const { query } = this.state;
    const count = this.queryCount();
    return (
      <View style={s.searchBar}>
        <Text style={s.searchIcon}>⌕</Text>
        <TextInput
          ref={ref => { this.searchRef = ref; }}
          style={s.searchInput}
          value={query}
          onChangeText={query => this.setState({ query })}
          placeholder="查询股票 / 代码 / 营业部 / 游资 / 原因"
          placeholderTextColor="#5C6E8A"
          underlineColorAndroid="transparent"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => this.searchRef && this.searchRef.blur()}
        />
        {count != null ? <Text style={s.searchCount}>{count} 条</Text> : null}
        {query ? (
          <TouchableOpacity style={s.searchClear} onPress={() => this.setState({ query: '' })} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={s.searchClearText}>✕</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  render() {
    if (this.state.detail) return this.renderDetail();
    if (this.state.deptDetail) return this.renderDeptDetail();
    const { data, loading, error, sub } = this.state;
    const empty = data && data.empty;
    return (
      <ScrollView style={s.root} contentContainerStyle={s.content}>
        <View style={s.headRow}>
          <Text style={s.pageTitle}>龙虎榜</Text>
          <View style={s.headRight}>
            {data && data.date ? <Text style={s.dateText}>{fmtDate(data.date)}</Text> : null}
            <TouchableOpacity style={s.refreshBtn} onPress={() => this.load()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={s.refreshText}>↻ 刷新</Text>
            </TouchableOpacity>
          </View>
        </View>

        {this.renderDates()}
        {this.renderSearch()}

        <View style={s.subBar}>
          {SUBS.map(x => (
            <TouchableOpacity
              key={x.key}
              style={[s.subItem, sub === x.key ? s.subItemOn : null]}
              onPress={() => this.setState({ sub: x.key })}
              activeOpacity={0.75}
            >
              <Text style={[s.subText, sub === x.key ? s.subTextOn : null]}>{x.title}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {loading ? <StateBox loading /> : error ? <StateBox error={error} onRetry={() => this.load()} /> : empty ? (
          <StateBox empty={data.msg || '当日龙虎榜尚未发布'} />
        ) : data ? (
          <View>
            {sub === 'stocks' ? this.renderStocks() : sub === 'org' ? this.renderOrg() : this.renderDepts()}
            <Text style={s.foot}>数据来源：东方财富龙虎榜 · 收盘后约 18:00 更新 · 快照保留 60 天</Text>
          </View>
        ) : null}
      </ScrollView>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 12, paddingBottom: 28 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  pageTitle: { color: C.text, fontSize: 19, fontWeight: '700', letterSpacing: 1 },
  dateText: { color: C.gold, fontSize: 12 },
  headRight: { flexDirection: 'row', alignItems: 'center' },
  refreshBtn: { marginLeft: 12 },
  refreshText: { color: C.gold, fontSize: 12, fontWeight: '700' },
  dateBar: { height: 40, marginBottom: 8 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.card,
    borderRadius: 9, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 10, height: 38, marginBottom: 10,
  },
  searchIcon: { color: C.gold, fontSize: 17, marginRight: 7 },
  searchInput: { flex: 1, color: C.text, fontSize: 12, paddingVertical: 0 },
  searchCount: { color: C.gold, fontSize: 11, marginLeft: 6 },
  searchClear: { marginLeft: 8, paddingVertical: 4 },
  searchClearText: { color: C.sub, fontSize: 12 },
  filterBar: { height: 40, marginBottom: 6 },
  dateRow: { alignItems: 'center', paddingRight: 10 },
  subBar: {
    flexDirection: 'row', backgroundColor: C.card, borderRadius: 10,
    borderWidth: 1, borderColor: C.line, padding: 4, marginBottom: 10,
  },
  subItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 7 },
  subItemOn: { backgroundColor: C.goldSoft },
  subText: { color: C.sub, fontSize: 13, fontWeight: '600' },
  subTextOn: { color: C.gold, fontWeight: '700' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  listCard: { paddingHorizontal: 12, paddingVertical: 6 },
  th: {
    flexDirection: 'row', paddingVertical: 9,
    borderBottomWidth: 1, borderBottomColor: C.line,
  },
  thText: { color: C.dim, fontSize: 11 },
  stockRow: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 9,
    borderBottomWidth: 1, borderBottomColor: 'rgba(36,51,79,0.55)',
  },
  deptRow: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 11,
    borderBottomWidth: 1, borderBottomColor: 'rgba(36,51,79,0.55)',
  },
  rowTop: { flexDirection: 'row', alignItems: 'center' },
  stockName: { color: C.text, fontSize: 14, fontWeight: '700', marginRight: 6 },
  stockCode: { color: C.dim, fontSize: 11 },
  reason: { color: C.dim, fontSize: 10, marginTop: 3 },
  tagLine: { color: C.gold, fontSize: 10, marginTop: 3 },
  val: { fontSize: 13, fontWeight: '700' },
  subVal: { color: C.dim, fontSize: 10, marginTop: 3 },
  extra: { color: C.dim, fontSize: 11 },
  deptName: { color: C.text, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  deptMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 4 },
  deptType: { color: C.gold, fontSize: 10 },
  deptDot: { color: C.dim, fontSize: 10, marginHorizontal: 4 },
  foot: { color: C.dim, fontSize: 10, textAlign: 'center', marginTop: 10, lineHeight: 16 },
  navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  backBtn: { paddingVertical: 4, paddingRight: 10 },
  backText: { color: C.gold, fontSize: 14, fontWeight: '700' },
  navDate: { color: C.sub, fontSize: 12 },
  detailHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  detailName: { color: C.text, fontSize: 20, fontWeight: '700' },
  detailPrice: { color: C.text, fontSize: 20, fontWeight: '700' },
  reasonBox: {
    backgroundColor: C.bgDeep, borderRadius: 8, padding: 10, marginTop: 10,
  },
  reasonLabel: { color: C.dim, fontSize: 11, marginBottom: 4 },
  reasonFull: { color: C.text, fontSize: 12, lineHeight: 17 },
  reasonExtra: { color: C.sub, fontSize: 11, marginTop: 4 },
  seatRow: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 9,
    borderBottomWidth: 1, borderBottomColor: 'rgba(36,51,79,0.55)',
  },
  seatOrder: { color: C.red, fontSize: 11, fontWeight: '700', marginRight: 7, width: 26 },
  seatName: { color: C.text, fontSize: 12, flex: 1 },
  openStockBtn: {
    backgroundColor: C.gold, borderRadius: 10, height: 44,
    alignItems: 'center', justifyContent: 'center', marginTop: 4,
  },
  openStockText: { color: C.bgDeep, fontSize: 14, fontWeight: '700', letterSpacing: 1 },
  deptDetailName: { color: C.text, fontSize: 16, fontWeight: '700', lineHeight: 22 },
});
