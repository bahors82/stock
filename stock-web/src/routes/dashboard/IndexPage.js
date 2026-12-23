import React, { Component } from 'react';
import { Card, Row, Col, Statistic, Icon } from 'antd';
import { connect } from 'react-redux';
import * as api from '../../services/stock';

@connect(({ user }) => ({ user }))
export default class IndexPage extends Component {
  state = { stockCount: 0 };

  componentDidMount() {
    this.loadStockCount();
  }

  loadStockCount = async () => {
    try {
      const { data } = await api.getAll({ page: 0, size: 1 });
      if (data.code === 1) this.setState({ stockCount: data.data.total });
    } catch (e) {
      // 数量展示失败不影响首页
    }
  };

  goMonitor = () => {
    if (this.props.history) this.props.history.push('/stock/monitor');
  };

  render() {
    const { user } = this.props;
    return (
      <div>
        <div className="page-title">首页</div>
        <Card>
          <h2>欢迎使用简易框架</h2>
          <p>当前登录：{user.info && user.info.realname || user.info.username}（角色：{user.info.roleName || user.info.role}）</p>
          <p>这是一个保留了菜单、权限骨架的精简项目示例。</p>
        </Card>
        <Row gutter={16} style={{ marginTop: 16 }}>
          <Col span={8}>
            <Card hoverable onClick={this.goMonitor} style={{ cursor: 'pointer' }}>
              <Statistic
                title="股票数量"
                value={this.state.stockCount}
                prefix={<Icon type="line-chart" />}
                suffix="只"
              />
            </Card>
          </Col>
          <Col span={8}><Card><Statistic title="菜单数量" value={8} prefix={<Icon type="menu" />} /></Card></Col>
          <Col span={8}><Card><Statistic title="权限项" value={9} prefix={<Icon type="safety-certificate" />} /></Card></Col>
        </Row>
      </div>
    );
  }
}
