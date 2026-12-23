'use strict';

const { Service } = require('egg');

class PrivilegesRoleService extends Service {

  constructor(props) {
    super(props);
    this.PrivilegesRoles = this.ctx.model.PrivilegesRoles;
    this.Privileges = this.ctx.model.Privileges;
    this.PrivilegesMenus = this.ctx.model.PrivilegesMenus;
  }

  async find() {
    const data = await this.PrivilegesRoles.find()
      .select('key name creator').sort({ updatedAt: -1 }).lean();
    return { code: 1, data };
  }

  async show(_id) {
    const data = await this.PrivilegesRoles.findOne({ _id })
      .select('key name menus privileges').lean();
    if (!data) return { code: -1, msg: '权限角色不存在' };
    return { code: 1, data };
  }

  async create({ key, name, creator }) {
    if (await this.PrivilegesRoles.findOne({ key })) {
      return { code: -1, msg: '标识不能重复' };
    }
    const privileges = await this.Privileges.find({ menu: '' }).select('_id').lean();
    await this.PrivilegesRoles.create({ key, name, creator, privileges });
    return { code: 1, msg: '创建成功' };
  }

  async update(_id, data) {
    const input = { ...data };
    if (input.menuStr) input.menus = input.menuStr.split(',');

    // 更新角色权限项
    if (input.selected || input.unselect) {
      if (input.selected) {
        const list = typeof input.selected === 'object' && !Array.isArray(input.selected)
          ? Object.values(input.selected) : input.selected;
        await this.PrivilegesRoles.updateOne({ _id }, { $addToSet: { privileges: { $each: list } } });
      }
      if (input.unselect) {
        const list = typeof input.unselect === 'object' && !Array.isArray(input.unselect)
          ? Object.values(input.unselect) : input.unselect;
        await this.PrivilegesRoles.updateOne({ _id }, { $pull: { privileges: { $in: list } } });
      }
      return { code: 1, msg: '更新成功' };
    }

    // 更新角色菜单：同时按菜单补齐 privileges
    const set = { key: input.key, name: input.name, creator: input.creator };
    Object.keys(set).forEach(k => set[k] === undefined && delete set[k]);
    if (input.menus) {
      const menus = input.menus.length === 1 && input.menus[0] === '' ? [] : input.menus;
      const userPrivileges = (await this.Privileges.find({ menu: '' }).select('_id').lean()).map(v => v._id);
      let privFinish = [];
      if (menus.length) {
        const existPriv = await this.Privileges.find({ menu: { $in: menus } }).select('_id').lean();
        privFinish = existPriv.map(v => v._id);
      }
      set.menus = menus;
      set.privileges = [ ...new Set([ ...privFinish.map(String), ...userPrivileges.map(String) ]) ];
    }
    await this.PrivilegesRoles.updateOne({ _id }, { $set: set });
    return { code: 1, msg: '更新成功' };
  }

  async destroy(_id) {
    const role = await this.PrivilegesRoles.findOne({ _id }).select('key').lean();
    if (role && role.key === 'admin') {
      return { code: -1, msg: '管理员角色不能删除' };
    }
    await this.PrivilegesRoles.deleteOne({ _id });
    return { code: 1, msg: '删除成功' };
  }
}

module.exports = PrivilegesRoleService;
