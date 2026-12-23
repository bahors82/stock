/* eslint-disable no-console */
import dva from 'dva';
import axios from 'axios';
import { message } from 'antd';
import 'moment/locale/zh-cn';
import 'font-awesome/css/font-awesome.css';
import './index.less';
import { host } from './utils/config';
import models from './models';

axios.defaults.baseURL = host;
axios.defaults.headers.post['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8';

// 请求拦截：自动携带 token
axios.interceptors.request.use(config => {
  if (window.auth) {
    config.headers.common.Authorization = `Bearer ${window.auth.token}`;
  }
  return config;
});

// 响应拦截：统一错误提示 / 401 退出
axios.interceptors.response.use(
  res => {
    if (res.data && res.data.code < 0) message.error(res.data.msg);
    return res;
  },
  err => {
    if (err.response && err.response.status === 401) {
      app._store.dispatch({ type: 'user/logout' });
    } else {
      message.error('服务器异常，请稍后再试');
    }
    return Promise.reject(err);
  },
);

const app = dva({ onError(e) { console.warn(e); } });
models.map(m => app.model(m));
app.router(require('./router'));
app.start('#root');
