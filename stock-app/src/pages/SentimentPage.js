/**
 * 情绪周期：温度 / 阶段 / 周期定位 / 指标 / 趋势 / 连板梯队（原生渲染）
 */
import React, { Component } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { C } from '../theme';
import { get, pctColor, fmtDate, fmtAmount } from '../api';
import { Card, SectionHead, StatTile, StateBox, LineChart, BarChart } from '../ui';

export default class SentimentPage extends Component {
  constructor(props) {
    super(props);
    this.state = { data: null, cycle: null, loading: true, error: '' };
  }

  componentDidMount() {
    this.load();
  }

  load = async () => {
    this.setState({ loading: true, error: '' });
    try {
      const [data, cycle] = await Promise.all([
        get('/operate/stock/sentiment'),
        get('/operate/stock/sentiment/cycle').catch(() => null),
      ]);
      this.setState({ data, cycle, loading: false });
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  openStock = (item) => {
    if (item && item.code) {
      this.props.onOpenStock({ code: item.code, name: item.name, market: item.market });
    }
  };

  render() {
    const { data, cycle, loading, error } = this.state;
    const st = (data && data.stats) || {};
    const stage = (data && data.stage) || {};
    const cyc = (cycle && cycle.cycle) || {};
    const temp = data && Number(data.temperature || 0);
    const stageColor = stage.color || C.gold;

    return (
      <ScrollView style={s.root} contentContainerStyle={s.content}>
        {loading ? <StateBox loading /> : error ? <StateBox error={error} onRetry={this.load} /> : data ? (
          <View>
            <View style={s.headRow}>
              <Text style={s.pageTitle}>情绪周期</Text>
              <Text style={s.dateText}>{fmtDate(data.date)} · 对比 {fmtDate(data.prevDate)}</Text>
            </View>

            {/* 温度 + 阶段 */}
            <Card style={s.tempCard}>
              <View style={s.tempTop}>
                <View style={s.tempLeft}>
                  <Text style={[s.tempNum, { color: stageColor }]}>{temp}</Text>
                  <Text style={s.tempLabel}>情绪温度 / 100</Text>
                  <View style={s.tempTrack}>
                    <View style={[s.tempFill, { width: Math.max(2, Math.min(100, temp)) + '%', backgroundColor: stageColor }]} />
                  </View>
                </View>
                <View style={s.tempRight}>
                  <View style={[s.stageBadge, { backgroundColor: stageColor }]}>
                    <Text style={s.stageBadgeText}>{stage.name || '--'}</Text>
                  </View>
                  <Text style={s.ruleText}>{stage.rule || ''}</Text>
                  <Text style={s.descText}>{stage.desc || ''}</Text>
                </View>
              </View>
              {stage.strategy ? (
                <View style={s.strategyBox}>
                  <Text style={s.strategyLabel}>操作策略</Text>
                  <Text style={s.strategyText}>{stage.strategy}</Text>
                </View>
              ) : null}
            </Card>

            {/* 周期定位 */}
            {cyc.stageName ? (
              <Card>
                <SectionHead title="周期定位" />
                <View style={s.locateRow}>
                  <View style={s.locateLeft}>
                    <Text style={[s.locateStage, { color: cyc.color || C.gold }]}>
                      {cyc.stageName} · 第 {cyc.dayIndex || 1} 天
                    </Text>
                    <Text style={s.locateMeta}>进入时间：{fmtDate(cyc.entryDate)}</Text>
                    <Text style={s.locateMeta}>
                      持续天数：{cyc.dayIndex || 1} 天（连续同阶段）
                    </Text>
                    <Text style={s.locateMeta}>
                      经验区间：{cyc.typical ? cyc.typical.typicalMin + '-' + cyc.typical.typicalMax : '--'} 天 · 平均 {cyc.avgDays || '--'} 天
                    </Text>
                  </View>
                  <View style={s.locateRight}>
                    <Text style={s.locateMiniTitle}>近 15 日阶段</Text>
                    <View style={s.stageStrip}>
                      {(cycle && cycle.timeline || []).slice(-15).map((it, i) => (
                        <View key={i} style={[s.stageDot, { backgroundColor: it.stageColor || C.dim }]} />
                      ))}
                    </View>
                    <Text style={s.locateFoot}>{fmtDate(cycle && cycle.windowStart)} ~ {fmtDate(cycle && cycle.windowEnd)}</Text>
                  </View>
                </View>
              </Card>
            ) : null}

            {/* 核心指标 */}
            <View style={s.tiles}>
              <StatTile label="涨停" value={String(st.limitUp || 0)} color={C.red} onPress={() => this.props.onOpenPool && this.props.onOpenPool('limitUp')} />
              <StatTile label="跌停" value={String(st.limitDown || 0)} color={C.green} onPress={() => this.props.onOpenPool && this.props.onOpenPool('limitDown')} />
              <StatTile label="炸板" value={String(st.brokenBoard || 0)} color={C.gold} />
              <StatTile label="封板率" value={(st.sealRate || 0) + '%'} color={C.blue} />
            </View>
            <View style={s.tiles}>
              <StatTile label="最高板" value={(st.maxBoard || 0) + '板'} color={C.red} />
              <StatTile label="连板家数" value={String(st.lianbanCount || 0)} />
              <StatTile label="昨日溢价" value={(st.premium || 0) + '%'} color={pctColor(st.premium)} />
              <StatTile label="炸板率" value={(st.brokenRate || 0) + '%'} />
            </View>

            {/* 趋势 */}
            {data.trend && data.trend.length ? (
              <Card>
                <SectionHead title="情绪趋势（近10个交易日）" />
                <View style={s.legend}>
                  <View style={[s.legendDot, { backgroundColor: C.red }]} />
                  <Text style={s.legendText}>涨停</Text>
                  <View style={[s.legendDot, { backgroundColor: C.green, marginLeft: 12 }]} />
                  <Text style={s.legendText}>跌停</Text>
                </View>
                <LineChart
                  values={data.trend.map(x => x.limitUp)}
                  secondary={data.trend.map(x => x.limitDown)}
                  width={310}
                  height={110}
                  color={C.red}
                  fill
                />
                <View style={s.trendFoot}>
                  {data.trend.slice(-5).map((x, i) => (
                    <Text key={i} style={s.trendDate}>{String(x.date).slice(4)}</Text>
                  ))}
                </View>
              </Card>
            ) : null}

            {/* 涨停梯队 */}
            {st.ladder && st.ladder.length ? (
              <Card>
                <SectionHead title="连板梯队" />
                <View style={s.ladderRow}>
                  {st.ladder.map((x, i) => (
                    <View key={i} style={s.ladderCol}>
                      <Text style={s.ladderNum}>{x.count}</Text>
                      <View style={[s.ladderBar, { height: Math.max(8, Math.min(70, x.count * 2.5)), backgroundColor: x.board >= 3 ? C.red : C.gold }]} />
                      <Text style={s.ladderLabel}>{x.board}板</Text>
                    </View>
                  ))}
                </View>
              </Card>
            ) : null}

            {/* 连板龙头 */}
            {data.leaders && data.leaders.length ? (
              <View>
                <SectionHead title="连板梯队个股" />
                <Card style={{ padding: 0, overflow: 'hidden' }}>
                  {data.leaders.slice(0, 12).map((r, i) => (
                    <TouchableOpacity
                      key={r.code} style={[s.leaderRow, i % 2 === 1 ? s.leaderRowAlt : null]}
                      onPress={() => this.openStock(r)}
                    >
                      <Text style={s.leaderName}>{r.name}</Text>
                      <Text style={s.leaderCode}>{r.code}</Text>
                      <Text style={s.leaderInd}>{r.industry || ''}</Text>
                      <View style={s.leaderBoard}><Text style={s.leaderBoardText}>{r.board || 1}板</Text></View>
                    </TouchableOpacity>
                  ))}
                </Card>
              </View>
            ) : null}

            {/* 温度因子 */}
            {data.factors && data.factors.length ? (
              <Card>
                <SectionHead title="温度构成" />
                {data.factors.map((f, i) => (
                  <View key={i} style={s.factorRow}>
                    <Text style={s.factorName}>{f.name}</Text>
                    <View style={s.factorTrack}>
                      <View style={[s.factorFill, { width: Math.min(100, (f.score / (f.max || 1)) * 100) + '%' }]} />
                    </View>
                    <Text style={s.factorVal}>{f.score}/{f.max}</Text>
                  </View>
                ))}
              </Card>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 12, paddingBottom: 24 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  pageTitle: { color: C.text, fontSize: 18, fontWeight: '700' },
  dateText: { color: C.dim, fontSize: 11 },
  tempCard: { padding: 14 },
  tempTop: { flexDirection: 'row' },
  tempLeft: { width: 128, alignItems: 'center', justifyContent: 'center' },
  tempNum: { fontSize: 50, fontWeight: '800', lineHeight: 56 },
  tempLabel: { color: C.dim, fontSize: 11, marginTop: 2 },
  tempTrack: { width: 110, height: 6, borderRadius: 3, backgroundColor: C.bgDeep, marginTop: 10, overflow: 'hidden' },
  tempFill: { height: 6, borderRadius: 3 },
  tempRight: { flex: 1, paddingLeft: 12, borderLeftWidth: 1, borderLeftColor: C.line },
  stageBadge: { alignSelf: 'flex-start', borderRadius: 5, paddingHorizontal: 9, paddingVertical: 3 },
  stageBadgeText: { color: '#0A101D', fontSize: 12, fontWeight: '800' },
  ruleText: { color: C.sub, fontSize: 11, marginTop: 7 },
  descText: { color: C.dim, fontSize: 11, lineHeight: 17, marginTop: 4 },
  strategyBox: {
    marginTop: 12, padding: 9, borderRadius: 8,
    backgroundColor: C.bgDeep, borderWidth: 1, borderColor: C.line,
  },
  strategyLabel: { color: C.gold, fontSize: 11, fontWeight: '700', marginBottom: 3 },
  strategyText: { color: C.sub, fontSize: 11, lineHeight: 17 },
  locateRow: { flexDirection: 'row' },
  locateLeft: { flex: 1.3 },
  locateStage: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  locateMeta: { color: C.sub, fontSize: 11, lineHeight: 19 },
  locateRight: { flex: 1, borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 10, alignItems: 'center' },
  locateMiniTitle: { color: C.dim, fontSize: 11, marginBottom: 8 },
  stageStrip: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', maxWidth: 110 },
  stageDot: { width: 11, height: 11, borderRadius: 3, marginRight: 3, marginBottom: 3 },
  locateFoot: { color: C.dim, fontSize: 9, marginTop: 6 },
  tiles: { flexDirection: 'row', marginBottom: 10, paddingHorizontal: 0 },
  legend: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: C.sub, fontSize: 10, marginLeft: 4 },
  trendFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  trendDate: { color: C.dim, fontSize: 9 },
  ladderRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', paddingVertical: 6 },
  ladderCol: { alignItems: 'center', flex: 1 },
  ladderNum: { color: C.text, fontSize: 13, fontWeight: '700', marginBottom: 4 },
  ladderBar: { width: 18, borderRadius: 3 },
  ladderLabel: { color: C.sub, fontSize: 10, marginTop: 5 },
  leaderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  leaderRowAlt: { backgroundColor: 'rgba(255,255,255,0.015)' },
  leaderName: { color: C.text, fontSize: 13, fontWeight: '600', flex: 1 },
  leaderCode: { color: C.dim, fontSize: 10, width: 58 },
  leaderInd: { color: C.sub, fontSize: 10, width: 72 },
  leaderBoard: { backgroundColor: 'rgba(240,82,82,0.14)', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  leaderBoardText: { color: C.red, fontSize: 10, fontWeight: '700' },
  factorRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  factorName: { color: C.sub, fontSize: 11, width: 78 },
  factorTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: C.bgDeep, marginHorizontal: 8, overflow: 'hidden' },
  factorFill: { height: 6, backgroundColor: C.gold, borderRadius: 3 },
  factorVal: { color: C.text, fontSize: 10, width: 44, textAlign: 'right' },
});
