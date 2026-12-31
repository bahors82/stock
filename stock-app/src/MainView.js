/**
 * 原生主框架：顶部栏 + 5 个原生业务页面 + 个股详情覆盖 + 底部导航
 */
import React, { Component } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar, BackHandler, ToastAndroid, Dimensions,
} from 'react-native';
import { C, TABS } from './theme';
import { setToken } from './api';
import { lockLandscape, lockPortrait } from './orientation';
import MarketPage from './pages/MarketPage';
import ThemePage from './pages/ThemePage';
import SentimentPage from './pages/SentimentPage';
import ScreenerPage from './pages/ScreenerPage';
import WatchPage from './pages/WatchPage';
import LhbPage from './pages/LhbPage';
import AbnormalPage from './pages/AbnormalPage';
import StockDetailPage from './pages/StockDetailPage';

export default class MainView extends Component {
  constructor(props) {
    super(props);
    setToken(props.auth && props.auth.token);
    this.state = {
      active: 'list',
      detailStock: null,
      poolType: null,
      landscape: false,
    };
    this.lastBack = 0;
  }

  componentDidMount() {
    this.backSub = BackHandler.addEventListener('hardwareBackPress', this.handleBack);
    this.dimSub = Dimensions.addEventListener('change', this.onDimensionChange);
  }

  componentWillUnmount() {
    this.backSub && this.backSub.remove();
    this.dimSub && this.dimSub.remove && this.dimSub.remove();
    lockPortrait();
  }

  onDimensionChange = (dims) => {
    const w = dims && dims.window ? dims.window.width : Dimensions.get('window').width;
    const h = dims && dims.window ? dims.window.height : Dimensions.get('window').height;
    const land = w > h;
    if (land !== this.state.landscape) this.setState({ landscape: land });
  };

  setLandscape = (land) => {
    if (land) lockLandscape(); else lockPortrait();
    this.setState({ landscape: !!land });
  };

  closeDetail = () => {
    if (this.state.landscape) this.setLandscape(false);
    this.setState({ detailStock: null });
  };

  handleBack = () => {
    if (this.state.landscape) {
      this.setLandscape(false);
      return true;
    }
    if (this.state.detailStock) {
      this.closeDetail();
      return true;
    }
    if (this.state.poolType) {
      this.setState({ poolType: null });
      return true;
    }
    if (this.lastBack && Date.now() - this.lastBack < 2200) {
      BackHandler.exitApp();
      return true;
    }
    this.lastBack = Date.now();
    ToastAndroid.show('再按一次退出', ToastAndroid.SHORT);
    return true;
  };

  openStock = (stock) => {
    if (stock && stock.code) this.setState({ detailStock: stock });
  };

  renderPage() {
    const props = {
      onOpenStock: this.openStock,
      onOpenPool: type => this.setState({ poolType: type, active: 'monitor' }),
    };
    switch (this.state.active) {
      case 'list': return <MarketPage {...props} />;
      case 'theme': return <ThemePage {...props} />;
      case 'sentiment': return <SentimentPage {...props} />;
      case 'abnormal': return <AbnormalPage {...props} />;
      case 'lhb': return <LhbPage {...props} />;
      case 'screener': return <ScreenerPage {...props} />;
      case 'monitor': return <WatchPage {...props} />;
      default: return <MarketPage {...props} />;
    }
  }

  render() {
    const activeTab = TABS.find(t => t.key === this.state.active) || TABS[0];
    const { detailStock, landscape } = this.state;
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.bgDeep} />

        {detailStock ? (
          <StockDetailPage
            stock={detailStock}
            landscape={landscape}
            onLandscape={this.setLandscape}
            onClose={this.closeDetail}
          />
        ) : (
          <View style={s.main}>
            <View style={s.header}>
              <View style={s.headerLeft}>
                <View style={s.dot} />
                <Text style={s.headerTitle}>{activeTab.title}</Text>
              </View>
              <Text style={s.headerUser}>{this.props.auth && this.props.auth.username ? this.props.auth.username : '管理员'}</Text>
            </View>
            <View style={s.body}>{this.renderPage()}</View>
          </View>
        )}

        {!landscape ? <View style={s.tabBar}>
          {TABS.map(tab => {
            const on = tab.key === this.state.active;
            return (
              <TouchableOpacity
                key={tab.key}
                style={s.tab}
                onPress={() => this.setState({ active: tab.key, detailStock: null, poolType: null })}
                activeOpacity={0.75}
              >
                <View style={[s.tabIconBox, on ? s.tabIconBoxOn : null]}>
                  <Text style={[s.tabIcon, on ? s.tabIconOn : null]}>
                    {tab.icon}
                  </Text>
                </View>
                <Text style={[s.tabLabel, on ? s.tabLabelOn : null]}>
                  {tab.title}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View> : null}
      </View>
    );
  }
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bgDeep },
  main: { flex: 1, backgroundColor: C.bg },
  header: {
    height: 48, backgroundColor: C.card,
    borderBottomWidth: 1, borderBottomColor: C.line,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.gold, marginRight: 9 },
  headerTitle: { color: C.text, fontSize: 16, fontWeight: '700', letterSpacing: 1 },
  headerUser: { color: C.sub, fontSize: 12 },
  body: { flex: 1, backgroundColor: C.bg },
  tabBar: {
    height: 64, flexDirection: 'row',
    backgroundColor: '#16161B', borderTopWidth: 1, borderTopColor: '#2A2A32',
    paddingBottom: 4,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tabIconBox: {
    width: 34, height: 34, borderRadius: 10, backgroundColor: '#2C2C34',
    alignItems: 'center', justifyContent: 'center',
  },
  tabIconBoxOn: { backgroundColor: C.goldSoft, borderWidth: 1, borderColor: C.gold },
  tabIcon: { color: '#9A9AA4', fontSize: 19, lineHeight: 22 },
  tabIconOn: { color: C.gold },
  tabLabel: { color: '#8E8E98', fontSize: 10, marginTop: 4 },
  tabLabelOn: { color: C.gold, fontWeight: '700' },
});
