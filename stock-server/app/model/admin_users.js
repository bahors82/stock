'use strict';

module.exports = app => {
  const mongoose = app.mongoose;
  const schema = new mongoose.Schema({
    username: { type: String, unique: true },
    phone: { type: String, unique: true, sparse: true },
    password: String,
    realname: String,
    email: String,
    role: String,
    group: String,
  }, { timestamps: true });

  schema.index({ username: 1 });
  schema.index({ role: 1 });

  return mongoose.model('AdminUsers', schema, 'admin_users');
};
