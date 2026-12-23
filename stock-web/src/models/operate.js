export default {
  namespace: 'operate',
  state: { collapsed: false, menus: [] },
  reducers: {
    setCollapsed(state, { bool }) {
      state.collapsed = bool;
      return { ...state };
    },
    navigate(state, { key }) {
      state.menus = key;
      return { ...state };
    },
  },
};
