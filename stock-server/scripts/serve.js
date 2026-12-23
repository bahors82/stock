'use strict';

/**
 * 简易框架 · 后端服务管理脚本
 *
 * 为什么不用 egg-scripts 自带的 start/stop：
 *  - egg-scripts stop 依赖 wmic.exe，本环境被安全策略禁用，导致停不掉进程；
 *  - egg-bin dev 会 fork 多进程 worker，在本环境 fork 易失败；
 *  - egg-scripts start 默认按 CPU 核数起 24 个 worker，浪费资源。
 *
 * 本脚本改用 netstat + taskkill（均可用）定位并结束进程树，
 * 以固定的单 worker 启动 egg，提供 start / stop / restart / status 四个命令。
 *
 * 2026-12-18 补充：
 *  用户终端默认 Node 是 v8.9.4，egg-scripts 依赖含新语法（class fields），
 *  Node 8 直接跑会 SyntaxError 退出码 1。脚本会自动查找本机 Node >=16
 *  （优先 nvm 的 v16 / WorkBuddy 内置 v22）并重新执行自身。
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, spawn, spawnSync } = require('child_process');

const APP_DIR = path.resolve(__dirname, '..');
const TITLE = 'stock-server';
const PORT = process.env.PORT || '7101';
const WORKERS = process.env.EGG_WORKERS || '1';
const EGG_SCRIPTS = path.join(APP_DIR, 'node_modules', 'egg-scripts', 'bin', 'egg-scripts.js');
const MIN_NODE = 16;

function nodeMajor(bin) {
  try {
    const env = Object.assign({}, process.env);
    delete env.NODE_OPTIONS;
    const out = execFileSync(bin || process.execPath, ['-v'], {
      encoding: 'utf8', env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return parseInt(String(out).trim().replace(/^v/, '').split('.')[0], 10) || 0;
  } catch (e) {
    return 0;
  }
}

// Windows 上 process.env 里可能是 Path / PATH 两种大小写，
// 直接赋 env.PATH 会留下重复的 Path，导致新 node 目录没真正排到最前。
function setPathFirst(env, bin) {
  const dir = path.dirname(bin);
  let old = '';
  Object.keys(env).forEach(k => {
    if (k.toLowerCase() === 'path') {
      old = env[k] || old;
      if (k !== 'PATH') delete env[k];
    }
  });
  if (old.split(path.delimiter).some(p => p.toLowerCase() === dir.toLowerCase())) {
    env.PATH = old;
  } else {
    env.PATH = dir + path.delimiter + old;
  }
}

function versionParts(name) {
  return String(name).replace(/^v/, '').split('.').map(x => parseInt(x, 10) || 0);
}

function compareVersion(a, b) {
  const x = versionParts(a), y = versionParts(b);
  for (let i = 0; i < 3; i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  }
  return 0;
}

// 收集本机可能存在的 Node 可执行文件
function nodeCandidates() {
  const list = [];
  const home = process.env.USERPROFILE || process.env.HOME;
  const nvmHome = process.env.NVM_HOME || 'D:\\nvmnode\\nvm';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';

  if (process.env.STOCK_NODE) list.push(process.env.STOCK_NODE);

  if (home) {
    const versionsDir = path.join(home, '.workbuddy', 'binaries', 'node', 'versions');
    try {
      fs.readdirSync(versionsDir).sort(compareVersion).reverse().forEach(d => {
        list.push(path.join(versionsDir, d, 'node.exe'));
      });
    } catch (e) { /* ignore */ }
  }

  try {
    fs.readdirSync(nvmHome)
      .filter(d => /^v\d+/.test(d))
      .sort(compareVersion).reverse()
      .forEach(d => list.push(path.join(nvmHome, d, 'node.exe')));
  } catch (e) { /* ignore */ }

  list.push(path.join(programFiles, 'nodejs', 'node.exe'));
  if (process.platform !== 'win32') list.push('/usr/local/bin/node', '/usr/bin/node');

  return list;
}

// 选择稳定可用的 Node 重新执行本脚本：
//  1) 当前 Node <16 必须换（egg 依赖新语法）；
//  2) 即便当前 Node >=16，也优先换用 WorkBuddy 内置的 Node —— 用户 nvm 里
//     的 v22.23.4 安装残缺（npm 缺 @npmcli/config），且会触发 egg-watcher 卡死，
//     内置那份实测稳定。
function ensureModernNode() {
  const currentBin = process.execPath;
  const candidates = nodeCandidates().filter(bin => fs.existsSync(bin) && nodeMajor(bin) >= MIN_NODE);
  if (!candidates.length) {
    if (nodeMajor() >= MIN_NODE) return;
    console.error(`[node] 未找到 Node >=${MIN_NODE}。请执行 nvm use 16 或安装新版 Node。`);
    process.exit(1);
  }
  // 首选内置 Node（nodeCandidates 里 STOCK_NODE 之后就是内置版本），
  // 若当前已经是它则无需切换。
  const preferred = candidates[0];
  if (path.resolve(preferred) === path.resolve(currentBin)) return;

  const env = Object.assign({}, process.env);
  delete env.NODE_OPTIONS;

  const bin = preferred;
  const why = nodeMajor() < MIN_NODE ? '版本过低' : '非稳定版本';
  console.log(`[node] 当前 ${process.version}（${why}），改用 ${bin} (Node ${nodeMajor(bin)})`);
  env.STOCK_NODE = bin;
  // egg-scripts 内部还会 spawn `node`，必须把新 Node 目录放到 PATH 最前面
  setPathFirst(env, bin);
  const r = spawnSync(bin, [__filename].concat(process.argv.slice(2)), {
    cwd: APP_DIR, env, stdio: 'inherit', windowsHide: true,
  });
  process.exit(r.status == null ? 1 : r.status);
}

ensureModernNode();

function sleep(ms) {
  const sab = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(sab), 0, 0, ms);
}

// 通过监听端口找到占用进程 PID（返回数组，可能同时有 IPv4/IPv6 指向同一 PID）
function findPidsByPort(port) {
  let out = '';
  try {
    out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', windowsHide: true });
  } catch (e) {
    return [];
  }
  const pids = new Set();
  const re = new RegExp(':(' + port + ')\\s+\\S+\\s+LISTENING\\s+(\\d+)', 'g');
  let m;
  while ((m = re.exec(out)) !== null) pids.add(m[2]);
  return Array.from(pids);
}

// taskkill /T 结束整棵进程树（master + agent + workers）
function killTree(pid) {
  try {
    execFileSync('taskkill', ['/PID', pid, '/T', '/F'], { encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
    return true;
  } catch (e) {
    return false;
  }
}

function stop({ quiet = false } = {}) {
  const pids = findPidsByPort(PORT);
  if (!pids.length) {
    if (!quiet) console.log(`[stop] 端口 ${PORT} 上没有运行中的服务`);
    return;
  }
  if (!quiet) console.log(`[stop] 正在停止进程: ${pids.join(', ')}`);
  pids.forEach(killTree);
  // 等待端口释放，最多 5 秒
  for (let i = 0; i < 10; i++) {
    sleep(500);
    if (!findPidsByPort(PORT).length) break;
  }
  // 兜底：若仍有残留（多 master 场景），再杀一轮
  const left = findPidsByPort(PORT);
  if (left.length) {
    if (!quiet) console.log(`[stop] 清理残留进程: ${left.join(', ')}`);
    left.forEach(killTree);
    sleep(800);
  }
  if (!quiet) console.log('[stop] 已停止');
}

function start() {
  // 幂等：先清理旧进程，避免 EADDRINUSE
  const old = findPidsByPort(PORT);
  if (old.length) {
    console.log(`[start] 检测到旧进程 ${old.join(', ')}，先停止...`);
    stop({ quiet: true });
  }
  console.log(`[start] 启动后端: port=${PORT} workers=${WORKERS} title=${TITLE}`);
  const childEnv = Object.assign({}, process.env);
  delete childEnv.NODE_OPTIONS;
  // 关键：egg-scripts 启动 master 时用 `argv.node || 'node'`（从 PATH 找 node）。
  // Windows 上 npm 注入的可能是 Path 而非 PATH，导致旧 node 仍排在前面。
  // 这里显式传 --node=<当前 node 绝对路径>，并把该目录放到 PATH 最前，双保险。
  setPathFirst(childEnv, process.execPath);
  const args = [
    EGG_SCRIPTS, 'start', '--daemon', `--title=${TITLE}`, `--port=${PORT}`,
    `--workers=${WORKERS}`, `--node=${process.execPath}`,
  ];
  const child = spawn(process.execPath, args, {
    cwd: APP_DIR, stdio: 'inherit', windowsHide: true, env: childEnv,
  });
  child.on('exit', code => {
    if (code !== 0) {
      console.error(`[start] egg-scripts 退出码 ${code}`);
      process.exitCode = code;
      return;
    }
    // 等待端口就绪
    let ready = false;
    for (let i = 0; i < 40; i++) {
      if (findPidsByPort(PORT).length) { ready = true; break; }
      sleep(250);
    }
    if (ready) {
      console.log(`[start] 已就绪: http://127.0.0.1:${PORT}`);
      console.log('[start] 提示：后端重启会清空进程级缓存，首次选股前请先点「更新股票池」');
    } else {
      console.error(`[start] 启动超时，请查看日志 C:\\Users\\Administrator\\logs\\`);
      process.exitCode = 1;
    }
  });
}

function status() {
  const pids = findPidsByPort(PORT);
  if (pids.length) console.log(`[status] 运行中: http://127.0.0.1:${PORT} (PID ${pids.join(', ')})`);
  else console.log(`[status] 未运行 (端口 ${PORT} 无监听)`);
}

const cmd = (process.argv[2] || 'start').toLowerCase();
switch (cmd) {
  case 'start': start(); break;
  case 'stop': stop(); break;
  case 'restart': stop(); setTimeout(start, 800); break;
  case 'status': status(); break;
  default:
    console.error('用法: node scripts/serve.js <start|stop|restart|status>');
    process.exit(1);
}
