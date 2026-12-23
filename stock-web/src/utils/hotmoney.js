import React from 'react';
import { Tag, Tooltip } from 'antd';

// 游资追踪页面共享的格式化与列定义（列表页与明细页共用）

export const fmtDate = d => (String(d || '').length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d);
export const shortDate = d => (String(d || '').length === 8 ? `${d.slice(4, 6)}/${d.slice(6, 8)}` : d);

// 金额格式化：元 -> 万/亿
export function fmtAmount(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  const abs = Math.abs(n);
  if (abs >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(n / 1e4).toFixed(1)}万`;
  return n.toFixed(0);
}

// 介入度着色：净买入占比越高越红，净卖出转绿
export const degreeColor = d => {
  const n = Number(d);
  if (!Number.isFinite(n) || n === 0) return '#999';
  return n > 0 ? '#f5222d' : '#52c41a';
};

// 风格标签配色
export const TAG_COLOR = {
  顶级游资: 'red',
  新生代: 'volcano',
  短线打板: 'orange',
  区域游资: 'gold',
  量化打板: 'blue',
  散户合力: 'green',
  机构资金: 'purple',
  趋势波段: 'magenta',
  浙江帮: 'cyan',
};

// 席位可选风格
export const STYLE_OPTIONS = [
  '顶级游资', '新生代', '短线打板', '区域游资',
  '量化打板', '趋势波段', '散户合力', '机构资金', '浙江帮',
];

// 介入明细列定义（onGoKline 用于点击个股跳转 K 线）
export function buildDetailColumns(onGoKline) {
  return [
    {
      title: '介入日期',
      dataIndex: 'date',
      width: 100,
      render: v => fmtDate(v),
    },
    {
      title: '介入时点',
      dataIndex: 'time',
      width: 88,
      align: 'center',
      render: v => (v ? <Tag color="blue">{v}</Tag> : <span style={{ color: '#ccc' }}>—</span>),
    },
    {
      title: '股票',
      dataIndex: 'name',
      width: 150,
      render: (v, r) => (
        <a onClick={() => onGoKline(r)}>
          {v} <span style={{ color: '#999', fontSize: 12 }}>{r.code}</span>
        </a>
      ),
    },
    {
      title: '现价',
      dataIndex: 'price',
      width: 78,
      align: 'right',
      render: v => (v == null ? '-' : v),
    },
    {
      title: '涨跌幅',
      dataIndex: 'changePercent',
      width: 84,
      align: 'right',
      render: v => (v == null ? '-' : (
        <span style={{ color: v > 0 ? '#f5222d' : v < 0 ? '#52c41a' : '#999' }}>
          {v > 0 ? '+' : ''}{v}%
        </span>
      )),
    },
    {
      title: '买入额',
      dataIndex: 'buy',
      width: 88,
      align: 'right',
      render: v => (v ? <span style={{ color: '#f5222d' }}>{fmtAmount(v)}</span> : '-'),
    },
    {
      title: '卖出额',
      dataIndex: 'sell',
      width: 88,
      align: 'right',
      render: v => (v ? <span style={{ color: '#52c41a' }}>{fmtAmount(v)}</span> : '-'),
    },
    {
      title: '净买入',
      dataIndex: 'net',
      width: 92,
      align: 'right',
      render: v => (
        <b style={{ color: v > 0 ? '#f5222d' : v < 0 ? '#52c41a' : '#999' }}>
          {fmtAmount(v)}
        </b>
      ),
    },
    {
      title: '介入度',
      dataIndex: 'degree',
      width: 90,
      align: 'right',
      render: v => (v == null ? '-' : <b style={{ color: degreeColor(v) }}>{v}%</b>),
    },
    {
      title: '当日成交额',
      dataIndex: 'amount',
      width: 96,
      align: 'right',
      render: v => fmtAmount(v),
    },
    {
      title: '席位',
      dataIndex: 'dept',
      width: 220,
      render: v => (
        <Tooltip title={v}>
          <span style={{ color: '#999', fontSize: 12, display: 'inline-block', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'middle' }}>
            {v}
          </span>
        </Tooltip>
      ),
    },
    {
      title: '上榜原因',
      dataIndex: 'explanation',
      width: 180,
      render: v => <span style={{ color: '#888', fontSize: 12 }}>{v}</span>,
    },
  ];
}
