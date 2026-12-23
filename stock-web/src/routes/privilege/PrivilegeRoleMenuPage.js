import React, { Component } from 'react';
import { Card, Row, Col, Tree, Table, Button, message, Spin, Icon, Tag, Tooltip } from 'antd';
import * as api from '../../services/privilegesRoles';
import * as menuApi from '../../services/privilegesMenus';
import * as privApi from '../../services/privileges';

const { TreeNode } = Tree;

class PrivilegeRoleMenuPage extends Component {

  state = {
    role: null, menus: [], privileges: [],
    checkedMenuKeys: [], selectId: null, selectedKeys: [],
    privilegeSelectedKeys: [], privilegeKeys: [], requiredKeys: [],
    loading: true, privLoading: false,
  };

  componentDidMount() { this.load(); }

  load = async () => {
    const id = this.props.match.params.id;
    const [ roleRes, menuRes, privRes ] = await Promise.all([
      api.show(id), menuApi.getAll(), privApi.getAll(),
    ]);
    if (roleRes.data.code !== 1) {
      message.error(roleRes.data.msg || '角色不存在');
      return;
    }
    const role = roleRes.data.data;
    const menus = menuRes.data.code === 1 ? (menuRes.data.data || []) : [];
    const privileges = privRes.data.code === 1 ? (privRes.data.data || []) : [];
    const checkedMenuKeys = (role.menus || []).map(String);
    this.setState({ role, menus, privileges, checkedMenuKeys, loading: false }, () => {
      // 默认选中第一个已勾选（或第一个）菜单，直接展示其权限
      const first = menus.find(m => checkedMenuKeys.includes(String(m._id))) || menus[0];
      if (first) this.selectMenu(String(first._id));
    });
  };

  // ---------- 左侧菜单树 ----------
  renderTreeNodes = list => list.map(m => {
    const children = this.renderTreeNodes(list.filter(x => String(x.pid || '') === String(m._id)));
    return (
      <TreeNode key={String(m._id)} title={<span><Icon type={m.icon || 'appstore-o'} /> {m.name}</span>}>
        {children}
      </TreeNode>
    );
  });

  orderMenus = list => {
    const result = [];
    const visited = new Set();
    const visit = pid => {
      list.forEach(m => {
        if (String(m.pid || '') === String(pid) && !visited.has(String(m._id))) {
          visited.add(String(m._id)); result.push(m); visit(m._id);
        }
      });
    };
    visit('');
    list.forEach(m => { if (!visited.has(String(m._id))) { visited.add(String(m._id)); result.push(m); } });
    return result;
  };

  onCheckMenu = keys => {
    // 过滤掉虚拟的顶级节点 '0'
    this.setState({ checkedMenuKeys: (Array.isArray(keys) ? keys : keys.checked).filter(k => k !== '0').map(String) });
  };

  saveMenus = async () => {
    const { role, checkedMenuKeys } = this.state;
    const res = await api.update({ id: role._id, menuStr: checkedMenuKeys.join(',') });
    if (res.data.code === 1) message.success(res.data.msg || '菜单分配已保存');
    else message.error(res.data.msg || '保存失败');
  };

  // ---------- 选中菜单 -> 加载该菜单权限 ----------
  selectMenu = key => {
    const id = key === '0' ? null : key;
    const { role, privileges } = this.state;
    const owned = new Set((role.privileges || []).map(String));
    const inMenu = privileges.filter(p => String(p.menu || '') === String(id || ''));
    const privilegeKeys = inMenu.map(p => String(p._id));
    const requiredKeys = inMenu.filter(p => p.required).map(p => String(p._id));
    // 已拥有 + 必须权限 都置为选中
    const selected = inMenu
      .filter(p => owned.has(String(p._id)) || p.required)
      .map(p => String(p._id));
    this.setState({
      selectId: id, selectedKeys: [ key ],
      privilegeKeys, requiredKeys, privilegeSelectedKeys: selected,
    });
  };

  onSelectMenu = keys => {
    const key = keys[0] || '0';
    this.selectMenu(key);
  };

  onSelectPrivilege = keys => {
    // 补上必须权限（禁用项不会出现在 onChange 里，确保不被移除）
    const { requiredKeys } = this.state;
    this.setState({ privilegeSelectedKeys: Array.from(new Set([ ...keys, ...requiredKeys ])) });
  };

  savePrivileges = async () => {
    const { role, privilegeKeys, privilegeSelectedKeys } = this.state;
    const selectedSet = new Set(privilegeSelectedKeys.map(String));
    const selected = privilegeKeys.filter(k => selectedSet.has(k));
    const unselect = privilegeKeys.filter(k => !selectedSet.has(k));
    const res = await api.update({ id: role._id, selected, unselect });
    if (res.data.code === 1) {
      message.success(res.data.msg || '权限分配已保存');
      // 同步本地 role.privileges
      const next = new Set((role.privileges || []).map(String));
      unselect.forEach(k => next.delete(k));
      selected.forEach(k => next.add(k));
      this.setState({ role: { ...role, privileges: Array.from(next) } });
    } else {
      message.error(res.data.msg || '保存失败');
    }
  };

  render() {
    const {
      role, menus, loading, checkedMenuKeys, selectId, selectedKeys,
      privileges, privLoading, privilegeSelectedKeys, privilegeKeys, requiredKeys,
    } = this.state;
    const ordered = this.orderMenus(menus);
    const currentPrivileges = privileges.filter(p => String(p.menu || '') === String(selectId || ''));

    const columns = [
      { title: '标识', dataIndex: 'key', width: 140, render: v => <Tag color="blue">{v}</Tag> },
      { title: '展示名', dataIndex: 'name' },
      {
        title: '请求方式', dataIndex: 'method', width: 100,
        render: v => <Tag color={v === 'GET' ? 'green' : v === 'DELETE' ? 'red' : 'orange'}>{v}</Tag>,
      },
      { title: '接口地址', dataIndex: 'url' },
      {
        title: <span>必须&nbsp;<Tooltip title="必须权限会自动分配且不可取消"><Icon type="question-circle-o" /></Tooltip></span>,
        dataIndex: 'required', width: 70,
        render: v => (v ? <Tag color="red">是</Tag> : '否'),
      },
    ];

    const rowSelection = {
      selectedRowKeys: privilegeSelectedKeys,
      onChange: this.onSelectPrivilege,
      getCheckboxProps: r => ({ disabled: !!r.required }),
    };

    const selectedMenu = menus.find(m => String(m._id) === String(selectId));

    return (
      <div>
        <div className="page-title">角色权限分配 - {role && role.name}</div>
        <Spin spinning={loading}>
          <Card
            title={role ? `为「${role.name}」分配权限` : '角色权限分配'}
            extra={
              <Button type="primary" icon="save" onClick={this.saveMenus} style={{ marginRight: 8 }}>
                保存菜单分配
              </Button>
            }
          >
            <Row gutter={16}>
              <Col span={8}>
                <div style={{ marginBottom: 8, color: '#999', fontSize: 12 }}>
                  勾选左侧菜单分配可访问菜单，点击菜单名配置其权限
                </div>
                <Tree
                  checkable
                  checkStrictly
                  defaultExpandAll
                  checkedKeys={checkedMenuKeys}
                  selectedKeys={selectedKeys}
                  onCheck={this.onCheckMenu}
                  onSelect={this.onSelectMenu}
                  style={{ border: '1px solid #e8e8e8', borderRadius: 4, padding: 8, minHeight: 320 }}
                >
                  <TreeNode key="0" title={<span><Icon type="global" /> 顶级菜单（全局权限）</span>}>
                    {this.renderTreeNodes(ordered)}
                  </TreeNode>
                </Tree>
              </Col>
              <Col span={16}>
                <Table
                  rowKey="_id"
                  columns={columns}
                  dataSource={currentPrivileges}
                  loading={privLoading}
                  pagination={false}
                  size="small"
                  rowSelection={rowSelection}
                  locale={{ emptyText: selectedMenu ? '该菜单暂无权限' : '顶级菜单下暂无全局权限' }}
                  title={() => (
                    <div>
                      <span>{selectedMenu ? `「${selectedMenu.name}」权限` : '顶级菜单 · 全局权限'}</span>
                      <Button size="small" type="primary" icon="save" style={{ float: 'right' }}
                        onClick={this.savePrivileges}>保存权限分配</Button>
                    </div>
                  )}
                />
              </Col>
            </Row>
          </Card>
        </Spin>
      </div>
    );
  }
}

export default PrivilegeRoleMenuPage;
