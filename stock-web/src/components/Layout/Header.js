import React from 'react';
import { Icon, Dropdown, Menu } from 'antd';
import { connect } from 'react-redux';
import { appName } from '../../utils/config';

@connect(({ user }) => ({ user }))
export default class Header extends React.Component {
  handleClick = ({ key }) => {
    if (key === 'logout') {
      this.props.dispatch({ type: 'user/toLogOut' });
    }
  };

  render() {
    const { onClick, user } = this.props;
    const menu = (
      <Menu onClick={this.handleClick}>
        <Menu.Item key="logout"><Icon type="logout" /> 退出登录</Menu.Item>
      </Menu>
    );
    return (
      <div style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <Icon type="menu-fold" onClick={onClick} style={{ fontSize: 18, cursor: 'pointer', marginRight: 16 }} />
          <span style={{ fontSize: 18, fontWeight: 600 }}>{appName}</span>
        </div>
        <Dropdown overlay={menu}>
          <span style={{ cursor: 'pointer' }}>
            <Icon type="user" /> {user.info && (user.info.realname || user.info.username) || '管理员'}
          </span>
        </Dropdown>
      </div>
    );
  }
}
