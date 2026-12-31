/**
 * 个股详情：分时 / K线 / 五档盘口与逐笔 / 公司资料 + 自选操作（原生渲染）
 */
import React, { Component } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Dimensions,
} from 'react-native';
import { C } from '../theme';
import { get, post, del, pctColor, fmtNum, fmtPct, fmtAmount } from '../api';
import { Card, SectionHead, Pill, StateBox, LineChart, BarChart, CandleChart, TimelineChart, KlineChart } from '../ui';

const LS_SUBS = [
  { key: 'timeline', title: '分时' },
  { key: 'day', title: '日K' },
  { key: 'week', title: '周K' },
  { key: 'month', title: '月K' },
];

const W = Dimensions.get('window').width - 24;
const SUBS = [
  { key: 'timeline', title: '分时' },
  { key: 'day', title: '日K' },
  { key: 'week', title: '周K' },
  { key: 'month', title: '月K' },
  { key: 'book', title: '盘口' },
  { key: 'profile', title: '资料' },
];
const K_PERIODS = ['day', 'week', 'month'];
const isKPeriod = k => K_PERIODS.indexOf(k) >= 0;

export default class StockDetailPage extends Component {
  constructor(props) {
    super(props);
    this.state = {
      sub: 'timeline',
      period: 'day',
      quote: null,
      timeline: null,
      kline: null,
      details: [],
      profile: null,
      watchId: null,
      loading: true,
      error: '',
      watchBusy: false,
    };
    this.klineCache = {};
  }

  componentDidMount() {
    this.load();
  }

  componentWillReceiveProps(nextProps) {
    if (nextProps.landscape && !this.props.landscape
      && !isKPeriod(this.state.sub) && this.state.sub !== 'timeline') {
      this.loadSub('day');
    }
  }

  load = async () => {
    const code = this.props.stock.code;
    this.setState({ loading: true, error: '' });
    try {
      const [quote, watchList] = await Promise.all([
        get(`/operate/stock/quote?code=${code}`).catch(() => null),
        get('/operate/stock').catch(() => ({ list: [] })),
      ]);
      const mine = ((watchList && watchList.list) || []).find(x => x.code === code);
      this.setState({ quote, watchId: mine ? mine._id : null, loading: false });
      this.loadSub(this.state.sub);
    } catch (e) {
      this.setState({ loading: false, error: e.message });
    }
  };

  loadSub = async (sub) => {
    const code = this.props.stock.code;
    const market = this.props.stock.market || '';
    this.setState({ sub, error: '' });
    try {
      if (isKPeriod(sub)) {
        this.setState({ period: sub });
        if (this.klineCache[sub]) {
          this.setState({ kline: this.klineCache[sub] });
          return;
        }
        const days = sub === 'day' ? 180 : 365;
        const kl = await get(`/operate/stock/kline?code=${code}&market=${market}&period=${sub}&days=${days}`);
        this.klineCache[sub] = kl;
        if (this.state.sub === sub) this.setState({ kline: kl });
      } else if (sub === 'timeline') {
        const tasks = [this.state.timeline ? Promise.resolve(this.state.timeline) : get(`/operate/stock/timeline?code=${code}&market=${market}`)];
        if (!this.state.details.length) {
          tasks.push(get(`/operate/stock/details?code=${code}&market=${market}`).catch(() => []));
        }
        const res = await Promise.all(tasks);
        const patch = { timeline: res[0] };
        if (res.length > 1) patch.details = res[1] || [];
        this.setState(patch);
      } else if (sub === 'book') {
        const [quote, details] = await Promise.all([
          get(`/operate/stock/quote?code=${code}&market=${market}`).catch(() => null),
          get(`/operate/stock/details?code=${code}&market=${market}`).catch(() => []),
        ]);
        this.setState({ quote: quote || this.state.quote, details: details || [] });
      } else if (sub === 'profile' && !this.state.profile) {
        const pf = await get(`/operate/stock/profile?code=${code}&market=${market}`);
        this.setState({ profile: pf });
      }
    } catch (e) {
      this.setState({ error: e.message });
    }
  };

  toggleWatch = async () => {
    if (this.state.watchBusy) return;
    this.setState({ watchBusy: true });
    const st = this.props.stock;
    try {
      if (this.state.watchId) {
        await del('/operate/stock/' + this.state.watchId);
        this.setState({ watchId: null });
      } else {
        await post('/operate/stock/add', { code: st.code, name: st.name, market: st.market, group: '默认分组' });
        const w = await get('/operate/stock');
        const mine = ((w && w.list) || []).find(x => x.code === st.code);
        this.setState({ watchId: mine ? mine._id : 'added' });
      }
    } catch (e) {
      this.setState({ error: e.message });
    }
    this.setState({ watchBusy: false });
  };

  renderHeader() {
    const q = this.state.quote || {};
    const st = this.props.stock;
    const name = q.name || st.name || st.code;
    const price = q.price != null ? q.price : st.price;
    const pct = q.changePercent != null ? q.changePercent : st.changePercent;
    const chg = q.change != null ? q.change : st.change;
    const col = pctColor(pct);
    return (
      <View style={s.head}>
        <View style={s.headTop}>
          <TouchableOpacity style={s.backBtn} onPress={this.props.onClose}>
            <Text style={s.backText}>‹</Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{name}</Text>
            <Text style={s.code}>{st.code} · {q.market || st.market || ''}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {isKPeriod(this.state.sub) && this.props.onLandscape ? (
              <TouchableOpacity
                style={[s.watchBtn, { marginRight: 8 }]}
                onPress={() => this.props.onLandscape(true)}
              >
                <Text style={s.watchText}>⤢ 横屏</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[s.watchBtn, this.state.watchId ? s.watchBtnOn : null]}
              onPress={this.toggleWatch}
            >
              <Text style={[s.watchText, this.state.watchId ? s.watchTextOn : null]}>
                {this.state.watchId ? '★ 已自选' : '☆ 加自选'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={s.priceRow}>
          <Text style={[s.price, { color: col }]}>{price != null ? fmtNum(price) : '--'}</Text>
          <Text style={[s.chg, { color: col }]}>
            {chg != null ? (chg > 0 ? '+' : '') + fmtNum(chg) : '--'}  {fmtPct(pct, true)}
          </Text>
        </View>
      </View>
    );
  }

  renderQuotesGrid(wide) {
    const q = this.state.quote || {};
    const col = v => v == null ? C.text : pctColor(Number(v) - Number(q.preClose));
    const items = [
      ['今开', q.open, col(q.open)], ['最高', q.high, col(q.high)],
      ['最低', q.low, col(q.low)], ['昨收', q.preClose, C.text],
      ['成交量', q.volume ? fmtAmount(q.volume) : '--', C.text],
      ['成交额', q.amount ? fmtAmount(q.amount * 10000) : '--', C.text],
      ['换手', q.turnover != null ? q.turnover + '%' : '--', C.text],
      ['振幅', q.amplitude != null ? q.amplitude + '%' : '--', C.text],
    ];
    return (
      <View style={wide ? s.lsGrid : s.grid}>
        {items.map((it, i) => (
          <View key={i} style={wide ? s.lsGridItem : s.gridItem}>
            <Text style={s.gridLabel}>{it[0]}</Text>
            <Text style={[s.gridVal, { color: it[2] }]}>{it[1] == null ? '--' : it[1]}</Text>
          </View>
        ))}
      </View>
    );
  }

  renderBookPreview(wide) {
    const q = this.state.quote || {};
    const book = q.book || [];
    const bids = book.filter(x => x.side === 'bid').slice(0, 5);
    const asks = book.filter(x => x.side === 'ask').slice(0, 5).reverse();
    const pre = Number(q.preClose || 0);
    if (!bids.length && !asks.length) return null;
    const row = (tag, x, side) => (
      <View key={tag + side} style={s.miniRow}>
        <Text style={wide ? s.miniTagW : s.miniTag}>{tag}</Text>
        <Text style={[wide ? s.miniPriceW : s.miniPrice, { color: pctColor(x.price - pre) }]}>{fmtNum(x.price)}</Text>
        <Text style={wide ? s.miniVolW : s.miniVol}>{x.volume || 0}</Text>
      </View>
    );
    return (
      <Card>
        <View style={s.miniHead}>
          <Text style={s.miniCol}>卖盘</Text>
          <View style={s.miniSpacer} />
          <Text style={s.miniCol}>买盘</Text>
        </View>
        <View style={s.miniCols}>
          <View style={s.miniColBox}>
            {asks.map((x, i) => row('卖' + (asks.length - i), x, 'ask'))}
          </View>
          <View style={wide ? s.miniSepW : s.miniSep} />
          <View style={s.miniColBox}>
            {bids.map((x, i) => row('买' + (i + 1), x, 'bid'))}
          </View>
        </View>
      </Card>
    );
  }

  renderTimeline() {
    const tl = this.state.timeline;
    if (!tl) return <StateBox loading compact />;
    const q = this.state.quote || {};
    const pre = Number(tl.preClose || q.preClose || 0);
    const prices = (tl.prices || []).map(Number).filter(v => isFinite(v));
    const last = prices.length ? prices[prices.length - 1] : (q.price != null ? Number(q.price) : pre);
    const avgArr = (tl.avgPrices || []).filter(v => v != null && isFinite(Number(v))
      && Number(v) > pre * 0.5 && Number(v) < pre * 1.5);
    const avg = avgArr.length ? Number(avgArr[avgArr.length - 1]) : null;
    const pct = pre ? (last - pre) / pre * 100 : 0;
    const col = pctColor(pct);
    const qty = q.volume ? fmtAmount(q.volume) : '--';
    return (
      <View>
        <Card style={{ paddingHorizontal: 8, paddingTop: 10 }}>
          <View style={s.tlLegend}>
            <View style={s.tlDotWhite} />
            <Text style={s.tlLegendText}>价格</Text>
            <View style={s.tlDotGold} />
            <Text style={s.tlLegendText}>均价 {avg != null ? fmtNum(avg) : '--'}</Text>
            <Text style={[s.tlLegendLast, { color: col }]}>最新 {fmtNum(last)} {fmtPct(pct, true)}</Text>
          </View>
          <TimelineChart
            times={tl.times}
            prices={tl.prices}
            avgPrices={tl.avgPrices}
            volumes={tl.volumes}
            preClose={pre}
            width={W - 16}
            height={170}
            volHeight={48}
          />
          <View style={s.tlVolRow}>
            <Text style={s.tlVolText}>成交量 {qty}</Text>
            <Text style={s.tlVolText}>{tl.date || ''}</Text>
          </View>
        </Card>
        {this.renderQuotesGrid()}
        {this.renderBookPreview()}
        {this.renderTicks()}
      </View>
    );
  }

  renderTicks() {
    const list = this.state.details || [];
    if (!list.length) return null;
    return (
      <Card>
        <SectionHead title="分时成交" extra={<Text style={s.dim}>最近 {Math.min(10, list.length)} 笔</Text>} />
        <View style={s.bookHead}>
          <Text style={s.bookCol}>时间</Text>
          <Text style={[s.bookCol, { textAlign: 'right' }]}>成交价</Text>
          <Text style={[s.bookCol, { textAlign: 'right' }]}>手数</Text>
          <Text style={[s.bookCol, { width: 34, marginLeft: 8, textAlign: 'center', flex: 0 }]}>方向</Text>
        </View>
        {list.slice(0, 10).map((d, i) => (
          <View key={i} style={s.bookRow}>
            <Text style={s.bookLabel}>{d.time}</Text>
            <Text style={[s.bookPrice, { color: d.direction === 'B' ? C.red : C.green }]}>{fmtNum(d.price)}</Text>
            <Text style={s.bookVol}>{d.volume}</Text>
            <Text style={[s.dir, { color: d.direction === 'B' ? C.red : C.green }]}>{d.direction === 'B' ? '买' : '卖'}</Text>
          </View>
        ))}
      </Card>
    );
  }

  renderKline() {
    const kl = this.state.kline;
    const period = this.state.period;
    const title = period === 'day' ? '日K线' : period === 'week' ? '周K线' : '月K线';
    if (!kl || !kl.close || kl.close.length < 2) return <StateBox loading compact />;
    return (
      <Card style={{ padding: 10 }}>
        <KlineChart
          key={period}
          title={title}
          open={kl.open}
          close={kl.close}
          high={kl.high}
          low={kl.low}
          volume={kl.volume}
          dates={kl.dates}
          width={W - 24}
          height={196}
          volHeight={48}
          initialVisible={period === 'day' ? 42 : 36}
        />
      </Card>
    );
  }

  renderBook() {
    const q = this.state.quote || {};
    const book = q.book || [];
    const bids = book.filter(x => x.side === 'bid');
    const asks = book.filter(x => x.side === 'ask').reverse();
    const pre = Number(q.preClose || 0);
    return (
      <View>
        <Card>
          <SectionHead title="五档盘口" />
          <View style={s.bookHead}>
            <Text style={s.bookCol}>档位</Text>
            <Text style={[s.bookCol, { textAlign: 'right' }]}>价格</Text>
            <Text style={[s.bookCol, { textAlign: 'right' }]}>手数</Text>
          </View>
          {asks.map((x, i) => (
            <View key={'a' + i} style={s.bookRow}>
              <Text style={s.bookLabel}>卖{asks.length - i}</Text>
              <Text style={[s.bookPrice, { color: pctColor(x.price - pre) }]}>{fmtNum(x.price)}</Text>
              <Text style={s.bookVol}>{x.volume || 0}</Text>
            </View>
          ))}
          <View style={s.bookDivider} />
          {bids.map((x, i) => (
            <View key={'b' + i} style={s.bookRow}>
              <Text style={s.bookLabel}>买{i + 1}</Text>
              <Text style={[s.bookPrice, { color: pctColor(x.price - pre) }]}>{fmtNum(x.price)}</Text>
              <Text style={s.bookVol}>{x.volume || 0}</Text>
            </View>
          ))}
        </Card>

        <Card>
          <SectionHead title="逐笔成交" extra={<Text style={s.dim}>{this.state.details.length} 笔</Text>} />
          <View style={s.bookHead}>
            <Text style={s.bookCol}>时间</Text>
            <Text style={[s.bookCol, { textAlign: 'right' }]}>成交价</Text>
            <Text style={[s.bookCol, { textAlign: 'right' }]}>手数</Text>
            <Text style={[s.bookCol, { width: 34, marginLeft: 8, textAlign: 'center', flex: 0 }]}>方向</Text>
          </View>
          {this.state.details.slice(0, 60).map((d, i) => (
            <View key={i} style={s.bookRow}>
              <Text style={s.bookLabel}>{d.time}</Text>
              <Text style={[s.bookPrice, { color: d.direction === 'B' ? C.red : C.green }]}>{fmtNum(d.price)}</Text>
              <Text style={s.bookVol}>{d.volume}</Text>
              <Text style={[s.dir, d.direction === 'B' ? { color: C.red } : { color: C.green }]}>{d.direction === 'B' ? '买' : '卖'}</Text>
            </View>
          ))}
          {!this.state.details.length ? <StateBox compact empty="暂无逐笔明细" /> : null}
        </Card>
      </View>
    );
  }

  renderProfile() {
    const pf = this.state.profile;
    if (!pf) return <StateBox loading compact />;
    const co = pf.company || {};
    const fin = pf.finance || {};
    const val = pf.valuation || {};
    const boards = pf.boards && typeof pf.boards === 'object' ? pf.boards : {};
    const names = key => Array.isArray(boards[key]) ? boards[key].map(x => x && x.name).filter(Boolean) : [];
    const industries = names('industries');
    const concepts = names('concepts');
    const regions = names('regions');
    const indexes = names('indexes');
    const coreList = Array.isArray(pf.coreConcept)
      ? pf.coreConcept.filter(x => x && typeof x === 'object' && x.keyword)
      : [];
    const coreKeywords = coreList.map(x => x.keyword);
    const capText = v => (v == null || !isFinite(Number(v)) || Number(v) <= 0) ? '--' : Number(v).toFixed(2) + ' 亿';
    const amtText = v => (v == null || !isFinite(Number(v))) ? '--' : fmtAmount(Number(v));
    const numText = (v, suffix) => (v == null || !isFinite(Number(v))) ? '--' : Number(v).toFixed(2) + (suffix || '');
    const finRows = [
      ['财报期', fin.reportDate || '--'],
      ['营业收入', amtText(fin.revenue)],
      ['营收同比', numText(fin.revenueYoy, '%')],
      ['净利润', amtText(fin.netProfit)],
      ['净利同比', numText(fin.netProfitYoy, '%')],
      ['每股收益', numText(fin.eps)],
      ['净资产收益', numText(fin.roe, '%')],
      ['毛利率', numText(fin.grossMargin, '%')],
      ['资产负债率', numText(fin.debtRatio, '%')],
    ];
    return (
      <View>
        <Card>
          <SectionHead title="公司概况" />
          <Text style={s.pfName}>{co.fullName || co.name || pf.name || '--'}</Text>
          <View style={s.pfRow}><Text style={s.pfLabel}>证券类型</Text><Text style={s.pfVal}>{co.type || '--'}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>所属行业</Text><Text style={s.pfVal}>{industries.slice(0, 3).join(' / ') || co.industry || '--'}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>上市日期</Text><Text style={s.pfVal}>{co.listDate || '--'}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>注册资本</Text><Text style={s.pfVal}>{co.regCapital ? fmtAmount(Number(co.regCapital) * 10000) : '--'}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>员工人数</Text><Text style={s.pfVal}>{co.employeeNum ? co.employeeNum + ' 人' : '--'}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>核心概念</Text><Text style={s.pfVal}>{concepts.slice(0, 5).join('、') || coreKeywords.slice(0, 4).join('、') || '--'}</Text></View>
        </Card>
        <Card>
          <SectionHead title="估值与财务" />
          <View style={s.pfRow}><Text style={s.pfLabel}>市盈率 PE</Text><Text style={s.pfVal}>{numText(val.pe != null ? val.pe : this.state.quote && this.state.quote.pe)}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>市净率 PB</Text><Text style={s.pfVal}>{numText(val.pb != null ? val.pb : this.state.quote && this.state.quote.pb)}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>总市值</Text><Text style={s.pfVal}>{capText(val.totalCap != null ? val.totalCap : this.state.quote && this.state.quote.totalCap)}</Text></View>
          <View style={s.pfRow}><Text style={s.pfLabel}>流通市值</Text><Text style={s.pfVal}>{capText(val.floatCap != null ? val.floatCap : this.state.quote && this.state.quote.floatCap)}</Text></View>
          {finRows.map(([k, v]) => (
            <View key={k} style={s.pfRow}><Text style={s.pfLabel}>{k}</Text><Text style={s.pfVal}>{v}</Text></View>
          ))}
        </Card>
        {regions.length || indexes.length ? (
          <Card>
            <SectionHead title="所属板块" />
            {regions.length ? <View style={s.pfRow}><Text style={s.pfLabel}>地域板块</Text><Text style={s.pfVal}>{regions.slice(0, 4).join('、')}</Text></View> : null}
            {indexes.length ? <View style={s.pfRow}><Text style={s.pfLabel}>特色标签</Text><Text style={s.pfVal}>{indexes.slice(0, 5).join('、')}</Text></View> : null}
          </Card>
        ) : null}
        {coreList.length ? (
          <Card>
            <SectionHead title="核心题材" />
            {coreList.slice(0, 4).map((x, i) => (
              <View key={i} style={{ marginBottom: 9 }}>
                <Text style={s.pfTopic}>{x.keyword}</Text>
                <Text style={s.pfTopicContent}>{x.content || ''}</Text>
              </View>
            ))}
          </Card>
        ) : null}
      </View>
    );
  }

  /** 横屏全屏看盘：左侧大 K 线/分时，右侧五档盘口与逐笔 */
  renderLandscape() {
    const win = Dimensions.get('window');
    // RN 0.51 在 Android configChanges 旋转后 Dimensions 可能不交换宽高，取 max/min 即横屏宽高
    const W = Math.max(win.width, win.height);
    const H = Math.min(win.width, win.height);
    const rightW = 300;
    const leftW = Math.max(360, W - rightW);
    const chartW = leftW - 20;
    const { sub, period, kline, timeline, loading, error } = this.state;
    const q = this.state.quote || {};
    const st = this.props.stock;
    const name = q.name || st.name || st.code;
    const price = q.price != null ? q.price : st.price;
    const pct = q.changePercent != null ? q.changePercent : st.changePercent;
    const chg = q.change != null ? q.change : st.change;
    const col = pctColor(pct);
    const title = period === 'day' ? '日K线' : period === 'week' ? '周K线' : '月K线';
    const chartH = Math.max(240, Math.min(370, H - 400));
    const volH = Math.max(64, Math.min(96, chartH * 0.24));
    return (
      <View style={s.lsRoot}>
        <View style={s.lsBar}>
          <TouchableOpacity style={s.backBtn} onPress={this.props.onClose}>
            <Text style={s.backText}>‹</Text>
          </TouchableOpacity>
          <Text style={s.lsName}>{name}</Text>
          <Text style={s.lsCode}>{st.code}</Text>
          <View style={s.lsQuote}>
            <Text style={[s.lsPrice, { color: col }]}>{price != null ? fmtNum(price) : '--'}</Text>
            <Text style={[s.lsChg, { color: col }]}>
              {chg != null ? (chg > 0 ? '+' : '') + fmtNum(chg) : '--'} {fmtPct(pct, true)}
            </Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.lsTabs} contentContainerStyle={s.lsTabsInner}>
            {LS_SUBS.map(t => (
              <Pill key={t.key} text={t.title} active={sub === t.key} onPress={() => this.loadSub(t.key)} />
            ))}
          </ScrollView>
          <TouchableOpacity
            style={[s.watchBtn, this.state.watchId ? s.watchBtnOn : null]}
            onPress={this.toggleWatch}
          >
            <Text style={[s.watchText, this.state.watchId ? s.watchTextOn : null]}>
              {this.state.watchId ? '★ 自选' : '☆ 自选'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.lsExit}
            onPress={() => this.props.onLandscape && this.props.onLandscape(false)}
          >
            <Text style={s.lsExitText}>⤡ 竖屏</Text>
          </TouchableOpacity>
        </View>
        {loading ? <StateBox loading /> : error ? <StateBox error={error} onRetry={this.load} /> : (
          <View style={s.lsBody}>
            <View style={{ width: leftW, paddingHorizontal: 10, paddingTop: 6 }}>
              {sub === 'timeline' ? (
                timeline ? (
                  <TimelineChart
                    times={timeline.times}
                    prices={timeline.prices}
                    avgPrices={timeline.avgPrices}
                    volumes={timeline.volumes}
                    preClose={Number(timeline.preClose || q.preClose || 0)}
                    width={chartW}
                    height={chartH}
                    volHeight={volH}
                  />
                ) : <StateBox loading compact />
              ) : isKPeriod(sub) ? (
                kline && kline.close && kline.close.length >= 2 ? (
                  <KlineChart
                    key={'ls-' + period}
                    wide
                    maxSlot={56}
                    title={title}
                    open={kline.open}
                    close={kline.close}
                    high={kline.high}
                    low={kline.low}
                    volume={kline.volume}
                    dates={kline.dates}
                    width={chartW}
                    height={chartH}
                    volHeight={volH}
                    initialVisible={64}
                  />
                ) : <StateBox loading compact />
              ) : <StateBox compact empty="横屏支持分时与 K 线" />}
              {this.renderQuotesGrid(true)}
            </View>
            <ScrollView style={{ width: rightW }} contentContainerStyle={s.lsSide}>
              {this.renderBookPreview(true)}
              {this.renderTicks()}
            </ScrollView>
          </View>
        )}
      </View>
    );
  }

  render() {
    const { sub, loading, error } = this.state;
    const klineMode = isKPeriod(sub);
    if (this.props.landscape) return this.renderLandscape();
    return (
      <View style={s.root}>
        {this.renderHeader()}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, height: 50 }} contentContainerStyle={s.tabs}>
          {SUBS.map(t => (
            <Pill key={t.key} text={t.title} active={sub === t.key} onPress={() => this.loadSub(t.key)} />
          ))}
        </ScrollView>
        {loading ? (
          <ScrollView style={s.body} contentContainerStyle={s.content}><StateBox loading /></ScrollView>
        ) : error ? (
          <ScrollView style={s.body} contentContainerStyle={s.content}><StateBox error={error} onRetry={this.load} /></ScrollView>
        ) : klineMode ? (
          <View style={s.body}>
            <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
              {this.renderKline()}
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={s.content}>
              {this.renderQuotesGrid()}
            </ScrollView>
          </View>
        ) : (
          <ScrollView style={s.body} contentContainerStyle={s.content}>
            {sub === 'timeline' ? this.renderTimeline() :
              sub === 'book' ? this.renderBook() : this.renderProfile()}
          </ScrollView>
        )}
      </View>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  head: { backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10 },
  headTop: { flexDirection: 'row', alignItems: 'center' },
  backBtn: { width: 34, height: 34, justifyContent: 'center', marginRight: 4 },
  backText: { color: C.gold, fontSize: 28, fontWeight: '300' },
  name: { color: C.text, fontSize: 16, fontWeight: '700' },
  code: { color: C.dim, fontSize: 10, marginTop: 2 },
  watchBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7, borderWidth: 1, borderColor: C.gold },
  watchBtnOn: { backgroundColor: C.goldSoft },
  watchText: { color: C.gold, fontSize: 11, fontWeight: '600' },
  watchTextOn: { color: C.gold },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8, paddingLeft: 38 },
  price: { fontSize: 28, fontWeight: '800' },
  chg: { fontSize: 13, fontWeight: '600', marginLeft: 12 },
  tabs: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 9 },
  body: { flex: 1 },
  content: { paddingHorizontal: 12, paddingBottom: 24 },
  chartTitle: { color: C.sub, fontSize: 11, marginBottom: 8 },
  chartSub: { color: C.dim, fontSize: 10, marginTop: 10, marginBottom: 5 },
  axisRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  axisVal: { color: C.dim, fontSize: 10 },
  axisTime: { color: C.dim, fontSize: 9 },
  tlLegend: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingBottom: 6 },
  tlDotWhite: { width: 7, height: 7, borderRadius: 2, backgroundColor: '#F3F5F9', marginRight: 4 },
  tlDotGold: { width: 7, height: 7, borderRadius: 2, backgroundColor: C.gold, marginLeft: 10, marginRight: 4 },
  tlLegendText: { color: C.sub, fontSize: 10 },
  tlLegendLast: { fontSize: 11, fontWeight: '700', marginLeft: 'auto' },
  tlVolRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 44, marginTop: 2 },
  tlVolText: { color: C.dim, fontSize: 9 },
  miniHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  miniCol: { color: C.sub, fontSize: 11, fontWeight: '700' },
  miniSpacer: { flex: 1 },
  miniCols: { flexDirection: 'row' },
  miniColBox: { flex: 1 },
  miniSep: { width: 1, backgroundColor: C.line, marginHorizontal: 8 },
  miniRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  miniTag: { width: 30, fontSize: 10, color: C.sub, fontWeight: '600' },
  miniPrice: { flex: 1, fontSize: 11, fontWeight: '600', textAlign: 'right' },
  miniVol: { width: 56, fontSize: 10, color: C.sub, textAlign: 'right' },
  miniTagW: { width: 26, fontSize: 10, color: C.sub, fontWeight: '600' },
  miniPriceW: { flex: 1, fontSize: 11, fontWeight: '600', textAlign: 'right' },
  miniVolW: { width: 36, fontSize: 10, color: C.sub, textAlign: 'right' },
  miniSepW: { width: 1, backgroundColor: C.line, marginHorizontal: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  gridItem: {
    width: '23%', marginRight: '2%', marginBottom: 6,
    backgroundColor: C.card, borderRadius: 8, borderWidth: 1, borderColor: C.line,
    paddingVertical: 8, alignItems: 'center',
  },
  gridLabel: { color: C.dim, fontSize: 10 },
  gridVal: { color: C.text, fontSize: 12, fontWeight: '600', marginTop: 3 },
  bookHead: { flexDirection: 'row', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: C.line },
  bookCol: { color: C.dim, fontSize: 10, flex: 1 },
  bookRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  bookLabel: { color: C.sub, fontSize: 11, flex: 1 },
  bookPrice: { color: C.text, fontSize: 12, fontWeight: '600', flex: 1, textAlign: 'right' },
  bookVol: { color: C.text, fontSize: 11, flex: 1, textAlign: 'right' },
  dir: { fontSize: 11, width: 34, marginLeft: 8, textAlign: 'center' },
  bookDivider: { height: 6, backgroundColor: C.bgDeep, marginVertical: 4 },
  dim: { color: C.dim, fontSize: 10 },
  pfName: { color: C.text, fontSize: 14, fontWeight: '700', marginBottom: 8 },
  pfRow: { flexDirection: 'row', paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: C.line },
  pfLabel: { color: C.dim, fontSize: 11, width: 82 },
  pfVal: { color: C.sub, fontSize: 11, flex: 1 },
  pfTopic: { color: C.gold, fontSize: 12, fontWeight: '700', marginBottom: 3 },
  pfTopicContent: { color: C.sub, fontSize: 11, lineHeight: 17 },
  lsRoot: { flex: 1, backgroundColor: C.bgDeep },
  lsBar: {
    height: 48, flexDirection: 'row', alignItems: 'center',
    backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line,
    paddingHorizontal: 10,
  },
  lsName: { color: C.text, fontSize: 16, fontWeight: '700', marginLeft: 2 },
  lsCode: { color: C.dim, fontSize: 11, marginLeft: 8 },
  lsQuote: { flexDirection: 'row', alignItems: 'baseline', marginLeft: 18 },
  lsPrice: { fontSize: 20, fontWeight: '800' },
  lsChg: { fontSize: 12, fontWeight: '600', marginLeft: 8 },
  lsTabs: { flex: 1, height: 44, marginLeft: 24 },
  lsTabsInner: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  lsExit: {
    paddingHorizontal: 12, paddingVertical: 7, marginLeft: 10,
    borderRadius: 7, borderWidth: 1, borderColor: C.gold, backgroundColor: C.goldSoft,
  },
  lsExitText: { color: C.gold, fontSize: 12, fontWeight: '700' },
  lsBody: { flex: 1, flexDirection: 'row' },
  lsSide: { padding: 10, paddingBottom: 24 },
  lsGrid: { flexDirection: 'row', marginTop: 6 },
  lsGridItem: {
    width: '11.5%', marginRight: '1.5%',
    backgroundColor: C.card, borderRadius: 8, borderWidth: 1, borderColor: C.line,
    paddingVertical: 6, alignItems: 'center',
  },
});
