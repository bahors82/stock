import React, { Component } from 'react';
import {
  Card, Row, Col, Tree, Table, Button, message, Modal, Form, Input, Select, Tag, Popconfirm, Icon,
} from 'antd';
import * as api from '../../services/privilegesMenus';
import * as privApi from '../../services/privileges';

const { TreeNode } = Tree;
const FormItem = Form.Item;
const { Option } = Select;

// ---------- 菜单表单：用 key 控制重新挂载，initialValue 注入，避免字段未渲染即赋值 ----------
@Form.create()
class MenuForm extends Component {
  componentDidMount() {
    if (this.props.onReady) this.props.onReady(this.props.form);
  }
  render() {
    const { getFieldDecorator } = this.props.form;
    const { initial = {}, treeList, excludedIds, levelMap } = this.props;
    return (
      <Form>
        <FormItem label="名称">
          {getFieldDecorator('name', {
            initialValue: initial.name || '',
            rules: [{ required: true, message: '请输入名称' }],
          })(<Input />)}
        </FormItem>
        <FormItem label="图标">
          {getFieldDecorator('icon', { initialValue: initial.icon || '' })(<Input placeholder="如 dashboard / user" />)}
        </FormItem>
        <FormItem label="链接">
          {getFieldDecorator('link', { initialValue: initial.link || '' })(<Input placeholder="如 /stock/list，留空为目录" />)}
          <span style={{ color: '#999', fontSize: 12 }}>留空表示这是一个目录，可包含下级菜单</span>
        </FormItem>
        <FormItem label="上级菜单">
          {getFieldDecorator('pid', { initialValue: initial.pid || undefined })(
            <Select placeholder="一级菜单" allowClear>
              <Option value="">一级菜单</Option>
              {treeList.filter(m => !excludedIds.has(String(m._id))).map(m => {
                const level = levelMap[String(m._id)] || 0;
                return (
                  <Option key={m._id} value={m._id}>
                    {`　`.repeat(level)}{level > 0 ? '└ ' : ''}{m.name}
                  </Option>
                );
              })}
            </Select>,
          )}
        </FormItem>
        <FormItem label="排序号">
          {getFieldDecorator('sortNo', { initialValue: initial.sortNo != null ? String(initial.sortNo) : '1000' })(
            <Input type="number" />,
          )}
        </FormItem>
      </Form>
    );
  }
}

// ---------- 权限表单 ----------
@Form.create()
class PrivilegeForm extends Component {
  componentDidMount() {
    if (this.props.onReady) this.props.onReady(this.props.form);
  }
  render() {
    const { getFieldDecorator } = this.props.form;
    const { initial = {} } = this.props;
    return (
      <Form>
        <FormItem label="展示名">
          {getFieldDecorator('name', {
            initialValue: initial.name || '',
            rules: [{ required: true, message: '请输入展示名' }],
          })(<Input />)}
        </FormItem>
        <FormItem label="标识">
          {getFieldDecorator('key', {
            initialValue: initial.key || '',
            rules: [{ required: true, message: '请输入标识' }],
          })(<Input placeholder="如 stock:list" />)}
        </FormItem>
        <FormItem label="请求方式">
          {getFieldDecorator('method', { initialValue: initial.method || 'GET' })(
            <Select>{[ 'GET', 'POST', 'PUT', 'DELETE' ].map(m => <Option key={m} value={m}>{m}</Option>)}</Select>,
          )}
        </FormItem>
        <FormItem label="接口地址">
          {getFieldDecorator('url', { initialValue: initial.url || '' })(<Input placeholder="/operate/stock" />)}
        </FormItem>
        <FormItem label="必须">
          {getFieldDecorator('required', { initialValue: initial.required != null ? String(initial.required) : 'false' })(
            <Select>{[ 'true', 'false' ].map(v => <Option key={v} value={v}>{v === 'true' ? '是' : '否'}</Option>)}</Select>,
          )}
          <span style={{ color: '#999', fontSize: 12 }}>必须为“是”的权限，在角色分配时会自动勾选且不可取消</span>
        </FormItem>
      </Form>
    );
  }
}

class PrivilegeMenuPage extends Component {

  state = {
    menus: [], privileges: [], loading: false,
    selectId: null, selectedKeys: [],
    menuModalVisible: false, editMenuId: null, menuParentName: '', menuFormKey: 0, menuFormValues: {},
    privModalVisible: false, editPrivId: null, privFormKey: 0, privFormValues: {},
  };

  componentDidMount() { this.load(); }

  load = async () => {
    this.setState({ loading: true });
    const [ menuRes, privRes ] = await Promise.all([ api.getAll(), privApi.getAll() ]);
    const menus = menuRes.data.code === 1 ? (menuRes.data.data || []) : [];
    const privileges = privRes.data.code === 1 ? (privRes.data.data || []) : [];
    this.setState({ menus, privileges, loading: false }, () => {
      // 默认选中第一个菜单，右侧直接展示其权限
      if (!this.state.selectId && menus.length && !menus.some(m => String(m._id) === String(this.state.selectId))) {
        const first = menus[0];
        this.setState({ selectId: first._id, selectedKeys: [ String(first._id) ] });
      }
    });
  };

  // ---------- 树与层级 ----------
  getLevel = (id, list) => {
    let level = 0;
    let cur = list.find(m => String(m._id) === String(id));
    const seen = new Set();
    while (cur && cur.pid && !seen.has(String(cur._id))) {
      seen.add(String(cur._id));
      level += 1;
      cur = list.find(m => String(m._id) === String(cur.pid));
    }
    return level;
  };

  getDescendantIds = (id, list) => {
    const ids = new Set();
    const collect = pid => {
      list.forEach(m => {
        if (String(m.pid || '') === String(pid) && !ids.has(String(m._id))) {
          ids.add(String(m._id));
          collect(m._id);
        }
      });
    };
    collect(id);
    return ids;
  };

  buildTreeOrder = list => {
    const result = [];
    const visited = new Set();
    const visit = pid => {
      list.forEach(m => {
        if (String(m.pid || '') === String(pid) && !visited.has(String(m._id))) {
          visited.add(String(m._id));
          result.push(m);
          visit(m._id);
        }
      });
    };
    visit('');
    list.forEach(m => {
      if (!visited.has(String(m._id))) { visited.add(String(m._id)); result.push(m); }
    });
    return result;
  };

  renderTreeNodes = list => list.map(m => {
    const children = this.renderTreeNodes(list.filter(x => String(x.pid || '') === String(m._id)));
    return (
      <TreeNode key={String(m._id)} title={<span><Icon type={m.icon || 'appstore-o'} /> {m.name}</span>}>
        {children}
      </TreeNode>
    );
  });

  onSelect = keys => {
    const key = keys[0] || '0';
    this.setState({ selectId: key === '0' ? null : key, selectedKeys: [ key ] });
  };

  // ---------- 菜单 CRUD ----------
  openCreateMenu = (pid) => {
    const parent = pid && this.state.menus.find(m => String(m._id) === String(pid));
    this.setState(s => ({
      menuModalVisible: true, editMenuId: null,
      menuParentName: parent ? parent.name : '',
      menuFormKey: s.menuFormKey + 1, menuFormValues: { pid: pid || '', sortNo: '1000' },
    }));
  };

  openEditMenu = () => {
    const { selectId, menus } = this.state;
    if (!selectId) return message.warn('请先在左侧选择一个菜单');
    const rec = menus.find(m => String(m._id) === String(selectId));
    if (!rec) return message.warn('菜单不存在');
    this.setState(s => ({
      menuModalVisible: true, editMenuId: rec._id, menuParentName: '',
      menuFormKey: s.menuFormKey + 1,
      menuFormValues: {
        name: rec.name, icon: rec.icon, link: rec.link,
        pid: rec.pid || '', sortNo: rec.sortNo != null ? String(rec.sortNo) : '1000',
      },
    }));
  };

  handleMenuOk = () => {
    if (!this.menuForm) return;
    this.menuForm.validateFields(async (err, values) => {
      if (err) return;
      const { editMenuId } = this.state;
      const payload = { ...values, pid: values.pid || '' };
      const res = editMenuId ? await api.update({ id: editMenuId, ...payload }) : await api.create(payload);
      if (res.data.code === 1) {
        message.success(res.data.msg || '操作成功');
        this.setState({ menuModalVisible: false }, this.load);
      } else {
        message.error(res.data.msg || '操作失败');
      }
    });
  };

  handleDeleteMenu = async () => {
    const { selectId, menus } = this.state;
    if (!selectId) return message.warn('请先在左侧选择一个菜单');
    const res = await api.remove(selectId);
    if (res.data.code === 1) {
      const n = res.data.deleted;
      message.success(n > 1 ? `已删除 ${n} 个菜单（含下级）` : (res.data.msg || '删除成功'));
      this.setState({ selectId: null, selectedKeys: [] }, this.load);
    } else {
      message.error(res.data.msg || '删除失败');
    }
  };

  // ---------- 权限 CRUD ----------
  openCreatePriv = () => {
    this.setState(s => ({
      privModalVisible: true, editPrivId: null,
      privFormKey: s.privFormKey + 1, privFormValues: {},
    }));
  };

  openEditPriv = record => {
    this.setState(s => ({
      privModalVisible: true, editPrivId: record._id,
      privFormKey: s.privFormKey + 1, privFormValues: { ...record },
    }));
  };

  handlePrivOk = () => {
    if (!this.privForm) return;
    this.privForm.validateFields(async (err, values) => {
      if (err) return;
      const { editPrivId, selectId } = this.state;
      const payload = { ...values, menu: selectId || '', required: String(values.required) };
      const res = editPrivId ? await privApi.update({ id: editPrivId, ...payload }) : await privApi.create(payload);
      if (res.data.code === 1) {
        message.success(res.data.msg || '操作成功');
        this.setState({ privModalVisible: false }, this.load);
      } else {
        message.error(res.data.msg || '操作失败');
      }
    });
  };

  handleDeletePriv = async id => {
    const res = await privApi.remove(id);
    if (res.data.code === 1) { message.success(res.data.msg || '删除成功'); this.load(); }
    else message.error(res.data.msg || '删除失败');
  };

  render() {
    const {
      menus, privileges, loading, selectId, selectedKeys,
      menuModalVisible, editMenuId, menuParentName, menuFormKey, menuFormValues,
      privModalVisible, editPrivId, privFormKey, privFormValues,
    } = this.state;

    const treeList = this.buildTreeOrder(menus);
    const levelMap = {};
    menus.forEach(m => { levelMap[String(m._id)] = this.getLevel(m._id, menus); });
    const excludedIds = new Set();
    if (editMenuId) {
      this.getDescendantIds(editMenuId, menus).forEach(id => excludedIds.add(id));
      excludedIds.add(String(editMenuId));
    }

    const selectedMenu = menus.find(m => String(m._id) === String(selectId));
    const currentPrivileges = privileges.filter(p => String(p.menu || '') === String(selectId || ''));

    const privColumns = [
      { title: '标识', dataIndex: 'key', width: 140, render: v => <Tag color="blue">{v}</Tag> },
      { title: '展示名', dataIndex: 'name' },
      {
        title: '请求方式', dataIndex: 'method', width: 100,
        render: v => <Tag color={v === 'GET' ? 'green' : v === 'DELETE' ? 'red' : 'orange'}>{v}</Tag>,
      },
      { title: '接口地址', dataIndex: 'url' },
      {
        title: <span>必须&nbsp;</span>, dataIndex: 'required', width: 70,
        render: v => (v ? <Tag color="red">是</Tag> : '否'),
      },
      {
        title: '操作', width: 130,
        render: (_, r) => (
          <span style={{ whiteSpace: 'nowrap' }}>
            <Button size="small" onClick={() => this.openEditPriv(r)}>编辑</Button>
            <Popconfirm title="确认删除该权限？" onConfirm={() => this.handleDeletePriv(r._id)} okText="删除" cancelText="取消">
              <Button size="small" type="danger" style={{ marginLeft: 6 }}>删除</Button>
            </Popconfirm>
          </span>
        ),
      },
    ];

    const menuTitle = editMenuId ? '编辑菜单'
      : (menuParentName ? `在「${menuParentName}」下新增子菜单` : '新增一级菜单');

    return (
      <div>
        <div className="page-title">权限菜单</div>
        <Card title="权限菜单">
          <Row gutter={16}>
            <Col span={8}>
              <div style={{ marginBottom: 8 }}>
                <Button size="small" type="primary" icon="plus" style={{ marginRight: 6 }}
                  onClick={() => this.openCreateMenu()}>一级菜单</Button>
                <Button size="small" icon="plus" style={{ marginRight: 6 }}
                  onClick={() => this.openCreateMenu(selectId)}>下级菜单</Button>
                <Button size="small" style={{ marginRight: 6 }} onClick={this.openEditMenu}>编辑</Button>
                <Popconfirm
                  title={selectedMenu ? `确认删除「${selectedMenu.name}」？将一并删除其下级菜单及相关权限` : '请先在左侧选择一个菜单'}
                  onConfirm={this.handleDeleteMenu} okText="删除" cancelText="取消"
                >
                  <Button size="small" type="danger">删除</Button>
                </Popconfirm>
              </div>
              <Tree
                defaultExpandAll
                selectedKeys={selectedKeys}
                onSelect={this.onSelect}
                style={{ border: '1px solid #e8e8e8', borderRadius: 4, padding: 8, minHeight: 300 }}
              >
                <TreeNode key="0" title={<span><Icon type="global" /> 顶级菜单</span>}>
                  {this.renderTreeNodes(treeList)}
                </TreeNode>
              </Tree>
            </Col>
            <Col span={16}>
              <Table
                rowKey="_id"
                columns={privColumns}
                loading={loading}
                dataSource={currentPrivileges}
                pagination={false}
                size="small"
                locale={{ emptyText: selectedMenu ? '该菜单暂无权限，点击右上角添加' : '顶级菜单下暂无全局权限' }}
                title={() => (
                  <div>
                    <span>{selectedMenu ? `「${selectedMenu.name}」权限表` : '顶级菜单 · 全局权限表'}</span>
                    <Button size="small" type="primary" icon="plus" style={{ float: 'right' }}
                      onClick={this.openCreatePriv}>添加权限</Button>
                  </div>
                )}
              />
            </Col>
          </Row>
        </Card>

        <Modal title={menuTitle} visible={menuModalVisible} onOk={this.handleMenuOk}
          onCancel={() => this.setState({ menuModalVisible: false })} destroyOnClose>
          <MenuForm key={menuFormKey} onReady={form => { this.menuForm = form; }}
            initial={menuFormValues} treeList={treeList} excludedIds={excludedIds} levelMap={levelMap} />
        </Modal>

        <Modal title={editPrivId ? '编辑权限' : '新增权限'} visible={privModalVisible} onOk={this.handlePrivOk}
          onCancel={() => this.setState({ privModalVisible: false })} destroyOnClose>
          <PrivilegeForm key={privFormKey} onReady={form => { this.privForm = form; }} initial={privFormValues} />
        </Modal>
      </div>
    );
  }
}

export default PrivilegeMenuPage;
