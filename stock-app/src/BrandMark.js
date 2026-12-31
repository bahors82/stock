import React from 'react';
import { View, StyleSheet } from 'react-native';
import { C } from './theme';

/**
 * 品牌图标：三根 K 线柱 + 上下影线
 */
export default function BrandMark({ size = 64 }) {
  const bars = [
    { left: 0.21, height: 0.28, color: C.gold },
    { left: 0.43, height: 0.46, color: C.red },
    { left: 0.65, height: 0.34, color: C.green },
  ];
  return (
    <View style={[s.box, { width: size, height: size, borderRadius: size * 0.24 }]}>
      {bars.map((b, i) => (
        <View key={i} style={[s.barWrap, { left: size * b.left, bottom: size * 0.18, width: size * 0.1 }]}>
          <View style={[s.wick, { height: size * 0.13, backgroundColor: b.color }]} />
          <View style={[s.body, { height: size * b.height, backgroundColor: b.color }]} />
          <View style={[s.wick, { height: size * 0.1, backgroundColor: b.color }]} />
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    backgroundColor: C.card,
    borderWidth: 1.5,
    borderColor: C.gold,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  barWrap: {
    position: 'absolute',
    alignItems: 'center',
  },
  wick: {
    width: 1.5,
  },
  body: {
    width: '100%',
    borderRadius: 1,
  },
});
