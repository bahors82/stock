'use strict';

module.exports = app => {
  const mongoose = app.mongoose;
  const schema = new mongoose.Schema({
    key: { type: String, required: true },
    name: String,
    creator: String,
    privileges: [],
    menus: [],
    modifiedAt: Date,
  }, { timestamps: true });

  return mongoose.model('PrivilegesRoles', schema, 'privileges_roles');
};
