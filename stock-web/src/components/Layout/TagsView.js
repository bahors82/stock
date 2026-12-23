import React, { Component } from 'react';
import { Icon, Dropdown, Menu } from 'antd';
import { withRouter } from 'dva/router';
import { resolveTitle, resolveTabKey, onTitleChange, isAppPath } from '../../utils/pageTitle';
import { fullPath } from '../../utils/nav';
import { emitTabClose, onTabCloseRequest } from '../../utils/tabBus';

const STORAGE_KEY = 'stock_tabs_v1';
const HOME_PATH = '/dashboard';

// 项目内标签页栏：记录已访问的路由，可切换、可关闭。
// 标签数据写入 sessionStorage，刷新页面后仍保留。
class TagsView extends Component {
  constructor(props) {
    super(props);
    const restored = this.restore();
    const current = this.currentPath();
    const list = this.merge(restored, current);
    this.state = { list, active: resolveTabKey(current) };
  }

  componentDidMount() {
    this.unsub = onTitleChange(() => this.forceUpdate());
    // 页面主动请求关闭自己的标签（如 K 线页「返回」）：只移除标签并释放缓存，跳转交给页面
    this.unsubCloseReq = onTabCloseRequest(key => this.closeByRequest(key));
  }

  componentWillUnmount() {
    if (this.unsub) this.unsub();
    if (this.unsubCloseReq) this.unsubCloseReq();
  }

  componentDidUpdate(prevProps) {
    const prev = fullPath(prevProps.location);
    const cur = this.currentPath();
    if (prev === cur) return;
    const list = this.merge(this.state.list, cur);
    let active = resolveTabKey(cur);
    // 保险：当前高亮的标签已不存在（被页面请求关闭等）→ 落到第一个非首页标签
    if (!list.some(t => t.key === active)) {
      active = (list.find(t => t.key !== HOME_PATH) || { key: HOME_PATH }).key;
    }
    if (list.length !== this.state.list.length || active !== this.state.active) {
      this.setState({ list, active }, () => this.persist(list));
    }
  }

  // 当前完整路径（含 query）
  currentPath() {
    return fullPath(this.props.location) || HOME_PATH;
  }

  // 合并：保证首页在最前，当前路径已存在则不重复添加
  merge(list, path) {
    // 登录页/错误页等不生成标签
    if (!isAppPath(path)) return list;
    const key = resolveTabKey(path);
    if (list.some(t => t.key === key)) {
      return list.slice().sort((a, b) => (a.key === HOME_PATH ? -1 : b.key === HOME_PATH ? 1 : 0));
    }
    const next = list.concat([{ key, path }]);
    return next.sort((a, b) => (a.key === HOME_PATH ? -1 : b.key === HOME_PATH ? 1 : 0));
  }

  restore() {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      const home = { key: HOME_PATH, path: HOME_PATH };
      const rest = arr
        .filter(t => t && typeof t.path === 'string' && t.key !== HOME_PATH && isAppPath(t.path))
        .map(t => ({ key: t.key || resolveTabKey(t.path), path: t.path }));
      return [home].concat(rest);
    } catch (e) {
      return [{ key: HOME_PATH, path: HOME_PATH }];
    }
  }

  persist(list) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      // 忽略存储失败
    }
  }

  // 切换标签
  go = tab => {
    if (!tab || tab.key === this.state.active) return;
    this.props.history.push(tab.path);
  };

  // 关闭标签：关闭非当前标签直接移除；关闭当前标签则跳到相邻标签
  close = (tab, e) => {
    if (e) e.stopPropagation();
    if (tab.key === HOME_PATH) return; // 首页不可关闭
    const list = this.state.list.slice().filter(t => t.key !== tab.key);
    const wasActive = tab.key === this.state.active;
    this.setState({ list }, () => this.persist(list));
    emitTabClose(tab.key);
    if (wasActive) {
      const idx = this.state.list.findIndex(t => t.key === tab.key);
      const next = this.state.list[idx + 1] || this.state.list[idx - 1] || { key: HOME_PATH, path: HOME_PATH };
      this.props.history.push(next.path);
    }
  };

  // 页面请求关闭标签：移除标签 + 释放 keep-alive 缓存，不做跳转（页面正在自己导航）
  // 不在此处修改 active —— 高亮由路由变化后的 componentDidUpdate 决定，
  // 这里擅自猜测下一个标签会选错（比如挑到上次会话残留的标签）。
  closeByRequest = key => {
    if (!key || key === HOME_PATH) return;
    const list = this.state.list;
    if (!list.some(t => t.key === key)) return;
    const next = list.filter(t => t.key !== key);
    this.setState({ list: next }, () => this.persist(next));
    emitTabClose(key);
  };

  // 批量应用新的标签列表：清理被删页面的缓存、持久化、必要时跳转
  applyTabList = (next, targetTab) => {
    const { list, active } = this.state;
    const nextKeys = new Set(next.map(t => t.key));
    const removed = list.filter(t => !nextKeys.has(t.key));
    this.setState({ list: next }, () => {
      this.persist(next);
      removed.forEach(t => emitTabClose(t.key));
      if (!nextKeys.has(active)) {
        // 当前标签被删：优先留在被右键的标签，否则退到首个非首页标签，最后回首页
        const target = (targetTab && nextKeys.has(targetTab.key))
          ? targetTab
          : (next.find(t => t.key !== HOME_PATH) || { key: HOME_PATH, path: HOME_PATH });
        this.props.history.push(target.path);
      }
    });
  };

  // 标签右键菜单：针对被右键的标签做批量关闭
  renderContextMenu(tab) {
    const { list } = this.state;
    const idx = list.findIndex(t => t.key === tab.key);
    const hasOther = list.some(t => t.key !== HOME_PATH && t.key !== tab.key);
    const hasLeft = list.slice(0, idx).some(t => t.key !== HOME_PATH);
    const hasRight = idx < list.length - 1;
    const hasClosable = list.some(t => t.key !== HOME_PATH);
    const self = this;
    return (
      <Menu className="app-tags-menu" onClick={({ key }) => self.onContextMenuClick(key, tab)}>
        <Menu.Item key="__close_other__" disabled={!hasOther}>
          <Icon type="close-circle" />删除其它
        </Menu.Item>
        <Menu.Item key="__close_all__" disabled={!hasClosable}>
          <Icon type="delete" />删除全部
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item key="__close_left__" disabled={!hasLeft}>
          <Icon type="left" />删除左边
        </Menu.Item>
        <Menu.Item key="__close_right__" disabled={!hasRight}>
          <Icon type="right" />删除右边
        </Menu.Item>
      </Menu>
    );
  }

  onContextMenuClick = (action, tab) => {
    const { list } = this.state;
    const idx = list.findIndex(t => t.key === tab.key);
    if (idx < 0) return;
    let next;
    if (action === '__close_other__') {
      next = list.filter(t => t.key === HOME_PATH || t.key === tab.key);
    } else if (action === '__close_all__') {
      next = list.filter(t => t.key === HOME_PATH);
    } else if (action === '__close_left__') {
      // 保留首页 + 被右键标签及其右侧
      next = list.filter((t, i) => i >= idx || t.key === HOME_PATH);
    } else if (action === '__close_right__') {
      // 保留首页 + 被右键标签及其左侧
      next = list.filter((t, i) => i <= idx || t.key === HOME_PATH);
    } else {
      return;
    }
    this.applyTabList(next, tab);
  };

  // 右下拉菜单：全部标签 + 批量关闭
  renderMenu() {
    const { list, active } = this.state;
    const self = this;
    return (
      <Menu className="app-tags-menu" onClick={({ key }) => self.onMenuClick(key)}>
        {list.map(tab => (
          <Menu.Item key={tab.key}>
            <Icon type={tab.key === HOME_PATH ? 'home' : 'file-text'} />
            <span className="app-tags-menu-title">{resolveTitle(tab.path)}</span>
            {tab.key === active && <Icon type="check" style={{ color: '#1890ff', marginLeft: 6 }} />}
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Item key="__close_other__" disabled={list.length <= 2}>
          <Icon type="close-circle" />关闭其他标签
        </Menu.Item>
        <Menu.Item key="__close_all__" disabled={list.length <= 1}>
          <Icon type="delete" />关闭全部标签
        </Menu.Item>
      </Menu>
    );
  }

  onMenuClick = key => {
    const { list, active } = this.state;
    if (key === '__close_other__') {
      const keep = list.filter(t => t.key === HOME_PATH || t.key === active);
      const removed = list.filter(t => !(t.key === HOME_PATH || t.key === active));
      this.setState({ list: keep }, () => this.persist(keep));
      removed.forEach(t => emitTabClose(t.key));
      return;
    }
    if (key === '__close_all__') {
      const removed = list.filter(t => t.key !== HOME_PATH);
      const keep = list.filter(t => t.key === HOME_PATH);
      this.setState({ list: keep }, () => this.persist(keep));
      removed.forEach(t => emitTabClose(t.key));
      if (active !== HOME_PATH) this.props.history.push(HOME_PATH);
      return;
    }
    const tab = list.find(t => t.key === key);
    if (tab) this.go(tab);
  };

  render() {
    const { list, active } = this.state;
    return (
      <div className="app-tags-view">
        <div className="app-tags-scroll">
          {list.map(tab => {
            const isActive = tab.key === active;
            const title = resolveTitle(tab.path);
            return (
              <Dropdown
                key={tab.key}
                overlay={this.renderContextMenu(tab)}
                trigger={['contextMenu']}
              >
                <div
                  className={`app-tag${isActive ? ' active' : ''}`}
                  onClick={() => this.go(tab)}
                  title={title}
                >
                  <span className="app-tag-text">{title}</span>
                  {tab.key !== HOME_PATH && (
                    <Icon
                      type="close"
                      className="app-tag-close"
                      onClick={e => this.close(tab, e)}
                    />
                  )}
                </div>
              </Dropdown>
            );
          })}
        </div>
        <Dropdown overlay={this.renderMenu()} trigger={['click']} placement="bottomRight">
          <span className="app-tags-more" title="全部标签">
            <Icon type="down" />
          </span>
        </Dropdown>
      </div>
    );
  }
}

export default withRouter(TagsView);
