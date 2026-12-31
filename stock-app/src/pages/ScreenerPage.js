/**
 * 公式选股：战法与并发设置 -> 异步进度 -> 有结果自动跳转选股结果页（原生渲染）
 */
import React, { Component } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { C } from '../theme';
import { get, post, pctColor, fmtPct } from '../api';
import { Card, SectionHead, Pill, StateBox } from '../ui';

const CONCURRENCY_OPTIONS = [10, 20, 30, 50, 80, 100];

export default class ScreenerPage extends Component {
  constructor(props) {
    super(props);
    this.state = {
      view: 'setup',
      formulas: [],
      formulaId: '',
      concurrency: 50,
      task: null,
      hits: [],
      loading: true,
      error: '',
      running: false,
      adding: false,
      msg: '',
    };
    this.timer = null;
  }

  componentDidMount() {
    this.load();
  }

  componentWillUnmount() {
    this.timer && clearTimeout(this.timer);
  }

  load = async () => {
    this.setState({ loading: true, error: '' });
    try {
      const formulas = await get('/operate/screener/formula');
      const list = formulas || [];
      const def = list.find(f => f.name === '天量战法') || list[0];
      this.setState({ formulas: list, formulaId: def ? def._id : '', loading: false });
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  startScreen = async () => {
    if (!this.state.formulaId || this.state.running) return;
    this.setState({ running: true, error: '', msg: '', hits: [], task: { status: 'running', progress: 0, scanned: 0, total: 0 } });
    try {
      const r = await post('/operate/screener/screen', {
        formulaId: this.state.formulaId,
        klineDays: 130,
        concurrency: this.state.concurrency,
      });
      this.poll(r.taskId);
    } catch (e) {
      this.setState({ running: false, error: e.message });
    }
  };

  poll = async (taskId) => {
    try {
      const task = await get('/operate/screener/task/' + taskId);
      if (task && task.status === 'done') {
        const hits = task.hits || [];
        // 有结果自动进入选股结果页；无结果留在设置页提示
        this.setState({ task, hits, running: false, view: hits.length ? 'result' : 'setup' });
        return;
      }
      if (task && task.status === 'error') {
        this.setState({ task, running: false, error: task.error || '选股失败' });
        return;
      }
      this.setState({ task });
      this.timer = setTimeout(() => this.poll(taskId), 1000);
    } catch (e) {
      this.setState({ running: false, error: e.message });
    }
  };

  addAll = async () => {
    const codes = this.state.hits.map(h => h.code);
    if (!codes.length || this.state.adding) return;
    this.setState({ adding: true, msg: '' });
    try {
      await post('/operate/screener/watchlist', { codes, group: '默认分组' });
      this.setState({ adding: false, msg: `已加入 ${codes.length} 只到自选` });
    } catch (e) {
      this.setState({ adding: false, error: e.message });
    }
  };

  renderResult() {
    const { formulas, formulaId, task, hits, concurrency, adding, msg, error } = this.state;
    const current = formulas.find(f => f._id === formulaId);
    const elapsed = task && task.elapsedMs ? (task.elapsedMs / 1000).toFixed(1) + ' 秒' : '';
    return (
      <View style={s.root}>
        <View style={s.resultNav}>
          <TouchableOpacity style={s.backBtn} onPress={() => this.setState({ view: 'setup' })} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={s.backText}>‹ 返回设置</Text>
          </TouchableOpacity>
          <Text style={s.resultNavTitle}>选股结果</Text>
          <View style={{ width: 70 }} />
        </View>
        <ScrollView contentContainerStyle={s.content}>
          <Card>
            <View style={s.resultMeta}>
              <Text style={s.resultFormula}>{current ? current.name : '公式选股'}</Text>
              <Text style={s.resultCount}>{hits.length} 只</Text>
            </View>
            <Text style={s.resultSub}>
              并发 {concurrency} 线程 · 扫描 {task && task.scanned || 0} / {task && task.total || 0} 只
              {elapsed ? ' · 耗时 ' + elapsed : ''}
            </Text>
          </Card>

          {error ? <StateBox error={error} compact /> : null}
          {msg ? <Text style={s.msg}>{msg}</Text> : null}

          <View style={s.resultHead}>
            <SectionHead title={`命中标的（${hits.length} 只）`} />
            <TouchableOpacity style={s.addBtn} onPress={this.addAll} disabled={adding}>
              <Text style={s.addText}>{adding ? '加入中…' : '全部加自选'}</Text>
            </TouchableOpacity>
          </View>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {hits.map((r, i) => (
              <TouchableOpacity
                key={r.code}
                style={[s.row, i % 2 === 1 ? s.rowAlt : null]}
                onPress={() => this.props.onOpenStock({ code: r.code, name: r.name, market: r.market })}
              >
                <View style={{ flex: 1.4 }}>
                  <Text style={s.name}>{r.name}</Text>
                  <Text style={s.code}>{r.code} · {r.board === 'MAIN_SH' || r.board === 'MAIN_SZ' ? '主板' : r.board}</Text>
                </View>
                <Text style={s.price}>{Number(r.price || 0).toFixed(2)}</Text>
                <Text style={[s.pct, { color: pctColor(r.changePercent) }]}>{fmtPct(r.changePercent, true)}</Text>
              </TouchableOpacity>
            ))}
          </Card>
        </ScrollView>
      </View>
    );
  }

  renderSetup() {
    const { formulas, formulaId, task, loading, error, running, msg, concurrency } = this.state;
    const pct = task && task.total ? Math.round((task.scanned / task.total) * 100) : (task && task.progress) || 0;
    return (
      <ScrollView style={s.root} contentContainerStyle={s.content}>
        <View style={s.headRow}>
          <Text style={s.pageTitle}>公式选股</Text>
          <Text style={s.subTitle}>数据来自本地全市场日K</Text>
        </View>

        <SectionHead title="选择战法" />
        {loading ? <StateBox loading compact /> : error && !task ? <StateBox error={error} onRetry={this.load} compact /> : (
          <View style={s.formulaList}>
            {formulas.map(f => (
              <TouchableOpacity
                key={f._id}
                style={[s.formulaItem, f._id === formulaId ? s.formulaItemOn : null]}
                onPress={() => this.setState({ formulaId: f._id, hits: [], task: null, error: '', msg: '' })}
              >
                <View style={s.formulaRow}>
                  <Text style={[s.formulaName, f._id === formulaId ? s.formulaNameOn : null]}>{f.name}</Text>
                  {f.builtin ? <Text style={s.builtin}>内置</Text> : null}
                </View>
                {f._id === formulaId && f.description ? (
                  <Text style={s.formulaDesc}>{f.description}</Text>
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        )}

        <SectionHead title="并发线程数" extra={<Text style={s.extra}>默认 50</Text>} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, height: 40 }} contentContainerStyle={s.concRow}>
          {CONCURRENCY_OPTIONS.map(n => (
            <Pill key={n} text={String(n) + ' 线程'} active={concurrency === n} onPress={() => this.setState({ concurrency: n })} />
          ))}
        </ScrollView>

        <TouchableOpacity style={[s.runBtn, running ? s.runBtnOff : null]} onPress={this.startScreen} disabled={running}>
          <Text style={[s.runText, running ? s.runTextOff : null]}>{running ? '选股计算中…' : '开始选股'}</Text>
        </TouchableOpacity>

        {running && task ? (
          <Card>
            <View style={s.progressHead}>
              <Text style={s.progressLabel}>已扫描 {task.scanned || 0} / {task.total || '--'}</Text>
              <Text style={s.progressPct}>{pct}%</Text>
            </View>
            <View style={s.track}>
              <View style={[s.fill, { width: Math.max(2, pct) + '%' }]} />
            </View>
            <Text style={s.progressTip}>并发 {concurrency} 线程 · 全市场筛选约需 15~40 秒，请稍候</Text>
          </Card>
        ) : null}

        {error ? <StateBox error={error} compact /> : null}
        {msg ? <Text style={s.msg}>{msg}</Text> : null}
        {!running && task && task.status === 'done' && !this.state.hits.length ? (
          <StateBox compact empty="本次筛选无符合条件的个股" />
        ) : null}
      </ScrollView>
    );
  }

  render() {
    return this.state.view === 'result' ? this.renderResult() : this.renderSetup();
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  content: { padding: 12, paddingBottom: 24 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  pageTitle: { color: C.text, fontSize: 18, fontWeight: '700' },
  subTitle: { color: C.dim, fontSize: 11 },
  formulaList: { marginBottom: 12 },
  formulaItem: {
    backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.line,
    padding: 11, marginBottom: 8,
  },
  formulaItemOn: { borderColor: C.gold, backgroundColor: C.cardHi },
  formulaRow: { flexDirection: 'row', alignItems: 'center' },
  formulaName: { color: C.text, fontSize: 14, fontWeight: '700', flex: 1 },
  formulaNameOn: { color: C.gold },
  builtin: { color: C.gold, fontSize: 10, borderWidth: 1, borderColor: C.gold, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  formulaDesc: { color: C.sub, fontSize: 11, lineHeight: 17, marginTop: 7 },
  concRow: { alignItems: 'center', paddingBottom: 6 },
  extra: { color: C.dim, fontSize: 11 },
  runBtn: { backgroundColor: C.gold, borderRadius: 10, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4, marginBottom: 12 },
  runBtnOff: { backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.gold },
  runText: { color: C.bgDeep, fontSize: 15, fontWeight: '700', letterSpacing: 2 },
  runTextOff: { color: C.gold },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  progressLabel: { color: C.sub, fontSize: 12 },
  progressPct: { color: C.gold, fontSize: 12, fontWeight: '700' },
  track: { height: 6, borderRadius: 3, backgroundColor: C.bgDeep, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: C.gold, borderRadius: 3 },
  progressTip: { color: C.dim, fontSize: 10, marginTop: 8 },
  msg: { color: C.green, fontSize: 12, marginBottom: 8 },
  resultNav: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line,
    paddingHorizontal: 12, paddingVertical: 12,
  },
  backBtn: { width: 70 },
  backText: { color: C.gold, fontSize: 14, fontWeight: '700' },
  resultNavTitle: { color: C.text, fontSize: 16, fontWeight: '700' },
  resultMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resultFormula: { color: C.text, fontSize: 16, fontWeight: '700' },
  resultCount: { color: C.gold, fontSize: 16, fontWeight: '700' },
  resultSub: { color: C.dim, fontSize: 11, marginTop: 6 },
  resultHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  addBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: C.gold, marginBottom: 8 },
  addText: { color: C.gold, fontSize: 11, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  rowAlt: { backgroundColor: 'rgba(255,255,255,0.015)' },
  name: { color: C.text, fontSize: 13, fontWeight: '600' },
  code: { color: C.dim, fontSize: 10, marginTop: 2 },
  price: { color: C.text, fontSize: 13, fontWeight: '600', width: 64, textAlign: 'right' },
  pct: { fontSize: 13, fontWeight: '700', width: 68, textAlign: 'right' },
});
