import axios from 'axios';
import qs from 'qs';

export function getAll(params) {
  return axios.get('/operate/stock', { params });
}
export function create(data) {
  return axios.post('/operate/stock', qs.stringify(data));
}
export function update({ id, ...rest }) {
  return axios.put(`/operate/stock/${id}`, qs.stringify(rest));
}
export function remove(id) {
  return axios.delete(`/operate/stock/${id}`);
}
export function search(keyword) {
  return axios.get('/operate/stock/search', { params: { keyword } });
}
// 大盘指数（看盘页顶部）
export function indices() {
  return axios.get('/operate/stock/indices');
}
// 个股盘口详情（五档 + 关键指标）
export function quote(params) {
  return axios.get('/operate/stock/quote', { params });
}
// 逐笔成交明细（看盘页盘口下方）
export function details(params) {
  return axios.get('/operate/stock/details', { params });
}
// 情绪周期（涨停/跌停/连板/情绪温度/趋势）
export function sentiment(params) {
  return axios.get('/operate/stock/sentiment', { params });
}
// 情绪周期定位：阶段进入时间 / 当前第几天 / 各阶段持续天数统计
export function sentimentCycle() {
  return axios.get('/operate/stock/sentiment/cycle');
}
// 情绪周期相关个股明细（点击指标/梯队/行业查看对应个股）
export function sentimentPool(params) {
  return axios.get('/operate/stock/sentiment/pool', { params });
}
// 个股资料：行业 / 板块 / 概念 / 财务 / 估值
export function stockProfile(params) {
  return axios.get('/operate/stock/profile', { params });
}
// 炒什么：最强板块 / 今日主线 / 大盘异动 / 板块排行
export function stockTheme(params) {
  return axios.get('/operate/stock/theme', { params });
}
// 板块成分股
export function stockThemeStocks(params) {
  return axios.get('/operate/stock/theme/stocks', { params });
}
// 主线 / 支线分析（含龙头、中军）
export function stockThemeLines(params) {
  return axios.get('/operate/stock/theme/lines', { params });
}
// 游资列表（知名游资 + 近期介入概览）
export function hotMoneyList(params) {
  return axios.get('/operate/hotmoney', { params });
}
// 游资介入明细（股票/时间/介入度）
export function hotMoneyDetail(params) {
  return axios.get('/operate/hotmoney/detail', { params });
}
// 游资席位配置列表（含未启用）
export function hotMoneySeatList() {
  return axios.get('/operate/hotmoney/seats');
}
// 新增游资席位
export function hotMoneySeatCreate(data) {
  return axios.post('/operate/hotmoney/seats', data);
}
// 更新游资席位
export function hotMoneySeatUpdate(id, data) {
  return axios.put(`/operate/hotmoney/seats/${id}`, data);
}
// 删除游资席位
export function hotMoneySeatDelete(id) {
  return axios.delete(`/operate/hotmoney/seats/${id}`);
}
// 置顶 / 取消置顶
export function hotMoneySeatPin(id, pinned) {
  return axios.put(`/operate/hotmoney/seats/${id}/pin`, { pinned });
}
export function add(data) {
  return axios.post('/operate/stock/add', qs.stringify(data));
}
export function refresh() {
  return axios.post('/operate/stock/refresh');
}
// 批量把选中的股票移入指定分组
export function batchGroup(ids, group) {
  return axios.post('/operate/stock/batch-group', qs.stringify({ ids, group }, { arrayFormat: 'brackets' }));
}
// 置顶：仅前端本地状态，按股票代码存 localStorage，不落数据库
const PIN_KEY = 'stock_pinned_codes';
export function getPinnedCodes() {
  try { return JSON.parse(localStorage.getItem(PIN_KEY) || '[]'); }
  catch (e) { return []; }
}
export function setPinnedCodes(codes) {
  try { localStorage.setItem(PIN_KEY, JSON.stringify(codes || [])); }
  catch (e) { /* 隐私模式下忽略 */ }
}
// 批量删除
export function batchRemove(ids) {
  return axios.post('/operate/stock/batch-remove', qs.stringify({ ids }, { arrayFormat: 'brackets' }));
}

// 自选分组
export const ACTIVE_GROUP_KEY = 'stock_active_group';
export const DEFAULT_GROUP = '默认分组';
export function getActiveGroup() {
  try { return localStorage.getItem(ACTIVE_GROUP_KEY) || DEFAULT_GROUP; }
  catch (e) { return DEFAULT_GROUP; }
}
export function setActiveGroup(name) {
  try { localStorage.setItem(ACTIVE_GROUP_KEY, name || DEFAULT_GROUP); }
  catch (e) { /* 隐私模式下忽略 */ }
}
export function groups() {
  return axios.get('/operate/stock/groups');
}
export function createGroup(data) {
  return axios.post('/operate/stock/groups', qs.stringify(data));
}
export function renameGroup(id, name) {
  return axios.put(`/operate/stock/groups/${id}`, qs.stringify({ name }));
}
export function removeGroup(id) {
  return axios.delete(`/operate/stock/groups/${id}`);
}
export function kline(params) {
  return axios.get('/operate/stock/kline', { params });
}
export function timeline(params) {
  return axios.get('/operate/stock/timeline', { params });
}
