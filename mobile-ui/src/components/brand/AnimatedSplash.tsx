import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { bootReadyStore } from '@/src/utils/boot-ready';
import { BAR_A, BAR_B, BRAND_CREAM, BRAND_INK, LETTERS_LEFT, LETTERS_RIGHT, LOGO } from './logo-paths';

/**
 * Acilis animasyonu. Native acilis ekrani yalniz iki cubugu gosterir (ayni zemin, ayni olcu); bu katman
 * ilk karesinde cubuklari tam ayni yere cizer, native ekran kalkar ve hareket oradan baslar:
 * cubuklar birlesir, ayrilir, PAUSE soldakinin MENU sagdakinin icinden acilir. Uygulama hazir olunca
 * harfler cubuklara geri cekilir, cubuklar ekran boyu uzar ve perdeyi iki yana acar.
 *
 * Perde, ready isaretini bekler (bootReadyStore). Isaret gelmezse FAILSAFE_MS sonra yine acilir:
 * animasyon uygulamayi asla kilitlemez. Dokunmak beklemeyi kisaltir.
 */
const ENTER_MS = 1200;
const EXIT_MS = 880;
const FAILSAFE_MS = 5000;

type Box = { width: number; height: number };

/**
 * Native acilis ekranindaki cubuklarin olcusu (brand/logo/svg/splash-legacy.svg ve splash.svg).
 * iOS: SplashScreen.storyboard gorseli tam ekran aspectFit. Android: sistem 288dp'lik ikonu ortalar.
 */
function nativeBars({ width, height }: Box) {
  if (Platform.OS === 'ios') {
    const s = Math.min(width / 719, height / 579);
    return { w: 113.08 * s, h: 358.98 * s, gap: 76.82 * s, r: 28.27 * s };
  }
  const s = 288 / 1024;
  return { w: 135.48 * s, h: 430.08 * s, gap: 92.03 * s, r: 33.87 * s };
}

function clamp01(value: number) {
  'worklet';
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function inOut(value: number) {
  'worklet';
  return value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function outExpo(value: number) {
  'worklet';
  return value >= 1 ? 1 : 1 - Math.pow(2, -10 * value);
}

function outBack(value: number) {
  'worklet';
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(value - 1, 3) + c * Math.pow(value - 1, 2);
}

interface ClockProps {
  /** 0..1, giris cizelgesi (ENTER_MS). */
  enter: SharedValue<number>;
  /** 0..1, cikis cizelgesi (EXIT_MS). */
  exit: SharedValue<number>;
}

interface BarProps extends ClockProps {
  side: -1 | 1;
  box: Box;
  unit: number;
  colors: readonly [string, string, ...string[]];
  locations?: readonly [number, number, ...number[]];
}

function Bar({ side, box, unit, colors, locations, enter, exit }: BarProps) {
  const from = nativeBars(box);
  const to = { w: LOGO.barWidth * unit, h: LOGO.height * unit, gap: LOGO.barGap * unit, r: LOGO.barRadius * unit };

  // Kutu native olcude durur, hareketin tamami donusumdur: acilis sirasinda altta uygulama kuruluyor,
  // genislik/yukseklik animasyonu her karede yerlesim hesabi isteyip takilirdi.
  const style = useAnimatedStyle(() => {
    const t = enter.value * ENTER_MS;
    const x = exit.value * EXIT_MS;
    const shape = inOut(clamp01(t / 340));
    const merge = inOut(clamp01(t / 320));
    const split = outBack(clamp01((t - 380) / 300));

    const w = from.w + (to.w - from.w) * shape;
    const baseH = from.h + (to.h - from.h) * shape;
    const gap = t < 380 ? from.gap + (-w - from.gap) * merge : -w + (to.gap + w) * split;

    const stretch = inOut(clamp01((x - 170) / 240));
    const h = baseH + (box.height + 80 - baseH) * stretch;
    const open = inOut(clamp01((x - 380) / 500));

    return {
      transform: [
        { translateX: side * ((gap + w) / 2 + open * (box.width / 2 + w + 4)) },
        { scaleX: w / from.w },
        { scaleY: h / from.h },
      ],
    };
  });

  const frame = {
    width: from.w,
    height: from.h,
    borderRadius: from.r,
    left: box.width / 2 - from.w / 2,
    top: box.height / 2 - from.h / 2,
  };

  return (
    <Animated.View style={[styles.bar, frame, style]}>
      <LinearGradient colors={colors} locations={locations} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

function Letter({ d, dx, order, viewBox, unit, enter, exit }: ClockProps & { d: string; dx: number; order: number; viewBox: string; unit: number }) {
  const style = useAnimatedStyle(() => {
    const t = enter.value * ENTER_MS;
    const x = exit.value * EXIT_MS;
    const shown = outExpo(clamp01((t - 520 - order * 34) / 540));
    const back = clamp01(x / 200);
    const progress = shown * (1 - back * back * back);
    return { transform: [{ translateX: dx * unit * (1 - progress) }] };
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Svg width="100%" height="100%" viewBox={viewBox}>
        <Path d={d} fill={BRAND_CREAM} />
      </Svg>
    </Animated.View>
  );
}

function Panel({ side, box, exit }: { side: -1 | 1; box: Box; exit: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const open = inOut(clamp01((exit.value * EXIT_MS - 380) / 500));
    return { transform: [{ translateX: side * open * (box.width / 2 + 4) }] };
  });
  return <Animated.View style={[styles.panel, side < 0 ? { left: 0 } : { right: 0 }, { width: box.width / 2 + 1 }, style]} />;
}

export function AnimatedSplash({ onDone }: { onDone: () => void }) {
  const ready = useSyncExternalStore(bootReadyStore.subscribe, bootReadyStore.get);
  const [box, setBox] = useState<Box | null>(null);
  const [entered, setEntered] = useState(false);
  const [forced, setForced] = useState(false);
  const enter = useSharedValue(0);
  const exit = useSharedValue(0);
  const reduced = useReducedMotion();
  const measured = box !== null;

  // Ilk kare native acilis ekraniyla ayni cizildikten sonra native ekran kalkar, sonra hareket baslar.
  useEffect(() => {
    if (!measured) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // Iki kare: ilki yerlesim, ikincisi cubuklarin gercekten boyandigi kare.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        SplashScreen.hideAsync().catch(() => {});
        if (reduced) {
          enter.value = 1;
          setEntered(true);
          return;
        }
        enter.value = withTiming(1, { duration: ENTER_MS, easing: Easing.linear });
        // Harfler oturduktan sonra kisa bir durus: logo okunsun.
        timers.push(setTimeout(() => setEntered(true), ENTER_MS + 180));
      });
    });
    timers.push(setTimeout(() => setForced(true), FAILSAFE_MS));
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [measured, reduced, enter]);

  // Native ekran olcum hic gelmese bile takili kalmasin.
  useEffect(() => {
    const timer = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
      setForced(true);
    }, FAILSAFE_MS + 500);
    return () => clearTimeout(timer);
  }, []);

  const leaving = (entered && ready) || forced;
  useEffect(() => {
    if (!leaving) return;
    exit.value = withTiming(1, { duration: EXIT_MS, easing: Easing.linear }, (finished) => {
      if (finished) runOnJS(onDone)();
    });
    // Geri cagri gelmezse (arka plana alma animasyonu iptal eder) katman yine kalkar.
    const timer = setTimeout(onDone, EXIT_MS + 600);
    return () => clearTimeout(timer);
  }, [leaving, exit, onDone]);

  // 1289 birimlik logo; cubuklarin ortasi ekranin ortasina gelir.
  const unit = box ? Math.min(box.width * 0.82, 420) / LOGO.width : 0;
  const leftW = (LOGO.clipLeft - LOGO.x) * unit;
  const rightW = (LOGO.x + LOGO.width - LOGO.clipRight) * unit;
  const logoH = LOGO.height * unit;

  return (
    <View
      style={styles.root}
      pointerEvents={leaving ? 'none' : 'auto'}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        // Android kenardan kenara gecisinde ikinci bir olcum gelebilir; merkez yeni olcuye gore kayar.
        setBox((current) => (current && current.width === width && current.height === height ? current : { width, height }));
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* key: RootLayoutNav kendi StatusBar'ini sonradan mount eder ve yiginin ustune cikar; hazir olunca
          bu da yeniden mount edilir, perde acilana kadar koyu zeminde acik simgeler kalir. */}
      <StatusBar key={ready ? 'ready' : 'boot'} style="light" />
      {box ? (
        <>
          <Panel side={-1} box={box} exit={exit} />
          <Panel side={1} box={box} exit={exit} />

          <View
            style={[styles.clip, { width: leftW, height: logoH, top: box.height / 2 - logoH / 2, left: box.width / 2 - (LOGO.center - LOGO.clipLeft) * unit - leftW }]}
          >
            {LETTERS_LEFT.map((letter, index) => (
              <Letter
                key={index}
                {...letter}
                order={index}
                unit={unit}
                viewBox={`${LOGO.x} ${LOGO.y} ${LOGO.clipLeft - LOGO.x} ${LOGO.height}`}
                enter={enter}
                exit={exit}
              />
            ))}
          </View>
          <View
            style={[styles.clip, { width: rightW, height: logoH, top: box.height / 2 - logoH / 2, left: box.width / 2 + (LOGO.clipRight - LOGO.center) * unit }]}
          >
            {LETTERS_RIGHT.map((letter, index) => (
              <Letter
                key={index}
                {...letter}
                order={LETTERS_RIGHT.length - 1 - index}
                unit={unit}
                viewBox={`${LOGO.clipRight} ${LOGO.y} ${LOGO.x + LOGO.width - LOGO.clipRight} ${LOGO.height}`}
                enter={enter}
                exit={exit}
              />
            ))}
          </View>

          <Bar side={1} box={box} unit={unit} colors={BAR_B} locations={[0, 0.55, 1]} enter={enter} exit={exit} />
          <Bar side={-1} box={box} unit={unit} colors={BAR_A} enter={enter} exit={exit} />
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setEntered(true)} accessible={false} />
        </>
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: BRAND_INK }]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    elevation: 1000,
    overflow: 'hidden',
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    backgroundColor: BRAND_INK,
  },
  bar: {
    position: 'absolute',
    overflow: 'hidden',
  },
  clip: {
    position: 'absolute',
    overflow: 'hidden',
  },
});
