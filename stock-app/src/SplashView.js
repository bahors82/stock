import React, { Component } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, StatusBar } from 'react-native';
import { C } from './theme';
import BrandMark from './BrandMark';

export default class SplashView extends Component {
  render() {
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.bgDeep} />
        <View style={s.halo} />
        <View style={s.center}>
          <BrandMark size={92} />
          <Text style={s.title}>股海行情</Text>
          <Text style={s.sub}>实时行情 · 主线洞察</Text>
        </View>
        <View style={s.footer}>
          <ActivityIndicator size="small" color={C.gold} />
          <Text style={s.tip}>正在连接行情服务…</Text>
        </View>
      </View>
    );
  }
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: 'rgba(246,185,76,0.05)',
    top: -140,
  },
  center: {
    alignItems: 'center',
    marginTop: -40,
  },
  title: {
    color: C.text,
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: 6,
    marginTop: 24,
  },
  sub: {
    color: C.gold,
    fontSize: 13,
    letterSpacing: 3,
    marginTop: 10,
  },
  footer: {
    position: 'absolute',
    bottom: 56,
    alignItems: 'center',
  },
  tip: {
    color: C.dim,
    fontSize: 12,
    marginTop: 12,
  },
});
