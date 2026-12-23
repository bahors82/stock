import React, { Component } from 'react';
import { Form, Icon, Input, Button, Card, message } from 'antd';
import { connect } from 'react-redux';
import { appName } from '../../utils/config';

const FormItem = Form.Item;

@connect(({ user }) => ({ user }))
@Form.create()
class LoginPage extends Component {

  handleSubmit = e => {
    e.preventDefault();
    this.props.form.validateFields(async (err, values) => {
      if (err) return;
      const data = await this.props.dispatch({
        type: 'user/login',
        username: values.username,
        password: values.password,
      });
      if (data.code !== 1) message.error(data.msg || '登录失败');
    });
  };

  render() {
    const { getFieldDecorator } = this.props.form;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0f2f5' }}>
        <Card style={{ width: 380 }} title={<h2 style={{ textAlign: 'center', margin: 0 }}>{appName}</h2>}>
          <Form onSubmit={this.handleSubmit}>
            <FormItem>
              {getFieldDecorator('username', { rules: [{ required: true, message: '请输入账号' }] })(
                <Input prefix={<Icon type="user" />} placeholder="账号" size="large" />,
              )}
            </FormItem>
            <FormItem>
              {getFieldDecorator('password', { rules: [{ required: true, message: '请输入密码' }] })(
                <Input prefix={<Icon type="lock" />} type="password" placeholder="密码" size="large" />,
              )}
            </FormItem>
            <FormItem>
              <Button type="primary" htmlType="submit" size="large" block>登录</Button>
            </FormItem>
          </Form>
          <div style={{ color: '#999', fontSize: 12, textAlign: 'center' }}>
            默认账号 admin / admin123
          </div>
        </Card>
      </div>
    );
  }
}

export default LoginPage;
