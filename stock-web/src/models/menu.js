import * as api from '../services/menu';

export default {
  namespace: 'menu',
  state: { list: [] },
  reducers: {
    setMenu(state, { list }) {
      state.list = list;
      return { ...state };
    },
  },
  effects: {
    *getMenu(action, { put, call }) {
      const { data } = yield call(api.getMenu);
      if (data.code === 1) yield put({ type: 'setMenu', list: data.data });
    },
  },
};
