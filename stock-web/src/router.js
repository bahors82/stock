import React from 'react';
import { Route, Router, Switch } from 'dva/router';
import dynamic from 'dva/dynamic';
import { connect } from 'react-redux';
import { ConfigProvider } from 'antd';
import zh_CN from 'antd/lib/locale-provider/zh_CN';
import Layout from './components/Layout';
import KeepAliveSwitch from './components/KeepAliveSwitch';

// dynamic() 必须在模块级调用并缓存：若在 render 内每次新建组件类，
// React 会因组件类型变化而重新挂载，导致路由切换后页面不更新。
const componentCache = {};
function getDynamic(app, path, loadComponent) {
  if (!componentCache[path]) {
    componentCache[path] = dynamic({ app, component: loadComponent });
  }
  return componentCache[path];
}

function InnerRouter({ history, app }) {
  const routes = [
    { path: '/dashboard', component: () => import('./routes/dashboard/IndexPage') },
    { path: '/stock/list', component: () => import('./routes/stock/StockPage') },
    { path: '/stock/monitor', component: () => import('./routes/stock/StockMonitorPage') },
    { path: '/stock/kline/:market/:code', component: () => import('./routes/stock/StockKlinePage') },
    { path: '/stock/screener', component: () => import('./routes/stock/StockScreenerPage') },
    { path: '/stock/sentiment', component: () => import('./routes/stock/StockSentimentPage') },
    { path: '/stock/hotmoney', component: () => import('./routes/stock/StockHotMoneyPage') },
    { path: '/stock/hotmoney/detail', component: () => import('./routes/stock/StockHotMoneyDetailPage') },
    { path: '/stock/theme', component: () => import('./routes/stock/StockThemePage') },
    { path: '/users', component: () => import('./routes/users/UsersPage') },
    { path: '/privilege/menus', component: () => import('./routes/privilege/PrivilegeMenuPage') },
    { path: '/privilege/roles', component: () => import('./routes/privilege/PrivilegeRolePage') },
    { path: '/privilege/roles/menu/:id', component: () => import('./routes/privilege/PrivilegeRoleMenuPage') },
    { path: '/error403', component: () => import('./routes/error/403') },
  ];
  const error404 = getDynamic(app, '__error404__', () => import('./routes/error/404'));

  // 路由配置：交给 KeepAliveSwitch，访问过的页面会保持挂载（切回标签不再刷新）
  const routeConfigs = routes.map(route => ({
    path: route.path,
    component: getDynamic(app, route.path, route.component),
  }));

  return (
    <Router history={history}>
      <Layout>
        <KeepAliveSwitch routes={routeConfigs} fallback={error404} />
      </Layout>
    </Router>
  );
}

function OuterRouter({ history, app }) {
  const login = dynamic({ app, component: () => import('./routes/login/LoginPage') });
  return (
    <Router history={history}>
      <Switch>
        <Route component={login} />
      </Switch>
    </Router>
  );
}

@connect(({ user }) => ({ user }))
class App extends React.Component {
  render() {
    const { user, ...props } = this.props;
    return user.auth ? <InnerRouter {...props} /> : <OuterRouter {...props} />;
  }
}

export default function RouterConfig({ history, app }) {
  return (
    <ConfigProvider locale={zh_CN}>
      <App app={app} history={history} />
    </ConfigProvider>
  );
}
