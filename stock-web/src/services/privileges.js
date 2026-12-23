import axios from 'axios';
import qs from 'qs';

export function table() {
  return axios.get('/operate/privileges/table');
}
export function getAll(menu) {
  return axios.get('/operate/privileges', { params: { menu } });
}
export function create(data) {
  return axios.post('/operate/privileges', qs.stringify(data));
}
export function update({ id, ...rest }) {
  return axios.put(`/operate/privileges/${id}`, qs.stringify(rest));
}
export function remove(id) {
  return axios.delete(`/operate/privileges/${id}`);
}
