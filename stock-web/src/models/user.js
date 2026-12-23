import * as api from '../services/user';

const auth = window.localStorage.auth;
window.auth = auth ? JSON.parse(auth) : null;

export default {
  namespace: 'user',
  state: { auth: window.auth, info: {}, privileges: [] },
  reducers: {
    token(state, { auth }) {
      state.auth = auth;
      window.auth = auth;
      return { ...state };
    },
    setInfo(state, { info }) {
      state.info = info;
      return { ...state };
    },
    setPrivileges(state, { privileges }) {
      state.privileges = privileges;
      return { ...state };
    },
    logout(state) {
      state.auth = null;
      state.info = {};
      window.auth = null;
      window.localStorage.removeItem('auth');
      return { ...state };
    },
  },
  effects: {
    *login({ username, password }, { call, put }) {
      const { data } = yield call(api.login, username, password);
      if (data.code === 1) {
        window.localStorage.auth = JSON.stringify(data.data);
        yield put({ type: 'token', auth: data.data });
      }
      return data;
    },
    *toLogOut(action, { call, put }) {
      yield call(api.logout);
      yield put({ type: 'logout' });
    },
    *info(action, { call, put }) {
      const { data } = yield call(api.info);
      if (data.code === 1) yield put({ type: 'setInfo', info: data.data });
      return data;
    },
    *privileges(action, { call, put }) {
      const { data } = yield call(api.privileges);
      if (data.code === 1) {
        yield put({ type: 'setPrivileges', privileges: data.data });
        window.privileges = data.data;
      }
    },
    *captcha({ width, height }, { call }) {
      return yield call(api.captcha, width, height);
    },
    *updatePsw({ oldPass, newPass }, { call }) {
      return yield call(api.updatePsw, oldPass, newPass);
    },
  },
};
