import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { BAR_A, BAR_B } from './logo-paths';

function LoaderBar({ delay, height, colors }: { delay: number; height: number; colors: readonly [string, string, ...string[]] }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reduced) return;
    progress.value = withDelay(delay, withRepeat(withTiming(1, { duration: 520, easing: Easing.inOut(Easing.cubic) }), -1, true));
  }, [delay, progress, reduced]);

  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 - progress.value * 0.42 }] }));

  return (
    <Animated.View style={[{ width: height * 0.3, height, borderRadius: height * 0.07, overflow: 'hidden' }, style]}>
      <LinearGradient colors={colors} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

/** Yukleme gostergesi: pause isaretinin iki cubugu sirayla nefes alir. */
export function BrandLoader({ size = 44 }: { size?: number }) {
  return (
    <View style={[styles.row, { gap: size * 0.14 }]} accessibilityRole="progressbar">
      <LoaderBar delay={0} height={size} colors={BAR_A} />
      <LoaderBar delay={180} height={size} colors={BAR_B} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
