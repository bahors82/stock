import React, { Component } from 'react';
import { Layout, Menu, Icon } from 'antd';
import { Link } from 'dva/router';
import { connect } from 'react-redux';
import { getTree } from '../../services/menu';

const { Sider } = Layout;
const { SubMenu } = Menu;

@connect(({ menu, operate }) => ({ menu, operate }))
export default class SiderComp extends Component {

  componentDidMount() {
    this.props.dispatch({ type: 'menu/getMenu' });
    this.props.dispatch({ type: 'user/info' });
    this.props.dispatch({ type: 'user/privileges' });
  }

  renderMenu = nodes => nodes.map(node => {
    const label = (
      <span>
        {node.icon && <Icon type={node.icon} />}
        <span style={{ marginLeft: 8 }}>{node.name}</span>
      </span>
    );
    if (node.children && node.children.length) {
      return <SubMenu key={node._id} title={label}>{this.renderMenu(node.children)}</SubMenu>;
    }
    return (
      <Menu.Item key={node._id}>
        {node.link ? <Link to={node.link}>{label}</Link> : label}
      </Menu.Item>
    );
  });

  render() {
    const { menu, operate } = this.props;
    const tree = getTree(menu.list || []);
    return (
      <Sider trigger={null} collapsible collapsed={operate.collapsed} theme="dark" width={220}>
        <div style={{ height: 64, lineHeight: '64px', textAlign: 'center', color: '#fff', fontSize: 18, fontWeight: 600 }}>
          {operate.collapsed ? '简' : '简易框架'}
        </div>
        <Menu mode="inline" theme="dark" style={{ borderRight: 0 }}>
          {this.renderMenu(tree)}
        </Menu>
      </Sider>
    );
  }
}
