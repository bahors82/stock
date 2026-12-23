import queryString from 'query-string';

// 路由标题解析：标签页栏据此显示每个页面的名字。
// 静态映射覆盖常规页面；动态标题由页面在数据加载完成后回填（如股票名称）。

const STATIC_TITLES = {
  '/dashboard': '首页',
  '/stock/list': '行情列表',
  '/stock/monitor': '专业看盘',
  '/stock/screener': '公式选股',
  '/stock/sentiment': '情绪周期',
  '/stock/hotmoney': '游资追踪',
  '/stock/hotmoney/detail': '游资介入明细',
  '/stock/theme': '炒什么',
  '/users': '用户管理',
  '/privilege/menus': '菜单管理',
  '/privilege/roles': '角色管理',
};

// 动态标题注册表：pathname -> title
const dynamicTitles = {};
const listeners = [];

/** 页面回填自己的标题（如 K 线页拿到股票名后登记） */
export function setDynamicTitle(pathname, title) {
  if (!pathname || !title) return;
  if (dynamicTitles[pathname] === title) return;
  dynamicTitles[pathname] = title;
  listeners.slice().forEach(fn => {
    try { fn(); } catch (e) { /* 忽略单个监听器异常 */ }
  });
}

/** 订阅标题变化，标签页栏收到后重绘 */
export function onTitleChange(fn) {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

/** 拆分路径与查询串 */
export function splitPath(path) {
  const p = String(path || '');
  const i = p.indexOf('?');
  if (i < 0) return { pathname: p, search: '' };
  return { pathname: p.slice(0, i), search: p.slice(i + 1) };
}

function parseSearch(search) {
  if (!search) return {};
  try {
    return queryString.parse(search) || {};
  } catch (e) {
    return {};
  }
}

/**
 * 标签唯一标识。
 * K 线页同一只股票共用一个标签；游资明细按游资名区分，忽略回溯天数等易变参数。
 */
export function resolveTabKey(path) {
  const { pathname, search } = splitPath(path);
  if (/^\/stock\/kline\//.test(pathname)) return pathname;
  if (pathname === '/stock/hotmoney/detail') {
    const q = parseSearch(search);
    return `${pathname}?name=${q.name || ''}`;
  }
  return path;
}

/** 是否属于应用内页面（登录页/错误页不生成标签） */
export function isAppPath(path) {
  const { pathname } = splitPath(path);
  if (!pathname || pathname === '/') return false;
  if (pathname.indexOf('/user/login') === 0) return false;
  if (pathname.indexOf('/error') === 0) return false;
  return true;
}

/** 解析标签显示名 */
export function resolveTitle(path) {
  const { pathname, search } = splitPath(path);
  if (dynamicTitles[pathname]) return dynamicTitles[pathname];
  if (pathname === '/stock/hotmoney/detail') {
    const q = parseSearch(search);
    return q.name ? `${q.name} · 介入明细` : '游资介入明细';
  }
  if (/^\/stock\/kline\//.test(pathname)) {
    // pathname 形如 /stock/kline/SZ/000721
    const seg = pathname.split('/').filter(Boolean);
    // 优先用动态标题（股票名），其次用 query 里的 name，最后退回代码
    const q = parseSearch(search);
    if (q.name) return q.name;
    return seg.length >= 4 ? `${seg[2]} ${seg[3]}` : 'K线行情';
  }
  return STATIC_TITLES[pathname] || '页面';
}
