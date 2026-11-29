import React, { useEffect } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { AUTH_COVERS } from '@/src/constants/auth-covers';
import { BRAND_INK } from '@/src/components/brand/logo-paths';

const COLUMNS = 5;
const PER_COLUMN = AUTH_COVERS.length / COLUMNS;
const GAP = 8;

function Column({ index, width }: { index: number; width: number }) {
  const reduced = useReducedMotion();
  const covers = AUTH_COVERS.slice(index * PER_COLUMN, (index + 1) * PER_COLUMN);
  const itemHeight = width * 1.5;
  const setHeight = (itemHeight + GAP) * PER_COLUMN;
  const progress = useSharedValue(0);
  const down = index % 2 === 1;

  useEffect(() => {
    if (reduced) return;
    progress.value = 0;
    progress.value = withRepeat(withTiming(1, { duration: 46000 + ((index * 7) % 5) * 3500, easing: Easing.linear }), -1, false);
  }, [index, progress, reduced]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: (down ? progress.value - 1 : -progress.value) * setHeight }],
  }));

  return (
    <View style={{ width }}>
      <Animated.View style={style}>
        {[0, 1].map((copy) =>
          covers.map((uri) => (
            <View key={`${copy}-${uri}`} style={[styles.cover, { height: itemHeight, marginBottom: GAP }]}>
              <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" fadeDuration={250} />
            </View>
          )),
        )}
      </Animated.View>
    </View>
  );
}

/**
 * Giris ekranlarinin ustundeki kayan kapaklar. Alta dogru zemin rengine erir: form her zaman duz koyu
 * zeminde durur ve okunur. Dekoratiftir, dokunmaya ve ekran okuyucuya kapalidir.
 */
export function AuthWall({ height }: { height: number }) {
  const { width } = useWindowDimensions();
  const columnWidth = Math.max(88, Math.min(width / 4.1, 130));

  return (
    <View style={[styles.wall, { height }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.tilt, { width: COLUMNS * columnWidth + (COLUMNS - 1) * GAP, height: height + 120, marginLeft: -(COLUMNS * columnWidth + (COLUMNS - 1) * GAP) / 2 }]}>
        {Array.from({ length: COLUMNS }, (_, index) => (
          <Column key={index} index={index} width={columnWidth} />
        ))}
      </View>
      <LinearGradient
        colors={['rgba(20,16,31,0.55)', 'rgba(20,16,31,0.1)', 'rgba(20,16,31,0.72)', 'rgba(20,16,31,0.94)', BRAND_INK]}
        locations={[0, 0.22, 0.6, 0.8, 0.95]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wall: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  tilt: {
    position: 'absolute',
    top: -60,
    left: '50%',
    flexDirection: 'row',
    gap: GAP,
    transform: [{ rotate: '-9deg' }],
  },
  cover: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
});
