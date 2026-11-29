import React from 'react';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { BRAND_CREAM, LETTERS_LEFT, LETTERS_RIGHT, LOGO } from './logo-paths';

/** Yatay logo, vektor. Giris ekranlarinin basligi; acilis animasyonunun son karesiyle birebir ayni. */
export function BrandWordmark({ width, color = BRAND_CREAM }: { width: number; color?: string }) {
  return (
    <Svg
      width={width}
      height={(width * LOGO.height) / LOGO.width}
      viewBox={`${LOGO.x} ${LOGO.y} ${LOGO.width} ${LOGO.height}`}
      accessibilityRole="image"
      accessibilityLabel="Pause Menu"
    >
      <Defs>
        <LinearGradient id="bwA" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FF2E88" />
          <Stop offset="1" stopColor="#5B0FB0" />
        </LinearGradient>
        <LinearGradient id="bwB" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FF8A1F" />
          <Stop offset="0.55" stopColor="#C2187A" />
          <Stop offset="1" stopColor="#3A0CA3" />
        </LinearGradient>
      </Defs>
      {[...LETTERS_LEFT, ...LETTERS_RIGHT].map((letter, index) => (
        <Path key={index} d={letter.d} fill={color} />
      ))}
      <Rect x={LOGO.barAX} y={LOGO.y} width={LOGO.barWidth} height={LOGO.height} rx={LOGO.barRadius} fill="url(#bwA)" />
      <Rect x={LOGO.barBX} y={LOGO.y} width={LOGO.barWidth} height={LOGO.height} rx={LOGO.barRadius} fill="url(#bwB)" />
    </Svg>
  );
}
