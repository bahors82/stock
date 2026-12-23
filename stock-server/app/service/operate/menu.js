'use strict';

const { Service } = require('egg');

const fields = '_id name icon link target pid sortNo';

class MenuService extends Service {

  constructor(props) {
    super(props);
    this.PrivilegesRoles = this.ctx.model.PrivilegesRoles;
    this.PrivilegesMenus = this.ctx.model.PrivilegesMenus;
  }

  // 按当前用户角色返回其可见菜单（含父级）
  async find() {
    const { role } = this.ctx.state.user;
    let data = [];

    // admin 角色默认可见全部菜单
    if (role === 'admin') {
      data = await this.PrivilegesMenus.find()
        .select(fields)
        .sort({ sortNo: 1 })
        .lean();
      return { code: 1, data };
    }

    const privilegeRole = await this.PrivilegesRoles.findOne({ key: role }).lean();
    if (privilegeRole && privilegeRole.menus) {
      const ids = privilegeRole.menus.map(String);
      data = await this.PrivilegesMenus.find({ _id: { $in: ids } })
        .select(fields)
        .sort({ sortNo: 1 })
        .lean();
    }
    return { code: 1, data };
  }
}

module.exports = MenuService;
