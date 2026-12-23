'use strict';

module.exports = app => {
  const mongoose = app.mongoose;
  const schema = new mongoose.Schema({
    key: String,
    name: String,
    method: String,
    url: String,
    menu: String,
    required: Boolean,
    modifiedAt: Date,
  }, { timestamps: true });

  return mongoose.model('Privileges', schema, 'privileges');
};
