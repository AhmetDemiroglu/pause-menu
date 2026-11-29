import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FontSize, Spacing } from '@/src/constants/theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import type { PostVideo } from '@/src/models/post';
import * as haptics from '@/src/utils/haptics';
import { lastPosition, suspendPlayback } from '@/src/utils/video-playback';
import { setSound, useSoundOn } from '@/src/utils/video-sound';
import { formatClock } from '@/src/utils/video-time';

interface PostVideoViewerProps {
  video: PostVideo;
  visible: boolean;
  onClose: () => void;
}

const DISMISS_DISTANCE = 110;
const DISMISS_VELOCITY = 0.75;
const TAP_SLOP = 10;
const CHROME_MS = 2600;

/**
 * Tam ekran video. Kurallar PostImageLightbox ile ayni: duz Modal, PanResponder + RN Animated (Modal icinde
 * Reanimated jesti iOS'ta coktu). Dokununca oynar/durur, asagi ya da yukari suruklenince kapanir.
 */
export function PostVideoViewer({ video, visible, onClose }: PostVideoViewerProps) {
  if (!visible) return null;
  return <ViewerBody video={video} onClose={onClose} />;
}

function ViewerBody({ video, onClose }: Omit<PostVideoViewerProps, 'visible'>) {
  const { messages } = useLocale();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const soundOn = useSoundOn();

  const [playing, setPlaying] = useState(true);
  const [waiting, setWaiting] = useState(true);
  const [chrome, setChrome] = useState(true);
  const [time, setTime] = useState(lastPosition.get(video.url) ?? 0);
  const [total, setTotal] = useState(video.durationMs / 1000);
  const scrubbing = useRef(false);
  const timeRef = useRef(time);

  const player = useVideoPlayer({ uri: video.url, useCaching: true }, (created) => {
    created.loop = true;
    created.muted = !soundOn;
    created.timeUpdateEventInterval = 0.1;
    created.currentTime = timeRef.current;
    created.play();
  });

  useEffect(() => {
    player.muted = !soundOn;
  }, [player, soundOn]);

  // Akistaki kopya durur; kapaninca kaldigi yerden surer.
  useEffect(() => {
    const resume = suspendPlayback();
    return () => {
      lastPosition.set(video.url, timeRef.current);
      resume();
    };
  }, [video.url]);

  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (scrubbing.current) return;
    timeRef.current = currentTime;
    setTime(currentTime);
    if (player.duration > 0) setTotal(player.duration);
  });
  useEventListener(player, 'statusChange', ({ status }) => setWaiting(status === 'loading'));

  useEffect(() => {
    if (!chrome || !playing) return;
    const timer = setTimeout(() => setChrome(false), CHROME_MS);
    return () => clearTimeout(timer);
  }, [chrome, playing, time > 0]);

  const translateY = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);

  useEffect(() => {
    const animation = Animated.timing(enter, { toValue: 1, duration: 160, easing: Easing.out(Easing.quad), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [enter]);

  const close = useCallback(
    (direction?: 1 | -1) => {
      if (closing.current) return;
      closing.current = true;
      player.pause();
      const animation = direction
        ? Animated.timing(translateY, { toValue: direction * height, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true })
        : Animated.timing(enter, { toValue: 0, duration: 140, easing: Easing.in(Easing.quad), useNativeDriver: true });
      animation.start(() => onClose());
    },
    [enter, height, onClose, player, translateY],
  );

  const togglePlay = useCallback(() => {
    haptics.selection();
    setChrome(true);
    setPlaying((current) => {
      if (current) player.pause();
      else player.play();
      return !current;
    });
  }, [player]);

  const actions = useRef({ close, togglePlay });
  actions.current = { close, togglePlay };

  const panResponder = useMemo(() => {
    const settle = () =>
      Animated.spring(translateY, { toValue: 0, friction: 9, tension: 80, useNativeDriver: true }).start();
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !closing.current,
      onMoveShouldSetPanResponder: (_, gesture) => !closing.current && Math.abs(gesture.dy) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, gesture) => {
        if (!closing.current) translateY.setValue(gesture.dy);
      },
      onPanResponderRelease: (_, gesture) => {
        if (closing.current) return;
        const far = Math.abs(gesture.dy) > DISMISS_DISTANCE;
        const flung = Math.abs(gesture.vy) > DISMISS_VELOCITY && Math.abs(gesture.dy) > 20;
        if (far || flung) {
          actions.current.close(gesture.dy >= 0 ? 1 : -1);
          return;
        }
        settle();
        if (Math.hypot(gesture.dx, gesture.dy) < TAP_SLOP) actions.current.togglePlay();
      },
      onPanResponderTerminate: () => {
        if (!closing.current) settle();
      },
    });
  }, [translateY]);

  // Ilerleme seridi: daha derin responder oldugu icin kapatma surukleme'si uzerinde baslamaz.
  const trackWidth = useRef(1);
  const trackLeft = useRef(0);
  const trackRef = useRef<View>(null);
  const totalRef = useRef(total);
  totalRef.current = total;
  const seek = useCallback(
    (pageX: number) => {
      const ratio = Math.min(1, Math.max(0, (pageX - trackLeft.current) / trackWidth.current));
      const next = ratio * Math.max(0, totalRef.current - 0.05);
      timeRef.current = next;
      setTime(next);
      player.currentTime = next;
    },
    [player],
  );
  const scrubResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          scrubbing.current = true;
          setChrome(true);
          seek(event.nativeEvent.pageX);
        },
        onPanResponderMove: (event) => seek(event.nativeEvent.pageX),
        onPanResponderRelease: () => {
          scrubbing.current = false;
        },
        onPanResponderTerminate: () => {
          scrubbing.current = false;
        },
      }),
    [seek],
  );

  const onTrackLayout = (event: LayoutChangeEvent) => {
    trackWidth.current = Math.max(1, event.nativeEvent.layout.width);
    trackRef.current?.measureInWindow((x) => {
      trackLeft.current = x;
    });
  };

  const dismissRange = height * 0.45;
  const backdropOpacity = useMemo(
    () =>
      Animated.multiply(
        enter,
        translateY.interpolate({
          inputRange: [-height, -dismissRange, 0, dismissRange, height],
          outputRange: [0, 0.15, 1, 0.15, 0],
          extrapolate: 'clamp',
        }),
      ),
    [dismissRange, enter, height, translateY],
  );
  const scale = translateY.interpolate({
    inputRange: [-dismissRange, 0, dismissRange],
    outputRange: [0.85, 1, 0.85],
    extrapolate: 'clamp',
  });

  const ratio = video.width / Math.max(1, video.height);
  const boxWidth = Math.min(width, (height - insets.top - insets.bottom) * ratio);
  const filled = total > 0 ? Math.min(1, time / total) : 0;

  return (
    <Modal visible transparent animationType="none" onRequestClose={() => close()} statusBarTranslucent>
      <GestureHandlerRootView style={styles.fill}>
        <View style={styles.root} {...panResponder.panHandlers}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdropOpacity }]} />

          <Animated.View
            style={{ width: boxWidth, aspectRatio: ratio, opacity: enter, transform: [{ translateY }, { scale }] }}
            pointerEvents="none"
          >
            <VideoView
              player={player}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              nativeControls={false}
              allowsPictureInPicture={false}
              fullscreenOptions={{ enable: false }}
              surfaceType="textureView"
            />
            <View style={styles.center}>
              {!playing ? (
                <View style={styles.playBadge}>
                  <Ionicons name="play" size={34} color="#ffffff" style={styles.playIcon} />
                </View>
              ) : waiting ? (
                <ActivityIndicator color="#ffffff" size="large" />
              ) : null}
            </View>
          </Animated.View>

          {chrome || !playing ? (
            <Animated.View style={[styles.chrome, { opacity: backdropOpacity }]} pointerEvents="box-none">
              <Pressable
                onPress={() => close()}
                style={[styles.round, styles.close, { top: insets.top + Spacing.md }]}
                hitSlop={12}
                accessibilityLabel={messages.common.close}
              >
                <Ionicons name="close" size={24} color="#ffffff" />
              </Pressable>

              <View style={[styles.bottom, { paddingBottom: insets.bottom + Spacing.lg }]} pointerEvents="box-none">
                <Text style={styles.clock}>{formatClock(time)}</Text>
                <View
                  ref={trackRef}
                  onLayout={onTrackLayout}
                  style={styles.trackTouch}
                  accessibilityRole="adjustable"
                  accessibilityLabel={messages.posts.video.seek}
                  {...scrubResponder.panHandlers}
                >
                  <View style={styles.track} pointerEvents="none">
                    <View style={[styles.trackFill, { width: `${filled * 100}%`, backgroundColor: colors.primary }]} />
                  </View>
                  <View style={[styles.knob, { left: `${filled * 100}%` }]} pointerEvents="none" />
                </View>
                <Text style={styles.clock}>{formatClock(total)}</Text>
                <Pressable
                  onPress={() => {
                    haptics.selection();
                    setSound(!soundOn);
                  }}
                  style={styles.round}
                  hitSlop={10}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: soundOn }}
                  accessibilityLabel={soundOn ? messages.posts.video.mute : messages.posts.video.unmute}
                >
                  <Ionicons name={soundOn ? 'volume-high' : 'volume-mute'} size={20} color="#ffffff" />
                </Pressable>
              </View>
            </Animated.View>
          ) : null}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    backgroundColor: '#000000',
  },
  center: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  playIcon: {
    marginLeft: 4,
  },
  chrome: {
    ...StyleSheet.absoluteFillObject,
  },
  round: {
    padding: Spacing.sm,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  close: {
    position: 'absolute',
    right: Spacing.lg,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  clock: {
    color: '#ffffff',
    fontSize: FontSize.xs,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  trackTouch: {
    flex: 1,
    height: 36,
    justifyContent: 'center',
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.3)',
  },
  trackFill: {
    height: 4,
  },
  knob: {
    position: 'absolute',
    width: 14,
    height: 14,
    marginLeft: -7,
    borderRadius: 7,
    backgroundColor: '#ffffff',
  },
});
