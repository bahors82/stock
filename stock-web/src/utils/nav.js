import queryString from 'query-string';

// dva 使用 hash history，history.push(path, state) 的第二个参数会被丢弃，
// 因此页面间传参统一走 URL query：跳转入用 withQuery()，接收方用 readQuery()。

// 把参数附加到路径上（值为空的不拼接）
export function withQuery(path, params) {
  const clean = {};
  Object.keys(params || {}).forEach(k => {
    const v = params[k];
    if (v === undefined || v === null || v === '') return;
    clean[k] = String(v);
  });
  const qs = queryString.stringify(clean);
  if (!qs) return path;
  return path + (path.indexOf('?') >= 0 ? '&' : '?') + qs;
}

// 从 location.search 或 hash 后缀中解析参数
export function readQuery(location) {
  if (!location) return {};
  let search = location.search || '';
  if (!search && location.hash) {
    const idx = location.hash.indexOf('?');
    if (idx >= 0) search = location.hash.slice(idx + 1);
  }
  if (!search) return {};
  try {
    return queryString.parse(search) || {};
  } catch (e) {
    return {};
  }
}

// 取 location 的完整路径（含查询串）
// hash history 下 location.search 有时为空，需回退到 hash 后缀解析
export function fullPath(location) {
  if (!location) return '';
  const pathname = location.pathname || '';
  let search = location.search || '';
  if (!search && location.hash) {
    const idx = location.hash.indexOf('?');
    if (idx >= 0) search = location.hash.slice(idx + 1);
  }
  if (!search) return pathname;
  return pathname + (search.charAt(0) === '?' ? search : `?${search}`);
}
