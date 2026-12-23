'use strict';

const { Service } = require('egg');

class PrivilegesService extends Service {

  constructor(props) {
    super(props);
    this.Privileges = this.ctx.model.Privileges;
    this.PrivilegesMenus = this.ctx.model.PrivilegesMenus;
  }

  // 权限配置表：父菜单 + 子菜单 + 权限项
  async table() {
    const parent = await this.PrivilegesMenus.find({ $or: [ { link: '' }, { link: null } ] })
      .select('_id name icon link target pid').sort({ sortNo: 1 }).lean();
    const children = await this.PrivilegesMenus.find({ link: { $nin: [ '', null ] } })
      .select('_id name icon link target pid').sort({ sortNo: 1 }).lean();
    const privileges = await this.Privileges.find().sort({ name: 1 }).lean();
    return { code: 1, data: { parent, children, privileges } };
  }

  async roles() {
    const data = await this.Privileges.find().lean();
    return { code: 1, data };
  }

  async find({ menu } = {}) {
    // 未指定 menu 时返回全部权限项（供权限配置页使用）
    const query = menu === undefined || menu === null || menu === ''
      ? {} : { menu };
    const data = await this.Privileges.find(query).sort({ name: 1 }).lean();
    return { code: 1, data };
  }

  async create({ menu, key, name, method, url, required }) {
    if (await this.Privileges.findOne({ key, menu })) {
      return { code: -1, msg: '标识不能重复' };
    }
    await this.Privileges.create({ menu, key, name, method, url, required: required === 'true' });
    return { code: 1, msg: '添加成功' };
  }

  async update(_id, { key, name, method, url, required }) {
    await this.Privileges.updateOne(
      { _id },
      { $set: { key, name, method, url, required: required === 'true' } },
    );
    return { code: 1, msg: '更新成功' };
  }

  async destroy(_id) {
    await this.Privileges.deleteOne({ _id });
    return { code: 1, msg: '删除成功' };
  }
}

module.exports = PrivilegesService;
