/**
 * 原生接口层：直接请求已发布的 stock-server 接口，不经过 WebView
 */
import { DEFAULT_BASE_URL, C } from './theme';

let token = '';
let baseUrl = DEFAULT_BASE_URL;

export function setToken(t) {
  token = t || '';
}

export function getToken() {
  return token;
}

export function setBaseUrl(url) {
  baseUrl = String(url || '').trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;
}

export function getBaseUrl() {
  return baseUrl;
}

export async function request(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json;
  try {
    json = await res.json();
  } catch (e) {
    throw new Error(`服务响应异常 (${res.status})`);
  }
  if (!res.ok || (json && json.code === -1)) {
    throw new Error((json && json.msg) || `请求失败 (${res.status})`);
  }
  return json && json.data;
}

export const get = path => request('GET', path);
export const post = (path, body) => request('POST', path, body || {});
export const put = (path, body) => request('PUT', path, body || {});
export const del = path => request('DELETE', path);

export function login(username, password) {
  return request('POST', '/operate/login', { username, password });
}

/** 红涨绿跌（A股习惯） */
export function pctColor(v) {
  const n = Number(v);
  if (n > 0) return C.red;
  if (n < 0) return C.green;
  return C.sub;
}

export function fmtNum(v, digits) {
  const n = Number(v);
  if (!isFinite(n)) return '--';
  return n.toFixed(digits === undefined ? 2 : digits);
}

export function fmtPct(v, withSign) {
  const n = Number(v);
  if (!isFinite(n)) return '--';
  return (withSign && n > 0 ? '+' : '') + n.toFixed(2) + '%';
}

export function fmtAmount(v) {
  const n = Number(v);
  if (!isFinite(n) || n <= 0) return '--';
  if (n >= 100000000) return (n / 100000000).toFixed(2) + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1) + '万';
  return n.toFixed(0);
}

export function fmtDate(d) {
  const s = String(d || '');
  if (s.length === 8) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return s;
}
