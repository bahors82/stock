'use strict';

module.exports = app => {
  const { router, controller } = app;

  // ---------- 登录 / 用户 ----------
  router.post('/operate/login', controller.operate.users.login);
  router.post('/operate/logout', controller.operate.users.logout);
  router.post('/operate/user/longToken', controller.operate.users.longToken);
  router.get('/operate/user/info', controller.operate.users.info);
  router.get('/operate/user/privileges', controller.operate.users.privileges);
  router.post('/operate/user/password', controller.operate.users.password);
  router.get('/operate/users/roles', controller.operate.users.roles);
  router.resources('users', '/operate/users', controller.operate.users);

  // ---------- 菜单 ----------
  router.get('/operate/menu', controller.operate.menu.index);

  // ---------- 权限 ----------
  router.put('/operate/privileges/menu/drag', controller.operate.privilegesMenu.drag);
  router.resources('privilegesMenu', '/operate/privileges/menu', controller.operate.privilegesMenu);
  router.resources('privilegesRole', '/operate/privileges/role', controller.operate.privilegesRole);
  router.get('/operate/privileges/table', controller.operate.privileges.table);
  router.get('/operate/privileges/roles', controller.operate.privileges.roles);
  router.resources('privileges', '/operate/privileges', controller.operate.privileges);

  // ---------- 示例业务：股票行情 ----------
  // 注意：自定义路由须放在 resources 之前，否则会被 /:id 捕获
  router.get('/operate/stock/search', controller.operate.stock.search);
  router.get('/operate/stock/indices', controller.operate.stock.indices);
  router.get('/operate/stock/quote', controller.operate.stock.quote);
  router.get('/operate/stock/details', controller.operate.stock.details);
  router.get('/operate/stock/sentiment', controller.operate.stock.sentiment);
  router.get('/operate/stock/sentiment/cycle', controller.operate.stock.sentimentCycle);
  router.get('/operate/stock/sentiment/pool', controller.operate.stock.sentimentPool);
  router.get('/operate/stock/kline', controller.operate.stock.kline);
  router.get('/operate/stock/timeline', controller.operate.stock.timeline);
  // 个股资料：行业 / 板块 / 概念 / 财务 / 估值
  router.get('/operate/stock/profile', controller.operate.stock.profile);
  // 炒什么：板块主线 / 大盘异动
  router.get('/operate/stock/theme', controller.operate.stock.theme);
  router.get('/operate/stock/theme/stocks', controller.operate.stock.themeStocks);
  router.get('/operate/stock/theme/lines', controller.operate.stock.themeLines);
  router.post('/operate/stock/add', controller.operate.stock.add);
  router.post('/operate/stock/batch-group', controller.operate.stock.batchGroup);
  router.post('/operate/stock/batch-remove', controller.operate.stock.batchRemove);
  router.post('/operate/stock/refresh', controller.operate.stock.refresh);
  router.get('/operate/stock/groups', controller.operate.stock.groups);
  router.post('/operate/stock/groups', controller.operate.stock.createGroup);
  router.put('/operate/stock/groups/:id', controller.operate.stock.renameGroup);
  router.delete('/operate/stock/groups/:id', controller.operate.stock.destroyGroup);
  router.resources('stock', '/operate/stock', controller.operate.stock);

  // ---------- 游资追踪 ----------
  router.get('/operate/hotmoney', controller.operate.hotmoney.index);
  router.get('/operate/hotmoney/detail', controller.operate.hotmoney.detail);
  router.get('/operate/hotmoney/seats', controller.operate.hotmoney.seatList);
  router.post('/operate/hotmoney/seats', controller.operate.hotmoney.seatCreate);
  router.put('/operate/hotmoney/seats/:id', controller.operate.hotmoney.seatUpdate);
  router.delete('/operate/hotmoney/seats/:id', controller.operate.hotmoney.seatDestroy);
  router.put('/operate/hotmoney/seats/:id/pin', controller.operate.hotmoney.seatPin);

  // ---------- 公式选股 ----------
  router.get('/operate/screener/formula', controller.operate.stockScreener.formulaList);
  router.post('/operate/screener/formula', controller.operate.stockScreener.formulaCreate);
  router.put('/operate/screener/formula/:id', controller.operate.stockScreener.formulaUpdate);
  router.delete('/operate/screener/formula/:id', controller.operate.stockScreener.formulaDestroy);
  router.get('/operate/screener/pool', controller.operate.stockScreener.poolInfo);
  router.post('/operate/screener/pool/refresh', controller.operate.stockScreener.refreshPool);
  router.post('/operate/screener/cache/clear', controller.operate.stockScreener.clearCache);
  router.post('/operate/screener/screen', controller.operate.stockScreener.screen);
  router.get('/operate/screener/task/:id', controller.operate.stockScreener.task);
  router.post('/operate/screener/watchlist', controller.operate.stockScreener.addToWatchlist);
};
