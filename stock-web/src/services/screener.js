import axios from 'axios';

// 公式管理
export function formulaList() {
  return axios.get('/operate/screener/formula');
}
export function formulaCreate(data) {
  return axios.post('/operate/screener/formula', data);
}
export function formulaUpdate({ id, ...rest }) {
  return axios.put(`/operate/screener/formula/${id}`, rest);
}
export function formulaRemove(id) {
  return axios.delete(`/operate/screener/formula/${id}`);
}

// 股票池
export function poolInfo() {
  return axios.get('/operate/screener/pool');
}
export function refreshPool() {
  return axios.post('/operate/screener/pool/refresh');
}
export function clearCache() {
  return axios.post('/operate/screener/cache/clear');
}

// 选股
export function screen(data) {
  return axios.post('/operate/screener/screen', data);
}
export function task(id) {
  return axios.get(`/operate/screener/task/${id}`);
}
export function addToWatchlist(codes, group) {
  return axios.post('/operate/screener/watchlist', { codes, group });
}
