import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readFrames } from '@/modules/post-video';
import { Button } from '@/src/components/common/Button';
import { BorderRadius, FontSize, Spacing } from '@/src/constants/theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import * as haptics from '@/src/utils/haptics';
import { formatPrecise } from '@/src/utils/video-time';
import { deleteLocalFile } from '@/src/api/video';

interface VideoTrimModalProps {
  uri: string;
  durationMs: number;
  maxSeconds: number;
  onConfirm: (range: { startMs: number; endMs: number }) => void;
  onCancel: () => void;
}

const MIN_CLIP_MS = 1000;
const HANDLE = 18;
const STRIP_HEIGHT = 56;
const FRAMES_PER_WINDOW = 8;
const MAX_FRAMES = 48;

/**
 * Uzun videodan yayinlanacak bolumu secme. Cerceve en uzun sureyi temsil eder ve yerinde durur; altindaki
 * kare seridi kaydirilir (video ne kadar uzun olursa olsun tutamaclar ayni buyuklukte kalir). Tutamaclar
 * bolumu kisaltir.
 *
 * Modal: ekranin geri kaydirma hareketi (iOS tam ekran, Android sol serit) tutamaclarla yarismasin.
 */
export function VideoTrimModal({ uri, durationMs, maxSeconds, onConfirm, onCancel }: VideoTrimModalProps) {
  const { messages } = useLocale();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const t = messages.posts.video;

  const maxMs = maxSeconds * 1000;
  const sidePad = Spacing.xl + HANDLE;
  const frameWidth = width - sidePad * 2;
  const pxPerMs = frameWidth / maxMs;
  const stripWidth = durationMs * pxPerMs;

  const [offsetMs, setOffsetMs] = useState(0);
  const [inMs, setInMs] = useState(0);
  const [outMs, setOutMs] = useState(maxMs);
  const [frames, setFrames] = useState<string[]>([]);

  const startMs = Math.max(0, Math.min(durationMs - MIN_CLIP_MS, offsetMs + inMs));
  const endMs = Math.min(durationMs, offsetMs + outMs);
  const rangeRef = useRef({ startMs, endMs });
  rangeRef.current = { startMs, endMs };

  const player = useVideoPlayer({ uri }, (created) => {
    created.muted = true;
    created.loop = true;
    created.timeUpdateEventInterval = 0.1;
    created.play();
  });

  // Onizleme yalniz secilen bolumu dondurur.
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const { startMs: from, endMs: to } = rangeRef.current;
    if (currentTime * 1000 >= to || currentTime * 1000 < from - 400) player.currentTime = from / 1000;
  });

  useEffect(() => {
    let alive = true;
    let loaded: string[] = [];
    const count = Math.min(MAX_FRAMES, Math.max(4, Math.ceil((durationMs / maxMs) * FRAMES_PER_WINDOW)));
    const times = Array.from({ length: count }, (_, i) => (durationMs * (i + 0.5)) / count);
    readFrames(uri, times, 160)
      .then((uris) => {
        loaded = uris;
        if (alive) setFrames(uris);
        else uris.forEach(deleteLocalFile);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      loaded.forEach(deleteLocalFile);
    };
  }, [uri, durationMs, maxMs]);

  const seekTo = (ms: number) => {
    player.currentTime = ms / 1000;
  };

  const stateRef = useRef({ inMs, outMs, offsetMs });
  stateRef.current = { inMs, outMs, offsetMs };

  const makeHandle = (side: 'in' | 'out') => {
    let origin = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        origin = side === 'in' ? stateRef.current.inMs : stateRef.current.outMs;
        haptics.selection();
      },
      onPanResponderMove: (_, gesture) => {
        const next = origin + gesture.dx / pxPerMs;
        const { inMs: currentIn, outMs: currentOut, offsetMs: base } = stateRef.current;
        if (side === 'in') {
          const value = Math.min(Math.max(0, next), currentOut - MIN_CLIP_MS);
          setInMs(value);
          seekTo(base + value);
        } else {
          const value = Math.max(Math.min(maxMs, durationMs - base, next), currentIn + MIN_CLIP_MS);
          setOutMs(value);
          seekTo(Math.max(0, base + value - 100));
        }
      },
    });
  };
  // Ekran donmuyor ve olculer sabit; tutamac basina tek responder yeter.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const inHandle = useMemo(() => makeHandle('in'), [pxPerMs, durationMs]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const outHandle = useMemo(() => makeHandle('out'), [pxPerMs, durationMs]);

  const left = inMs * pxPerMs;
  const right = outMs * pxPerMs;

  return (
    <Modal visible animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.lg }]}>
        <View style={styles.header}>
          <Pressable onPress={onCancel} hitSlop={12} accessibilityLabel={messages.common.cancel}>
            <Ionicons name="close" size={26} color="#ffffff" />
          </Pressable>
          <Text style={styles.title}>{t.trimTitle}</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.preview}>
          <VideoView
            player={player}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            nativeControls={false}
            allowsPictureInPicture={false}
            fullscreenOptions={{ enable: false }}
            surfaceType="textureView"
          />
        </View>

        <Text style={styles.range}>
          {formatPrecise(startMs / 1000)} - {formatPrecise(endMs / 1000)}
          <Text style={styles.rangeStrong}>
            {'   '}
            {t.seconds.replace('{count}', ((endMs - startMs) / 1000).toFixed(1))}
          </Text>
        </Text>

        <View style={styles.strip}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            bounces={false}
            overScrollMode="never"
            scrollEventThrottle={16}
            contentContainerStyle={{ paddingHorizontal: sidePad }}
            onScroll={(event) => {
              const next = Math.max(0, event.nativeEvent.contentOffset.x / pxPerMs);
              setOffsetMs(next);
              seekTo(Math.min(durationMs - MIN_CLIP_MS, next + stateRef.current.inMs));
            }}
          >
            <View style={[styles.frames, { width: stripWidth }]}>
              {frames.map((frame) => (
                <Image key={frame} source={{ uri: frame }} style={styles.frame} resizeMode="cover" />
              ))}
            </View>
          </ScrollView>

          {/* Secim disi alan karartilir; dokunuslar seride gecer. */}
          <View pointerEvents="none" style={[styles.shade, { left: 0, width: sidePad + left }]} />
          <View pointerEvents="none" style={[styles.shade, { left: sidePad + right, right: 0 }]} />
          <View
            pointerEvents="none"
            style={[styles.selection, { left: sidePad + left, width: Math.max(0, right - left), borderColor: colors.primary }]}
          />
          <View
            {...inHandle.panHandlers}
            hitSlop={{ left: 14, right: 6, top: 10, bottom: 10 }}
            accessibilityLabel={t.trimStart}
            style={[styles.handle, styles.handleIn, { left: sidePad + left - HANDLE, backgroundColor: colors.primary }]}
          >
            <View style={styles.grip} />
          </View>
          <View
            {...outHandle.panHandlers}
            hitSlop={{ left: 6, right: 14, top: 10, bottom: 10 }}
            accessibilityLabel={t.trimEnd}
            style={[styles.handle, styles.handleOut, { left: sidePad + right, backgroundColor: colors.primary }]}
          >
            <View style={styles.grip} />
          </View>
        </View>

        <Text style={styles.hint}>{t.trimHint.replace('{seconds}', String(maxSeconds))}</Text>

        <View style={styles.actions}>
          <Button title={t.trimApply} fullWidth onPress={() => onConfirm({ startMs: Math.round(startMs), endMs: Math.round(endMs) })} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0D0915',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
  },
  headerSpacer: {
    width: 26,
  },
  title: {
    color: '#ffffff',
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  preview: {
    flex: 1,
    marginHorizontal: Spacing.lg,
    marginVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    backgroundColor: '#000000',
  },
  range: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: FontSize.sm,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    marginBottom: Spacing.sm,
  },
  rangeStrong: {
    color: '#ffffff',
    fontWeight: '700',
  },
  strip: {
    height: STRIP_HEIGHT,
  },
  frames: {
    height: STRIP_HEIGHT,
    flexDirection: 'row',
    overflow: 'hidden',
    borderRadius: BorderRadius.sm,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  frame: {
    flex: 1,
    height: STRIP_HEIGHT,
  },
  shade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(13,9,21,0.7)',
  },
  selection: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderTopWidth: 3,
    borderBottomWidth: 3,
  },
  handle: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: HANDLE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleIn: {
    borderTopLeftRadius: BorderRadius.sm,
    borderBottomLeftRadius: BorderRadius.sm,
  },
  handleOut: {
    borderTopRightRadius: BorderRadius.sm,
    borderBottomRightRadius: BorderRadius.sm,
  },
  grip: {
    width: 3,
    height: 20,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  hint: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: FontSize.xs,
    textAlign: 'center',
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.xl,
  },
  actions: {
    marginTop: Spacing.lg,
    paddingHorizontal: Spacing.lg,
  },
});
