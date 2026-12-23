'use strict';

module.exports = app => {
  const mongoose = app.mongoose;
  const schema = new mongoose.Schema({
    name: String,
    icon: String,
    link: String,
    target: String,
    pid: String,
    sortNo: { type: Number, default: 1000 },
    modifiedAt: Date,
  }, { timestamps: true });

  return mongoose.model('PrivilegesMenus', schema, 'privileges_menus');
};
