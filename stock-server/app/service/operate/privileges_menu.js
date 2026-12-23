'use strict';

const { Service } = require('egg');

class PrivilegesMenusService extends Service {

  constructor(props) {
    super(props);
    this.PrivilegesMenus = this.ctx.model.PrivilegesMenus;
    this.Privileges = this.ctx.model.Privileges;
  }

  async find() {
    const data = await this.PrivilegesMenus.find()
      .select('_id name icon link target pid sortNo')
      .sort({ sortNo: 1 })
      .lean();
    return { code: 1, data };
  }

  async create({ name, icon, link, target, pid, sortNo }) {
    if (await this.PrivilegesMenus.findOne({ name })) {
      return { code: -1, msg: '该名称已存在' };
    }
    const doc = { name, icon, link, target, pid: pid || '', modifiedAt: new Date() };
    if (sortNo !== undefined && sortNo !== '') doc.sortNo = Number(sortNo) || 1000;
    await this.PrivilegesMenus.create(doc);
    return { code: 1, msg: '创建成功' };
  }

  async update(_id, { name, icon, link, target, pid, sortNo }) {
    const set = { name, icon, link, target };
    if (pid !== undefined) set.pid = pid || '';
    if (sortNo !== undefined && sortNo !== '') set.sortNo = Number(sortNo) || 1000;
    await this.PrivilegesMenus.updateOne({ _id }, { $set: set });
    return { code: 1, msg: '更新成功' };
  }

  // 菜单拖拽排序：inner=true 表示移动父子关系
  async drag({ from, to, inner }) {
    if (inner !== 'true') return { code: 1, msg: '忽略' };
    const modifiedAt = new Date();
    if (to) {
      await this.PrivilegesMenus.updateOne({ _id: from }, { $set: { pid: to, modifiedAt } });
    } else {
      await this.PrivilegesMenus.updateOne({ _id: from }, { $set: { modifiedAt }, $unset: { pid: '' } });
    }
    return { code: 1, msg: '更新成功' };
  }

  async destroy(_id) {
    // 递归收集自身 + 所有子孙菜单，避免删除目录后子菜单成为孤儿
    const all = await this.PrivilegesMenus.find().select('_id pid').lean();
    const idSet = new Set([ String(_id) ]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of all) {
        if (m.pid && idSet.has(String(m.pid)) && !idSet.has(String(m._id))) {
          idSet.add(String(m._id));
          changed = true;
        }
      }
    }
    const ids = Array.from(idSet);

    // 先取出将被删除的权限项 id，用于清理角色引用
    const removedPrivileges = (await this.Privileges.find({ menu: { $in: ids } }).select('_id').lean())
      .map(p => String(p._id));

    await this.PrivilegesMenus.deleteMany({ _id: { $in: ids } });
    await this.Privileges.deleteMany({ menu: { $in: ids } });
    // 同步清理角色中已不存在的菜单/权限引用，避免残留脏 id
    await this.ctx.model.PrivilegesRoles.updateMany({}, {
      $pull: { menus: { $in: ids }, privileges: { $in: removedPrivileges } },
    });
    return { code: 1, msg: '删除成功', deleted: ids.length };
  }
}

module.exports = PrivilegesMenusService;
