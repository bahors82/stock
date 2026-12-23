import React, { Component } from 'react';
import { Layout } from 'antd';
import { connect } from 'react-redux';
import Sider from './Sider';
import Header from './Header';
import TagsView from './TagsView';

const { Content } = Layout;

// pure:false —— 确保 Router location 变化时 children(Switch)能透传更新，
// 否则 connect 的浅比较会缓存 children，导致点击菜单后页面内容不切换。
@connect(({ operate }) => ({ operate }), null, null, { pure: false })
export default class LayoutComp extends Component {
  toggle = collapsed => {
    this.props.dispatch({ type: 'operate/setCollapsed', bool: !collapsed });
  };

  render() {
    const { children, operate } = this.props;
    return (
      <Layout className="app-layout" style={{ minHeight: '100vh' }}>
        <Sider collapsed={operate.collapsed} />
        <Layout>
          <Header onClick={() => this.toggle(operate.collapsed)} />
          <TagsView />
          <Content style={{ margin: '16px', padding: 24, background: '#fff' }}>
            {children}
          </Content>
        </Layout>
      </Layout>
    );
  }
}
