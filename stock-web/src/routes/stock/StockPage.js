import React, { Component } from 'react';
import {
  Table, Button, Input, message, Tag, Popconfirm, Modal, Icon,
  Select, Row, Col, Card, Dropdown, Menu,
} from 'antd';
import * as api from '../../services/stock';
import { withQuery, readQuery } from '../../utils/nav';

const Option = Select.Option;

// 中国股市约定：涨=红，跌=绿
const formatChange = value => {
  if (value === null || value === undefined) return '--';
  const cls = value > 0 ? 'up' : value < 0 ? 'down' : '';
  const prefix = value > 0 ? '+' : '';
  return <span className={cls}>{prefix}{value}%</span>;
};

// 涨跌额：金额，不带 % 号
const formatAmount = value => {
  if (value === null || value === undefined) return '--';
  const cls = value > 0 ? 'up' : value < 0 ? 'down' : '';
  const prefix = value > 0 ? '+' : '';
  return <span className={cls}>{prefix}{Number(value).toFixed(2)}</span>;
};

class StockPage extends Component {

  state = {
    list: [], total: 0, page: 0, size: 10, keyword: '', loading: false,
    groups: [], activeGroup: api.DEFAULT_GROUP,
    addVisible: false, searchKeyword: '', searchResult: [], searching: false, searched: false, addingCode: '', addGroup: api.DEFAULT_GROUP,
    groupModal: false, groupEditId: null, groupName: '', savingGroup: false,
    selectedRowKeys: [], batchGroup: api.DEFAULT_GROUP, batching: false,
    pinnedCodes: api.getPinnedCodes(),
  };

  // 本地按置顶代码排序：置顶的按置顶先后排在最前，其余保持代码升序
  sortPinned = (list, pinnedCodes) => {
    const rank = code => {
      const i = pinnedCodes.indexOf(code);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...list].sort((a, b) => {
      const d = rank(a.code) - rank(b.code);
      return d !== 0 ? d : String(a.code).localeCompare(String(b.code));
    });
  };

  componentDidMount() {
    // hash history 不支持 location.state，分组参数统一从 query 读取（兼容旧 state）
    const q = readQuery(this.props.location);
    const passed = (this.props.location && this.props.location.state) || {};
    const activeGroup = q.group || passed.group || api.getActiveGroup();
    api.setActiveGroup(activeGroup);
    // K线页加入/取消自选后，同步刷新已缓存的行情列表
    window.addEventListener('stock-watchlist-changed', this.onWatchChanged);
    this.setState({ activeGroup }, () => {
      this.loadGroups();
      this.load();
    });
  }

  componentWillUnmount() {
    window.removeEventListener('stock-watchlist-changed', this.onWatchChanged);
  }

  onWatchChanged = () => this.load();

  load = async () => {
    const { page, size, keyword, activeGroup } = this.state;
    this.setState({ loading: true });
    try {
      const { data } = await api.getAll({ page, size, keyword, group: activeGroup });
      if (data.code === 1) {
        const pinnedCodes = api.getPinnedCodes();
        this.setState({ list: this.sortPinned(data.data.list, pinnedCodes), total: data.data.total });
      }
    } catch (e) {
      message.error('自选列表加载失败');
    }
    this.setState({ loading: false });
  };

  loadGroups = async () => {
    try {
      const { data } = await api.groups();
      if (data.code !== 1) return;
      const groups = data.data || [];
      let activeGroup = this.state.activeGroup;
      if (activeGroup !== 'ALL' && !groups.some(g => g.name === activeGroup)) {
        activeGroup = api.DEFAULT_GROUP;
      }
      api.setActiveGroup(activeGroup);
      this.setState({ groups, activeGroup });
    } catch (e) {
      // 分组加载失败不影响列表
    }
  };

  switchGroup = name => {
    if (name === this.state.activeGroup) return;
    api.setActiveGroup(name);
    this.setState({ activeGroup: name, page: 0 }, this.load);
  };

  handleSearch = () => { this.setState({ page: 0 }, this.load); };

  // 跳转K线详情：代码/市场走路由，行情与当前分组通过 query 带过去
  // （hash history 不支持 location.state）
  openKline = record => {
    const { history } = this.props;
    const market = record.market || (/^(920|4|8)/.test(String(record.code)) ? 'BJ' : (/^(6|9)/.test(String(record.code)) ? 'SH' : 'SZ'));
    history.push(
      withQuery(`/stock/kline/${encodeURIComponent(market)}/${encodeURIComponent(record.code)}`, {
        from: '/stock/list', group: this.state.activeGroup,
        name: record.name, price: record.price, changePercent: record.changePercent,
      }),
    );
  };

  handleRefresh = async () => {
    this.setState({ loading: true });
    try {
      const { data } = await api.refresh();
      message.success(data.msg || '行情已更新');
      await this.load();
    } catch (e) {
      message.error('刷新失败，请稍后重试');
      this.setState({ loading: false });
    }
  };

  // ---------- 分组管理 ----------
  openGroup = group => {
    this.setState({
      groupModal: true,
      groupEditId: group ? group.id : null,
      groupName: group ? group.name : '',
    });
  };

  saveGroup = async () => {
    const name = this.state.groupName.trim();
    if (!name) { message.warning('请输入分组名称'); return; }
    this.setState({ savingGroup: true });
    try {
      const { groupEditId } = this.state;
      const { data } = groupEditId
        ? await api.renameGroup(groupEditId, name)
        : await api.createGroup({ name });
      if (data.code === 1) {
        message.success(data.msg || '操作成功');
        this.setState({ groupModal: false }, () => {
          this.loadGroups();
          if (!groupEditId) this.switchGroup(name);
        });
      } else message.error(data.msg || '操作失败');
    } catch (e) { message.error('分组保存失败'); }
    this.setState({ savingGroup: false });
  };

  removeGroup = async group => {
    try {
      const { data } = await api.removeGroup(group.id);
      if (data.code === 1) {
        message.success(data.msg || '分组已删除');
        this.setState({ activeGroup: api.DEFAULT_GROUP }, () => {
          this.loadGroups();
          this.load();
        });
      } else message.error(data.msg || '删除失败');
    } catch (e) { message.error('删除分组失败'); }
  };

  // ---------- 添加股票（搜索公开行情） ----------
  openAdd = () => {
    const target = this.state.activeGroup === 'ALL' ? api.DEFAULT_GROUP : this.state.activeGroup;
    this.setState({
      addVisible: true, searchKeyword: '', searchResult: [], searched: false,
      addingCode: '', addGroup: target,
    });
  };

  closeAdd = () => {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.setState({ addVisible: false });
  };

  // 输入即搜（400ms 防抖），空词清空结果
  onSearchInput = e => {
    const value = e.target.value;
    this.setState({ searchKeyword: value });
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const kw = value.trim();
    if (!kw) { this.setState({ searchResult: [], searched: false }); return; }
    this.searchTimer = setTimeout(() => this.doSearch(value), 400);
  };

  doSearch = async (value) => {
    const kw = String(value === undefined ? this.state.searchKeyword : value).trim();
    if (!kw) return;
    this.setState({ searching: true, searched: true });
    try {
      const { data } = await api.search(kw);
      if (data.code === 1) this.setState({ searchResult: data.data || [] });
      else message.error(data.msg || '搜索失败');
    } catch (e) {
      message.error('搜索服务暂时不可用');
    }
    this.setState({ searching: false });
  };

  handleAdd = async item => {
    this.setState({ addingCode: item.code });
    try {
      const { data } = await api.add({
        code: item.code, name: item.name, market: item.market, group: this.state.addGroup,
      });
      if (data.code === 1) {
        message.success(`已加入「${this.state.addGroup}」`);
        this.setState(prev => ({
          searchResult: prev.searchResult.map(x => x.code === item.code ? { ...x, added: true } : x),
        }));
        this.loadGroups();
        this.load();
      } else {
        message.error(data.msg || '加入失败');
      }
    } catch (e) {
      message.error('加入失败，请稍后重试');
    }
    this.setState({ addingCode: '' });
  };

  // ---------- 置顶 / 移组 / 删除 ----------
  // 本地置顶/取消置顶（单行），按代码记录，仅存浏览器，不落库
  togglePin = record => {
    const code = record.code;
    const pinnedCodes = api.getPinnedCodes();
    const isPinned = pinnedCodes.indexOf(code) >= 0;
    const next = isPinned
      ? pinnedCodes.filter(c => c !== code)
      : [code].concat(pinnedCodes);
    api.setPinnedCodes(next);
    this.setState({
      pinnedCodes: next,
      list: this.sortPinned(this.state.list, next),
    });
    message.success(isPinned ? '已取消置顶' : '已置顶');
  };

  // 单行移组（下拉选择目标分组）
  moveOne = async (record, group) => {
    if (group === (record.group || api.DEFAULT_GROUP)) return;
    try {
      const { data } = await api.batchGroup([record._id], group);
      if (data.code === 1) {
        message.success(`已将 ${record.name || record.code} 移入「${group}」`);
        this.loadGroups();
        this.load();
      } else message.error(data.msg || '移动失败');
    } catch (e) { message.error('移动失败，请稍后重试'); }
  };

  handleDelete = async id => {
    const res = await api.remove(id);
    if (res.data.code === 1) {
      message.success(res.data.msg || '删除成功');
      this.loadGroups();
      this.load();
    } else {
      message.error(res.data.msg || '删除失败');
    }
  };

  // ---------- 批量移入分组 ----------
  handleBatchGroup = async () => {
    const { selectedRowKeys, batchGroup } = this.state;
    if (!selectedRowKeys.length) { message.warning('请先勾选股票'); return; }
    this.setState({ batching: true });
    try {
      const { data } = await api.batchGroup(selectedRowKeys, batchGroup);
      if (data.code === 1) {
        message.success(`已将 ${data.updated || selectedRowKeys.length} 只股票移入「${batchGroup}」`);
        this.setState({ selectedRowKeys: [] }, () => {
          this.loadGroups();
          this.load();
        });
      } else message.error(data.msg || '批量移动失败');
    } catch (e) {
      message.error('批量移动失败，请稍后重试');
    }
    this.setState({ batching: false });
  };

  // 批量置顶 / 取消置顶（本地）；selectedRowKeys 是 _id，需映射为代码
  handleBatchPin = pinned => {
    const { selectedRowKeys, list } = this.state;
    if (!selectedRowKeys.length) { message.warning('请先勾选股票'); return; }
    const selected = new Set(selectedRowKeys.map(String));
    const codes = list.filter(r => selected.has(String(r._id))).map(r => r.code);
    let next = api.getPinnedCodes();
    if (pinned) {
      next = codes.concat(next.filter(c => codes.indexOf(c) < 0));
    } else {
      const rm = new Set(codes);
      next = next.filter(c => !rm.has(c));
    }
    api.setPinnedCodes(next);
    this.setState({
      pinnedCodes: next,
      selectedRowKeys: [],
      list: this.sortPinned(list, next),
    });
    message.success(`已${pinned ? '置顶' : '取消置顶'} ${codes.length} 只`);
  };

  // 批量删除
  handleBatchRemove = async () => {
    const { selectedRowKeys } = this.state;
    if (!selectedRowKeys.length) { message.warning('请先勾选股票'); return; }
    this.setState({ batching: true });
    try {
      const { data } = await api.batchRemove(selectedRowKeys);
      if (data.code === 1) {
        message.success(`已删除 ${data.removed || selectedRowKeys.length} 只`);
        this.setState({ selectedRowKeys: [] }, () => {
          this.loadGroups();
          this.load();
        });
      } else message.error(data.msg || '删除失败');
    } catch (e) {
      message.error('删除失败，请稍后重试');
    }
    this.setState({ batching: false });
  };

  render() {
    const {
      list, total, page, size, keyword, loading,
      groups, activeGroup,
      addVisible, searchKeyword, searchResult, searching, searched, addingCode, addGroup,
      groupModal, groupEditId, groupName, savingGroup,
      selectedRowKeys, batchGroup, batching, pinnedCodes,
    } = this.state;
    const groupOptions = groups.map(g => <Option key={g.name} value={g.name}>{g.name}</Option>);
    const allCount = groups.reduce((sum, g) => sum + (g.count || 0), 0);

    const columns = [
      {
        title: '代码', dataIndex: 'code', width: 100,
        render: v => <a style={{ fontWeight: 500 }}>{v}</a>,
      },
      {
        title: '名称', dataIndex: 'name', width: 150,
        render: (v, record) => (
          <span>
            {pinnedCodes.indexOf(record.code) >= 0 && <Icon type="pushpin" style={{ color: '#f5222d', marginRight: 6 }} title="已置顶" />}
            <a>{v}</a>
          </span>
        ),
      },
      { title: '分组', dataIndex: 'group', width: 110, render: v => <Tag>{v || api.DEFAULT_GROUP}</Tag> },
      { title: '市场', dataIndex: 'market', width: 80, render: v => <Tag color={v === 'SH' ? 'blue' : 'green'}>{v}</Tag> },
      { title: '最新价', dataIndex: 'price', width: 110, render: v => v == null ? '--' : Number(v).toFixed(2) },
      { title: '涨跌额', dataIndex: 'change', width: 110, render: v => formatAmount(v) },
      { title: '涨跌幅', dataIndex: 'changePercent', width: 110, render: v => formatChange(v) },
      {
        title: '更新时间', dataIndex: 'updatedAt', width: 150,
        render: v => v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '--',
      },
      {
        title: '操作', width: 260,
        render: (_, record) => {
          const isPinned = pinnedCodes.indexOf(record.code) >= 0;
          const moveMenu = (
            <Menu onClick={({ key }) => this.moveOne(record, key)}>
              {groups.map(g => (
                <Menu.Item key={g.name} disabled={g.name === (record.group || api.DEFAULT_GROUP)}>{g.name}</Menu.Item>
              ))}
            </Menu>
          );
          return (
            <span style={{ whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
              <Button size="small" type="primary" icon="line-chart" onClick={() => this.openKline(record)}>K线</Button>
              <Button
                size="small" style={{ marginLeft: 8 }}
                icon="pushpin" type={isPinned ? 'danger' : 'default'}
                title={isPinned ? '点击取消置顶' : '点击置顶'}
                onClick={() => this.togglePin(record)}
              >{isPinned ? '已置顶' : '置顶'}</Button>
              <Dropdown overlay={moveMenu} trigger={['click']}>
                <Button size="small" style={{ marginLeft: 8 }} icon="swap">移组</Button>
              </Dropdown>
              <Popconfirm title="确认删除?" onConfirm={() => this.handleDelete(record._id)}>
                <Button size="small" type="danger" style={{ marginLeft: 8 }}>删除</Button>
              </Popconfirm>
            </span>
          );
        },
      },
    ];

    const searchColumns = [
      { title: '代码', dataIndex: 'code', width: 100 },
      { title: '名称', dataIndex: 'name', width: 150 },
      { title: '市场', dataIndex: 'market', width: 90, render: v => <Tag color={v === 'SH' ? 'blue' : 'green'}>{v}</Tag> },
      { title: '拼音', dataIndex: 'pinyin', width: 100, render: v => v || '--' },
      {
        title: '操作', width: 110,
        render: (_, r) => r.added
          ? <Button size="small" disabled>已加入</Button>
          : <Button size="small" type="primary" loading={addingCode === r.code} onClick={() => this.handleAdd(r)}>加入</Button>,
      },
    ];

    return (
      <div>
        <div className="page-title">
          自选股 <Tag>分组管理</Tag>
          <span style={{ fontSize: 13, color: '#999', fontWeight: 'normal', marginLeft: 8 }}>
            当前：{activeGroup === 'ALL' ? '全部' : activeGroup} · {total} 只
          </span>
        </div>

        <Row gutter={16}>
          <Col span={5}>
            <Card
              title="自选分组" size="small"
              extra={<Button size="small" icon="plus" onClick={() => this.openGroup(null)}>新增</Button>}
            >
              <div
                className={`group-item ${activeGroup === 'ALL' ? 'active' : ''}`}
                onClick={() => this.switchGroup('ALL')}
              >
                <Icon type="appstore" style={{ marginRight: 8 }} />全部
                <span className="group-count">{allCount}</span>
              </div>
              {groups.map(g => (
                <div
                  key={g.id}
                  className={`group-item ${activeGroup === g.name ? 'active' : ''}`}
                  onClick={() => this.switchGroup(g.name)}
                >
                  <Icon type={g.isDefault ? 'star' : 'folder'} style={{ marginRight: 8 }} />
                  <span>{g.name}</span>
                  <span className="group-count">{g.count}</span>
                  {!g.isDefault && (
                    <span className="group-actions" onClick={e => e.stopPropagation()}>
                      <Button size="small" icon="edit" onClick={() => this.openGroup(g)} />
                      <Popconfirm title={`删除「${g.name}」？组内股票将移入默认分组`} onConfirm={() => this.removeGroup(g)}>
                        <Button size="small" icon="delete" type="danger" />
                      </Popconfirm>
                    </span>
                  )}
                </div>
              ))}
              <div style={{ color: '#999', fontSize: 12, marginTop: 12, lineHeight: '18px' }}>
                点击分组筛选股票；删除分组时股票会移入默认分组。
              </div>
            </Card>
          </Col>

          <Col span={19}>
            <div style={{ marginBottom: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Input
                placeholder="列表内搜索：代码 / 名称"
                value={keyword}
                onChange={e => this.setState({ keyword: e.target.value })}
                onPressEnter={this.handleSearch}
                style={{ width: 240 }}
              />
              <Button onClick={this.handleSearch}>查询</Button>
              <Button type="primary" icon="plus" onClick={this.openAdd}>添加股票</Button>
              <Button icon="reload" onClick={this.handleRefresh} loading={loading}>刷新行情</Button>
            </div>
            {selectedRowKeys.length > 0 && (
              <div style={{
                marginBottom: 12, padding: '8px 12px', background: '#e6f7ff',
                border: '1px solid #91d5ff', borderRadius: 4,
                display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
              }}>
                <span style={{ color: '#1890ff' }}>已选 {selectedRowKeys.length} 只</span>
                <Select style={{ width: 160 }} value={batchGroup} onChange={v => this.setState({ batchGroup: v })}>
                  {groupOptions}
                </Select>
                <Button type="primary" icon="swap" loading={batching} onClick={this.handleBatchGroup}>移入分组</Button>
                <Button icon="pushpin" loading={batching} onClick={() => this.handleBatchPin(true)}>批量置顶</Button>
                <Button icon="pull-request" loading={batching} onClick={() => this.handleBatchPin(false)}>取消置顶</Button>
                <Popconfirm title={`确认删除选中的 ${selectedRowKeys.length} 只?`} onConfirm={this.handleBatchRemove}>
                  <Button type="danger" icon="delete" loading={batching}>批量删除</Button>
                </Popconfirm>
                <Button onClick={() => this.setState({ selectedRowKeys: [] })}>取消选择</Button>
              </div>
            )}
            <Table
              rowKey="_id" columns={columns} dataSource={list} loading={loading}
              rowSelection={{
                selectedRowKeys,
                onChange: keys => this.setState({ selectedRowKeys: keys }),
              }}
              onRow={record => ({
                onClick: e => {
                  // 点复选框/选择列时不要触发行跳转 K 线
                  if (e && e.target && e.target.closest && e.target.closest('.ant-checkbox-wrapper, .ant-selection-column')) return;
                  this.openKline(record);
                },
                style: { cursor: 'pointer' },
              })}
              pagination={{
                current: page + 1, total, pageSize: size,
                onChange: p => this.setState({ page: p - 1 }, this.load),
              }}
            />
          </Col>
        </Row>

        {/* 添加股票弹窗：搜索公开行情，并指定分组 */}
        <Modal
          title="添加股票到自选" visible={addVisible} onCancel={this.closeAdd}
          footer={null} width={720} destroyOnClose
        >
          <div style={{ marginBottom: 12, display: 'flex', gap: 8 }}>
            <Input
              placeholder="代码 / 中文 / 拼音首字母 / 全拼，如 600519、茅台、GZMT、maotai"
              value={searchKeyword} onChange={this.onSearchInput}
              onPressEnter={() => this.doSearch()} autoFocus
            />
            <Button type="primary" icon="search" onClick={() => this.doSearch()} loading={searching}>搜索</Button>
            <Select style={{ width: 150 }} value={addGroup} onChange={v => this.setState({ addGroup: v })}>
              {groupOptions}
            </Select>
          </div>
          <div style={{ color: '#999', fontSize: 12, marginBottom: 8 }}>
            <Icon type="info-circle" /> 输入即搜 · 支持代码 / 中文 / 首字母 / 全拼 · 加入后归入所选分组
          </div>
          {searched ? (
            <Table
              rowKey="code" columns={searchColumns} dataSource={searchResult}
              loading={searching} pagination={false} size="small"
              locale={{ emptyText: '未找到匹配的股票，换个关键词试试' }}
            />
          ) : (
            <div style={{ textAlign: 'center', padding: '40px 0', color: '#999' }}>
              <Icon type="search" style={{ fontSize: 32, display: 'block', marginBottom: 12 }} />
              输入股票代码或名称开始搜索
            </div>
          )}
        </Modal>

        {/* 新增 / 重命名分组 */}
        <Modal
          title={groupEditId ? '重命名分组' : '新增分组'}
          visible={groupModal} onOk={this.saveGroup} confirmLoading={savingGroup}
          onCancel={() => this.setState({ groupModal: false })}
        >
          <Input
            placeholder="分组名称" value={groupName}
            onChange={e => this.setState({ groupName: e.target.value })}
            onPressEnter={this.saveGroup}
          />
        </Modal>
      </div>
    );
  }
}

export default StockPage;
