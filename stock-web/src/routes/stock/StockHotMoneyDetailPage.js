import React, { Component } from 'react';
import { Button, Card, Col, Row, Spin, Table, Tag, Icon, Radio, message } from 'antd';
import * as api from '../../services/stock';
import { readQuery, withQuery } from '../../utils/nav';
import { fmtDate, fmtAmount, degreeColor, TAG_COLOR, buildDetailColumns } from '../../utils/hotmoney';

// 游资介入明细：作为项目内的一个独立标签页打开
// 路由：/stock/hotmoney/detail?name=xxx&days=20
export default class StockHotMoneyDetailPage extends Component {
  state = {
    loading: true,
    err: null,
    data: null,
    name: '',
    days: 20,
  };

  componentDidMount() {
    const q = readQuery(this.props.location);
    const name = q.name || '';
    const days = Math.min(60, Math.max(5, Number(q.days) || 20));
    this.setState({ name, days }, () => this.load());
  }

  componentWillUnmount() {
    this.seq = (this.seq || 0) + 1;
  }

  load = async () => {
    const { name, days } = this.state;
    if (!name) {
      this.setState({ loading: false, err: '未指定游资名称' });
      return;
    }
    const seq = (this.seq || 0) + 1;
    this.seq = seq;
    this.setState({ loading: true, err: null });
    try {
      const { data } = await api.hotMoneyDetail({ name, days });
      if (seq !== this.seq) return;
      if (data.code === 1) {
        this.setState({ data: data.data, loading: false });
      } else {
        this.setState({ loading: false });
        message.error(data.msg || '明细获取失败');
      }
    } catch (e) {
      if (seq === this.seq) {
        this.setState({ loading: false });
        message.error('明细获取失败');
      }
    }
  };

  // 切换回溯天数：同步到 URL，便于刷新/分享保持状态
  changeDays = days => {
    const { name } = this.state;
    this.setState({ days });
    this.props.history.replace(withQuery('/stock/hotmoney/detail', { name, days }));
    this.load();
  };

  // 返回游资追踪列表
  goBack = () => {
    this.props.history.push('/stock/hotmoney');
  };

  // 个股跳转 K 线
  goKline = record => {
    this.props.history.push(withQuery(`/stock/kline/${record.market}/${record.code}`, {
      from: '/stock/hotmoney/detail',
      hotName: this.state.name,
      hotDays: this.state.days,
      name: record.name,
      price: record.price,
      changePercent: record.changePercent,
    }));
  };

  render() {
    const { loading, err, data, name, days } = this.state;
    const stats = data && data.stats;

    return (
      <div>
        <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <Button icon="arrow-left" onClick={this.goBack}>返回游资追踪</Button>
          <span style={{ fontSize: 18, fontWeight: 600 }}>{name}</span>
          {data && <Tag color={TAG_COLOR[data.tag] || 'default'}>{data.tag}</Tag>}
          <span style={{ color: '#999', fontSize: 12 }}>
            数据区间 {fmtDate(data && data.from)} ~ {fmtDate(data && data.to)}
          </span>
          <Radio.Group value={days} onChange={e => this.changeDays(e.target.value)} size="small">
            <Radio.Button value={10}>近10日</Radio.Button>
            <Radio.Button value={20}>近20日</Radio.Button>
            <Radio.Button value={40}>近40日</Radio.Button>
          </Radio.Group>
          <Button icon="reload" onClick={() => this.load()}>刷新</Button>
        </div>

        {data && data.desc && (
          <div style={{ marginBottom: 12, color: '#888', fontSize: 12 }}>{data.desc}</div>
        )}

        {loading && !data && <Spin tip="正在加载介入明细..." />}
        {err && <div style={{ color: '#f5222d', padding: '20px 0' }}>{err}</div>}

        {stats && (
          <Row gutter={10} style={{ marginBottom: 12 }}>
            <Col span={4}>
              <div style={{ background: '#fafafa', padding: '8px 12px', borderRadius: 4 }}>
                <div style={{ color: '#999', fontSize: 12 }}>介入个股</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{stats.stockCount}</div>
              </div>
            </Col>
            <Col span={4}>
              <div style={{ background: '#fafafa', padding: '8px 12px', borderRadius: 4 }}>
                <div style={{ color: '#999', fontSize: 12 }}>介入笔数</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{stats.tradeCount}</div>
              </div>
            </Col>
            <Col span={4}>
              <div style={{ background: '#fafafa', padding: '8px 12px', borderRadius: 4 }}>
                <div style={{ color: '#999', fontSize: 12 }}>净买入</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: stats.netBuy > 0 ? '#f5222d' : '#52c41a' }}>
                  {fmtAmount(stats.netBuy)}
                </div>
              </div>
            </Col>
            <Col span={4}>
              <div style={{ background: '#fafafa', padding: '8px 12px', borderRadius: 4 }}>
                <div style={{ color: '#999', fontSize: 12 }}>平均介入度</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: degreeColor(stats.avgDegree) }}>
                  {stats.avgDegree == null ? '-' : `${stats.avgDegree}%`}
                </div>
              </div>
            </Col>
            <Col span={4}>
              <div style={{ background: '#fafafa', padding: '8px 12px', borderRadius: 4 }}>
                <div style={{ color: '#999', fontSize: 12 }}>最高介入度</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: degreeColor(stats.maxDegree) }}>
                  {stats.maxDegree == null ? '-' : `${stats.maxDegree}%`}
                </div>
              </div>
            </Col>
            <Col span={4}>
              <div style={{ background: '#fafafa', padding: '8px 12px', borderRadius: 4 }}>
                <div style={{ color: '#999', fontSize: 12 }}>活跃天数</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{stats.dayCount}</div>
              </div>
            </Col>
          </Row>
        )}

        <Card
          title={<span><Icon type="user" /> {name} · 介入明细</span>}
          extra={<span style={{ color: '#999', fontSize: 12 }}>介入度 = 席位净买入额 / 该股当日总成交额</span>}
        >
          {loading && <Spin tip="正在加载介入明细..." />}
          {data && (
            <Table
              rowKey={(r, i) => `${r.date}-${r.code}-${r.dept}-${i}`}
              size="small"
              columns={buildDetailColumns(this.goKline)}
              dataSource={data.list}
              pagination={{ pageSize: 20, size: 'small', showTotal: t => `共 ${t} 条` }}
              scroll={{ x: 1400 }}
            />
          )}
        </Card>

        <div style={{ marginTop: 8, color: '#bbb', fontSize: 12 }}>
          提示：点击个股名称可跳转该股 K 线图；介入时点由涨停池的首封板时间还原，非涨停股显示「—」。
        </div>
      </div>
    );
  }
}
