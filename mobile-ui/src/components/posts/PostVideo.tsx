import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  measure,
  runOnJS,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useIsFocused } from '@react-navigation/native';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PostVideoViewer } from '@/src/components/posts/PostVideoViewer';
import { BorderRadius, Spacing } from '@/src/constants/theme';
import { useVideoTopInset } from '@/src/contexts/video-inset-context';
import { useLocale } from '@/src/hooks/use-locale';
import { useTabBarHeight } from '@/src/hooks/use-tab-bar-height';
import { useTheme } from '@/src/hooks/use-theme';
import type { PostVideo as PostVideoModel } from '@/src/models/post';
import * as haptics from '@/src/utils/haptics';
import { getImageUrl } from '@/src/utils/image';
import { lastPosition, registerVideo, reportVisibility } from '@/src/utils/video-playback';
import { setSound, useSoundOn } from '@/src/utils/video-sound';
import { formatClock } from '@/src/utils/video-time';

/** Akista en dik 4:5, en genis 1.91:1 (Instagram ile ayni). Tasan kisim kirpilir, tam ekranda butunu gorunur. */
const MIN_RATIO = 4 / 5;
const MAX_RATIO = 1.91;
/** Yukseklik tavani: her ekranda ust ve alt bar arasina TAM sigar ki "tam girince basla" kurali islesin. */
const MAX_HEIGHT_RATIO = 0.56;
/** AppTopBar ve ScreenHeader'in guvenli alan haric yuksekligi. */
const HEADER_HEIGHT = 44;
const MEASURE_EVERY_MS = 100;
const HINT_MS = 3000;

interface PostVideoProps {
  video: PostVideoModel;
}

/**
 * Gonderi videosu. Gorunurluk videonun KENDISINDEN olculur: FlatList'in gorunurluk bildirimi karti (metin +
 * video) olcer, profil ve detayda ise liste sanallastirilmis degil.
 *
 * Oynatici yalniz video ekrana yaklasinca kurulur; uzaktaki videolar yalniz kapak gorselidir.
 */
export function PostVideo({ video }: PostVideoProps) {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bottomBar = useTabBarHeight();
  const pinned = useVideoTopInset();
  const focused = useIsFocused();
  const reduceMotion = useReducedMotion();
  const soundOn = useSoundOn();

  const [near, setNear] = useState(false);
  const [active, setActive] = useState(false);
  const [held, setHeld] = useState(false);
  const [started, setStarted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [remaining, setRemaining] = useState(Math.round(video.durationMs / 1000));
  const [showTime, setShowTime] = useState(true);

  const progress = useSharedValue(0);
  const posterOpacity = useSharedValue(1);
  const boxRef = useAnimatedRef<Animated.View>();
  const idRef = useRef(0);

  useEffect(() => {
    const { id, release } = registerVideo({ onActive: setActive, onNear: setNear });
    idRef.current = id;
    return release;
  }, []);

  // Odak kaybi ile olcumun durmasi ayri is parcaciklarinda: arada gelen son olcum yok sayilir, yoksa altta
  // kalan ekranin videosu oynamaya devam ederdi.
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const report = useCallback((fully: boolean, half: boolean, isNear: boolean, distance: number) => {
    if (!focusedRef.current) return;
    reportVisibility(idRef.current, { fully, half, near: isNear, distance });
  }, []);

  const top = insets.top + HEADER_HEIGHT + pinned;
  const bottom = windowHeight - bottomBar;
  const lastRun = useSharedValue(0);
  const lastState = useSharedValue(0);

  const frame = useFrameCallback((info) => {
    if (info.timestamp - lastRun.value < MEASURE_EVERY_MS) return;
    lastRun.value = info.timestamp;

    const box = measure(boxRef);
    let state = 0;
    let distance = 0;
    if (box && box.height > 0) {
      const visible = Math.min(box.pageY + box.height, bottom) - Math.max(box.pageY, top);
      const inside = box.pageX > -8 && box.pageX + box.width < windowWidth + 8;
      const area = Math.max(1, bottom - top);
      const isFully = inside && (visible >= box.height - 2 || (box.height > area && visible >= area * 0.92));
      const isHalf = inside && visible >= box.height * 0.5;
      state = isFully ? 3 : isHalf ? 2 : visible > 0 ? 1 : 0;
      distance = Math.abs(box.pageY + box.height / 2 - (top + bottom) / 2);
    }
    // JS tarafina yalniz durum degisince gidilir.
    if (state === lastState.value) return;
    lastState.value = state;
    runOnJS(report)(state === 3, state >= 2, state >= 1, distance);
  }, false);

  // Altta kalan ekran (tab ya da stack) olculmez ve oynamaz.
  useEffect(() => {
    frame.setActive(focused);
    if (!focused) {
      lastState.value = 0;
      reportVisibility(idRef.current);
    }
  }, [focused, frame, lastState]);

  // Oynatici sokulunce kapak geri gelir.
  useEffect(() => {
    if (near) return;
    setStarted(false);
    setWaiting(false);
    posterOpacity.value = 1;
  }, [near, posterOpacity]);

  const playing = active && !held && !reduceMotion && !viewerOpen && !failed;

  useEffect(() => {
    setShowTime(true);
    if (!playing) return;
    const timer = setTimeout(() => setShowTime(false), HINT_MS);
    return () => clearTimeout(timer);
  }, [playing]);

  const handleFirstFrame = useCallback(() => {
    setStarted(true);
    posterOpacity.value = withTiming(0, { duration: 260 });
  }, [posterOpacity]);

  const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, video.width / Math.max(1, video.height)));
  const posterStyle = useAnimatedStyle(() => ({ opacity: posterOpacity.value }));
  const progressStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.value }] }));

  return (
    <View style={styles.wrap}>
      <Animated.View
        ref={boxRef}
        collapsable={false}
        style={[
          styles.box,
          { borderColor: colors.border, aspectRatio: ratio, maxWidth: windowHeight * MAX_HEIGHT_RATIO * ratio },
        ]}
      >
        {near && !failed ? (
          <FeedPlayer
            video={video}
            playing={playing}
            muted={!soundOn}
            progress={progress}
            onFirstFrame={handleFirstFrame}
            onRemaining={setRemaining}
            onWaiting={setWaiting}
            onError={() => setFailed(true)}
          />
        ) : null}

        {video.posterUrl ? (
          <Animated.View style={[StyleSheet.absoluteFill, posterStyle]} pointerEvents="none">
            <Image source={{ uri: getImageUrl(video.posterUrl) }} style={styles.fill} resizeMode="cover" />
          </Animated.View>
        ) : null}

        <Pressable
          style={styles.touch}
          onPress={() => {
            if (failed) {
              setFailed(false);
              return;
            }
            haptics.impactLight();
            setViewerOpen(true);
          }}
          // Basili tutunca durur, birakinca surer.
          onLongPress={() => setHeld(true)}
          onPressOut={() => setHeld(false)}
          delayLongPress={220}
          accessibilityRole="button"
          accessibilityLabel={messages.posts.video.open}
        >
          {failed ? (
            <View style={styles.failed}>
              <Ionicons name="refresh" size={20} color="#ffffff" />
              <Text style={styles.failedText}>{messages.posts.video.loadError}</Text>
            </View>
          ) : waiting && playing ? (
            <ActivityIndicator color="#ffffff" size="large" />
          ) : !playing && !held ? (
            <View style={styles.playBadge}>
              <Ionicons name="play" size={28} color="#ffffff" style={styles.playIcon} />
            </View>
          ) : null}
        </Pressable>

        {showTime && !failed ? (
          <View style={styles.time} pointerEvents="none">
            <Text style={styles.timeText}>{formatClock(remaining)}</Text>
          </View>
        ) : null}

        <Pressable
          onPress={() => {
            haptics.selection();
            setSound(!soundOn);
          }}
          hitSlop={12}
          style={({ pressed }) => [styles.sound, pressed && styles.pressed]}
          accessibilityRole="switch"
          accessibilityState={{ checked: soundOn }}
          accessibilityLabel={soundOn ? messages.posts.video.mute : messages.posts.video.unmute}
        >
          <Ionicons name={soundOn ? 'volume-high' : 'volume-mute'} size={16} color="#ffffff" />
        </Pressable>

        {started ? (
          <View style={styles.track} pointerEvents="none">
            <Animated.View style={[styles.trackFill, { backgroundColor: colors.primary }, progressStyle]} />
          </View>
        ) : null}
      </Animated.View>

      <PostVideoViewer video={video} visible={viewerOpen} onClose={() => setViewerOpen(false)} />
    </View>
  );
}

interface FeedPlayerProps {
  video: PostVideoModel;
  playing: boolean;
  muted: boolean;
  progress: SharedValue<number>;
  onFirstFrame: () => void;
  onRemaining: (seconds: number) => void;
  onWaiting: (waiting: boolean) => void;
  onError: () => void;
}

function FeedPlayer({ video, playing, muted, progress, onFirstFrame, onRemaining, onWaiting, onError }: FeedPlayerProps) {
  const player = useVideoPlayer({ uri: video.url, useCaching: true }, (created) => {
    created.loop = true;
    created.muted = muted;
    created.timeUpdateEventInterval = 0.25;
    // Sessizken baska uygulamanin muzigi surer, ses acilinca durur.
    created.audioMixingMode = 'auto';
    created.staysActiveInBackground = false;
    const at = lastPosition.get(video.url);
    if (at) created.currentTime = at;
  });
  const positionRef = useRef(lastPosition.get(video.url) ?? 0);

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    if (playing) {
      // Tam ekranda ya da detayda ilerlemis olabilir.
      const at = lastPosition.get(video.url);
      if (at !== undefined && Math.abs(at - positionRef.current) > 0.5) player.currentTime = at;
      player.play();
    } else {
      player.pause();
      lastPosition.set(video.url, positionRef.current);
    }
  }, [player, playing, video.url]);

  useEffect(
    () => () => {
      lastPosition.set(video.url, positionRef.current);
    },
    [video.url],
  );

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const total = player.duration || video.durationMs / 1000;
    const wrapped = currentTime < positionRef.current - 0.5;
    positionRef.current = currentTime;
    const next = total > 0 ? Math.min(1, currentTime / total) : 0;
    progress.value = wrapped ? next : withTiming(next, { duration: 250, easing: Easing.linear });
    onRemaining(Math.max(0, Math.round(total - currentTime)));
  });

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'error') onError();
    else onWaiting(status === 'loading');
  });

  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      allowsVideoFrameAnalysis={false}
      fullscreenOptions={{ enable: false }}
      // Kaydirilan ve koseleri yuvarlanan liste icinde surfaceView delik acar.
      surfaceType="textureView"
      pointerEvents="none"
      onFirstFrameRender={onFirstFrame}
    />
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: Spacing.sm,
  },
  box: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: '#000000',
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fill: {
    width: '100%',
    height: '100%',
  },
  touch: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  playIcon: {
    marginLeft: 3,
  },
  failed: {
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  failedText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  time: {
    position: 'absolute',
    left: Spacing.sm + 2,
    bottom: Spacing.md,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  timeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  sound: {
    position: 'absolute',
    right: Spacing.sm + 2,
    bottom: Spacing.md,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  pressed: {
    transform: [{ scale: 0.9 }],
  },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  trackFill: {
    height: 3,
    width: '100%',
    transformOrigin: 'left',
  },
});
