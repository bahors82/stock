import axios from 'axios';
import qs from 'qs';

export function getList() {
  return axios.get('/operate/privileges/role');
}
export function show(id) {
  return axios.get(`/operate/privileges/role/${id}`);
}
export function create({ key, name, creator }) {
  return axios.post('/operate/privileges/role', qs.stringify({ key, name, creator }));
}
export function update({ id, ...rest }) {
  return axios.put(`/operate/privileges/role/${id}`, qs.stringify(rest));
}
export function remove(id) {
  return axios.delete(`/operate/privileges/role/${id}`);
}
