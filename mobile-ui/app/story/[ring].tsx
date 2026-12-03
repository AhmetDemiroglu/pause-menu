import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';

import { getStoryFeed, recordStoryViews } from '@/src/api/story';
import { StoryCountdown } from '@/src/components/stories/StoryCountdown';
import { storyRingImage } from '@/src/components/stories/StoryRail';
import { useAuth } from '@/src/hooks/use-auth';
import { useLocale } from '@/src/hooks/use-locale';
import type { StoryItem, StoryRing } from '@/src/models/story';
import { toMobileRoute } from '@/src/utils/route';
import { storyOrderRings, storySanitizeRings, storyStartIndex } from '@/src/utils/story-logic';
import {
  STORY_QUERY_KEY,
  commitStoryOrder,
  getStoryOffsetMs,
  getStoryOrderSeen,
  getStorySeen,
  markStorySeen,
  setStoryServerTime,
} from '@/src/utils/story-session';
import { suspendPlayback } from '@/src/utils/video-playback';

const BRAND_MARK = require('@/assets/images/brand/mark.png');
const TURN_MS = 420;
const DISMISS_DISTANCE = 110;
const RING_DISTANCE = 60;
/** Sahnenin sol ucte biri "onceki", gerisi "sonraki". */
const PREV_ZONE = 0.3;

interface Turn {
  to: number;
  dir: 1 | -1;
}

/** Sahnedeki yuzun o anki gorevi. Donus yokken tek yuz vardir: current. */
type FaceRole = 'current' | 'outgoing' | 'incoming';

/**
 * Tam ekran hikaye izleyici.
 *
 * RN Modal DEGIL, yigin rotasi: Modal icinde Reanimated jestleri iOS'ta (Fabric) native tarafta
 * cokuyor (PostImageLightbox ve PostVideoViewer'daki not). Rota ayni kok gorunumde kaldigi icin
 * Reanimated ve Gesture Handler guvenle kullanilir. Kok yigindaki geri jesti bu rotada kapali
 * (app/_layout.tsx), yoksa yana kaydirma ile cakisir.
 *
 * Sahne web ile ayni: genislige oturan 9:16 kutu, ortada. Kaplama (cover) kullanilmaz, yoksa
 * uzun telefonlarda geri sayimin yeri kayar. Bosta kalan alan ayni gorselin bulanigiyla dolar.
 */
export default function StoryViewerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { ring: ringParam } = useLocalSearchParams<{ ring: string }>();
  const { isAuthenticated } = useAuth();
  const { messages } = useLocale();
  const t = messages.stories;
  const [fontsLoaded] = useFonts({ Anton: require('@/assets/fonts/Anton-Regular.ttf') });

  const { data: feed } = useQuery({
    queryKey: STORY_QUERY_KEY,
    queryFn: async () => {
      const result = await getStoryFeed();
      setStoryServerTime(result.serverTime);
      return result;
    },
    staleTime: 60_000,
    retry: false,
  });

  // Acilis anindaki sira ve izlenenler dondurulur: izlerken daireler yer degistirmesin.
  const [session, setSession] = useState<{ rings: StoryRing[]; seen: ReadonlySet<number> } | null>(null);
  useEffect(() => {
    if (session || !feed) return;
    const seen = new Set<number>(feed.seenIds ?? []);
    getStorySeen().forEach((id) => seen.add(id));
    // Daire sirasi ana sayfadaki sirayla AYNI kaynaktan kurulur, yoksa komsu daireler farkli cikar.
    const orderSeen = new Set<number>(feed.seenIds ?? []);
    getStoryOrderSeen().forEach((id) => orderSeen.add(id));
    setSession({ rings: storyOrderRings(storySanitizeRings(feed.rings), orderSeen), seen });
  }, [feed, session]);

  const rings = session?.rings ?? [];
  const seenAtOpen = session?.seen;
  const startIndexOf = useCallback(
    (index: number) => (rings[index] && seenAtOpen ? storyStartIndex(rings[index], seenAtOpen) : 0),
    [rings, seenAtOpen],
  );

  const [ringIndex, setRingIndex] = useState(-1);
  const [itemIndex, setItemIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [holding, setHolding] = useState(false);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});

  const close = useCallback(() => {
    // Sira ekran kapanmadan guncellenir: ana sayfa gorundugunde daireler yerine oturmus olur.
    commitStoryOrder();
    if (router.canGoBack()) router.back();
    else router.replace('/' as never);
  }, [router]);

  // Donanim geri tusu gibi close() disindaki cikislar icin.
  useEffect(() => () => commitStoryOrder(), []);

  // Ilk daire: adresteki kimlik. Liste bossa ya da daire yoksa ekran kapanir.
  useEffect(() => {
    if (!session || ringIndex >= 0) return;
    const wanted = decodeURIComponent(String(ringParam ?? ''));
    const index = session.rings.findIndex((ring) => ring.id === wanted);
    if (index < 0) {
      close();
      return;
    }
    setRingIndex(index);
    setItemIndex(storyStartIndex(session.rings[index], session.seen));
  }, [close, ringIndex, ringParam, session]);

  // Izleyici acikken akistaki videolar durur.
  useEffect(() => suspendPlayback(), []);

  const ring = ringIndex >= 0 ? rings[ringIndex] : undefined;
  const item: StoryItem | undefined = ring?.items[itemIndex];
  const incoming = turn ? rings[turn.to] : undefined;
  const incomingItem = turn && incoming ? incoming.items[startIndexOf(turn.to)] : undefined;

  // Sahne: genislige oturan 9:16 kutu. Ekran 9:16'dan kisaysa yukseklige gore daralir.
  const stageWidth = Math.min(screenWidth, (screenHeight * 9) / 16);
  const stageHeight = (stageWidth * 16) / 9;

  // ------------------------------------------------------------------ izlenme

  const pending = useRef<Set<number>>(new Set());
  const flush = useCallback(() => {
    if (pending.current.size === 0) return;
    const ids = [...pending.current];
    pending.current.clear();
    if (isAuthenticated) void recordStoryViews(ids);
  }, [isAuthenticated]);

  useEffect(() => () => flush(), [flush]);

  const itemId = item?.id;
  const itemLoaded = itemId != null && loaded[itemId] === true;
  useEffect(() => {
    if (turn || itemId == null || !itemLoaded) return;
    markStorySeen(itemId);
    pending.current.add(itemId);
  }, [itemId, itemLoaded, turn]);

  // ------------------------------------------------------------------ gezinme

  const turnProgress = useSharedValue(0);

  const goRing = useCallback(
    (to: number, dir: 1 | -1) => {
      if (to < 0 || to >= rings.length) return false;
      flush();
      turnProgress.value = 0;
      setTurn({ to, dir });
      return true;
    },
    [flush, rings.length, turnProgress],
  );

  const turnRef = useRef<Turn | null>(null);
  turnRef.current = turn;
  const finishTurn = useCallback(() => {
    const current = turnRef.current;
    if (!current) return;
    setRingIndex(current.to);
    setItemIndex(startIndexOf(current.to));
    setCycle((value) => value + 1);
    setTurn(null);
  }, [startIndexOf]);

  useEffect(() => {
    if (!turn) return;
    turnProgress.value = withTiming(1, { duration: TURN_MS, easing: Easing.bezier(0.3, 0.1, 0.2, 1) }, (finished) => {
      if (finished) runOnJS(finishTurn)();
    });
  }, [finishTurn, turn, turnProgress]);

  const next = useCallback(() => {
    if (turn || !ring) return;
    if (itemIndex < ring.items.length - 1) {
      setItemIndex(itemIndex + 1);
      setCycle((value) => value + 1);
    } else if (!goRing(ringIndex + 1, 1)) {
      close();
    }
  }, [close, goRing, itemIndex, ring, ringIndex, turn]);

  const prev = useCallback(() => {
    if (turn || !ring) return;
    if (itemIndex > 0) {
      setItemIndex(itemIndex - 1);
      setCycle((value) => value + 1);
    } else if (!goRing(ringIndex - 1, -1)) {
      setCycle((value) => value + 1);
    }
  }, [goRing, itemIndex, ring, ringIndex, turn]);

  // ------------------------------------------------------------------ sure

  const progress = useSharedValue(0);
  const elapsed = useRef(0);
  const startedAt = useRef(0);
  const paused = holding || turn !== null || !itemLoaded;
  const durationMs = Math.max(1, item?.durationSeconds ?? 20) * 1000;
  const nextRef = useRef(next);
  nextRef.current = next;
  const onEnded = useCallback(() => nextRef.current(), []);

  // Hikaye degisince sure sifirlanir.
  useEffect(() => {
    elapsed.current = 0;
    cancelAnimation(progress);
    progress.value = 0;
  }, [itemId, cycle, progress]);

  // Duraklatinca gecen sure saklanir, devam edince kalan sure kadar oynar.
  useEffect(() => {
    if (itemId == null || paused) return;
    startedAt.current = Date.now();
    const remaining = Math.max(50, durationMs - elapsed.current);
    progress.value = elapsed.current / durationMs;
    progress.value = withTiming(1, { duration: remaining, easing: Easing.linear }, (finished) => {
      if (finished) runOnJS(onEnded)();
    });
    return () => {
      elapsed.current += Date.now() - startedAt.current;
      cancelAnimation(progress);
    };
  }, [cycle, durationMs, itemId, onEnded, paused, progress]);

  // Siradaki gorsel onden istenir.
  useEffect(() => {
    if (!ring) return;
    const upcoming = ring.items[itemIndex + 1] ?? rings[ringIndex + 1]?.items[startIndexOf(ringIndex + 1)];
    if (upcoming) void Image.prefetch(upcoming.mediaUrl).catch(() => false);
  }, [itemIndex, ring, ringIndex, rings, startIndexOf]);

  const markLoaded = useCallback((id: number) => setLoaded((value) => (value[id] ? value : { ...value, [id]: true })), []);

  const openLink = useCallback(
    (target: StoryItem) => {
      const link = target.link;
      if (!link) return;
      if (link.kind === 'external') {
        WebBrowser.openBrowserAsync(link.url).catch(() => Linking.openURL(link.url).catch(() => undefined));
        return;
      }
      flush();
      commitStoryOrder();
      router.replace(toMobileRoute(link.url) as never);
    },
    [flush, router],
  );

  // ------------------------------------------------------------------ jestler

  const dragY = useSharedValue(0);

  const hasLink = !!item?.link;
  const onTap = useCallback(
    (x: number, y: number) => {
      const left = (screenWidth - stageWidth) / 2;
      const top = (screenHeight - stageHeight) / 2;
      // Kapat ve baglanti dugmeleri kendi dokunuslarini alir; ayni dokunus hikayeyi de ilerletmesin.
      const onClose = y - top < insets.top + 96 && x - left > stageWidth - 72;
      const linkCenter = top + stageHeight * 0.95 - 22;
      const onLink = hasLink && Math.abs(y - linkCenter) < 36;
      if (onClose || onLink) return;
      if (x - left < stageWidth * PREV_ZONE) prev();
      else next();
    },
    [hasLink, insets.top, next, prev, screenHeight, screenWidth, stageHeight, stageWidth],
  );

  const onSwipe = useCallback(
    (dx: number) => {
      const moved = dx < 0 ? goRing(ringIndex + 1, 1) : goRing(ringIndex - 1, -1);
      if (!moved && dx < 0) close();
    },
    [close, goRing, ringIndex],
  );

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activeOffsetY([-1000, 14])
      .activeOffsetX([-18, 18])
      .onUpdate((event) => {
        // Yalniz asagi cekis sahneyi tasir; yana kaydirma bitince daire degistirir.
        dragY.value = Math.abs(event.translationY) > Math.abs(event.translationX) ? Math.max(0, event.translationY) : 0;
      })
      .onEnd((event) => {
        const vertical = Math.abs(event.translationY) > Math.abs(event.translationX);
        if (vertical && event.translationY > DISMISS_DISTANCE) {
          runOnJS(close)();
          return;
        }
        dragY.value = withTiming(0, { duration: 180 });
        if (!vertical && Math.abs(event.translationX) > RING_DISTANCE) runOnJS(onSwipe)(event.translationX);
      });

    const hold = Gesture.LongPress()
      .minDuration(180)
      .maxDistance(24)
      .onStart(() => runOnJS(setHolding)(true))
      .onFinalize(() => runOnJS(setHolding)(false));

    const tap = Gesture.Tap()
      .maxDuration(180)
      .onEnd((event, success) => {
        if (success) runOnJS(onTap)(event.absoluteX, event.absoluteY);
      });

    return Gesture.Race(pan, Gesture.Exclusive(hold, tap));
  }, [close, dragY, onSwipe, onTap]);

  const sheetStyle = useAnimatedStyle(() => ({
    opacity: interpolate(dragY.value, [0, 320], [1, 0.4], 'clamp'),
    transform: [{ translateY: dragY.value }, { scale: interpolate(dragY.value, [0, 320], [1, 0.86], 'clamp') }],
  }));

  const dir = turn?.dir ?? 1;
  const incomingIndex = turn ? startIndexOf(turn.to) : 0;
  const topInset = stageHeight >= screenHeight - 1 ? insets.top : 0;

  const fontFamily = fontsLoaded ? 'Anton' : undefined;
  const offsetMs = getStoryOffsetMs();

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {item ? <Image source={{ uri: item.mediaUrl }} style={StyleSheet.absoluteFill} blurRadius={40} /> : null}
      <View style={[StyleSheet.absoluteFill, styles.scrim]} />

      {ring && item ? (
        <GestureDetector gesture={gesture}>
          <Animated.View style={[styles.center, sheetStyle]}>
            <View style={{ width: stageWidth, height: stageHeight }}>
              {/* Yuzler daire kimligiyle anahtarlanir: donus bitince gelen yuz AYNI gorunum olarak
                  kalir, yalniz gorevi current olur. Icerik baska kutuya tasinmaz, gorsel yeniden yuklenmez. */}
              <FaceSlot key={ring.id} role={turn ? 'outgoing' : 'current'} dir={dir} stageWidth={stageWidth} turnProgress={turnProgress}>
                <StoryFace
                  ring={ring}
                  item={item}
                  itemIndex={itemIndex}
                  progress={progress}
                  showProgress
                  chromeHidden={holding}
                  stageWidth={stageWidth}
                  stageHeight={stageHeight}
                  topInset={topInset}
                  offsetMs={offsetMs}
                  fontFamily={fontFamily}
                  labels={t}
                  onLoaded={markLoaded}
                  onClose={close}
                  onOpenLink={openLink}
                />
              </FaceSlot>
              {turn && incoming && incomingItem ? (
                <FaceSlot key={incoming.id} role="incoming" dir={dir} stageWidth={stageWidth} turnProgress={turnProgress}>
                  <StoryFace
                    ring={incoming}
                    item={incomingItem}
                    itemIndex={incomingIndex}
                    progress={progress}
                    showProgress={false}
                    chromeHidden={false}
                    stageWidth={stageWidth}
                    stageHeight={stageHeight}
                    topInset={topInset}
                    offsetMs={offsetMs}
                    fontFamily={fontFamily}
                    labels={t}
                    onLoaded={markLoaded}
                    onClose={close}
                    onOpenLink={openLink}
                  />
                </FaceSlot>
              ) : null}
            </View>
          </Animated.View>
        </GestureDetector>
      ) : null}
    </View>
  );
}

interface FaceSlotProps {
  role: FaceRole;
  dir: 1 | -1;
  stageWidth: number;
  turnProgress: SharedValue<number>;
  children: React.ReactNode;
}

/**
 * Kup donusunun bir yuzu: giden yuz kendi kenari etrafinda doner, gelen yuz karsi kenardan acilir.
 *
 * Her gorev AYNI alanlari doner (transformOrigin + uc parcali transform). Reanimated, donen
 * nesneden cikan alani sifirlamaz: bos nesne donunce son donus oldugu gibi kalir ve yuz ekranin
 * kenarinda ters donmus halde takilir (ilk surumdeki hata).
 */
function FaceSlot({ role, dir, stageWidth, turnProgress, children }: FaceSlotProps) {
  const style = useAnimatedStyle(() => {
    if (role === 'current') {
      return {
        transformOrigin: 'center center',
        transform: [{ perspective: 1200 }, { translateX: 0 }, { rotateY: '0deg' }],
      };
    }
    const p = turnProgress.value;
    if (role === 'outgoing') {
      return {
        transformOrigin: dir === 1 ? 'right center' : 'left center',
        transform: [{ perspective: 1200 }, { translateX: -dir * stageWidth * p }, { rotateY: `${-dir * 90 * p}deg` }],
      };
    }
    return {
      transformOrigin: dir === 1 ? 'left center' : 'right center',
      transform: [{ perspective: 1200 }, { translateX: dir * stageWidth * (1 - p) }, { rotateY: `${dir * 90 * (1 - p)}deg` }],
    };
  }, [dir, role, stageWidth]);

  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

interface FaceProps {
  ring: StoryRing;
  item: StoryItem;
  itemIndex: number;
  progress: SharedValue<number>;
  showProgress: boolean;
  chromeHidden: boolean;
  stageWidth: number;
  stageHeight: number;
  topInset: number;
  offsetMs: number;
  fontFamily?: string;
  labels: { linkGame: string; linkOpen: string; close: string };
  onLoaded: (id: number) => void;
  onClose: () => void;
  onOpenLink: (item: StoryItem) => void;
}

function StoryFace({
  ring,
  item,
  itemIndex,
  progress,
  showProgress,
  chromeHidden,
  stageWidth,
  stageHeight,
  topInset,
  offsetMs,
  fontFamily,
  labels,
  onLoaded,
  onClose,
  onOpenLink,
}: FaceProps) {
  const avatar = storyRingImage(ring.imageUrl);
  const linkLabel = item.link?.label || (item.link?.kind === 'game' ? labels.linkGame : labels.linkOpen);

  return (
    <View style={styles.face}>
      <Image
        key={item.id}
        source={{ uri: item.mediaUrl }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        onLoad={() => onLoaded(item.id)}
        // Gorsel inmezse sure yine aksin: izleyici bozuk karede takili kalmasin.
        onError={() => onLoaded(item.id)}
      />

      {item.countdown ? (
        <StoryCountdown
          key={`countdown-${item.id}`}
          countdown={item.countdown}
          stageWidth={stageWidth}
          stageHeight={stageHeight}
          offsetMs={offsetMs}
          fontFamily={fontFamily}
        />
      ) : item.countdownPending ? (
        <StoryCountdown
          key={`pending-${item.id}`}
          countdown={item.countdownPending}
          pending={{ year: item.countdownPending.year ?? null }}
          stageWidth={stageWidth}
          stageHeight={stageHeight}
          offsetMs={offsetMs}
          fontFamily={fontFamily}
        />
      ) : null}

      <View style={[styles.top, { paddingTop: topInset + 10, opacity: chromeHidden ? 0 : 1 }]} pointerEvents="box-none">
        <View style={styles.segments} pointerEvents="none">
          {ring.items.map((entry, index) => (
            <View key={entry.id} style={styles.segment}>
              {index < itemIndex ? <View style={styles.segmentFull} /> : null}
              {index === itemIndex && showProgress ? <SegmentFill progress={progress} /> : null}
            </View>
          ))}
        </View>
        <View style={styles.header} pointerEvents="box-none">
          {avatar ? (
            <Image source={{ uri: avatar }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarBrand]}>
              <Image source={BRAND_MARK} style={styles.avatarMark} resizeMode="contain" />
            </View>
          )}
          <Text style={styles.title} numberOfLines={1}>
            {ring.title ?? 'Pause Menu'}
          </Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel={labels.close} style={styles.close}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      {item.link ? (
        <View style={[styles.linkRow, { bottom: stageHeight * 0.05, opacity: chromeHidden ? 0 : 1 }]} pointerEvents="box-none">
          <Pressable onPress={() => onOpenLink(item)} accessibilityRole="link" style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}>
            <Ionicons name={item.link.kind === 'game' ? 'game-controller' : 'open-outline'} size={16} color="#FFFFFF" />
            <Text style={styles.linkText} numberOfLines={1}>
              {linkLabel}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function SegmentFill({ progress }: { progress: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ width: `${Math.min(1, Math.max(0, progress.value)) * 100}%` }));
  return <Animated.View style={[styles.segmentFill, style]} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0B0912',
  },
  scrim: {
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  face: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: '#14101F',
  },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    paddingHorizontal: 10,
    paddingBottom: 28,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  segments: {
    flexDirection: 'row',
    gap: 4,
  },
  segment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  segmentFull: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  segmentFill: {
    height: '100%',
    backgroundColor: '#FFFFFF',
  },
  header: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: '#14101F',
  },
  avatarBrand: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarMark: {
    width: 12,
    height: 16,
  },
  title: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  close: {
    padding: 4,
  },
  linkRow: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
  },
  link: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: 'rgba(20,16,31,0.66)',
  },
  linkPressed: {
    transform: [{ scale: 0.96 }],
  },
  linkText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
