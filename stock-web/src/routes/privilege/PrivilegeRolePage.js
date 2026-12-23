import React, { Component } from 'react';
import { Table, Button, message, Modal, Form, Input, Tag, Tooltip } from 'antd';
import { Link } from 'dva/router';
import * as api from '../../services/privilegesRoles';

const FormItem = Form.Item;

@Form.create()
class PrivilegeRolePage extends Component {

  state = { list: [], modalVisible: false, editId: null };

  componentDidMount() { this.load(); }

  load = async () => {
    const { data } = await api.getList();
    if (data.code === 1) this.setState({ list: data.data });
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
    const { list, modalVisible } = this.state;
    const { getFieldDecorator } = this.props.form;
    const columns = [
      { title: '标识', dataIndex: 'key', render: v => <Tag color="blue">{v}</Tag> },
      { title: '名称', dataIndex: 'name' },
      { title: '创建人', dataIndex: 'creator' },
      { title: '操作', width: 260, render: (_, r) => {
        const isAdmin = r.key === 'admin';
        return (
          <span style={{ whiteSpace: 'nowrap' }}>
            <Link to={`/privilege/roles/menu/${r._id}`}><Button size="small">配置菜单</Button></Link>
            <Button size="small" onClick={() => this.openEdit(r)}>编辑</Button>
            {isAdmin ? (
              <Tooltip title="管理员角色不能删除">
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
        <div className="page-title">权限角色</div>
        <Button type="primary" icon="plus" onClick={this.openCreate} style={{ marginBottom: 16 }}>新增角色</Button>
        <Table rowKey="_id" columns={columns} dataSource={list} pagination={false} />
        <Modal title={this.state.editId ? '编辑角色' : '新增角色'} visible={modalVisible} onOk={this.handleOk} onCancel={() => this.setState({ modalVisible: false })}>
          <Form>
            <FormItem label="标识">{getFieldDecorator('key', { rules: [{ required: true, message: '请输入标识' }] })(<Input placeholder="如 admin / analyst" />)}</FormItem>
            <FormItem label="名称">{getFieldDecorator('name', { rules: [{ required: true, message: '请输入名称' }] })(<Input />)}</FormItem>
            <FormItem label="创建人">{getFieldDecorator('creator')(<Input />)}</FormItem>
          </Form>
        </Modal>
      </div>
    );
  }
}

export default PrivilegeRolePage;
