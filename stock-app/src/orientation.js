/**
 * Android 横屏控制（原生 OrientationModule）
 */
import { NativeModules, Dimensions } from 'react-native';

const Native = NativeModules.OrientationModule;

export function isLandscape() {
  const d = Dimensions.get('window');
  return d.width > d.height;
}

export function lockLandscape() {
  if (Native && Native.lock) Native.lock('landscape');
}

export function lockPortrait() {
  if (Native && Native.lock) Native.lock('portrait');
}
