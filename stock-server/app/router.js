'use strict';

module.exports = app => {
  require('./router/common')(app);
  require('./router/operate')(app);
};
