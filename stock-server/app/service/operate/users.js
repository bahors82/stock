'use strict';

const { Service } = require('egg');
const bcrypt = require('bcryptjs');
const svgCaptcha = require('svg-captcha');
const md5 = require('crypto').createHash;

// 验证码暂存（内存），生产环境建议换成 Redis
const captchaStore = new Map();

class UsersService extends Service {

  constructor(props) {
    super(props);
    this.AdminUsers = this.ctx.model.AdminUsers;
    this.PrivilegesRoles = this.ctx.model.PrivilegesRoles;
    this.Privileges = this.ctx.model.Privileges;
  }

  // ---------- 账号列表（保留示例：增删改查） ----------
  async find({ page = 0, size = 10 } = {}) {
    const p = Math.max(0, parseInt(page, 10) || 0);
    const s = Math.min(100, Math.max(1, parseInt(size, 10) || 10));
    const data = await this.AdminUsers.find()
      .select('_id username phone realname email role group')
      .sort({ createdAt: -1 })
      .skip(p * s)
      .limit(s)
      .lean();
    const total = await this.AdminUsers.countDocuments();
    return { code: 1, data: { list: data, total } };
  }

  async roles() {
    const data = await this.PrivilegesRoles.find().select('key name creator').lean();
    return { code: 1, data };
  }

  async create({ username, password, realname, phone, email, role }) {
    if (!username || !password) return { code: -1, msg: '账号和密码不能为空' };
    if (await this.AdminUsers.findOne({ username })) {
      return { code: -2, msg: '账号已存在' };
    }
    await this.AdminUsers.create({
      username,
      password: bcrypt.hashSync(password, 10),
      realname, phone, email, role: role || 'admin',
    });
    return { code: 1, msg: '创建成功' };
  }

  async update(_id, data = {}) {
    const set = { ...data };
    if (set.password) set.password = bcrypt.hashSync(set.password, 10);
    else delete set.password;
    await this.AdminUsers.updateOne({ _id }, { $set: set });
    return { code: 1, msg: '更新成功' };
  }

  async destroy(_id) {
    const user = await this.AdminUsers.findOne({ _id }).select('username').lean();
    if (user && user.username === 'admin') {
      return { code: -1, msg: '超级管理员账号不能删除' };
    }
    await this.AdminUsers.deleteOne({ _id });
    return { code: 1, msg: '删除成功' };
  }

  // ---------- 当前用户信息 / 权限 ----------
  async info() {
    const { id, role } = this.ctx.state.user;
    const data = await this.AdminUsers.findOne({ _id: id })
      .select('_id username realname email phone role group')
      .lean();
    if (!data) return { code: -1, msg: '用户不存在' };
    const roleDoc = await this.PrivilegesRoles.findOne({ key: role }).select('name').lean();
    data.roleName = roleDoc ? roleDoc.name : role;
    data.role = role;
    return { code: 1, data };
  }

  // 运营端功能权限表
  async privileges() {
    const { role } = this.ctx.state.user;
    const roleDoc = await this.PrivilegesRoles.findOne({ key: role }).select('privileges').lean();
    if (!roleDoc) return { code: 1, data: [] };
    const data = await this.Privileges.find({ _id: { $in: roleDoc.privileges } })
      .select('-_id menu key name')
      .lean();
    return { code: 1, data };
  }

  // ---------- 登录 ----------
  async login({ username, password } = {}) {
    let user = await this.AdminUsers.findOne({
      $or: [ { username }, { phone: username } ],
    });

    // 参考项目约定：首次用 admin + 任意密码登录时自动创建超级管理员
    if (!user && username === 'admin') {
      return await this.createAdmin(password);
    }
    if (!user) return { code: -2, msg: '用户名不存在' };

    const pass = bcrypt.compareSync(String(password || ''), user.password || '');
    if (!pass) return { code: -3, msg: '用户名或密码错误' };

    const data = this.ctx.service.common.auth.getToken({
      id: user._id,
      schema: 'AdminUsers',
      role: user.role || 'admin',
      group: user.group || '',
      expiresIn: 93600,
    });
    data.group = user.group || '';
    data.id = user._id;
    return { code: 1, data };
  }

  async logout() {
    return { code: 1, msg: '退出成功' };
  }

  async longToken() {
    const { user } = this.ctx.state;
    const token = this.app.jwt.sign(user, this.config.jwt.secret, {
      expiresIn: 10 * 365 * 24 * 60 * 60,
    });
    return { code: 1, data: token };
  }

  async password({ oldPass, newPass } = {}) {
    const { id } = this.ctx.state.user;
    const user = await this.AdminUsers.findOne({ _id: id });
    if (!user) return { code: -1, msg: '用户不存在' };
    if (!bcrypt.compareSync(String(oldPass || ''), user.password || '')) {
      return { code: -2, msg: '原密码错误' };
    }
    await this.AdminUsers.updateOne(
      { _id: id },
      { $set: { password: bcrypt.hashSync(newPass, 10) } },
    );
    return { code: 1, msg: '修改成功' };
  }

  // ---------- 验证码（内存存储，5 分钟失效） ----------
  async captcha({ width = 150, height = 50 } = {}) {
    const captcha = svgCaptcha.create({ width, height });
    const token = md5('md5')
      .update(`${Date.now()}${Math.random()}`)
      .digest('hex');
    captchaStore.set(token, captcha.text);
    setTimeout(() => captchaStore.delete(token), 5 * 60 * 1000);
    const data = { captcha: captcha.data, token };
    if (this.config.env === 'local') data.text = captcha.text;
    return { code: 1, data };
  }

  async validCaptcha({ captcha = '', token = '' } = {}) {
    const text = captchaStore.get(token);
    if (!text) return false;
    const pass = String(captcha).toUpperCase() === text.toUpperCase();
    if (pass) captchaStore.delete(token);
    return pass;
  }

  async createAdmin(password) {
    const admin = await this.AdminUsers.findOne({ username: 'admin' });
    if (admin) return { code: -1, msg: '管理员账号已存在' };
    await this.AdminUsers.create({
      username: 'admin',
      password: bcrypt.hashSync(String(password || 'admin123'), 10),
      realname: '超级管理员',
      role: 'admin',
    });
    if (!await this.PrivilegesRoles.findOne({ key: 'admin' })) {
      await this.PrivilegesRoles.create({ key: 'admin', name: '管理员' });
    }
    return { code: 1, msg: '创建管理员账号成功' };
  }
}

module.exports = UsersService;
