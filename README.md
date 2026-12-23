# stock — 简易框架

基于 `E:\yingkepos\yk-server`（后端）与 `E:\yingkepos\zm-operate-master`（前端）裁剪而来的精简骨架项目。

## 目录

| 目录 | 说明 | 技术栈 |
| --- | --- | --- |
| `stock-server/` | 后端服务 | Egg.js 3 + egg-mongoose + egg-jwt |
| `stock-web/` | 前端运营后台 | React 16 + Dva 2 + Antd 3 + roadhog |

## 已保留的能力

- **登录鉴权**：JWT（access_token / refresh_token），首次 `admin` 登录自动建超管
- **菜单**：按角色动态返回可访问菜单，前端渲染侧边栏
- **权限**：权限项、菜单、角色、账户的完整增删改查；角色可配置菜单与权限
- **示例业务**：股票行情列表（含增删改查，中国股市配色：涨红跌绿）
- **定时任务示例**：`app/schedule/example_task.js`（空操作，可按需替换为真实逻辑）

## 数据库

- MongoDB 数据库：`stock`
- 连接串通过环境变量 `STOCK_MONGO_URL` 配置：本地开发复制 `stock-server/.env.example` 为 `stock-server/.env` 并填入实际地址（`.env` 已加入 `.gitignore`，不会提交）；未配置时默认连接 `mongodb://127.0.0.1:27017/stock`
- 集合：`admin_users`、`privileges`、`privileges_menus`、`privileges_roles`、`stock_quotes`
- 初始化脚本：`cd stock-server && node scripts/seed.js --apply`（可重复执行）
- 默认账号：`admin` / `admin123`

## 启动

注意：参考项目占用了 7001（后端）和 3002（前端），本项目后端用 **7101**、前端用 **3102**。

```bash
# 后端
cd stock-server
npm install
npm run dev          # http://127.0.0.1:7101

# 前端（另开一个终端）
cd stock-web
npm install
npm start            # http://127.0.0.1:3102
```

浏览器打开 http://127.0.0.1:3102 ，用 `admin / admin123` 登录。

## 与参考项目的差异

- 精简掉 POS、监控、支付、MQTT、第三方 ERP 等全部业务模块，只保留框架骨架
- 用 `bcryptjs` 替代 `bcrypt`（后者原生模块在 Node 22 下无法加载）
- 验证码改为内存存储（参考项目用 Redis）
- JWT secret 默认写在配置里，生产环境请用环境变量 `STOCK_JWT_SECRET` 覆盖
