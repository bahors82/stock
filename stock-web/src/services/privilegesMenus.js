import axios from 'axios';
import qs from 'qs';

export function getAll() {
  return axios.get('/operate/privileges/menu');
}
export function create({ name, icon, link, target, pid, sortNo }) {
  return axios.post('/operate/privileges/menu', qs.stringify({ name, icon, link, target, pid, sortNo }));
}
export function update({ id, name, icon, link, target, pid, sortNo }) {
  return axios.put(`/operate/privileges/menu/${id}`, qs.stringify({ name, icon, link, target, pid, sortNo }));
}
export function drag({ from, to, inner }) {
  return axios.put('/operate/privileges/menu/drag', qs.stringify({ from, to, inner }));
}
export function remove(id) {
  return axios.delete(`/operate/privileges/menu/${id}`);
}
