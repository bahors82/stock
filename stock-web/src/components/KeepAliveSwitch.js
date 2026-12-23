import React, { Component } from 'react';
import { Redirect, matchPath, withRouter } from 'dva/router';
import { resolveTabKey, splitPath } from '../utils/pageTitle';
import { fullPath } from '../utils/nav';
import { setActiveTab, onTabClose } from '../utils/tabBus';

// 路由级缓存（keep-alive）
// 访问过的页面保持挂载，切换标签时只做显示/隐藏，不卸载组件，
// 因此切回某个标签不会重新拉数据、也不会丢失筛选条件、滚动位置等页面状态。

/** 用 react-router 的 matchPath 在路由表里找到匹配的路由 */
function matchRoute(routes, pathname) {
  for (let i = 0; i < routes.length; i += 1) {
    const r = routes[i];
    const m = matchPath(pathname, { path: r.path, exact: true });
    if (m) return { route: r, match: m };
  }
  return null;
}

/** 由缓存的路径还原一个 location 对象，保证页面读到的 query 是它自己的 */
function makeLocation(path) {
  const { pathname, search } = splitPath(path);
  return {
    pathname,
    search: search || '',
    hash: '',
    state: undefined,
  };
}

export class KeepAliveSwitch extends Component {
  constructor(props) {
    super(props);
    const path = fullPath(props.location) || '/dashboard';
    this.state = {
      // 已访问过的页面：{ key, path, loc }，key 与标签栏保持一致
      visited: [{ key: resolveTabKey(path), path, loc: makeLocation(path) }],
    };
  }

  componentDidMount() {
    this.unsubClose = onTabClose((key) => {
      // 标签被关闭 → 释放对应页面实例（触发 componentWillUnmount）
      this.setState(prev => {
        if (!prev.visited.some(t => t.key === key)) return null;
        return { visited: prev.visited.filter(t => t.key !== key) };
      });
    });
    this.syncActive(this.props.location);
  }

  componentDidUpdate(prevProps) {
    if (prevProps.location !== this.props.location) {
      this.syncActive(this.props.location);
    }
  }

  componentWillUnmount() {
    if (this.unsubClose) this.unsubClose();
  }

  /** 记录当前激活的标签，并把新访问的页面登记进缓存 */
  syncActive = location => {
    const path = fullPath(location);
    const key = resolveTabKey(path);
    setActiveTab(key, path);
    this.setState(prev => {
      const hit = prev.visited.find(t => t.key === key);
      if (!hit) {
        return { visited: prev.visited.concat([{ key, path, loc: makeLocation(path) }]) };
      }
      if (hit.path === path) return null;
      // 同一个标签再次被打开（例如从别处再次打开同一只股票）：更新参数，不重新挂载
      return {
        visited: prev.visited.map(t => (t.key === key ? { key, path, loc: makeLocation(path) } : t)),
      };
    });
  };

  render() {
    const { routes, fallback, location, history } = this.props;
    const curPath = fullPath(location);
    const curKey = resolveTabKey(curPath);

    // 根路径重定向到首页
    if (!location.pathname || location.pathname === '/') {
      return <Redirect to="/dashboard" />;
    }

    const curMatched = matchRoute(routes, location.pathname || '');
    if (!curMatched) {
      // 没有匹配的路由 → 404
      return fallback ? React.createElement(fallback, { location, history }) : null;
    }

    // 当前页若还没登记（首次进入的同一帧），先补上，避免出现空白闪烁
    let list = this.state.visited;
    if (!list.some(t => t.key === curKey)) {
      list = list.concat([{ key: curKey, path: curPath, loc: makeLocation(curPath) }]);
    }

    return (
      <div className="app-keep-alive">
        {list.map(item => {
          const { pathname } = splitPath(item.path);
          const matched = matchRoute(routes, pathname);
          if (!matched) return null;
          const active = item.key === curKey;
          const Comp = matched.route.component;
          return (
            <div
              key={item.key}
              className={`app-keep-page${active ? ' active' : ''}`}
              style={{ display: active ? 'block' : 'none' }}
            >
              <Comp match={matched.match} location={item.loc} history={history} />
            </div>
          );
        })}
      </div>
    );
  }
}

export default withRouter(KeepAliveSwitch);
