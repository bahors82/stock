import React from 'react';
import { Button } from 'antd';
import { Link } from 'dva/router';

export default () => (
  <div style={{ textAlign: 'center', paddingTop: 120 }}>
    <h1>403 - 无权限访问</h1>
    <Link to="/dashboard"><Button type="primary">返回首页</Button></Link>
  </div>
);
