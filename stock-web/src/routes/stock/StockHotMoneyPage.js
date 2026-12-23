import React from 'react';
import { Card, Col, Row, Spin, Button, Tag, Table, Input, Radio, message, Icon, Modal, Tooltip, Select, Checkbox, Popconfirm } from 'antd';
const { Option } = Select;
import * as api from '../../services/stock';
import { withQuery } from '../../utils/nav';
import { fmtDate, shortDate, fmtAmount, degreeColor, TAG_COLOR, STYLE_OPTIONS } from '../../utils/hotmoney';

// 游资追踪：知名游资席位 + 其介入的股票/时间/介入度
// 涨=红 跌=绿（A股习惯）
// 点击游资名称会跳转到项目内的「游资介入明细」标签页。

export default class StockHotMoneyPage extends React.Component {
  state = {
    loading: true,
    err: null,
    data: null,
    days: 20,
    keyword: '',
    styleFilter: '',
    sortField: 'default',   // default | netBuy | tradeCount | avgDegree | lastDate | name
    sortOrder: 'desc',
    // 席位管理弹窗
    seatVisible: false,
    seatLoading: false,
    seatList: [],
    seatEditing: null,      // 正在编辑的席位（null=新增）
    seatSaving: false,
  };

  componentDidMount() { this.load(); }

  load = async (manual = false) => {
    this.setState({ loading: true });
    try {
      const { data } = await api.hotMoneyList({ days: this.state.days });
      if (data.code === 1) this.setState({ data: data.data, err: null, loading: false });
      else this.setState({ err: data.msg || '加载失败', loading: false });
    } catch (e) {
      this.setState({ err: '游资数据加载失败', loading: false });
    }
    if (manual) message.success('已刷新');
  };

  // ---------- 排序 ----------
  changeSort = (field, order) => {
    this.setState({ sortField: order ? field : 'default', sortOrder: order || 'desc' });
  };

  // ---------- 置顶 / 取消置顶 ----------
  togglePin = async (name) => {
    const item = (this.state.data && this.state.data.list || []).find(i => i.name === name);
    if (!item) return;
    const next = !item.pinned;
    try {
      const { data } = await api.hotMoneySeatPin(item.id, next);
      if (data.code === 1) {
        message.success(next ? `已置顶「${name}」` : `已取消置顶「${name}」`);
        await this.load();
      } else {
        message.error(data.msg || '操作失败');
      }
    } catch (e) {
      message.error('置顶操作失败');
    }
  };

  // 切换回溯天数
  changeDays = days => {
    this.setState({ days }, () => this.load());
  };

  // ---------- 点击游资：跳转到项目内的「游资介入明细」标签页 ----------
  openDetail = (name) => {
    this.props.history.push(withQuery('/stock/hotmoney/detail', {
      name,
      days: this.state.days,
    }));
  };

  // ---------- 席位管理 ----------

  /** 打开席位管理弹窗 */
  openSeatManager = async () => {
    this.setState({ seatVisible: true, seatLoading: true, seatEditing: null });
    await this.loadSeats();
  };

  /** 载入席位配置 */
  loadSeats = async () => {
    this.setState({ seatLoading: true });
    try {
      const { data } = await api.hotMoneySeatList();
      if (data.code === 1) {
        this.setState({ seatList: data.data.list, seatLoading: false });
      } else {
        this.setState({ seatLoading: false });
        message.error(data.msg || '席位配置加载失败');
      }
    } catch (e) {
      this.setState({ seatLoading: false });
      message.error('席位配置加载失败');
    }
  };

  /** 新增席位：打开空表单 */
  openSeatCreate = () => {
    this.setState({
      seatEditing: {
        name: '', style: '顶级游资', tag: '顶级游资',
        desc: '', seat: [{ broker: '', road: '' }],
        enabled: true, pinned: false, sort: 0,
      },
    });
  };

  /** 编辑已有席位（按游资名定位） */
  openSeatEdit = async (name) => {
    await this.loadSeats();
    const found = this.state.seatList.find(s => s.name === name);
    if (!found) {
      message.error('未找到该席位配置');
      return;
    }
    this.setState({
      seatVisible: true,
      seatEditing: {
        id: found.id,
        name: found.name,
        style: found.style,
        tag: found.tag,
        desc: found.desc,
        seat: found.seat.length ? found.seat.map(s => ({ ...s })) : [{ broker: '', road: '' }],
        enabled: found.enabled,
        pinned: found.pinned,
        sort: found.sort,
      },
    });
  };

  /** 修改表单字段 */
  changeSeatField = (field, value) => {
    this.setState({ seatEditing: { ...this.state.seatEditing, [field]: value } });
  };

  /** 修改某条席位规则 */
  changeSeatRule = (idx, field, value) => {
    const seat = this.state.seatEditing.seat.slice();
    seat[idx] = { ...seat[idx], [field]: value };
    this.setState({ seatEditing: { ...this.state.seatEditing, seat } });
  };

  /** 新增一行席位规则 */
  addSeatRule = () => {
    const seat = this.state.seatEditing.seat.concat([{ broker: '', road: '' }]);
    this.setState({ seatEditing: { ...this.state.seatEditing, seat } });
  };

  /** 删除一行席位规则 */
  removeSeatRule = (idx) => {
    const seat = this.state.seatEditing.seat.filter((_, i) => i !== idx);
    this.setState({ seatEditing: { ...this.state.seatEditing, seat } });
  };

  /** 保存席位 */
  saveSeat = async () => {
    const form = this.state.seatEditing;
    if (!form) return;
    const payload = {
      name: form.name,
      style: form.style,
      tag: form.tag,
      desc: form.desc,
      enabled: form.enabled,
      pinned: form.pinned,
      sort: form.sort,
      seat: form.seat.filter(s => s.broker && s.road),
    };
    if (!payload.name.trim()) {
      message.warning('请填写游资名称');
      return;
    }
    if (!payload.seat.length) {
      message.warning('请至少配置一条席位规则');
      return;
    }
    this.setState({ seatSaving: true });
    try {
      const { data } = form.id
        ? await api.hotMoneySeatUpdate(form.id, payload)
        : await api.hotMoneySeatCreate(payload);
      if (data.code === 1) {
        message.success(form.id ? '保存成功' : '添加成功');
        this.setState({ seatSaving: false, seatEditing: null });
        await this.loadSeats();
        await this.load();
      } else {
        this.setState({ seatSaving: false });
        message.error(data.msg || '保存失败');
      }
    } catch (e) {
      this.setState({ seatSaving: false });
      message.error('保存失败');
    }
  };

  /** 删除席位 */
  removeSeat = async (id, name) => {
    try {
      const { data } = await api.hotMoneySeatDelete(id);
      if (data.code === 1) {
        message.success(`已删除「${name}」`);
        await this.loadSeats();
        await this.load();
      } else {
        message.error(data.msg || '删除失败');
      }
    } catch (e) {
      message.error('删除失败');
    }
  };

  // ---------- 过滤与排序 ----------
  filteredList() {
    const { data, keyword, styleFilter, sortField, sortOrder } = this.state;
    if (!data) return [];
    const kw = String(keyword || '').trim().toLowerCase();
    let list = data.list.filter(item => {
      if (styleFilter && item.tag !== styleFilter) return false;
      if (!kw) return true;
      if (String(item.name).toLowerCase().indexOf(kw) >= 0) return true;
      if (String(item.desc || '').toLowerCase().indexOf(kw) >= 0) return true;
      return false;
    });

    // 置顶的永远排在最前（后端已按 pinned 排序，这里再兜底一次）
    // 若指定了排序字段，则置顶项之间 / 非置顶项之间再按该字段排
    const dir = sortOrder === 'asc' ? 1 : -1;
    const compareBy = (a, b) => {
      if (sortField === 'default' || sortField === 'name') {
        if (sortField === 'name') return dir * String(a.name).localeCompare(String(b.name));
        // 默认：活跃优先 → 净买入降序 → 笔数降序
        if (a.active !== b.active) return a.active ? -1 : 1;
        if (a.netBuy !== b.netBuy) return b.netBuy - a.netBuy;
        return b.tradeCount - a.tradeCount;
      }
      const va = a[sortField];
      const vb = b[sortField];
      // 数值型：null 视为最小值
      const na = va == null ? -Infinity : va;
      const nb = vb == null ? -Infinity : vb;
      if (na === nb) return 0;
      return dir * (na < nb ? -1 : 1);
    };

    list = list.slice().sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return compareBy(a, b);
    });
    return list;
  }

  // 游资列表列定义
  listColumns() {
    const self = this;
    return [
      {
        title: '游资',
        dataIndex: 'name',
        width: 150,
        render: (v, r) => (
          <span>
            {r.pinned && (
              <Tooltip title="已置顶">
                <Icon type="star" theme="filled" style={{ color: '#faad14', marginRight: 4 }} />
              </Tooltip>
            )}
            <a
              onClick={() => self.openDetail(v)}
              style={{ fontWeight: 600, color: r.active ? '#1890ff' : '#999' }}
            >
              {v}
            </a>
          </span>
        ),
      },
      {
        title: '操作',
        width: 96,
        align: 'center',
        render: (v, r) => (
          <span style={{ whiteSpace: 'nowrap' }}>
            <Tooltip title={r.pinned ? '取消置顶' : '置顶'}>
              <a onClick={() => self.togglePin(r.name)} style={{ color: r.pinned ? '#faad14' : '#bbb' }}>
                <Icon type={r.pinned ? 'star' : 'star-o'} />
              </a>
            </Tooltip>
            <Tooltip title="席位管理">
              <a onClick={() => self.openSeatEdit(r.name)} style={{ color: '#bbb', marginLeft: 10 }}>
                <Icon type="edit" />
              </a>
            </Tooltip>
          </span>
        ),
      },
      {
        title: '风格',
        dataIndex: 'tag',
        width: 96,
        render: (v, r) => <Tag color={TAG_COLOR[v] || 'default'}>{v}</Tag>,
      },
      {
        title: '简介',
        dataIndex: 'desc',
        render: (v, r) => (
          <Tooltip title={v}>
            <span style={{ color: '#888', fontSize: 12, display: 'inline-block', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', verticalAlign: 'middle' }}>
              {v}
            </span>
          </Tooltip>
        ),
      },
      {
        title: '席位数',
        dataIndex: 'seatCount',
        width: 76,
        align: 'center',
        render: v => (v ? <span>{v}</span> : <span style={{ color: '#ccc' }}>-</span>),
      },
      {
        title: '介入个股',
        dataIndex: 'stockCount',
        width: 88,
        align: 'center',
        render: v => (v ? <b>{v}</b> : <span style={{ color: '#ccc' }}>-</span>),
      },
      {
        title: '介入笔数',
        dataIndex: 'tradeCount',
        width: 88,
        align: 'center',
        render: v => (v ? <b>{v}</b> : <span style={{ color: '#ccc' }}>-</span>),
      },
      {
        title: '净买入',
        dataIndex: 'netBuy',
        width: 104,
        align: 'right',
        render: v => (
          <span style={{ color: v > 0 ? '#f5222d' : v < 0 ? '#52c41a' : '#999', fontWeight: 600 }}>
            {fmtAmount(v)}
          </span>
        ),
      },
      {
        title: '平均介入度',
        dataIndex: 'avgDegree',
        width: 104,
        align: 'right',
        render: v => (v == null ? <span style={{ color: '#ccc' }}>-</span> : (
          <span style={{ color: degreeColor(v) }}>{v}%</span>
        )),
      },
      {
        title: '最近介入',
        dataIndex: 'lastDate',
        width: 96,
        align: 'center',
        render: v => (v ? shortDate(v) : <span style={{ color: '#ccc' }}>-</span>),
      },
    ];
  }

  // 席位配置列表列定义
  seatColumns() {
    const self = this;
    return [
      {
        title: '游资',
        dataIndex: 'name',
        width: 120,
        render: (v, r) => (
          <span>
            {r.pinned && <Icon type="star" theme="filled" style={{ color: '#faad14', marginRight: 4 }} />}
            <b>{v}</b>
          </span>
        ),
      },
      {
        title: '风格',
        dataIndex: 'tag',
        width: 90,
        render: v => <Tag color={TAG_COLOR[v] || 'default'}>{v}</Tag>,
      },
      {
        title: '席位规则',
        dataIndex: 'seat',
        render: (v) => (
          <span>
            {(v || []).map((s, i) => (
              <Tag key={i} style={{ marginBottom: 2 }}>{s.broker}·{s.road}</Tag>
            ))}
          </span>
        ),
      },
      {
        title: '状态',
        dataIndex: 'enabled',
        width: 70,
        align: 'center',
        render: v => (v ? <Tag color="green">启用</Tag> : <Tag>停用</Tag>),
      },
      {
        title: '操作',
        width: 190,
        align: 'center',
        render: (v, r) => (
          <span style={{ whiteSpace: 'nowrap' }}>
            <a onClick={() => self.openSeatEdit(r.name)} style={{ marginRight: 10 }}>
              <Icon type="edit" /> 编辑
            </a>
            <a
              onClick={async () => {
                const { data } = await api.hotMoneySeatPin(r.id, !r.pinned);
                if (data.code === 1) { await self.loadSeats(); await self.load(); }
              }}
              style={{ marginRight: 10, color: r.pinned ? '#faad14' : '#999' }}
            >
              <Icon type={r.pinned ? 'star' : 'star-o'} /> {r.pinned ? '取消置顶' : '置顶'}
            </a>
            <Popconfirm
              title="确认删除该游资席位？"
              onConfirm={() => self.removeSeat(r.id, r.name)}
            >
              <a style={{ color: '#f5222d' }}><Icon type="delete" /> 删除</a>
            </Popconfirm>
          </span>
        ),
      },
    ];
  }

  render() {
    const { loading, err, data, days, keyword, styleFilter } = this.state;
    const { seatVisible, seatLoading, seatList, seatEditing, seatSaving } = this.state;
    const list = this.filteredList();

    // 可选风格标签
    const styles = [];
    if (data) {
      const seen = {};
      data.list.forEach(i => { if (!seen[i.tag]) { seen[i.tag] = 1; styles.push(i.tag); } });
    }

    return (
      <div style={{ padding: 16 }}>
        <Card
          title={<span><Icon type="user" /> 游资追踪</span>}
          extra={
            <span>
              <Radio.Group value={days} onChange={e => this.changeDays(e.target.value)} size="small">
                <Radio.Button value={10}>近10日</Radio.Button>
                <Radio.Button value={20}>近20日</Radio.Button>
                <Radio.Button value={40}>近40日</Radio.Button>
              </Radio.Group>
              <Button
                type="primary" size="small" icon="reload"
                style={{ marginLeft: 8 }} onClick={() => this.load(true)}
              >刷新</Button>
              <Button
                size="small" icon="setting"
                style={{ marginLeft: 8 }} onClick={this.openSeatManager}
              >席位管理</Button>
            </span>
          }
        >
          {loading && !data && <Spin tip="正在加载游资数据..." />}
          {err && <div style={{ color: '#f5222d', padding: '20px 0' }}>{err}</div>}
          {data && (
            <div>
              <div style={{ marginBottom: 12, color: '#888', fontSize: 12 }}>
                数据区间 {fmtDate(data.from)} ~ {fmtDate(data.to)}，共 {data.total} 位知名游资，
                其中 <b style={{ color: '#f5222d' }}>{data.activeCount}</b> 位近期有介入记录。
                数据来源：东方财富龙虎榜公开席位数据，介入度 = 席位净买入额 / 该股当日总成交额。
              </div>

              <Row gutter={[12, 12]}>
                <Col span={6}>
                  <Input
                    placeholder="搜索游资名称或风格"
                    prefix={<Icon type="search" />}
                    value={keyword}
                    allowClear
                    onChange={e => this.setState({ keyword: e.target.value })}
                  />
                </Col>
                <Col span={12}>
                  <Radio.Group value={styleFilter} onChange={e => this.setState({ styleFilter: e.target.value })} size="small">
                    <Radio.Button value="">全部</Radio.Button>
                    {styles.map(s => (
                      <Radio.Button key={s} value={s}>{s}</Radio.Button>
                    ))}
                  </Radio.Group>
                </Col>
                <Col span={6}>
                  <Select
                    size="small"
                    style={{ width: '100%' }}
                    value={`${this.state.sortField}|${this.state.sortOrder}`}
                    onChange={v => {
                      const [field, order] = String(v).split('|');
                      this.changeSort(field, order);
                    }}
                  >
                    <Option value="default|desc">默认排序（净买入）</Option>
                    <Option value="netBuy|desc">净买入 · 从高到低</Option>
                    <Option value="netBuy|asc">净买入 · 从低到高</Option>
                    <Option value="tradeCount|desc">介入笔数 · 从多到少</Option>
                    <Option value="tradeCount|asc">介入笔数 · 从少到多</Option>
                    <Option value="avgDegree|desc">平均介入度 · 从高到低</Option>
                    <Option value="avgDegree|asc">平均介入度 · 从低到高</Option>
                    <Option value="lastDate|desc">最近介入 · 最新优先</Option>
                    <Option value="lastDate|asc">最近介入 · 最早优先</Option>
                    <Option value="name|asc">名称 · A 到 Z</Option>
                  </Select>
                </Col>
              </Row>

              <Table
                style={{ marginTop: 12 }}
                rowKey={r => r.id || r.name}
                size="small"
                columns={this.listColumns()}
                dataSource={list}
                pagination={false}
                scroll={{ y: 520 }}
              />
              <div style={{ marginTop: 8, color: '#bbb', fontSize: 12 }}>
                提示：点击游资名称可在项目内新开一个「介入明细」标签页，查看其介入的股票、介入时间与介入度；
                在明细页点击个股名称可跳转 K 线图；「★」按钮可置顶该游资（置顶项始终排在最前），「席位管理」可自行添加新的游资席位。
              </div>
            </div>
          )}
        </Card>

        {/* ---------- 席位管理弹窗 ---------- */}
        <Modal
          className="hotmoney-seat-modal"
          title={<span><Icon type="setting" /> 游资席位管理</span>}
          visible={seatVisible}
          onCancel={() => { this.setState({ seatVisible: false, seatEditing: null }); }}
          width={seatEditing ? 720 : '92%'}
          style={{ top: 40 }}
          footer={
            seatEditing ? (
              <span>
                <Button onClick={() => this.setState({ seatEditing: null })}>取消</Button>
                <Button type="primary" loading={seatSaving} onClick={this.saveSeat} style={{ marginLeft: 8 }}>
                  保存
                </Button>
              </span>
            ) : (
              <span>
                <Button onClick={() => this.setState({ seatVisible: false })}>关闭</Button>
                <Button type="primary" icon="plus" onClick={this.openSeatCreate} style={{ marginLeft: 8 }}>
                  添加游资席位
                </Button>
              </span>
            )
          }
        >
          {seatEditing ? (
            // ---------- 新增 / 编辑表单 ----------
            <div>
              <Row gutter={12}>
                <Col span={8}>
                  <div style={{ color: '#888', fontSize: 12, marginBottom: 4 }}>游资名称 *</div>
                  <Input
                    id="seat-name-input"
                    value={seatEditing.name}
                    placeholder="如：彩田路"
                    onChange={e => this.changeSeatField('name', e.target.value)}
                  />
                </Col>
                <Col span={8}>
                  <div style={{ color: '#888', fontSize: 12, marginBottom: 4 }}>风格标签</div>
                  <Select
                    style={{ width: '100%' }}
                    value={seatEditing.tag}
                    onChange={v => this.changeSeatField('tag', v)}
                  >
                    {STYLE_OPTIONS.map(s => <Option key={s} value={s}>{s}</Option>)}
                  </Select>
                </Col>
                <Col span={8}>
                  <div style={{ color: '#888', fontSize: 12, marginBottom: 4 }}>排序值（越小越靠前）</div>
                  <Input
                    type="number"
                    value={seatEditing.sort}
                    onChange={e => this.changeSeatField('sort', Number(e.target.value) || 0)}
                  />
                </Col>
              </Row>
              <div style={{ color: '#888', fontSize: 12, margin: '12px 0 4px' }}>简介</div>
              <Input.TextArea
                value={seatEditing.desc}
                rows={2}
                placeholder="该游资的资金风格、擅长领域等"
                onChange={e => this.changeSeatField('desc', e.target.value)}
              />

              <div style={{ color: '#888', fontSize: 12, margin: '14px 0 6px' }}>
                席位匹配规则 *
                <span style={{ color: '#bbb' }}>
                  （券商关键词 + 路段关键词 需同时出现在营业部名称中才命中，避免同名路段误匹配）
                </span>
              </div>
              {seatEditing.seat.map((s, i) => (
                <Row key={i} gutter={8} style={{ marginBottom: 6 }}>
                  <Col span={9}>
                    <Input
                      id={`seat-broker-${i}`}
                      placeholder="券商关键词，如：华泰证券"
                      value={s.broker}
                      onChange={e => this.changeSeatRule(i, 'broker', e.target.value)}
                    />
                  </Col>
                  <Col span={9}>
                    <Input
                      id={`seat-road-${i}`}
                      placeholder="路段关键词，如：深圳彩田路"
                      value={s.road}
                      onChange={e => this.changeSeatRule(i, 'road', e.target.value)}
                    />
                  </Col>
                  <Col span={4}>
                    <Button
                      size="small"
                      icon="plus"
                      style={{ marginRight: 6 }}
                      onClick={this.addSeatRule}
                    >添加</Button>
                    <Button
                      size="small"
                      icon="minus"
                      disabled={seatEditing.seat.length <= 1}
                      onClick={() => this.removeSeatRule(i)}
                    >移除</Button>
                  </Col>
                </Row>
              ))}

              <div style={{ marginTop: 10 }}>
                <Checkbox
                  checked={seatEditing.pinned}
                  onChange={e => this.changeSeatField('pinned', e.target.checked)}
                >
                  置顶（始终排在列表最前）
                </Checkbox>
                <Checkbox
                  style={{ marginLeft: 20 }}
                  checked={seatEditing.enabled}
                  onChange={e => this.changeSeatField('enabled', e.target.checked)}
                >
                  启用（参与数据统计）
                </Checkbox>
              </div>
            </div>
          ) : (
            // ---------- 席位列表 ----------
            <div>
              {seatLoading && <Spin tip="正在加载席位配置..." />}
              {!seatLoading && (
                <Table
                  rowKey="id"
                  size="small"
                  columns={this.seatColumns()}
                  dataSource={seatList}
                  pagination={{ pageSize: 15, size: 'small', showTotal: t => `共 ${t} 位游资` }}
                  scroll={{ x: 800 }}
                />
              )}
              <div style={{ marginTop: 8, color: '#bbb', fontSize: 12 }}>
                提示：新增游资席位后立即生效；「置顶」后的游资在游资列表中始终排在最前。
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }
}
