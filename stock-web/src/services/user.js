import axios from 'axios';
import qs from 'qs';

export function login(username, password) {
  return axios.post('/operate/login', qs.stringify({ username, password }));
}
export function logout() {
  return axios.post('/operate/logout', qs.stringify({}));
}
export function info() {
  return axios.get('/operate/user/info');
}
export function privileges() {
  return axios.get('/operate/user/privileges');
}
export function captcha(width, height) {
  return axios.get(`/users/operate/captcha?${qs.stringify({ width, height })}`);
}
export function updatePsw(oldPass, newPass) {
  return axios.post('/operate/user/password', qs.stringify({ oldPass, newPass }));
}
