'use strict';

/**
 * 轻量通达信公式解析器
 * 支持选股常用语法：变量赋值(:= / :)、函数调用、四则运算、比较/逻辑运算。
 * 数据以"序列"（数组）为单位，与通达信一致；最后一条输出的最后一日为真即选中。
 *
 * 支持函数：MA EMA SMA DMA REF HHV LLV HHVBARS LLVBARS
 *           COUNT SUM ABS MAX MIN SQRT POW LN EXP INTPART
 *           CROSS LONGCROSS IF AND OR NOT BETWEEN EVERY EXIST LAST
 *           STD VAR SLOPE CONST FILTER BARSLAST BARSCOUNT
 *           NAMELIKE CODELIKE（需传入 meta.name / meta.code）
 * 支持字段：C/CLOSE O/OPEN H/HIGH L/LOW V/VOL AMOUNT/CAPITAL 等
 * 支持字符串字面量：'ST' "300" —— 作为常量序列供 NAMELIKE/CODELIKE 使用
 */

// ---------- 词法分析 ----------
function tokenize(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  const isDigit = c => c >= '0' && c <= '9';
  const isIdStart = c => /[A-Za-z_\u4e00-\u9fa5]/.test(c);
  const isIdPart = c => /[A-Za-z0-9_\u4e00-\u9fa5]/.test(c);
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    // 行注释 // 或 #
    if ((ch === '/' && src[i + 1] === '/') || ch === '#') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    // 块注释 { ... }
    if (ch === '{') { const e = src.indexOf('}', i + 1); i = e < 0 ? n : e + 1; continue; }
    // 字符串字面量 '...' 或 "..."
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let s = '';
      while (i < n && src[i] !== quote) { s += src[i++]; }
      if (i < n) i++; // 跳过结束引号
      tokens.push({ t: 'str', v: s });
      continue;
    }
    // 数字
    if (isDigit(ch) || (ch === '.' && isDigit(src[i + 1] || ''))) {
      let num = '';
      while (i < n && (isDigit(src[i]) || src[i] === '.')) num += src[i++];
      tokens.push({ t: 'num', v: parseFloat(num) });
      continue;
    }
    // 标识符（含中文）
    if (isIdStart(ch)) {
      let id = '';
      while (i < n && isIdPart(src[i])) id += src[i++];
      tokens.push({ t: 'id', v: id });
      continue;
    }
    // 双字符运算符
    const two = src.substr(i, 2);
    if (['>=', '<=', '!=', '<>', '=='].includes(two)) {
      tokens.push({ t: 'op', v: two === '<>' || two === '==' ? (two === '<>' ? '!=' : '=') : two });
      i += 2; continue;
    }
    // 赋值 := （输出 : 单独处理）
    if (two === ':=') { tokens.push({ t: 'op', v: ':=' }); i += 2; continue; }
    if ('+-*/(),;><=:'.includes(ch)) { tokens.push({ t: 'op', v: ch }); i++; continue; }
    throw new Error('无法识别的字符: ' + ch);
  }
  tokens.push({ t: 'eof', v: '' });
  return tokens;
}

// ---------- 语法分析（递归下降） ----------
class Parser {
  constructor(tokens) { this.toks = tokens; this.pos = 0; }
  peek() { return this.toks[this.pos]; }
  next() { return this.toks[this.pos++]; }
  eat(v) { if (this.peek().v === v) { this.pos++; return true; } return false; }
  isIdWord(word) { const p = this.peek(); return p.t === 'id' && p.v.toUpperCase() === word; }

  parseProgram() {
    const stmts = [];
    while (this.peek().t !== 'eof') {
      if (this.eat(';')) continue;
      stmts.push(this.parseStatement());
    }
    return stmts;
  }

  parseStatement() {
    // NAME := expr ; 或 NAME : expr ;
    if (this.peek().t === 'id') {
      const nx = this.toks[this.pos + 1];
      if (nx && nx.t === 'op' && (nx.v === ':=' || nx.v === ':')) {
        const name = this.next().v;
        const op = this.next().v;
        const expr = this.parseExpr();
        this.eat(';');
        return { name, expr, output: op === ':', assign: true };
      }
    }
    // 裸表达式（最后一条信号）
    const expr = this.parseExpr();
    this.eat(';');
    return { name: null, expr, output: true, assign: false };
  }

  parseExpr() { return this.parseOr(); }

  parseOr() {
    let left = this.parseAnd();
    while (this.isIdWord('OR')) { this.next(); left = { t: 'bin', op: 'OR', l: left, r: this.parseAnd() }; }
    return left;
  }
  parseAnd() {
    let left = this.parseCompare();
    while (this.isIdWord('AND')) { this.next(); left = { t: 'bin', op: 'AND', l: left, r: this.parseCompare() }; }
    return left;
  }
  parseCompare() {
    let left = this.parseAdd();
    while (['>', '<', '>=', '<=', '=', '!='].includes(this.peek().v)) {
      const op = this.next().v;
      left = { t: 'bin', op, l: left, r: this.parseAdd() };
    }
    return left;
  }
  parseAdd() {
    let left = this.parseMul();
    while (['+', '-'].includes(this.peek().v)) {
      const op = this.next().v;
      left = { t: 'bin', op, l: left, r: this.parseMul() };
    }
    return left;
  }
  parseMul() {
    let left = this.parseUnary();
    while (['*', '/'].includes(this.peek().v)) {
      const op = this.next().v;
      left = { t: 'bin', op, l: left, r: this.parseUnary() };
    }
    return left;
  }
  parseUnary() {
    if (this.peek().v === '-') { this.next(); return { t: 'un', op: '-', x: this.parseUnary() }; }
    if (this.isIdWord('NOT') && this.toks[this.pos + 1] && this.toks[this.pos + 1].v !== '(') {
      this.next(); return { t: 'un', op: 'NOT', x: this.parseUnary() };
    }
    return this.parseAtom();
  }
  parseAtom() {
    const p = this.peek();
    if (p.t === 'num') { this.next(); return { t: 'num', v: p.v }; }
    if (p.t === 'str') { this.next(); return { t: 'str', v: p.v }; }
    if (p.t === 'id') {
      const name = this.next().v;
      if (this.peek().v === '(') return this.parseCall(name);
      return { t: 'var', name };
    }
    if (this.peek().v === '(') {
      this.next(); const e = this.parseExpr();
      if (!this.eat(')')) throw new Error('缺少右括号 )');
      return e;
    }
    throw new Error('表达式错误，遇到: ' + p.v);
  }
  parseCall(name) {
    this.eat('(');
    const args = [];
    if (!this.eat(')')) {
      do { args.push(this.parseExpr()); } while (this.eat(','));
      if (!this.eat(')')) throw new Error('函数调用 ' + name + ' 缺少右括号');
    }
    return { t: 'call', name: name.toUpperCase(), args };
  }
}

// ---------- 求值 ----------
const FIELD_ALIAS = {
  C: 'close', CLOSE: 'close', 收盘: 'close', 收盘价: 'close',
  O: 'open', OPEN: 'open', 开盘: 'open', 开盘价: 'open',
  H: 'high', HIGH: 'high', 最高: 'high', 最高价: 'high',
  L: 'low', LOW: 'low', 最低: 'low', 最低价: 'low',
  V: 'volume', VOL: 'volume', VOLUME: 'volume', 成交量: 'volume', 量: 'volume',
  AMOUNT: 'amount', AMO: 'amount', 成交额: 'amount', 金额: 'amount',
};
// 中文函数名 -> 英文
const FN_CN = {
  '绝对值': 'ABS', '最大值': 'MAX', '最小值': 'MIN', '均线': 'MA', '指数均线': 'EMA',
  '上穿': 'CROSS', '引用': 'REF', '最高值': 'HHV', '最低值': 'LLV', '统计': 'COUNT',
  '求和': 'SUM', '标准差': 'STD', '条件': 'IF',
};

function run(parsed, data, meta) {
  const len = data.close.length;
  const metaInfo = meta || {};
  const vars = {};
  // 注入字段（大写 + 中文别名都指向同一序列）
  Object.keys(FIELD_ALIAS).forEach(k => { vars[k] = data[FIELD_ALIAS[k]]; });
  // 常量 CAPITAL（流通盘，可选）
  vars.CAPITAL = data.capital || new Array(len).fill(1);

  let outputSeries = null;
  const allValues = {};
  for (const stmt of parsed) {
    const arr = evalNode(stmt.expr, vars, len, metaInfo);
    if (stmt.name) {
      vars[stmt.name] = arr;
      vars[stmt.name.toUpperCase()] = arr;
      allValues[stmt.name] = arr;
    }
    if (stmt.output) outputSeries = arr;
  }
  if (!outputSeries && parsed.length) {
    const last = parsed[parsed.length - 1];
    outputSeries = evalNode(last.expr, vars, len, metaInfo);
  }
  const signal = outputSeries ? isTrue(outputSeries[outputSeries.length - 1]) : false;
  return { signal, values: allValues, output: outputSeries };
}

function isTrue(v) { return v != null && Number(v) !== 0; }

function evalNode(node, vars, n, meta) {
  switch (node.t) {
    case 'num': return new Array(n).fill(node.v);
    case 'str': return new Array(n).fill(node.v); // 字符串常量序列（供 NAMELIKE/CODELIKE）
    case 'var': {
      const arr = vars[node.name] || vars[node.name.toUpperCase()];
      if (!arr) throw new Error('未知变量或字段: ' + node.name);
      return arr;
    }
    case 'un': {
      const x = evalNode(node.x, vars, n, meta);
      return x.map(v => {
        if (node.op === '-') return v == null ? null : -v;
        if (node.op === 'NOT') return isTrue(v) ? 0 : 1;
        return v;
      });
    }
    case 'bin': {
      const l = evalNode(node.l, vars, n, meta);
      const r = evalNode(node.r, vars, n, meta);
      return binop(l, r, node.op);
    }
    case 'call': {
      const fnName = FN_CN[node.name] || node.name;
      const args = node.args.map(a => evalNode(a, vars, n, meta));
      return callFn(fnName, args, n, meta);
    }
    default: throw new Error('未知节点: ' + node.t);
  }
}

function binop(l, r, op) {
  const n = l.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = l[i], b = r[i];
    if (op === 'AND') { out[i] = (isTrue(a) && isTrue(b)) ? 1 : 0; continue; }
    if (op === 'OR') { out[i] = (isTrue(a) || isTrue(b)) ? 1 : 0; continue; }
    if (a == null || b == null) { out[i] = null; continue; }
    switch (op) {
      case '+': out[i] = a + b; break;
      case '-': out[i] = a - b; break;
      case '*': out[i] = a * b; break;
      case '/': out[i] = b === 0 ? null : a / b; break;
      case '>': out[i] = a > b ? 1 : 0; break;
      case '<': out[i] = a < b ? 1 : 0; break;
      case '>=': out[i] = a >= b ? 1 : 0; break;
      case '<=': out[i] = a <= b ? 1 : 0; break;
      case '=': out[i] = a === b ? 1 : 0; break;
      case '!=': out[i] = a !== b ? 1 : 0; break;
      default: out[i] = null;
    }
  }
  return out;
}

function param(args, idx, dflt) {
  const a = args[idx];
  if (!a) return dflt;
  const v = a[a.length - 1];
  return v == null ? dflt : Number(v);
}

function callFn(name, args, n, meta) {
  if (!args.length) throw new Error('函数 ' + name + ' 缺少参数');
  const A = args[0];
  switch (name) {
    // 名称/代码匹配（返回常量布尔序列，基于股票元信息）
    case 'NAMELIKE': {
      const arr = args[0];
      const pattern = arr && arr.length ? String(arr[arr.length - 1]) : '';
      const stockName = String((meta && meta.name) || '');
      const hit = stockName.indexOf(pattern) >= 0 ? 1 : 0;
      return new Array(n).fill(hit);
    }
    case 'CODELIKE': {
      const arr = args[0];
      const pattern = arr && arr.length ? String(arr[arr.length - 1]) : '';
      const code = String((meta && meta.code) || '');
      const hit = code.indexOf(pattern) >= 0 ? 1 : 0;
      return new Array(n).fill(hit);
    }
    case 'MA': return ma(A, param(args, 1, 5));
    case 'EMA': return ema(A, param(args, 1, 12));
    case 'SMA': return sma(A, param(args, 1, 3), param(args, 2, 1));
    case 'DMA': return dma(A, args[1], param(args, 2, 1));
    case 'REF': return ref(A, param(args, 1, 1));
    case 'HHV': return hhv(A, param(args, 1, 5));
    case 'LLV': return llv(A, param(args, 1, 5));
    case 'HHVBARS': return hhvbars(A, param(args, 1, 5));
    case 'LLVBARS': return llvbars(A, param(args, 1, 5));
    case 'COUNT': return countN(A, param(args, 1, 5));
    case 'SUM': return sumN(A, param(args, 1, 5));
    case 'ABS': return A.map(v => v == null ? null : Math.abs(v));
    case 'SQRT': return A.map(v => v == null || v < 0 ? null : Math.sqrt(v));
    case 'LN': return A.map(v => v == null || v <= 0 ? null : Math.log(v));
    case 'EXP': return A.map(v => v == null ? null : Math.exp(v));
    case 'INTPART': return A.map(v => v == null ? null : Math.trunc(v));
    case 'MAX': return pair(A, args[1], (a, b) => Math.max(a, b));
    case 'MIN': return pair(A, args[1], (a, b) => Math.min(a, b));
    case 'POW': return pair(A, args[1], (a, b) => Math.pow(a, b));
    case 'MOD': return pair(A, args[1], (a, b) => b === 0 ? null : a % b);
    case 'CROSS': return cross(A, args[1]);
    case 'LONGCROSS': return longcross(A, args[1], param(args, 2, 5));
    case 'IF': return ifElse(A, args[1], args[2]);
    case 'BETWEEN': return between(A, args[1], args[2]);
    case 'EVERY': return everyN(A, param(args, 1, 5));
    case 'EXIST': return existN(A, param(args, 1, 5));
    case 'LAST': return lastN(A, param(args, 1, 2), param(args, 2, 0));
    case 'STD': return stdN(A, param(args, 1, 5));
    case 'VAR': return varN(A, param(args, 1, 5));
    case 'SLOPE': return slopeN(A, param(args, 1, 5));
    case 'CONST': return constVal(A);
    case 'FILTER': return filterN(A, param(args, 1, 5));
    case 'BARSLAST': return barsLast(A);
    case 'BARSCOUNT': { const out = new Array(n); for (let i = 0; i < n; i++) out[i] = i + 1; return out; }
    default: throw new Error('不支持的函数: ' + name);
  }
}

// ---------- 指标函数实现 ----------
function ma(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(null);
  let sum = 0; const q = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) { sum = 0; q.length = 0; continue; }
    q.push(v); sum += v;
    if (q.length > N) sum -= q.shift();
    if (q.length === N) out[i] = sum / N;
  }
  return out;
}
function ema(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(null);
  const a = 2 / (N + 1);
  let prev = null;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) continue;
    prev = prev == null ? v : a * v + (1 - a) * prev;
    out[i] = prev;
  }
  return out;
}
function sma(arr, N, M) {
  N = Math.max(1, Math.round(N)); M = Math.max(1, Math.round(M));
  const out = new Array(arr.length).fill(null);
  let prev = null;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) continue;
    prev = prev == null ? v : (M * v + (N - M) * prev) / N;
    out[i] = prev;
  }
  return out;
}
function dma(arr, weight, N) {
  const out = new Array(arr.length).fill(null);
  let prev = null;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) continue;
    const w = weight[i] == null ? null : weight[i] / Math.max(1, N);
    if (w == null) continue;
    prev = prev == null ? v : w * v + (1 - w) * prev;
    out[i] = prev;
  }
  return out;
}
function ref(arr, N) {
  N = Math.round(N);
  const out = new Array(arr.length).fill(null);
  for (let i = N; i < arr.length; i++) out[i] = arr[i - N];
  return out;
}
// 单调队列求窗口极值。
// 注意：队列必须存「索引」而非「值」—— 只存值时，被更小值挤出的队首元素
// 无法再判断其是否已滑出窗口，会导致过期值长期滞留、窗口最大值偏大。
// （实测：600850 的 HHV(V,120) 在 idx224 返回了窗口外的 65354896，实际应为 46617550）
function hhv(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(null); const q = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) { q.length = 0; continue; }
    while (q.length && arr[q[q.length - 1]] <= v) q.pop();
    q.push(i);
    while (q.length && q[0] < i - N + 1) q.shift();  // 显式淘汰滑出窗口的索引
    out[i] = arr[q[0]];
  }
  return out;
}
function llv(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(null); const q = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null) { q.length = 0; continue; }
    while (q.length && arr[q[q.length - 1]] >= v) q.pop();
    q.push(i);
    while (q.length && q[0] < i - N + 1) q.shift();
    out[i] = arr[q[0]];
  }
  return out;
}
function hhvbars(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(null);
  for (let i = 0; i < arr.length; i++) {
    let max = -Infinity, bars = 0;
    for (let j = Math.max(0, i - N + 1); j <= i; j++) {
      if (arr[j] != null && arr[j] >= max) { max = arr[j]; bars = i - j; }
    }
    if (max !== -Infinity) out[i] = bars;
  }
  return out;
}
function llvbars(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(null);
  for (let i = 0; i < arr.length; i++) {
    let min = Infinity, bars = 0;
    for (let j = Math.max(0, i - N + 1); j <= i; j++) {
      if (arr[j] != null && arr[j] <= min) { min = arr[j]; bars = i - j; }
    }
    if (min !== Infinity) out[i] = bars;
  }
  return out;
}
function countN(arr, N) { return sumN(arr.map(v => v == null ? 0 : (Number(v) !== 0 ? 1 : 0)), N); }
function sumN(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(null);
  let s = 0; const q = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i] == null ? 0 : arr[i];
    q.push(v); s += v; if (q.length > N) s -= q.shift();
    out[i] = s;
  }
  return out;
}
function pair(a, b, fn) {
  return a.map((v, i) => (v == null || b[i] == null) ? null : fn(v, b[i]));
}
function cross(a, b) {
  const out = new Array(a.length).fill(0);
  for (let i = 1; i < a.length; i++) {
    if (a[i] == null || b[i] == null || a[i - 1] == null || b[i - 1] == null) continue;
    out[i] = (a[i] > b[i] && a[i - 1] <= b[i - 1]) ? 1 : 0;
  }
  return out;
}
function longcross(a, b, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(a.length).fill(0);
  for (let i = N; i < a.length; i++) {
    if (a[i] == null || b[i] == null || a[i] <= b[i]) continue;
    let ok = true;
    for (let j = i - N; j < i; j++) { if (a[j] == null || b[j] == null || a[j] > b[j]) { ok = false; break; } }
    out[i] = ok ? 1 : 0;
  }
  return out;
}
function ifElse(cond, a, b) {
  return cond.map((c, i) => isTrue(c) ? a[i] : b[i]);
}
function between(a, b, c) {
  return a.map((v, i) => {
    if (v == null || b[i] == null || c[i] == null) return null;
    const lo = Math.min(b[i], c[i]), hi = Math.max(b[i], c[i]);
    return (v >= lo && v <= hi) ? 1 : 0;
  });
}
function everyN(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(0);
  for (let i = 0; i < arr.length; i++) {
    let ok = true;
    for (let j = Math.max(0, i - N + 1); j <= i; j++) { if (!isTrue(arr[j])) { ok = false; break; } }
    out[i] = ok ? 1 : 0;
  }
  return out;
}
function existN(arr, N) {
  N = Math.max(1, Math.round(N));
  const out = new Array(arr.length).fill(0);
  for (let i = 0; i < arr.length; i++) {
    let ok = false;
    for (let j = Math.max(0, i - N + 1); j <= i; j++) { if (isTrue(arr[j])) { ok = true; break; } }
    out[i] = ok ? 1 : 0;
  }
  return out;
}
function lastN(arr, A, B) {
  const out = new Array(arr.length).fill(0);
  for (let i = 0; i < arr.length; i++) {
    let ok = true;
    const from = i - Math.round(A), to = i - Math.round(B);
    if (from < 0) { out[i] = 0; continue; }
    for (let j = to; j <= from; j++) { if (!isTrue(arr[j])) { ok = false; break; } }
    out[i] = ok ? 1 : 0;
  }
  return out;
}
function stdN(arr, N) {
  N = Math.max(2, Math.round(N));
  const out = new Array(arr.length).fill(null);
  for (let i = N - 1; i < arr.length; i++) {
    let s = 0, s2 = 0, c = 0;
    for (let j = i - N + 1; j <= i; j++) { const v = arr[j]; if (v == null) continue; s += v; s2 += v * v; c++; }
    if (c === N) { const m = s / N; out[i] = Math.sqrt(Math.max(0, s2 / N - m * m)); }
  }
  return out;
}
function varN(arr, N) { return stdN(arr, N).map(v => v == null ? null : v * v); }
function slopeN(arr, N) {
  N = Math.max(2, Math.round(N));
  const out = new Array(arr.length).fill(null);
  for (let i = N - 1; i < arr.length; i++) {
    let sx = 0, sy = 0, sxy = 0, sxx = 0, c = 0;
    for (let j = i - N + 1; j <= i; j++) {
      const v = arr[j]; if (v == null) continue;
      const x = j; sx += x; sy += v; sxy += x * v; sxx += x * x; c++;
    }
    if (c === N) { const den = N * sxx - sx * sx; out[i] = den === 0 ? 0 : (N * sxy - sx * sy) / den; }
  }
  return out;
}
function constVal(arr) {
  let last = null;
  for (let i = arr.length - 1; i >= 0; i--) { if (arr[i] != null) { last = arr[i]; break; } }
  return new Array(arr.length).fill(last);
}
function filterN(arr, N) {
  const out = arr.map(v => isTrue(v) ? 1 : 0);
  let block = 0;
  for (let i = 0; i < out.length; i++) {
    if (block > 0) { out[i] = 0; block--; }
    if (isTrue(arr[i]) && out[i] === 1) block = Math.max(0, Math.round(N));
  }
  return out;
}
function barsLast(arr) {
  const out = new Array(arr.length).fill(null);
  let last = -1;
  for (let i = 0; i < arr.length; i++) {
    if (isTrue(arr[i])) last = i;
    out[i] = last < 0 ? null : i - last;
  }
  return out;
}

// ---------- 对外接口 ----------
function compile(formulaText) {
  const tokens = tokenize(String(formulaText || ''));
  const stmts = new Parser(tokens).parseProgram();
  if (!stmts.length) throw new Error('公式为空');
  return { stmts };
}
function evaluate(compiled, data, meta) { return run(compiled.stmts, data, meta); }

module.exports = { compile, evaluate, tokenize };
