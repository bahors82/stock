// 标签页事件总线
// 作用：
// 1) 标签栏关闭标签时通知页面缓存（keep-alive）释放对应页面实例；
// 2) 记录当前激活的标签，供页面判断"自己是否可见"（例如看盘页隐藏时暂停轮询）。

const changeListeners = [];
const closeListeners = [];
// 页面主动请求关闭标签的监听（如 K 线页点「返回」时关闭自己这一页）
const closeRequestListeners = [];

let activeKey = '';
let activePath = '';

// 访问路径栈：记录路由依次经过的路径（含 query），用于判断「上一站是不是来源页」
const navStack = [];

/** 记录当前激活标签并广播 */
export function setActiveTab(key, path) {
  if (activeKey === key && activePath === path) return;
  activeKey = key;
  activePath = path;
  if (path) {
    if (navStack[navStack.length - 1] !== path) {
      navStack.push(path);
      if (navStack.length > 80) navStack.shift();
    }
  }
  changeListeners.slice().forEach(fn => {
    try { fn(activeKey, activePath); } catch (e) { /* 忽略单个订阅者异常 */ }
  });
}

/** 读取访问路径栈（倒序即为「最近访问」在前） */
export function getNavStack() {
  return navStack.slice();
}

export function getActiveKey() {
  return activeKey;
}

export function getActivePath() {
  return activePath;
}

/** 某个路径是否就是当前激活的标签（先全等，再退化到只比路径部分） */
export function isPathActive(path) {
  if (!path) return false;
  const cur = String(path);
  if (cur === activePath) return true;
  const strip = s => String(s).split('?')[0];
  return strip(cur) === strip(activePath);
}

/** 订阅激活标签变化 */
export function onActiveChange(fn) {
  changeListeners.push(fn);
  return () => {
    const i = changeListeners.indexOf(fn);
    if (i >= 0) changeListeners.splice(i, 1);
  };
}

/** 广播"标签被关闭" */
export function emitTabClose(key) {
  closeListeners.slice().forEach(fn => {
    try { fn(key); } catch (e) { /* 忽略单个订阅者异常 */ }
  });
}

/** 订阅标签关闭事件 */
export function onTabClose(fn) {
  closeListeners.push(fn);
  return () => {
    const i = closeListeners.indexOf(fn);
    if (i >= 0) closeListeners.splice(i, 1);
  };
}

/**
 * 页面请求关闭某个标签（如 K 线页点「返回」时关闭自己）。
 * 标签栏收到后移除该标签并释放其缓存，但不做跳转——跳转由页面自己完成。
 */
export function requestTabClose(key) {
  closeRequestListeners.slice().forEach(fn => {
    try { fn(key); } catch (e) { /* 忽略单个订阅者异常 */ }
  });
}

/** 订阅「页面请求关闭标签」事件 */
export function onTabCloseRequest(fn) {
  closeRequestListeners.push(fn);
  return () => {
    const i = closeRequestListeners.indexOf(fn);
    if (i >= 0) closeRequestListeners.splice(i, 1);
  };
}
