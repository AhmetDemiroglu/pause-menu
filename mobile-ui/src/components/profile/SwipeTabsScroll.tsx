import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useScrollToTop } from '@react-navigation/native';

import { SegmentedTabs } from '@/src/components/common/SegmentedTabs';
import { HomePanProvider } from '@/src/components/home/HorizontalScrollGuard';
import { Spacing, Springs } from '@/src/constants/theme';
import { PINNED_TABS_HEIGHT, VideoInsetProvider } from '@/src/contexts/video-inset-context';
import { SIDEBAR_WIDTH, useShell } from '@/src/contexts/shell-context';
import { useTheme } from '@/src/hooks/use-theme';
import * as haptics from '@/src/utils/haptics';

/*
 * Ana sayfadaki sekme davranisinin (TabbedActivityFeed) profil ekranlari icin ikizi: ayni jest, ayni
 * esikler, ayni pill devri, ayni yapiskan bar ve sekme basina kaydirma hafizasi.
 *
 * Ayri bir bilesen olmasi bilincli: ana sayfa akisi calisan haliyle birakildi. Fark yalniz tasiyicida;
 * orada kartlar FlatList hucresi olarak kayar, profilde sekme icerigi tek bir gorunum oldugu icin
 * o gorunum kayar. Baslik (ProfileHeader) ve bar iki tarafta da yerinden kimildamaz.
 */

const COMMIT_VELOCITY = 650;
const COMMIT_RATIO = 0.3;
const INTENT_DX = 22;
const INTENT_DY = 14;
/**
 * 'release' modunda sol kenar seridi (px) bu jeste hic verilmez; ekranin kendi geri hareketine kalir.
 * profiles/[username] icindeki BACK_EDGE_WIDTH ile ayni olmali.
 */
const BACK_EDGE_WIDTH = 24;
/** 'release' modunda ilk sekmede saga cekisin jesti biraktigi mesafe; native esikten (~10 px) once. */
const RELEASE_DX = 6;
const MODE_NONE = 0;
const MODE_TABS = 1;
const MODE_SIDEBAR = 2;

export interface SwipeTab<K extends string> {
  key: K;
  label: string;
}

interface SwipeTabsScrollProps<K extends string> {
  header: React.ReactNode;
  tabs: SwipeTab<K>[];
  activeKey: K;
  onChange: (key: K) => void;
  /**
   * Ilk sekmede saga cekis: 'sidebar' ana sayfadaki gibi kenar menusunu surer (tab kokleri);
   * 'release' jesti birakir ve ekranin kendi geri hareketi calisir (baskasinin profili).
   */
  firstTabRightSwipe: 'sidebar' | 'release';
  contentPaddingBottom: number;
  refreshing: boolean;
  onRefresh: () => void;
  /** Listenin ustunde duran dugme (FAB). */
  floating?: React.ReactNode;
  children: React.ReactNode;
}

export function SwipeTabsScroll<K extends string>({
  header,
  tabs,
  activeKey,
  onChange,
  firstTabRightSwipe,
  contentPaddingBottom,
  refreshing,
  onRefresh,
  floating,
  children,
}: SwipeTabsScrollProps<K>) {
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  const { openSidebar, sidebarProgress } = useShell();

  const scrollRef = useRef<ScrollView>(null);
  // Sekmeye tekrar basinca en uste kaydir (ana sayfa ile ayni).
  useScrollToTop(scrollRef);

  const scrollY = useSharedValue(0);
  const barY = useSharedValue(0);
  const [barPinned, setBarPinned] = useState(false);
  const [barOffset, setBarOffset] = useState(0);

  // SEKME BASINA kaydirma konumu ve JS tarafindaki ayna (gerekce: TabbedActivityFeed).
  const scrollOffsets = useRef<Partial<Record<K, number>>>({});
  const previousTab = useRef<K>(activeKey);
  const scrollYJs = useRef(0);
  const rememberScroll = useCallback((y: number) => {
    scrollYJs.current = y;
  }, []);
  const mirroredAt = useSharedValue(0);
  useAnimatedReaction(
    () => scrollY.value,
    (y) => {
      if (Math.abs(y - mirroredAt.value) < 40) return;
      mirroredAt.value = y;
      runOnJS(rememberScroll)(y);
    },
  );

  const dragX = useSharedValue(0);
  const activeIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.key === activeKey),
  );
  const tabIndexSV = useSharedValue(activeIndex);
  // Sekme sayisi degisebilir (gonderisi olmayan profilde Gonderiler yok); worklet'ler buradan okur.
  const tabCount = useSharedValue(tabs.length);
  const gestureMode = useSharedValue(MODE_NONE);
  const touchStartX = useSharedValue(0);
  const touchStartY = useSharedValue(0);
  const gestureRejected = useSharedValue(false);
  const pendingCommit = useSharedValue(false);
  const sidebarSettled = useSharedValue(true);
  const rootPageY = useSharedValue(0);
  const rootRef = useRef<View>(null);

  const stateRef = useRef({ tabs, activeKey, onChange });
  stateRef.current = { tabs, activeKey, onChange };

  useEffect(() => {
    tabCount.value = tabs.length;
  }, [tabs.length, tabCount]);

  useEffect(() => {
    tabIndexSV.value = withSpring(activeIndex, Springs.snappy);
  }, [activeIndex, tabIndexSV]);

  const pillProgress = useDerivedValue(() => {
    const dragFraction =
      gestureMode.value === MODE_TABS
        ? interpolate(-dragX.value, [-width, 0, width], [-1, 0, 1], Extrapolation.CLAMP)
        : 0;
    return tabIndexSV.value + dragFraction;
  });

  // Parmak kalkarken pill'in kesirli konumu indekse devredilir; olmazsa pill once geri firlar.
  const absorbDragIntoPill = useCallback(() => {
    'worklet';
    const idx = Math.round(tabIndexSV.value);
    const fraction = interpolate(-dragX.value, [-width, 0, width], [-1, 0, 1], Extrapolation.CLAMP);
    tabIndexSV.value = tabIndexSV.value + fraction;
    gestureMode.value = MODE_NONE;
    return idx;
  }, [tabIndexSV, dragX, gestureMode, width]);

  // Baslik bolgesindeyken sekme degisimi hicbir seyi kimildatmaz; icerigin icindeyken yeni sekmenin
  // kendi konumu (en az bar'in tepeye yapistigi nokta) geri yuklenir.
  useEffect(() => {
    const previous = previousTab.current;
    if (previous === activeKey) return;
    previousTab.current = activeKey;

    const currentY = scrollYJs.current;
    scrollOffsets.current[previous] = currentY;

    const pinOffset = Math.max(barOffset - Spacing.sm, 0);
    if (barOffset <= 0 || currentY <= pinOffset) return;

    const saved = scrollOffsets.current[activeKey] ?? 0;
    scrollRef.current?.scrollTo({ y: Math.max(saved, pinOffset), animated: false });
  }, [activeKey, barOffset]);

  const commitSwitch = useCallback(
    (dir: 1 | -1) => {
      haptics.selection();
      const { tabs: list, activeKey: current, onChange: change } = stateRef.current;
      const idx = list.findIndex((tab) => tab.key === current);
      const next = Math.min(Math.max(idx + dir, 0), list.length - 1);
      change(list[next].key);
      dragX.value = dir === 1 ? width : -width;
      dragX.value = withSpring(0, Springs.snappy);
      pendingCommit.value = false;
    },
    [dragX, pendingCommit, width],
  );

  const opensSidebar = firstTabRightSwipe === 'sidebar';

  const panGesture = useMemo(() => {
    // Zincir dogrudan Gesture.Pan() ile baslamali: Reanimated eklentisi geri cagrilari ancak o zaman
    // worklet yapar. Basa kosullu ifade konunca hepsi JS'te kaldi ve activate() calismadi.
    const pan = Gesture.Pan()
        .manualActivation(true)
        .onTouchesDown((e) => {
          const touch = e.allTouches[0];
          touchStartX.value = touch.absoluteX;
          touchStartY.value = touch.absoluteY;
          gestureRejected.value = false;
          gestureMode.value = MODE_NONE;
        })
        .onTouchesMove((e, stateManager) => {
          if (gestureRejected.value || gestureMode.value !== MODE_NONE) return;
          const touch = e.allTouches[0];
          const dx = touch.absoluteX - touchStartX.value;
          const dy = touch.absoluteY - touchStartY.value;

          // Dikey niyet: ScrollView kaydirsin.
          if (Math.abs(dy) > INTENT_DY && Math.abs(dy) > Math.abs(dx)) {
            gestureRejected.value = true;
            stateManager.fail();
            return;
          }
          const idx = Math.round(tabIndexSV.value);

          // Ilk sekmede saga cekis geri hareketine aittir: niyet esigini beklemeden birak.
          if (!opensSidebar && idx === 0 && dx > RELEASE_DX && dx > Math.abs(dy)) {
            gestureRejected.value = true;
            stateManager.fail();
            return;
          }

          if (Math.abs(dx) < INTENT_DX) return;

          if (dx > 0 && idx === 0) {
            if (opensSidebar) {
              gestureMode.value = MODE_SIDEBAR;
              sidebarSettled.value = false;
              stateManager.activate();
            } else {
              gestureRejected.value = true;
              stateManager.fail();
            }
            return;
          }

          // Sekme modu yalniz bar'in altindan baslayan dokunuslarda.
          const barScreenY = rootPageY.value + Math.max(barY.value - scrollY.value, 0);
          if (touchStartY.value >= barScreenY) {
            gestureMode.value = MODE_TABS;
            stateManager.activate();
            return;
          }

          gestureRejected.value = true;
          stateManager.fail();
        })
        .onUpdate((event) => {
          if (gestureMode.value === MODE_SIDEBAR) {
            const p = event.translationX / SIDEBAR_WIDTH;
            sidebarProgress.value = Math.min(Math.max(p, 0), 1);
            return;
          }
          if (gestureMode.value !== MODE_TABS) return;
          const idx = tabIndexSV.value;
          const raw = event.translationX;
          const atEdge = (raw > 0 && idx <= 0) || (raw < 0 && idx >= tabCount.value - 1);
          if (atEdge) {
            dragX.value = Math.max(-56, Math.min(56, raw * 0.14));
          } else {
            dragX.value = Math.max(-width, Math.min(width, raw * 0.92));
          }
        })
        .onEnd((event) => {
          if (gestureMode.value === MODE_SIDEBAR) {
            sidebarSettled.value = true;
            const shouldOpen = sidebarProgress.value > 0.4 || event.velocityX > 600;
            if (shouldOpen) {
              sidebarProgress.value = withSpring(1, Springs.smooth);
              runOnJS(openSidebar)();
            } else {
              sidebarProgress.value = withSpring(0, Springs.smooth);
            }
            return;
          }
          if (gestureMode.value !== MODE_TABS) return;

          const raw = event.translationX;
          const dir: 1 | -1 = raw < 0 ? 1 : -1;
          const idx = absorbDragIntoPill();
          const target = idx + dir;
          const commit =
            (Math.abs(raw) > width * COMMIT_RATIO || Math.abs(event.velocityX) > COMMIT_VELOCITY) &&
            target >= 0 &&
            target < tabCount.value;

          if (commit) {
            pendingCommit.value = true;
            tabIndexSV.value = withTiming(target, { duration: 130 });
            dragX.value = withTiming(dir === 1 ? -width : width, { duration: 130 }, (finished) => {
              if (finished) runOnJS(commitSwitch)(dir);
            });
          } else {
            tabIndexSV.value = withSpring(idx, Springs.smooth);
            dragX.value = withSpring(0, Springs.smooth);
          }
        })
        .onFinalize(() => {
          // Emniyet: iptal edilen jest kaymis ekran birakmaz.
          if (gestureMode.value === MODE_TABS && !pendingCommit.value) {
            const idx = absorbDragIntoPill();
            tabIndexSV.value = withSpring(idx, Springs.smooth);
            dragX.value = withSpring(0, Springs.smooth);
          }
          if (gestureMode.value === MODE_SIDEBAR && !sidebarSettled.value) {
            sidebarSettled.value = true;
            sidebarProgress.value = withSpring(0, Springs.smooth);
          }
          gestureMode.value = MODE_NONE;
        });

    // Kararsiz bekleyen pan, yigindaki geri hareketini (iOS) yutuyordu: ikisi ayni dokunusta yarisiyor,
    // cogu zaman ikisi de kaybediyordu. Sol seritte baslayan dokunus bu jeste hic ulasmaz. Kenar menusu
    // acan ekranda (tab koku) hitSlop hic verilmez, cunku orada kenar cekisi menuyu surer.
    if (!opensSidebar) pan.hitSlop({ left: -BACK_EDGE_WIDTH });
    return pan;
  }, [
      dragX,
      tabIndexSV,
      tabCount,
      gestureMode,
      touchStartX,
      touchStartY,
      gestureRejected,
      pendingCommit,
      sidebarSettled,
      rootPageY,
      barY,
      scrollY,
      sidebarProgress,
      openSidebar,
      opensSidebar,
      commitSwitch,
      absorbDragIntoPill,
      width,
  ]);

  const scrollHandler = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  useAnimatedReaction(
    () => barY.value > 0 && scrollY.value >= barY.value - Spacing.sm,
    (pinned, prev) => {
      if (pinned !== prev) runOnJS(setBarPinned)(pinned);
    },
  );

  const contentSlideStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dragX.value }],
  }));

  const pinnedBarStyle = useAnimatedStyle(() => ({
    opacity: barY.value > 0 && scrollY.value >= barY.value - Spacing.sm ? 1 : 0,
  }));

  return (
    <HomePanProvider value={panGesture}>
      <View
        ref={rootRef}
        style={styles.root}
        onLayout={() => {
          rootRef.current?.measureInWindow((_x, y) => {
            rootPageY.value = y;
          });
        }}
      >
        <GestureDetector gesture={panGesture}>
          <Animated.View style={styles.root}>
            <Animated.ScrollView
              ref={scrollRef as never}
              onScroll={scrollHandler}
              onScrollEndDrag={(e) => rememberScroll(e.nativeEvent.contentOffset.y)}
              onMomentumScrollEnd={(e) => rememberScroll(e.nativeEvent.contentOffset.y)}
              scrollEventThrottle={16}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingBottom: contentPaddingBottom,
                // Kisa/bos sekmede de bar tepeye kaydirilabilsin: yoksa sekme degisince bar asagi duser.
                minHeight: barOffset + height,
              }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={colors.primary}
                  colors={[colors.primary]}
                />
              }
            >
              {header}
              <View
                style={styles.tabBarWrap}
                onLayout={(e) => {
                  barY.value = e.nativeEvent.layout.y;
                  setBarOffset(e.nativeEvent.layout.y);
                }}
              >
                <SegmentedTabs<K> tabs={tabs} activeKey={activeKey} onChange={onChange} progress={pillProgress} />
              </View>
              <VideoInsetProvider value={PINNED_TABS_HEIGHT}>
                <Animated.View style={contentSlideStyle}>{children}</Animated.View>
              </VideoInsetProvider>
            </Animated.ScrollView>
          </Animated.View>
        </GestureDetector>

        {/* Bar, icerikteki ikiziyle ayni hizaya gelince tepeye sabitlenir. */}
        <Animated.View
          style={[
            styles.pinnedBar,
            { backgroundColor: colors.background, borderBottomColor: colors.border, width },
            pinnedBarStyle,
          ]}
          pointerEvents={barPinned ? 'auto' : 'none'}
        >
          <SegmentedTabs<K> tabs={tabs} activeKey={activeKey} onChange={onChange} progress={pillProgress} />
        </Animated.View>

        {floating}
      </View>
    </HomePanProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  tabBarWrap: {
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
  },
  pinnedBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    zIndex: 10,
  },
});
