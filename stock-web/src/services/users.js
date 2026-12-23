import axios from 'axios';
import qs from 'qs';

export function getAll(params) {
  return axios.get('/operate/users', { params });
}
export function roles() {
  return axios.get('/operate/users/roles');
}
export function create(data) {
  return axios.post('/operate/users', qs.stringify(data));
}
export function update({ id, ...rest }) {
  return axios.put(`/operate/users/${id}`, qs.stringify(rest));
}
export function remove(id) {
  return axios.delete(`/operate/users/${id}`);
}
