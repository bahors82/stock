/**
 * 炒什么：今天炒什么 / 主线支线 / 大盘异动（原生渲染，接口直连）
 */
import React, { Component } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { C } from '../theme';
import { get, pctColor, fmtPct, fmtAmount, fmtDate } from '../api';
import { Card, SectionHead, Pill, StateBox, PctText } from '../ui';

const SUB_TABS = [
  { key: 'today', title: '今天炒什么' },
  { key: 'lines', title: '主线支线' },
  { key: 'moves', title: '大盘异动' },
];

export default class ThemePage extends Component {
  constructor(props) {
    super(props);
    this.state = {
      sub: 'today',
      rankType: 'industry',
      theme: null,
      lines: null,
      loading: true,
      error: '',
      refreshing: false,
    };
  }

  componentDidMount() {
    this.load();
  }

  load = async () => {
    this.setState({ loading: true, error: '' });
    try {
      const [theme, lines] = await Promise.all([
        get('/operate/stock/theme'),
        get('/operate/stock/theme/lines').catch(() => null),
      ]);
      this.setState({ theme, lines, loading: false });
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  onRefresh = async () => {
    this.setState({ refreshing: true });
    await this.load();
    this.setState({ refreshing: false });
  };

  openStock = (item) => {
    if (!item || !item.code) return;
    this.props.onOpenStock({
      code: item.code,
      name: item.name,
      market: item.market || (String(item.code).charAt(0) === '6' ? 'SH' : 'SZ'),
    });
  };

  renderToday() {
    const t = this.state.theme;
    if (!t) return null;
    const ranks = this.state.rankType === 'industry' ? t.industries : this.state.rankType === 'concept' ? t.concepts : t.regions;
    const strong = t.strongest || {};
    return (
      <View>
        <View style={s.summaryBar}>
          <View style={s.summaryItem}>
            <Text style={s.summaryLabel}>涨停家数</Text>
            <Text style={[s.summaryValue, { color: C.red }]}>{t.limitUpTotal || 0}</Text>
          </View>
          <View style={s.summaryDivider} />
          <View style={s.summaryItem}>
            <Text style={s.summaryLabel}>最强板块</Text>
            <Text style={[s.summaryValue, { color: pctColor(strong.changePercent), fontSize: 16 }]}>{strong.name || '--'}</Text>
          </View>
          <View style={s.summaryDivider} />
          <View style={s.summaryItem}>
            <Text style={s.summaryLabel}>板块涨幅</Text>
            <Text style={[s.summaryValue, { color: pctColor(strong.changePercent) }]}>{fmtPct(strong.changePercent, true)}</Text>
          </View>
        </View>

        <SectionHead title="今日主线" />
        {(t.mainLines || []).length ? t.mainLines.map((b, i) => (
          <Card key={b.code || i} style={s.mainCard}>
            <View style={s.lineTop}>
              <View style={s.tierBadge}><Text style={s.tierText}>主线 {i + 1}</Text></View>
              <Text style={s.lineName}>{b.name}</Text>
              <PctText value={b.changePercent} style={s.linePct} sign />
            </View>
            <View style={s.metaRow}>
              <Text style={s.meta}>涨停 <Text style={s.metaHi}>{b.limitUpCount || 0}</Text> 家</Text>
              <Text style={s.meta}>最高 <Text style={s.metaHi}>{b.maxBoard || 0}</Text> 板</Text>
              <Text style={s.meta}>主力 <Text style={s.metaHi}>{fmtAmount(b.mainInflow)}</Text></Text>
            </View>
            {b.leaders && b.leaders.length ? (
              <View style={s.stockChips}>
                {b.leaders.slice(0, 4).map(st => (
                  <TouchableOpacity key={st.code} style={s.stockChip} onPress={() => this.openStock(st)}>
                    <Text style={s.stockChipName}>{st.name}</Text>
                    <Text style={[s.stockChipPct, { color: pctColor(st.changePercent) }]}>
                      {st.boardCount ? st.boardCount + '板' : fmtPct(st.changePercent, true)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </Card>
        )) : <StateBox compact empty="暂无主线数据" />}

        <View style={s.rankHead}>
          <SectionHead title="板块排行" />
          <View style={s.rankTabs}>
            <Pill text="行业" active={this.state.rankType === 'industry'} onPress={() => this.setState({ rankType: 'industry' })} />
            <Pill text="概念" active={this.state.rankType === 'concept'} onPress={() => this.setState({ rankType: 'concept' })} />
            <Pill text="地区" active={this.state.rankType === 'region'} onPress={() => this.setState({ rankType: 'region' })} />
          </View>
        </View>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          {(ranks || []).slice(0, 18).map((b, i) => (
            <View key={b.code || i} style={[s.rankRow, i % 2 === 1 ? s.rankRowAlt : null]}>
              <Text style={s.rankIdx}>{i + 1}</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.rankName}>{b.name}</Text>
                {b.leader ? <Text style={s.rankLeader}>领涨 {b.leader}</Text> : null}
              </View>
              {b.limitUpCount ? <Text style={s.rankLu}>涨停 {b.limitUpCount}</Text> : null}
              <PctText value={b.changePercent} style={s.rankPct} sign />
            </View>
          ))}
        </Card>
      </View>
    );
  }

  renderLineCard(item, tag, tagColor) {
    return (
      <Card key={item.code || tag} style={s.lineBlock}>
        <View style={s.lineTop}>
          <View style={[s.tierBadge, { backgroundColor: tagColor }]}>
            <Text style={s.tierText}>{tag}</Text>
          </View>
          <Text style={s.lineName}>{item.name}</Text>
          <PctText value={item.changePercent} style={s.linePct} sign />
        </View>
        <View style={s.metaRow}>
          <Text style={s.meta}>涨停 <Text style={s.metaHi}>{item.limitUpCount || 0}</Text></Text>
          <Text style={s.meta}>最高 <Text style={s.metaHi}>{item.maxBoard || 0}</Text> 板</Text>
          <Text style={s.meta}>强度 <Text style={s.metaHi}>{Math.round(item.score || 0)}</Text></Text>
        </View>

        <View style={s.splitRow}>
          <View style={s.splitCol}>
            <Text style={s.splitTitle}>龙头</Text>
            {(item.leaders || []).slice(0, 3).map(st => (
              <TouchableOpacity key={st.code} style={s.stockLine} onPress={() => this.openStock(st)}>
                <Text style={[s.roleTag, s.roleLeader]}>{st.role || '龙'}</Text>
                <Text style={s.stockLineName}>{st.name}</Text>
                <PctText value={st.changePercent} style={s.stockLinePct} sign />
              </TouchableOpacity>
            ))}
            {!(item.leaders || []).length ? <Text style={s.noneText}>--</Text> : null}
          </View>
          <View style={s.splitDivider} />
          <View style={s.splitCol}>
            <Text style={s.splitTitle}>中军</Text>
            {(item.middleArmies || []).slice(0, 3).map(st => (
              <TouchableOpacity key={st.code} style={s.stockLine} onPress={() => this.openStock(st)}>
                <Text style={[s.roleTag, s.roleMiddle]}>中军</Text>
                <Text style={s.stockLineName}>{st.name}</Text>
                <PctText value={st.changePercent} style={s.stockLinePct} sign />
              </TouchableOpacity>
            ))}
            {!(item.middleArmies || []).length ? <Text style={s.noneText}>--</Text> : null}
          </View>
        </View>
      </Card>
    );
  }

  renderLines() {
    const l = this.state.lines;
    if (!l) return <StateBox compact empty="暂无主线支线分析" />;
    return (
      <View>
        <View style={s.summaryBar}>
          <View style={s.summaryItem}>
            <Text style={s.summaryLabel}>全市场涨停</Text>
            <Text style={[s.summaryValue, { color: C.red }]}>{l.limitUpTotal || 0}</Text>
          </View>
          <View style={s.summaryDivider} />
          <View style={s.summaryItem}>
            <Text style={s.summaryLabel}>主线</Text>
            <Text style={[s.summaryValue, { color: C.gold }]}>{(l.mainLines || []).length} 条</Text>
          </View>
          <View style={s.summaryDivider} />
          <View style={s.summaryItem}>
            <Text style={s.summaryLabel}>支线</Text>
            <Text style={[s.summaryValue, { color: C.blue }]}>{(l.subLines || []).length} 条</Text>
          </View>
        </View>
        <SectionHead title="主线" />
        {(l.mainLines || []).map(item => this.renderLineCard(item, '主线', C.goldSoft))}
        <SectionHead title="支线" />
        {(l.subLines || []).map(item => this.renderLineCard(item, '支线', 'rgba(58,123,213,0.18)'))}
        {l.criteria ? (
          <Card style={{ marginTop: 4 }}>
            <Text style={s.criteriaTitle}>判定口径</Text>
            <Text style={s.criteriaText}>{l.criteria.main}</Text>
            <Text style={s.criteriaText}>{l.criteria.sub}</Text>
          </Card>
        ) : null}
      </View>
    );
  }

  renderMoves() {
    const t = this.state.theme;
    const moves = (t && t.moves) || [];
    return (
      <View>
        <SectionHead title="大盘异动" extra={<Text style={s.countText}>{moves.length} 条</Text>} />
        {moves.length ? moves.slice(0, 40).map((m, i) => (
          <Card key={i} style={s.moveCard}>
            <View style={s.moveTop}>
              <Text style={s.moveTime}>{m.time}</Text>
              <Text style={s.moveSector}>{m.sector}</Text>
              <Text style={s.moveCount}>{m.count || 0} 只</Text>
            </View>
            {(m.stocks || []).length ? (
              <View style={s.stockChips}>
                {m.stocks.slice(0, 4).map(st => (
                  <TouchableOpacity key={st.code} style={s.stockChip} onPress={() => this.openStock(st)}>
                    <Text style={s.stockChipName}>{st.name}</Text>
                    <Text style={[s.stockChipPct, { color: pctColor(st.changePercent) }]}>{fmtPct(st.changePercent, true)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </Card>
        )) : <StateBox compact empty="暂无异动记录" />}
      </View>
    );
  }

  render() {
    const { sub, theme, loading, error } = this.state;
    return (
      <View style={s.root}>
        <View style={s.topBar}>
          <View>
            <Text style={s.pageTitle}>炒什么</Text>
            <Text style={s.dateText}>{fmtDate(theme && theme.date)} · 数据更新 {theme && theme.updatedAt ? new Date(Number(theme.updatedAt)).toTimeString().slice(0, 8) : '--'}</Text>
          </View>
          <TouchableOpacity style={s.refreshBtn} onPress={this.onRefresh}>
            <Text style={s.refreshText}>{this.state.refreshing ? '…' : '刷新'}</Text>
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, height: 48 }} contentContainerStyle={s.tabs}>
          {SUB_TABS.map(t => (
            <Pill key={t.key} text={t.title} active={sub === t.key} onPress={() => this.setState({ sub: t.key })} />
          ))}
        </ScrollView>
        <ScrollView style={s.body} contentContainerStyle={s.content}>
          {loading ? <StateBox loading /> : error ? <StateBox error={error} onRetry={this.load} /> :
            sub === 'today' ? this.renderToday() : sub === 'lines' ? this.renderLines() : this.renderMoves()}
        </ScrollView>
      </View>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8,
  },
  pageTitle: { color: C.text, fontSize: 18, fontWeight: '700' },
  dateText: { color: C.dim, fontSize: 11, marginTop: 3 },
  refreshBtn: {
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 7,
    backgroundColor: C.goldSoft, borderWidth: 1, borderColor: C.gold,
  },
  refreshText: { color: C.gold, fontSize: 12, fontWeight: '600' },
  tabs: { flexDirection: 'row', paddingHorizontal: 12, paddingBottom: 10 },
  body: { flex: 1 },
  content: { paddingHorizontal: 12, paddingBottom: 24 },
  summaryBar: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    paddingVertical: 12, marginBottom: 12,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { color: C.dim, fontSize: 11 },
  summaryValue: { color: C.text, fontSize: 20, fontWeight: '700', marginTop: 4 },
  summaryDivider: { width: 1, height: 30, backgroundColor: C.line },
  mainCard: { padding: 12 },
  lineTop: { flexDirection: 'row', alignItems: 'center' },
  tierBadge: {
    backgroundColor: C.goldSoft, borderRadius: 4,
    paddingHorizontal: 6, paddingVertical: 2, marginRight: 7,
  },
  tierText: { color: C.gold, fontSize: 10, fontWeight: '700' },
  lineName: { color: C.text, fontSize: 15, fontWeight: '700', flex: 1 },
  linePct: { fontSize: 14, fontWeight: '700' },
  metaRow: { flexDirection: 'row', marginTop: 8 },
  meta: { color: C.dim, fontSize: 11, marginRight: 14 },
  metaHi: { color: C.sub, fontWeight: '600' },
  stockChips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 9 },
  stockChip: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.bgDeep, borderRadius: 6, borderWidth: 1, borderColor: C.line,
    paddingHorizontal: 7, paddingVertical: 4, marginRight: 6, marginBottom: 5,
  },
  stockChipName: { color: C.text, fontSize: 11, marginRight: 5 },
  stockChipPct: { fontSize: 10, fontWeight: '600' },
  rankHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rankTabs: { flexDirection: 'row' },
  rankRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  rankRowAlt: { backgroundColor: 'rgba(255,255,255,0.015)' },
  rankIdx: { color: C.dim, fontSize: 11, width: 24 },
  rankName: { color: C.text, fontSize: 13, fontWeight: '600' },
  rankLeader: { color: C.dim, fontSize: 10, marginTop: 2 },
  rankLu: { color: C.gold, fontSize: 10, marginRight: 8 },
  rankPct: { fontSize: 13, fontWeight: '700', width: 62, textAlign: 'right' },
  countText: { color: C.dim, fontSize: 11 },
  lineBlock: { padding: 12 },
  splitRow: { flexDirection: 'row', marginTop: 10, paddingTop: 9, borderTopWidth: 1, borderTopColor: C.line },
  splitCol: { flex: 1 },
  splitDivider: { width: 1, backgroundColor: C.line, marginHorizontal: 10 },
  splitTitle: { color: C.gold, fontSize: 11, fontWeight: '700', marginBottom: 6 },
  stockLine: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  roleTag: { fontSize: 9, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3, marginRight: 4 },
  roleLeader: { backgroundColor: 'rgba(240,82,82,0.18)', color: C.red },
  roleMiddle: { backgroundColor: 'rgba(58,123,213,0.18)', color: C.blue },
  stockLineName: { color: C.text, fontSize: 12, flex: 1 },
  stockLinePct: { fontSize: 11, fontWeight: '600' },
  noneText: { color: C.dim, fontSize: 11, paddingVertical: 5 },
  criteriaTitle: { color: C.gold, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  criteriaText: { color: C.sub, fontSize: 11, lineHeight: 18, marginBottom: 4 },
  moveCard: { padding: 10 },
  moveTop: { flexDirection: 'row', alignItems: 'center' },
  moveTime: { color: C.gold, fontSize: 12, fontWeight: '700', marginRight: 10 },
  moveSector: { color: C.text, fontSize: 13, fontWeight: '600', flex: 1 },
  moveCount: { color: C.dim, fontSize: 11 },
});
