/**
 * 前端全局配置
 */
export const isProd = process.env.NODE_ENV === 'production';

// 后端接口地址（简易框架服务运行在 7101）
export const host = isProd ? 'http://127.0.0.1:7101' : 'http://127.0.0.1:7101';

export const appName = '简易框架';
export const dateFormat = 'YYYY-MM-DD';

export default { host, appName };
