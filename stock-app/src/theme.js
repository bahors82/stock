/**
 * 股海行情 - 深色金融终端配色与公共样式
 */
export const C = {
  bg: '#0A101D',
  bgDeep: '#060B14',
  card: '#141E31',
  cardHi: '#1B2942',
  line: '#24334F',
  gold: '#F6B94C',
  goldDeep: '#D8942A',
  goldSoft: 'rgba(246,185,76,0.14)',
  red: '#F05252',
  green: '#1DB981',
  text: '#F2F6FC',
  sub: '#8B9DB8',
  dim: '#5C6E8A',
  blue: '#3A7BD5',
};

// 默认线上服务地址，可在登录页切换本机调试地址
export const DEFAULT_BASE_URL = 'https://ykposit.aibaocloud.com:25333';
export const SERVER_KEY = 'stock_server_url';
export const BASE_URL = DEFAULT_BASE_URL;
export const LOGIN_URL = `${DEFAULT_BASE_URL}/operate/login`;

export const TABS = [
  { key: 'list', title: '行情', icon: '▥', path: '/stock/list' },
  { key: 'theme', title: '炒什么', icon: '◈', path: '/stock/theme' },
  { key: 'sentiment', title: '情绪', icon: '◉', path: '/stock/sentiment' },
  { key: 'abnormal', title: '异动', icon: '▲', path: '/stock/abnormal' },
  { key: 'lhb', title: '龙虎榜', icon: '✦', path: '/stock/lhb' },
  { key: 'screener', title: '选股', icon: '⌕', path: '/stock/screener' },
  { key: 'monitor', title: '看盘', icon: '▤', path: '/stock/monitor' },
];
