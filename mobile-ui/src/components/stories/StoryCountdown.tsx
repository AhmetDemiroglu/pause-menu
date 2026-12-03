import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useLocale } from '@/src/hooks/use-locale';
import type { StoryCountdownPlacement } from '@/src/models/story';
import { storyCountdown, storyCountdownAccent, storyCountdownStyle, storyPad, type StoryCountdownUnit } from '@/src/utils/story-logic';

const ACCENTS: Record<string, string> = {
  pink: '#FF2E88',
  orange: '#FF8A1F',
  purple: '#B98CFF',
  white: '#FFFFFF',
};

/** Bekleme plakasinin kutulari: canli sayacin en sik gorunen dort birimi (web ile ayni). */
const PENDING_UNITS: StoryCountdownUnit[] = ['days', 'hours', 'minutes', 'seconds'];

interface Props {
  countdown: StoryCountdownPlacement & { targetUtc?: string | null };
  /**
   * Kesin tarih yok: sayacin yerinde "tarih bekleniyor" plakasi (bos kutular). Tarih kesinlesince
   * sunucu canli sayaci gonderir, bu bilesen ayni yerde saymaya baslar.
   */
  pending?: { year: number | null } | null;
  /** Sahnenin genisligi (piksel). Olculer buna gore: 1 birim = genislik / 1080. */
  stageWidth: number;
  stageHeight: number;
  offsetMs: number;
  /** Anton yuklendiyse 'Anton', yoksa undefined (sistem fontu). */
  fontFamily?: string;
}

function useNow(offsetMs: number): number {
  const [now, setNow] = useState(() => Date.now() + offsetMs);

  useEffect(() => {
    let last = Math.floor((Date.now() + offsetMs) / 1000);
    setNow(Date.now() + offsetMs);
    const timer = setInterval(() => {
      const current = Date.now() + offsetMs;
      const second = Math.floor(current / 1000);
      if (second !== last) {
        last = second;
        setNow(current);
      }
    }, 250);
    return () => clearInterval(timer);
  }, [offsetMs]);

  return now;
}

/**
 * Canli geri sayim. Web'deki story-countdown.tsx ile AYNI olculer: web'de 1em = 10 tasarim
 * birimi, burada `u` = 10 birim (sahne 1080 birim genis). Sayilar birebir karsilik gelir.
 * Bastaki sifir birimler cizilmez (story-logic.storyCountdown). Hedef gecince "CIKTI" hapi gelir.
 */
export function StoryCountdown({ countdown, pending = null, stageWidth, stageHeight, offsetMs, fontFamily }: Props) {
  const { messages } = useLocale();
  const t = messages.stories;
  const now = useNow(offsetMs);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const u = stageWidth / 108;
  const style = storyCountdownStyle(countdown.style);
  const accent = ACCENTS[storyCountdownAccent(countdown.accent)];
  const state = storyCountdown(countdown.targetUtc ? Date.parse(countdown.targetUtc) : Number.NaN, now);
  const done = !pending && state.done;
  const tiles = pending
    ? PENDING_UNITS.map((unit) => ({ unit, text: '--' }))
    : state.parts.map((part) => ({ unit: part.unit, text: storyPad(part.value) }));
  const label = pending
    ? pending.year
      ? t.pendingYear.replace('{year}', String(pending.year))
      : t.pending
    : t.countdownLabel;
  const font = fontFamily ? { fontFamily } : { fontWeight: '900' as const };
  const glass = style === 'glass';

  return (
    <View
      pointerEvents="none"
      onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
      style={[
        styles.root,
        {
          // Merkez noktasi x/y: olcu bilinince yarisi kadar geri cekilir. Olcu gelene kadar gorunmez.
          left: countdown.x * stageWidth - size.width / 2,
          top: countdown.y * stageHeight - size.height / 2,
          opacity: size.width > 0 ? 1 : 0,
          transform: [{ rotate: `${countdown.rotation}deg` }, { scale: countdown.scale }],
        },
      ]}
    >
      {/* Bekleme plakasinda etiket her zaman cizilir: bos kutular tek basina bir sey anlatmaz. */}
      {(countdown.showLabel && !done) || pending ? (
        <View style={[styles.label, { gap: u, paddingHorizontal: 2 * u, paddingVertical: 0.9 * u, marginBottom: 1.6 * u }]}>
          <View style={{ width: 1.2 * u, height: 1.2 * u, borderRadius: u, backgroundColor: accent }} />
          <Text style={[font, styles.white, { fontSize: 2.6 * u, lineHeight: 2.9 * u, letterSpacing: 0.42 * u }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      ) : null}

      {done ? (
        <View style={{ backgroundColor: accent, borderRadius: 999, paddingHorizontal: 5 * u, paddingVertical: 2 * u }}>
          <Text style={[font, { fontSize: 7.2 * u, lineHeight: 8 * u, color: accent === '#FFFFFF' ? '#14101F' : '#FFFFFF' }]}>{t.released}</Text>
        </View>
      ) : (
        <View style={[styles.row, { gap: (glass ? 1.4 : 1.2) * u }]}>
          {tiles.map((part, index) => (
            <View key={part.unit} style={[styles.row, { gap: 1.2 * u }]}>
              {index > 0 && style === 'neon' ? (
                <Text style={[font, { fontSize: 8 * u, lineHeight: 10.4 * u, color: accent, opacity: 0.7 }]}>:</Text>
              ) : null}
              {index > 0 && style === 'minimal' ? <View style={[styles.divider, { marginTop: u, height: 9 * u, width: 0.2 * u }]} /> : null}
              <View
                style={[
                  styles.tile,
                  glass
                    ? [styles.glass, { minWidth: 13 * u, borderRadius: 2.4 * u, paddingHorizontal: 1.6 * u, paddingTop: 1.6 * u, paddingBottom: 1.3 * u }]
                    : { minWidth: 10 * u },
                ]}
              >
                <Text
                  style={[
                    font,
                    styles.digits,
                    { fontSize: 9.6 * u, lineHeight: 10.4 * u },
                    pending ? styles.dim : null,
                    style === 'neon'
                      ? { color: accent, textShadowColor: accent, textShadowRadius: 1.6 * u, textShadowOffset: { width: 0, height: 0 } }
                      : style === 'minimal'
                        ? [styles.white, styles.shadow, { textShadowRadius: 1.2 * u }]
                        : styles.white,
                  ]}
                >
                  {part.text}
                </Text>
                <Text
                  style={[
                    font,
                    { marginTop: 0.5 * u, fontSize: 2 * u, lineHeight: 2.4 * u, letterSpacing: 0.36 * u },
                    glass ? { color: accent } : [styles.unitLight, styles.shadow, { textShadowRadius: 0.8 * u }],
                  ]}
                >
                  {t.units[part.unit]}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    alignItems: 'center',
  },
  label: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  tile: {
    alignItems: 'center',
  },
  glass: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: 'rgba(255,255,255,0.25)',
    backgroundColor: 'rgba(20,16,31,0.62)',
  },
  divider: {
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  digits: {
    fontVariant: ['tabular-nums'],
  },
  white: {
    color: '#FFFFFF',
  },
  dim: {
    opacity: 0.45,
  },
  unitLight: {
    color: 'rgba(255,255,255,0.86)',
  },
  shadow: {
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
  },
});
