import React, { Component } from 'react';
import { Card, Col, Row, Spin, Tag, Tooltip, Table, Icon } from 'antd';
import * as api from '../../services/stock';

// 个股资料面板：行业 / 板块 / 概念 / 财务 / 估值
// 数据来源：东方财富 F10 + 主要财务指标 + 板块行情，腾讯行情估值

// 金额：元 → 亿 / 万
function fmtMoney(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  const abs = Math.abs(n);
  if (abs >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(1)}万`;
  return n.toFixed(0);
}

// 百分比（带正负号）
function fmtPct(v, digits = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

// 涨跌配色：涨红跌绿（A股习惯）
function dirColor(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return '#999';
  return n > 0 ? '#f5222d' : '#52c41a';
}

function fmtNum(v, digits = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toFixed(digits);
}

// 单个指标（标签 + 数值）
const Metric = ({ label, value, color, tip }) => {
  const content = (
    <div>
      <div style={{ color: '#999', fontSize: 12 }}>{label}</div>
      <div style={{ color: color || '#333', fontSize: 14, fontWeight: 600, marginTop: 2 }}>{value}</div>
    </div>
  );
  if (!tip) return content;
  return <Tooltip title={tip}>{content}</Tooltip>;
};

export default class StockProfile extends Component {
  state = {
    loading: true,
    data: null,
    err: null,
    showAllConcepts: false,
    showAllIndexes: false,
  };

  componentDidMount() {
    this.load();
  }

  componentWillUnmount() {
    this.seq = (this.seq || 0) + 1;
  }

  load = async () => {
    const { code, market } = this.props;
    if (!code) return;
    const seq = (this.seq || 0) + 1;
    this.seq = seq;
    this.setState({ loading: true, err: null });
    try {
      const { data } = await api.stockProfile({ code, market });
      if (seq !== this.seq) return;
      if (data.code === 1) {
        this.setState({ data: data.data, loading: false });
      } else {
        this.setState({ loading: false, err: data.msg || '资料加载失败' });
      }
    } catch (e) {
      if (seq === this.seq) this.setState({ loading: false, err: '资料加载失败' });
    }
  };

  // 板块标签：涨红跌绿，hover 显示入选理由
  renderBoardTag = b => {
    const color = b.changePercent == null ? 'default' : (b.changePercent > 0 ? 'red' : b.changePercent < 0 ? 'green' : 'default');
    const tip = (
      <div style={{ maxWidth: 260 }}>
        <div><b>{b.name}</b>{b.changePercent != null ? `　${fmtPct(b.changePercent)}` : ''}</div>
        {b.leader ? <div style={{ marginTop: 4 }}>领涨股：{b.leader} {b.leaderCode}</div> : null}
        {b.mainInflow != null ? <div>主力净流入：{fmtMoney(b.mainInflow)}</div> : null}
        {b.reason ? <div style={{ marginTop: 4, color: '#999' }}>{b.reason}</div> : null}
      </div>
    );
    return (
      <Tooltip key={b.name + (b.code || '')} title={tip}>
        <Tag color={color} style={{ marginBottom: 4 }}>
          {b.name}{b.changePercent != null ? ` ${fmtPct(b.changePercent)}` : ''}
        </Tag>
      </Tooltip>
    );
  };

  renderBoardGroup = (title, list, expandKey) => {
    if (!list || !list.length) return null;
    const expanded = expandKey === 'indexes' ? this.state.showAllIndexes : true;
    const limit = expandKey === 'indexes' ? 8 : list.length;
    const shown = expanded ? list : list.slice(0, limit);
    return (
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>
          {title}<span style={{ color: '#bbb', marginLeft: 4 }}>({list.length})</span>
        </div>
        <div>
          {shown.map(this.renderBoardTag)}
          {list.length > limit ? (
            <a
              style={{ marginLeft: 4, fontSize: 12 }}
              onClick={() => this.setState({ [expandKey]: !expanded })}
            >
              {expanded ? '收起' : `展开全部 ${list.length} 个`}
            </a>
          ) : null}
        </div>
      </div>
    );
  };

  render() {
    const { loading, data, err, showAllConcepts } = this.state;
    if (err) {
      return (
        <Card title={<span><Icon type="profile" />个股资料</span>}>
          <div style={{ color: '#f5222d', padding: '12px 0' }}>{err}</div>
        </Card>
      );
    }
    if (!data) {
      return (
        <Card title={<span><Icon type="profile" />个股资料</span>}>
          <Spin spinning tip="正在加载个股资料...">
            <div style={{ height: 80 }} />
          </Spin>
        </Card>
      );
    }

    const ind = data.industry || {};
    const company = data.company || {};
    const val = data.valuation || {};
    const fin = data.finance || {};
    const boards = data.boards || {};
    const concepts = boards.concepts || [];
    const shownConcepts = showAllConcepts ? concepts : concepts.slice(0, 8);
    const history = data.financeHistory || [];
    // 行业链可能出现同名层级（如二级=三级），连续重复只保留一个
    const emChain = (ind.em || []).filter((x, i, arr) => i === 0 || x !== arr[i - 1]);

    const financeColumns = [
      { title: '报告期', dataIndex: 'reportDate', width: 92 },
      {
        title: '营业总收入', dataIndex: 'revenue', width: 96, align: 'right',
        render: v => fmtMoney(v),
      },
      {
        title: '营收同比', dataIndex: 'revenueYoy', width: 88, align: 'right',
        render: v => <span style={{ color: dirColor(v) }}>{fmtPct(v)}</span>,
      },
      {
        title: '归母净利', dataIndex: 'netProfit', width: 92, align: 'right',
        render: v => fmtMoney(v),
      },
      {
        title: '净利同比', dataIndex: 'netProfitYoy', width: 88, align: 'right',
        render: v => <span style={{ color: dirColor(v) }}>{fmtPct(v)}</span>,
      },
      {
        title: '每股收益', dataIndex: 'eps', width: 82, align: 'right',
        render: v => fmtNum(v, 3),
      },
      {
        title: 'ROE', dataIndex: 'roe', width: 72, align: 'right',
        render: v => <span style={{ color: dirColor(v) }}>{fmtNum(v)}%</span>,
      },
    ];

    return (
      <Card
        title={<span><Icon type="profile" />个股资料</span>}
        extra={
          <span style={{ color: '#999', fontSize: 12 }}>
            {data.name}（{data.market}{data.code}）· 行业 / 板块 / 概念 / 财务 · 数据来源：东方财富 F10、腾讯行情
          </span>
        }
      >
        <Spin spinning={loading} tip="正在加载个股资料...">
          {/* 行业与概念速览 */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>行业分类</div>
            <div>
              {(emChain || []).map((x, i) => (
                <Tag key={`${x}-${i}`} color={i === 0 ? 'blue' : 'default'} style={{ marginBottom: 4 }}>{x}</Tag>
              ))}
              {ind.csrcName ? <Tag style={{ marginBottom: 4 }}>证监会行业：{ind.csrcName}</Tag> : null}
              {ind.province ? <Tag style={{ marginBottom: 4 }}>{ind.province}</Tag> : null}
            </div>
            {concepts.length ? (
              <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>
                  概念题材<span style={{ color: '#bbb', marginLeft: 4 }}>({concepts.length})</span>
                </div>
                <div>
                  {shownConcepts.map(this.renderBoardTag)}
                  {concepts.length > 8 ? (
                    <a
                      style={{ marginLeft: 4, fontSize: 12 }}
                      onClick={() => this.setState({ showAllConcepts: !showAllConcepts })}
                    >
                      {showAllConcepts ? '收起' : `展开全部 ${concepts.length} 个`}
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <Row gutter={[16, 16]}>
            {/* 公司概况 */}
            <Col span={8}>
              <Card size="small" title={<span style={{ fontSize: 13 }}>公司概况</span>} bodyStyle={{ padding: 12 }}>
                <Row gutter={[8, 8]}>
                  <Col span={12}><Metric label="所属行业" value={(ind.em || []).join(' / ') || '-'} /></Col>
                  <Col span={12}><Metric label="证监会行业" value={ind.csrcName || '-'} /></Col>
                  <Col span={12}><Metric label="上市日期" value={company.listDate || '-'} /></Col>
                  <Col span={12}><Metric label="发行价" value={company.issuePrice != null ? `${company.issuePrice}元` : '-'} /></Col>
                  <Col span={12}><Metric label="注册资本" value={company.regCapital ? `${(Number(company.regCapital) / 10000).toFixed(2)}亿` : '-'} /></Col>
                  <Col span={12}><Metric label="员工人数" value={company.employeeNum != null ? `${company.employeeNum}人` : '-'} /></Col>
                  <Col span={24}>
                    <Metric
                      label="证券类型 / 交易所"
                      value={`${company.type || '-'} ${company.market || ''}`.trim()}
                    />
                  </Col>
                </Row>
              </Card>
            </Col>

            {/* 估值指标 */}
            <Col span={8}>
              <Card size="small" title={<span style={{ fontSize: 13 }}>估值与交易</span>} bodyStyle={{ padding: 12 }}>
                <Row gutter={[8, 8]}>
                  <Col span={12}>
                    <Metric label="市盈率(TTM)" value={val.pe != null ? fmtNum(val.pe) : '-'} tip="亏损股为负值" />
                  </Col>
                  <Col span={12}>
                    <Metric label="市净率" value={val.pb != null ? fmtNum(val.pb) : '-'} />
                  </Col>
                  <Col span={12}>
                    <Metric label="总市值" value={val.totalCap != null ? `${fmtNum(val.totalCap)}亿` : '-'} />
                  </Col>
                  <Col span={12}>
                    <Metric label="流通市值" value={val.floatCap != null ? `${fmtNum(val.floatCap)}亿` : '-'} />
                  </Col>
                  <Col span={12}>
                    <Metric label="换手率" value={val.turnover != null ? `${fmtNum(val.turnover)}%` : '-'} />
                  </Col>
                  <Col span={12}>
                    <Metric label="量比" value={val.volumeRatio != null ? fmtNum(val.volumeRatio) : '-'} />
                  </Col>
                </Row>
              </Card>
            </Col>

            {/* 财务摘要 */}
            <Col span={8}>
              <Card
                size="small"
                title={<span style={{ fontSize: 13 }}>财务摘要</span>}
                extra={fin.reportDate ? <span style={{ color: '#999', fontSize: 12 }}>{fin.reportDate}</span> : null}
                bodyStyle={{ padding: 12 }}
              >
                <Row gutter={[8, 8]}>
                  <Col span={12}>
                    <Metric label="营业总收入" value={fmtMoney(fin.revenue)} />
                  </Col>
                  <Col span={12}>
                    <Metric
                      label="营收同比"
                      value={fin.revenueYoy != null ? fmtPct(fin.revenueYoy) : '-'}
                      color={dirColor(fin.revenueYoy)}
                    />
                  </Col>
                  <Col span={12}>
                    <Metric label="归母净利" value={fmtMoney(fin.netProfit)} />
                  </Col>
                  <Col span={12}>
                    <Metric
                      label="净利同比"
                      value={fin.netProfitYoy != null ? fmtPct(fin.netProfitYoy) : '-'}
                      color={dirColor(fin.netProfitYoy)}
                    />
                  </Col>
                  <Col span={8}>
                    <Metric label="每股收益" value={fin.eps != null ? fmtNum(fin.eps, 3) : '-'} />
                  </Col>
                  <Col span={8}>
                    <Metric label="每股净资产" value={fin.bps != null ? fmtNum(fin.bps, 3) : '-'} />
                  </Col>
                  <Col span={8}>
                    <Metric
                      label="加权ROE"
                      value={fin.roe != null ? `${fmtNum(fin.roe)}%` : '-'}
                      color={dirColor(fin.roe)}
                    />
                  </Col>
                  <Col span={8}>
                    <Metric label="毛利率" value={fin.grossMargin != null ? `${fmtNum(fin.grossMargin)}%` : '-'} />
                  </Col>
                  <Col span={8}>
                    <Metric label="净利率" value={fin.netMargin != null ? `${fmtNum(fin.netMargin)}%` : '-'} />
                  </Col>
                  <Col span={8}>
                    <Metric label="资产负债率" value={fin.debtRatio != null ? `${fmtNum(fin.debtRatio)}%` : '-'} />
                  </Col>
                </Row>
              </Card>
            </Col>
          </Row>

          {/* 所属板块 */}
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>所属板块</div>
            <Row gutter={16}>
              <Col span={12}>
                {this.renderBoardGroup('行业板块', boards.industries, 'industries')}
                {this.renderBoardGroup('地域板块', boards.regions, 'regions')}
                {this.renderBoardGroup('指数成分 / 交易特征', boards.indexes, 'indexes')}
              </Col>
              <Col span={12}>
                <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>
                  财务趋势（近 {history.length} 期）
                </div>
                <Table
                  rowKey="reportDateISO"
                  size="small"
                  columns={financeColumns}
                  dataSource={history}
                  pagination={false}
                  scroll={{ x: 600, y: 180 }}
                />
              </Col>
            </Row>
          </div>

          {/* 核心题材 */}
          {data.coreConcept && data.coreConcept.length ? (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>核心题材</div>
              {data.coreConcept.slice(0, 4).map((c, i) => (
                <div key={i} style={{ marginBottom: 6, lineHeight: 1.7 }}>
                  <Tag color="blue" style={{ marginRight: 8 }}>{c.keyword}</Tag>
                  <span style={{ color: '#666', fontSize: 12 }}>
                    {c.content.length > 160 ? `${c.content.slice(0, 160)}…` : c.content}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </Spin>
      </Card>
    );
  }
}
