import React, { Component } from 'react';
import {
  Card, Tabs, Table, Button, Select, Input, InputNumber, Checkbox,
  Form, Icon, message, Tag, Progress, Modal, Popconfirm, Spin, Row, Col,
} from 'antd';
import * as api from '../../services/screener';
import { kline as fetchKline, timeline as fetchTimeline, getActiveGroup, groups as fetchGroups } from '../../services/stock';
import KLineChart from '../../components/KLineChart';
import MinuteChart from '../../components/MinuteChart';

const { TabPane } = Tabs;
const FormItem = Form.Item;
const Option = Select.Option;

const BOARDS = [
  { value: 'ALL', label: '全部A股' },
  { value: 'MAIN_ONLY', label: '仅沪深主板' },
  { value: 'MAIN', label: '主板（沪深）' },
  { value: 'GEM', label: '创业板' },
  { value: 'STAR', label: '科创板' },
  { value: 'BSE', label: '北交所' },
];

// 特定内置公式的推荐筛选配置：选中公式时自动套用，避免用户漏配导致口径不对。
// 天量战法：半年(120日)量能窗口 + 半年内出现次数统计（需 241 根以上历史）-> K线天数 250；
//            排除 ST / 创业板 / 科创板 / 北交所 -> 仅沪深主板 + 排除ST；
//            maxBias 置 0（不限乖离率）——天量股当天暴涨、股价天然远离MA20，
//            若沿用默认15%上限会系统性误杀本战法的目标票（实测10只被过滤到只剩3只）。
// minKlineDays 与后端 app/service/operate/stock_screener.js 的 FORMULA_PRESETS 保持一致。
const FORMULA_PRESETS = {
  天量战法: { board: 'MAIN_ONLY', excludeSt: true, klineDays: 250, maxBias: 0 },
};

// 选股参数：用户调整后存本地，下次进入自动恢复（不写数据库，不影响其他人）
const SETTINGS_KEY = 'stock_screener_settings_v1';
const SETTING_KEYS = [
  'formulaId', 'board', 'excludeSt', 'minCapYi', 'maxCapYi',
  'klineDays', 'concurrency', 'maxBias', 'batchGroup',
];
const DEFAULT_SETTINGS = {
  formulaId: undefined, board: 'ALL', excludeSt: true,
  minCapYi: undefined, maxCapYi: undefined,
  klineDays: 80, concurrency: 10, maxBias: 15,
  batchGroup: getActiveGroup(),
};
const validNum = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};
function loadSettings() {
  let raw = null;
  try { raw = window.localStorage.getItem(SETTINGS_KEY); } catch (e) { /* ignore */ }
  if (!raw) return { ...DEFAULT_SETTINGS, restored: false };
  try {
    const s = JSON.parse(raw) || {};
    const board = BOARDS.some(b => b.value === s.board) ? s.board : DEFAULT_SETTINGS.board;
    const klineDays = validNum(s.klineDays, 30, 300);
    const concurrency = validNum(s.concurrency, 2, 20);
    const maxBias = validNum(s.maxBias, 0, 100);
    const minCapYi = validNum(s.minCapYi, 0, Infinity);
    const maxCapYi = validNum(s.maxCapYi, 0, Infinity);
    return {
      formulaId: typeof s.formulaId === 'string' ? s.formulaId : undefined,
      board,
      excludeSt: typeof s.excludeSt === 'boolean' ? s.excludeSt : DEFAULT_SETTINGS.excludeSt,
      minCapYi: minCapYi === undefined ? DEFAULT_SETTINGS.minCapYi : minCapYi,
      maxCapYi: maxCapYi === undefined ? DEFAULT_SETTINGS.maxCapYi : maxCapYi,
      klineDays: klineDays === undefined ? DEFAULT_SETTINGS.klineDays : klineDays,
      concurrency: concurrency === undefined ? DEFAULT_SETTINGS.concurrency : concurrency,
      maxBias: maxBias === undefined ? DEFAULT_SETTINGS.maxBias : maxBias,
      batchGroup: typeof s.batchGroup === 'string' && s.batchGroup ? s.batchGroup : getActiveGroup(),
      restored: true,
    };
  } catch (e) {
    return { ...DEFAULT_SETTINGS, restored: false };
  }
}
function saveSettings(state) {
  try {
    const data = {};
    SETTING_KEYS.forEach(k => { data[k] = state[k]; });
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(data));
  } catch (e) { /* 本地存储不可用时仅按本次操作生效 */ }
}

const INITIAL_SETTINGS = loadSettings();

// 市值（万元）转亿元显示
const capText = v => (v == null ? '--' : (v / 10000).toFixed(0) + '亿');
const formatChange = value => {
  if (value === null || value === undefined) return '--';
  const cls = value > 0 ? 'up' : value < 0 ? 'down' : '';
  const prefix = value > 0 ? '+' : '';
  return <span className={cls}>{prefix}{Number(value).toFixed(2)}%</span>;
};

// ---------- 公式管理表单 ----------
@Form.create()
class FormulaForm extends Component {
  render() {
    const { getFieldDecorator } = this.props.form;
    const { initial } = this.props;
    return (
      <Form>
        <FormItem label="公式名称" labelCol={{ span: 5 }} wrapperCol={{ span: 19 }}>
          {getFieldDecorator('name', { initialValue: initial.name || '', rules: [{ required: true, message: '请输入名称' }] })(
            <Input placeholder="如：均线多头" />
          )}
        </FormItem>
        <FormItem label="公式内容" labelCol={{ span: 5 }} wrapperCol={{ span: 19 }}>
          {getFieldDecorator('formula', { initialValue: initial.formula || '', rules: [{ required: true, message: '请输入公式' }] })(
            <Input.TextArea rows={8} placeholder={'支持通达信语法，例如：\nM5:=MA(C,5);\nM10:=MA(C,10);\nXG:CROSS(M5,M10);'} />
          )}
        </FormItem>
        <FormItem label="说明" labelCol={{ span: 5 }} wrapperCol={{ span: 19 }}>
          {getFieldDecorator('description', { initialValue: initial.description || '' })(
            <Input placeholder="可选" />
          )}
        </FormItem>
      </Form>
    );
  }
}

class StockScreenerPage extends Component {
  state = {
    tab: 'screen',
    // 选股配置：优先恢复本地保存的上次参数
    formulas: [],
    formulaId: INITIAL_SETTINGS.formulaId,
    board: INITIAL_SETTINGS.board,
    excludeSt: INITIAL_SETTINGS.excludeSt,
    minCapYi: INITIAL_SETTINGS.minCapYi,
    maxCapYi: INITIAL_SETTINGS.maxCapYi,
    klineDays: INITIAL_SETTINGS.klineDays,
    concurrency: INITIAL_SETTINGS.concurrency,
    maxBias: INITIAL_SETTINGS.maxBias,
    settingsRestored: INITIAL_SETTINGS.restored,
    // 任务
    running: false, progress: 0, taskStatus: '', scanned: 0, total: 0,
    hits: [], taskId: null, cacheHits: 0, netFetches: 0, elapsedMs: 0, biasFiltered: 0,
    // 结果勾选
    selectedKeys: [],
    // 公式管理
    formulaModal: false, editId: null, formInitial: {}, formKey: 0,
    poolInfo: null,
    groups: [], batchGroup: INITIAL_SETTINGS.batchGroup,
    adding: false, addingCode: '',
    // 行情弹窗
    quoteVisible: false, quoteStock: null, quoteIndex: 0, quotePeriod: 'day',
    quoteData: null, quoteLoading: false,
    watchingCodes: [],
  };

  componentDidMount() {
    this.loadFormulas();
    this.loadPoolInfo();
    this.loadGroups();
    window.addEventListener('keydown', this.onKeyDown);
  }

  loadGroups = async () => {
    try {
      const { data } = await fetchGroups();
      if (data.code === 1) this.setState({ groups: data.data || [] });
    } catch (e) { /* 分组加载失败不影响选股 */ }
  };

  componentDidUpdate(prevProps, prevState) {
    // 任何筛选条件变化都自动落本地，刷新/下次进入时恢复
    if (SETTING_KEYS.some(k => prevState[k] !== this.state[k])) saveSettings(this.state);
  }

  componentWillUnmount() {
    this.clearPolling();
    window.removeEventListener('keydown', this.onKeyDown);
  }

  // 行情弹窗打开时支持左右方向键切换上一只 / 下一只
  onKeyDown = e => {
    if (!this.state.quoteVisible) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); this.switchQuote(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); this.switchQuote(1); }
  };

  clearPolling() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  loadFormulas = async () => {
    try {
      const { data } = await api.formulaList();
      if (data.code === 1) {
        this.setState({ formulas: data.data }, () => {
          const savedId = this.state.formulaId;
          const exists = savedId && data.data.some(f => f._id === savedId);
          // 恢复的公式仍存在时不要重套预设，保留用户上次自己调过的参数
          if (!exists && data.data.length) {
            const first = data.data[0];
            const preset = FORMULA_PRESETS[first.name];
            this.setState({ formulaId: first._id, ...(preset || {}) });
          } else if (!exists && savedId) {
            this.setState({ formulaId: undefined });
          }
        });
      }
    } catch (e) { message.error('加载公式失败'); }
  };

  loadPoolInfo = async () => {
    try { const { data } = await api.poolInfo(); if (data.code === 1) this.setState({ poolInfo: data.data }); }
    catch (e) { /* ignore */ }
  };

  // ---------- 选股 ----------
  // 切换公式时套用该公式的推荐筛选配置（若定义）
  onFormulaChange = (id) => {
    const f = this.state.formulas.find(x => x._id === id);
    const preset = f && FORMULA_PRESETS[f.name];
    if (preset) {
      this.setState({ formulaId: id, ...preset });
      const bits = [
        preset.board === 'MAIN_ONLY' ? '仅沪深主板' : preset.board,
        preset.excludeSt ? '排除ST' : '含ST',
        `K线${preset.klineDays}天`,
      ];
      if (preset.maxBias === 0) bits.push('不限乖离率');
      message.info(`已按「${f.name}」推荐配置：${bits.join('、')}`);
    } else {
      this.setState({ formulaId: id });
    }
  };

  startScreen = async () => {
    const { formulaId, board, excludeSt, minCapYi, maxCapYi, klineDays, concurrency, maxBias } = this.state;
    if (!formulaId) { message.warning('请先选择公式'); return; }
    this.setState({
      running: true, progress: 0, taskStatus: 'running', scanned: 0, total: 0,
      hits: [], selectedKeys: [], taskId: null, cacheHits: 0, netFetches: 0, elapsedMs: 0, biasFiltered: 0,
    });
    try {
      const { data } = await api.screen({
        formulaId, board, excludeSt,
        minCap: minCapYi != null ? Number(minCapYi) * 10000 : null,
        maxCap: maxCapYi != null ? Number(maxCapYi) * 10000 : null,
        klineDays: Number(klineDays) || 80,
        concurrency: Number(concurrency) || 10,
        maxBias: maxBias == null || maxBias === '' ? 0 : Number(maxBias),
      });
      if (data.code !== 1) { message.error(data.msg || '启动失败'); this.setState({ running: false, taskStatus: '' }); return; }
      const taskId = data.data.taskId;
      this.setState({ taskId });
      this.pollTask(taskId);
    } catch (e) { message.error('启动选股失败'); this.setState({ running: false, taskStatus: '' }); }
  };

  pollTask = taskId => {
    this.clearPolling();
    this.timer = setInterval(async () => {
      try {
        const { data } = await api.task(taskId);
        if (data.code !== 1) { this.clearPolling(); this.setState({ running: false, taskStatus: 'error' }); return; }
        const t = data.data;
        this.setState({
          progress: t.progress, scanned: t.scanned, total: t.total,
          taskStatus: t.status, hits: t.hits || [],
          cacheHits: t.cacheHits || 0, netFetches: t.netFetches || 0, elapsedMs: t.elapsedMs || 0,
          biasFiltered: t.biasFiltered || 0,
        });
        if (t.status === 'done' || t.status === 'error') {
          this.clearPolling();
          this.setState({ running: false });
          if (t.status === 'done') message.success(`选股完成，命中 ${t.count} 只，耗时 ${(t.elapsedMs / 1000).toFixed(1)} 秒`);
          else message.error(t.error || '选股失败');
        }
      } catch (e) { this.clearPolling(); this.setState({ running: false, taskStatus: 'error' }); }
    }, 1500);
  };

  addSelected = async () => {
    const { selectedKeys, hits } = this.state;
    if (!selectedKeys.length) { message.warning('请先勾选股票'); return; }
    const codes = hits.filter(h => selectedKeys.indexOf(h.code) !== -1)
      .map(h => ({ code: h.code, name: h.name, market: h.market, price: h.price, changePercent: h.changePercent }));
    this.setState({ adding: true });
    try {
      const { data } = await api.addToWatchlist(codes, this.state.batchGroup);
      if (data.code === 1) {
        message.success(`已加入「${this.state.batchGroup}」${data.added.length} 只${data.skipped.length ? '，' + data.skipped.length + ' 只已存在' : ''}`);
        this.setState({ selectedKeys: [] });
      } else message.error(data.msg || '加入失败');
    } catch (e) { message.error('加入自选失败'); }
    this.setState({ adding: false });
  };

  // 单行加入自选
  addOne = async record => {
    if (this.state.watchingCodes.indexOf(record.code) !== -1) { message.info('该股票已在自选中'); return; }
    this.setState({ addingCode: record.code });
    try {
      const { data } = await api.addToWatchlist([{
        code: record.code, name: record.name, market: record.market,
        price: record.price, changePercent: record.changePercent,
      }], this.state.batchGroup);
      if (data.code === 1) {
        message.success(`已将 ${record.name || record.code} 加入「${this.state.batchGroup}」`);
        this.setState(prev => ({ watchingCodes: [...prev.watchingCodes, record.code] }));
      } else message.error(data.msg || '加入失败');
    } catch (e) { message.error('加入自选失败'); }
    this.setState({ addingCode: '' });
  };

  // 查看行情：打开弹窗，默认日线
  openQuote = record => {
    const idx = this.state.hits.findIndex(h => h.code === record.code);
    this.setState({
      quoteVisible: true, quoteStock: record,
      quoteIndex: idx >= 0 ? idx : 0,
      quotePeriod: 'day', quoteData: null,
    }, this.loadKline);
  };

  // 按选股结果顺序切换上一只 / 下一只，保留当前周期
  switchQuote = delta => {
    const { hits, quoteIndex, quotePeriod } = this.state;
    if (!hits.length) return;
    const idx = quoteIndex + delta;
    if (idx < 0 || idx >= hits.length) return;
    this.setState({
      quoteIndex: idx, quoteStock: hits[idx], quoteData: null,
    }, () => this.loadKline(quotePeriod));
  };

  closeQuote = () => this.setState({ quoteVisible: false, quoteData: null });

  loadKline = async (periodArg) => {
    const { quoteStock, quotePeriod } = this.state;
    const period = periodArg || quotePeriod;
    if (!quoteStock) return;
    // 请求序号：快速切换周期时只接受最后一次结果，避免旧响应覆盖新图表
    const seq = (this.quoteSeq || 0) + 1;
    this.quoteSeq = seq;
    this.setState({ quoteLoading: true, quoteData: null });
    try {
      let data;
      if (period === 'minute') {
        const resp = await fetchTimeline({ code: quoteStock.code, market: quoteStock.market });
        data = resp.data;
      } else {
        const resp = await fetchKline({
          code: quoteStock.code, market: quoteStock.market, period, days: 120,
        });
        data = resp.data;
      }
      if (seq !== this.quoteSeq) return;
      if (data.code === 1) this.setState({ quoteData: data.data });
      else message.error(data.msg || '行情加载失败');
    } catch (e) {
      if (seq === this.quoteSeq) message.error('行情数据加载失败');
    }
    if (seq === this.quoteSeq) this.setState({ quoteLoading: false });
  };

  changePeriod = period => this.setState({ quotePeriod: period }, () => this.loadKline(period));

  refreshPool = async () => {
    const hide = message.loading('正在更新股票池（约需 10-30 秒）...', 0);
    try {
      const { data } = await api.refreshPool();
      if (data.code === 1) { message.success(`股票池已更新，共 ${data.count} 只`); this.loadPoolInfo(); }
      else message.error(data.msg);
    } catch (e) { message.error('更新失败'); }
    hide();
  };

  clearCache = async () => {
    try {
      const { data } = await api.clearCache();
      message.success(data.msg || 'K线缓存已清空');
    } catch (e) { message.error('清空缓存失败'); }
  };

  // ---------- 公式 CRUD ----------
  openFormula = (record) => {
    this.setState({
      formulaModal: true, editId: record ? record._id : null,
      formInitial: record ? { name: record.name, formula: record.formula, description: record.description } : {},
      formKey: this.state.formKey + 1,
    });
  };

  saveFormula = () => {
    const form = this.formRef && this.formRef.props && this.formRef.props.form;
    if (!form) return;
    form.validateFields(async (err, values) => {
      if (err) return;
      const { editId } = this.state;
      try {
        const { data } = editId ? await api.formulaUpdate({ id: editId, ...values }) : await api.formulaCreate(values);
        if (data.code === 1) {
          message.success(editId ? '公式已更新' : '公式已保存');
          this.setState({ formulaModal: false });
          await this.loadFormulas();
          if (!editId && data.data && data.data._id) this.setState({ formulaId: data.data._id });
        } else message.error(data.msg || '保存失败');
      } catch (e) { message.error('保存失败'); }
    });
  };

  removeFormula = async (id) => {
    try {
      const { data } = await api.formulaRemove(id);
      if (data.code === 1) {
        message.success('已删除');
        await this.loadFormulas();
        if (this.state.formulaId === id) {
          const first = this.state.formulas[0];
          this.setState({ formulaId: first ? first._id : undefined });
        }
      } else message.error(data.msg);
    } catch (e) { message.error('删除失败'); }
  };

  render() {
    const {
      tab, formulas, formulaId, board, excludeSt, minCapYi, maxCapYi, klineDays, concurrency, maxBias,
      running, progress, taskStatus, scanned, total, hits, selectedKeys,
      cacheHits, netFetches, elapsedMs, biasFiltered,
      formulaModal, editId, formInitial, formKey, poolInfo, adding, addingCode,
      quoteVisible, quoteStock, quoteIndex, quotePeriod, quoteData, quoteLoading, watchingCodes,
      groups, batchGroup, settingsRestored,
    } = this.state;
    const groupOptions = groups.map(g => <Option key={g.name} value={g.name}>{g.name}</Option>);
    // 当前选中的公式（用于展示说明与推荐配置提示）
    const currentFormula = formulas.find(f => f._id === formulaId);

    const resultColumns = [
      { title: '代码', dataIndex: 'code', width: 90 },
      { title: '名称', dataIndex: 'name', width: 110 },
      {
        title: '板块', dataIndex: 'board', width: 90,
        render: v => <Tag>{({ MAIN_SH: '沪主板', MAIN_SZ: '深主板', GEM: '创业板', STAR: '科创板', BSE: '北交所' })[v] || v}</Tag>,
      },
      { title: '现价', dataIndex: 'price', width: 85, render: v => v == null ? '--' : Number(v).toFixed(2) },
      { title: '涨跌幅', dataIndex: 'changePercent', width: 90, render: formatChange },
      { title: '总市值', dataIndex: 'marketCap', width: 90, render: capText },
      {
        title: '操作', width: 170,
        render: (_, r) => (
          <span style={{ whiteSpace: 'nowrap' }}>
            <Button
              size="small" icon="star" loading={addingCode === r.code}
              disabled={watchingCodes.indexOf(r.code) !== -1}
              onClick={() => this.addOne(r)}
            >
              {watchingCodes.indexOf(r.code) !== -1 ? '已加自选' : '加入自选'}
            </Button>
            <Button size="small" icon="line-chart" style={{ marginLeft: 8 }} onClick={() => this.openQuote(r)}>行情</Button>
          </span>
        ),
      },
    ];

    const formulaColumns = [
      { title: '名称', dataIndex: 'name', width: 160 },
      { title: '公式内容', dataIndex: 'formula', render: v => <span style={{ color: '#666' }}>{String(v).replace(/\s+/g, ' ').slice(0, 80)}</span> },
      {
        title: '操作', width: 140,
        render: (v, r) => (
          <span style={{ whiteSpace: 'nowrap' }}>
            <Button size="small" onClick={() => this.openFormula(r)}>编辑</Button>
            {!r.builtin && (
              <Popconfirm title="确定删除?" onConfirm={() => this.removeFormula(r._id)}>
                <Button size="small" style={{ marginLeft: 8 }}>删除</Button>
              </Popconfirm>
            )}
          </span>
        ),
      },
    ];

    return (
      <div style={{ padding: 24 }}>
        <Tabs activeKey={tab} onChange={k => this.setState({ tab: k })}>
          <TabPane tab="公式选股" key="screen">
            <Card
              title="选股条件"
              extra={(
                <span style={{ color: '#999', fontSize: 12 }}>
                  {settingsRestored ? <Tag color="blue" style={{ marginRight: 8 }}>已恢复上次参数</Tag> : null}
                  股票池：{poolInfo ? poolInfo.count : '--'} 只
                </span>
              )}
            >
              {currentFormula && currentFormula.description ? (
                <div style={{
                  marginBottom: 12, padding: '8px 12px', fontSize: 12, lineHeight: 1.7,
                  color: '#555', background: '#fafafa', borderLeft: '3px solid #1890ff', borderRadius: 2,
                }}>
                  <span style={{ fontWeight: 600, color: '#1890ff' }}>{currentFormula.name}</span>
                  <span style={{ marginLeft: 8 }}>{currentFormula.description}</span>
                </div>
              ) : null}
              <Row gutter={12} style={{ marginBottom: 12 }}>
                <Col span={8}>
                  <div style={{ marginBottom: 4 }}>选股公式</div>
                  <Select
                    style={{ width: '100%' }} placeholder="选择公式"
                    value={formulaId} onChange={this.onFormulaChange}
                  >
                    {formulas.map(f => <Option key={f._id} value={f._id}>{f.name}</Option>)}
                  </Select>
                </Col>
                <Col span={5}>
                  <div style={{ marginBottom: 4 }}>市场板块</div>
                  <Select style={{ width: '100%' }} value={board} onChange={v => this.setState({ board: v })}>
                    {BOARDS.map(b => <Option key={b.value} value={b.value}>{b.label}</Option>)}
                  </Select>
                </Col>
                <Col span={11} style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                  <Checkbox checked={excludeSt} onChange={e => this.setState({ excludeSt: e.target.checked })}>排除ST</Checkbox>
                </Col>
              </Row>
              <Row gutter={12} style={{ marginBottom: 12 }}>
                <Col span={8}>
                  <div style={{ marginBottom: 4 }}>总市值区间（亿元，留空不限）</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <InputNumber style={{ width: '45%' }} min={0} placeholder="最小" value={minCapYi} onChange={v => this.setState({ minCapYi: v })} />
                    <span>—</span>
                    <InputNumber style={{ width: '45%' }} min={0} placeholder="最大" value={maxCapYi} onChange={v => this.setState({ maxCapYi: v })} />
                  </div>
                </Col>
                <Col span={2}>
                  <div style={{ marginBottom: 4 }}>K线天数</div>
                  <InputNumber style={{ width: '100%' }} min={30} max={300} value={klineDays} onChange={v => this.setState({ klineDays: v })} />
                </Col>
                <Col span={2}>
                  <div style={{ marginBottom: 4 }}>并发数</div>
                  <InputNumber style={{ width: '100%' }} min={2} max={20} value={concurrency} onChange={v => this.setState({ concurrency: v })} />
                </Col>
                <Col span={3}>
                  <div style={{ marginBottom: 4 }}>最大乖离率%（留空不限）</div>
                  <InputNumber style={{ width: '100%' }} min={0} max={100} placeholder="不限" value={maxBias} onChange={v => this.setState({ maxBias: v })} />
                </Col>
                <Col span={9} style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                  <Button type="primary" icon="search" loading={running} onClick={this.startScreen}>开始选股</Button>
                  <Button icon="reload" onClick={this.refreshPool}>更新股票池</Button>
                  <Button icon="delete" onClick={this.clearCache}>清缓存</Button>
                </Col>
              </Row>
              {running && (
                <div style={{ marginTop: 8 }}>
                  <Progress percent={progress} status="active" />
                  <div style={{ color: '#999', fontSize: 12 }}>
                    已扫描 {scanned} / {total} 只 · 并发 {concurrency} · 缓存命中 {cacheHits} / 实际请求 {netFetches}
                    {biasFiltered > 0 && ` · 乖离超限剔除 ${biasFiltered}`}
                  </div>
                </div>
              )}
              {taskStatus === 'done' && elapsedMs > 0 && (
                <div style={{ color: '#999', fontSize: 12, marginTop: 6 }}>
                  本次耗时 {(elapsedMs / 1000).toFixed(1)} 秒 · 缓存命中 {cacheHits} 只（省去网络请求）· 实际拉取 {netFetches} 只
                </div>
              )}
            </Card>

            <Card
              title={`选股结果${hits.length ? '（' + hits.length + ' 只）' : ''}`}
              style={{ marginTop: 16 }}
              extra={
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Select style={{ width: 150 }} value={batchGroup} onChange={v => this.setState({ batchGroup: v })}>
                    {groupOptions}
                  </Select>
                  <Popconfirm title={`确定把选中的 ${selectedKeys.length} 只加入「${batchGroup}」？`} onConfirm={this.addSelected}>
                    <Button type="primary" icon="plus" disabled={!selectedKeys.length} loading={adding}>加入自选</Button>
                  </Popconfirm>
                </span>
              }
            >
              {taskStatus === 'done' && !hits.length && <div style={{ color: '#999', padding: 24, textAlign: 'center' }}>没有股票符合该公式条件</div>}
              {!taskStatus && <div style={{ color: '#999', padding: 24, textAlign: 'center' }}>设置条件后点击「开始选股」</div>}
              {(taskStatus === 'done' || (taskStatus === 'running' && hits.length)) && hits.length > 0 && (
                <Table
                  rowKey="code"
                  columns={resultColumns}
                  dataSource={hits}
                  size="small"
                  pagination={{ pageSize: 20, showSizeChanger: true }}
                  rowSelection={{
                    selectedRowKeys: selectedKeys,
                    onChange: keys => this.setState({ selectedKeys: keys }),
                  }}
                />
              )}
            </Card>
          </TabPane>

          <TabPane tab="公式管理" key="formula">
            <Card
              title="选股公式"
              extra={<Button type="primary" icon="plus" onClick={() => this.openFormula(null)}>新增公式</Button>}
            >
              <div style={{ color: '#999', fontSize: 12, marginBottom: 12 }}>
                支持通达信常用语法与函数（MA/EMA/CROSS/REF/HHV/LLV/COUNT 等），用分号分隔多句，最后一条为真即命中。
              </div>
              <Table rowKey="_id" columns={formulaColumns} dataSource={formulas} size="small" pagination={false} />
            </Card>
          </TabPane>
        </Tabs>

        <Modal
          title={editId ? '编辑公式' : '新增公式'}
          visible={formulaModal}
          onOk={this.saveFormula}
          onCancel={() => this.setState({ formulaModal: false })}
          destroyOnClose
        >
          <FormulaForm
            key={formKey}
            initial={formInitial}
            wrappedComponentRef={ref => { this.formRef = ref; }}
          />
        </Modal>

        {/* 股票行情弹窗：K线图，默认日线 */}
        <Modal
          title={
            quoteStock ? (
              <div style={{ display: 'flex', alignItems: 'center', paddingRight: 40 }}>
                <span>
                  {quoteStock.name || quoteStock.code}
                  <span style={{ color: '#999', fontSize: 13, fontWeight: 'normal', marginLeft: 8 }}>
                    {quoteStock.code} · {quoteStock.market}
                  </span>
                </span>
                <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Button size="small" icon="left" disabled={quoteIndex <= 0} onClick={() => this.switchQuote(-1)}>上一个</Button>
                  <span style={{ color: '#999', fontSize: 12, minWidth: 48, textAlign: 'center' }}>
                    {quoteIndex + 1} / {hits.length}
                  </span>
                  <Button
                    size="small" icon="right"
                    disabled={quoteIndex >= hits.length - 1}
                    onClick={() => this.switchQuote(1)}
                  >
                    下一个
                  </Button>
                </span>
              </div>
            ) : '股票行情'
          }
          visible={quoteVisible}
          onCancel={this.closeQuote}
          footer={null}
          width={900}
          destroyOnClose
        >
          <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
            <Button.Group>
              {[{ k: 'minute', t: '分时' }, { k: 'day', t: '日线' }, { k: 'week', t: '周线' }, { k: 'month', t: '月线' }].map(p => (
                <Button key={p.k} type={quotePeriod === p.k ? 'primary' : 'default'} onClick={() => this.changePeriod(p.k)}>{p.t}</Button>
              ))}
            </Button.Group>
            {quoteStock && (
              <span style={{ color: '#666' }}>
                现价 <b style={{ color: '#f5222d', fontSize: 15 }}>{quoteStock.price == null ? '--' : Number(quoteStock.price).toFixed(2)}</b>
                <span style={{ marginLeft: 8 }} className={(quoteStock.changePercent > 0 ? 'up' : quoteStock.changePercent < 0 ? 'down' : '')}>
                  {quoteStock.changePercent == null ? '' : (quoteStock.changePercent > 0 ? '+' : '') + Number(quoteStock.changePercent).toFixed(2) + '%'}
                </span>
              </span>
            )}
            {quoteStock && (
              <Button
                size="small" icon="star" style={{ marginLeft: 'auto' }}
                loading={addingCode === quoteStock.code}
                disabled={watchingCodes.indexOf(quoteStock.code) !== -1}
                onClick={() => this.addOne(quoteStock)}
              >
                {watchingCodes.indexOf(quoteStock.code) !== -1 ? '已加自选' : '加入自选'}
              </Button>
            )}
          </div>
          <Spin spinning={quoteLoading}>
            {quoteData ? (quotePeriod === 'minute'
              ? <MinuteChart data={quoteData} />
              : <KLineChart data={quoteData} period={quotePeriod} />
            ) : (
              <div style={{ height: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999' }}>
                {quoteLoading ? '正在加载行情数据...' : '暂无行情数据'}
              </div>
            )}
          </Spin>
        </Modal>
      </div>
    );
  }
}

export default StockScreenerPage;
