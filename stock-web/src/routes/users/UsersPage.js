import React, { Component } from 'react';
import { Table, Button, Tag, message, Modal, Form, Input, Select, Tooltip } from 'antd';
import * as api from '../../services/users';

const FormItem = Form.Item;

@Form.create()
class UsersPage extends Component {

  state = { list: [], total: 0, page: 0, size: 10, roles: [], modalVisible: false, editId: null };

  componentDidMount() { this.load(); api.roles().then(({ data }) => this.setState({ roles: data.data || [] })); }

  load = async () => {
    const { data } = await api.getAll({ page: this.state.page, size: this.state.size });
    if (data.code === 1) this.setState({ list: data.data.list, total: data.data.total });
  };

  openCreate = () => { this.setState({ modalVisible: true, editId: null }); this.props.form.resetFields(); };
  openEdit = record => { this.setState({ modalVisible: true, editId: record._id }); this.props.form.setFieldsValue(record); };

  handleOk = () => {
    this.props.form.validateFields(async (err, values) => {
      if (err) return;
      const { editId } = this.state;
      const res = editId ? await api.update({ id: editId, ...values }) : await api.create(values);
      if (res.data.code === 1) {
        message.success(res.data.msg || '操作成功');
        this.setState({ modalVisible: false }, this.load);
      } else {
        message.error(res.data.msg || '操作失败');
      }
    });
  };

  handleDelete = async id => {
    const res = await api.remove(id);
    if (res.data.code === 1) {
      message.success(res.data.msg || '删除成功');
      this.load();
    } else {
      message.error(res.data.msg || '删除失败');
    }
  };

  render() {
    const { list, total, page, size, roles, modalVisible } = this.state;
    const { getFieldDecorator } = this.props.form;
    const columns = [
      { title: '账号', dataIndex: 'username' },
      { title: '姓名', dataIndex: 'realname' },
      { title: '角色', dataIndex: 'role', render: v => <Tag color="blue">{v}</Tag> },
      { title: '手机', dataIndex: 'phone' },
      { title: '邮箱', dataIndex: 'email' },
      { title: '操作', width: 170, render: (_, r) => {
        const isAdmin = r.username === 'admin';
        return (
          <span style={{ whiteSpace: 'nowrap' }}>
            <Button size="small" onClick={() => this.openEdit(r)}>编辑</Button>
            {isAdmin ? (
              <Tooltip title="超级管理员账号不能删除">
                <span><Button size="small" type="danger" disabled>删除</Button></span>
              </Tooltip>
            ) : (
              <Button size="small" type="danger" onClick={() => this.handleDelete(r._id)}>删除</Button>
            )}
          </span>
        );
      } },
    ];
    return (
      <div>
        <div className="page-title">账户管理</div>
        <Button type="primary" icon="plus" onClick={this.openCreate} style={{ marginBottom: 16 }}>新增账户</Button>
        <Table rowKey="_id" columns={columns} dataSource={list}
          pagination={{ current: page + 1, total, pageSize: size, onChange: p => this.setState({ page: p - 1 }, this.load) }} />
        <Modal title={this.state.editId ? '编辑账户' : '新增账户'} visible={modalVisible} onOk={this.handleOk} onCancel={() => this.setState({ modalVisible: false })}>
          <Form>
            <FormItem label="账号">{getFieldDecorator('username', { rules: [{ required: true, message: '请输入账号' }] })(<Input />)}</FormItem>
            <FormItem label="密码">{getFieldDecorator('password')(<Input type="password" placeholder="新增时必填" />)}</FormItem>
            <FormItem label="姓名">{getFieldDecorator('realname')(<Input />)}</FormItem>
            <FormItem label="角色">{getFieldDecorator('role', { initialValue: 'admin' })(
              <Select>{roles.map(r => <Select.Option key={r.key} value={r.key}>{r.name}</Select.Option>)}</Select>,
            )}</FormItem>
            <FormItem label="手机">{getFieldDecorator('phone')(<Input />)}</FormItem>
            <FormItem label="邮箱">{getFieldDecorator('email')(<Input />)}</FormItem>
          </Form>
        </Modal>
      </div>
    );
  }
}

export default UsersPage;
