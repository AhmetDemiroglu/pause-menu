import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedScrollHandler,
  useAnimatedReaction,
  useDerivedValue,
  withSpring,
  withTiming,
  runOnJS,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { useScrollToTop } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useAuth } from '@/src/hooks/use-auth';
import { Avatar } from '@/src/components/common/Avatar';
import { useShell, SIDEBAR_WIDTH } from '@/src/contexts/shell-context';
import { ComposeFab, COMPOSE_FAB_SIZE } from '@/src/components/common/ComposeFab';
import { SegmentedTabs } from '@/src/components/common/SegmentedTabs';
import { FeedCard } from '@/src/components/home/FeedCard';
import { HomePanProvider } from '@/src/components/home/HorizontalScrollGuard';
import { BorderRadius, FontSize, Spacing, Shadows, Springs } from '@/src/constants/theme';
import { getFeedByTab, type FeedTabKey } from '@/src/api/activity';
import { Activity, ActivityType } from '@/src/models/activity';
import { onReviewVote } from '@/src/utils/review-vote-bus';
import { onPostCreated, postToActivity } from '@/src/utils/post-created-bus';
import { applyPostUpdate, onPostUpdate } from '@/src/utils/post-update-bus';
import { onReviewCommentCount } from '@/src/utils/review-comment-bus';
import * as haptics from '@/src/utils/haptics';

/**
 * Sekmeler uce indirildi: Kesfet, Gonderiler, Incelemeler.
 * Kaldirilan Listeler/Takipler/Hepsi sekmelerinin icerigi Kesfet'e tasindi,
 * hicbir sey kaybolmadi.
 *
 * Kesfet BASTA ve VARSAYILAN: "Gonderiler" yalnizca takip edilenleri gosterir,
 * dolayisiyla yeni ya da az takip eden bir kullanicida bombos acilir. Acilista
 * dolu bir akis gormek icin varsayilan kesif olmali.
 */
type TabKey = FeedTabKey;

const TAB_ORDER: TabKey[] = ['discover', 'posts', 'reviews'];

const PAGE_SIZE = 10;
const FAB_VISIBLE_OFFSET = 1200;
// Hızlı flick eşiği; mesafe eşiği ekran genişliğine oranla hesaplanır.
const COMMIT_VELOCITY = 650;
const COMMIT_RATIO = 0.3;
// Jest niyet eşikleri (manuel aktivasyon).
const INTENT_DX = 22;
const INTENT_DY = 14;
// Jest modları.
const MODE_NONE = 0;
const MODE_TABS = 1;
const MODE_SIDEBAR = 2;

interface TabState {
  items: Activity[];
  hasMore: boolean;
  loading: boolean;
  loaded: boolean;
}

const emptyTab = (): TabState => ({ items: [], hasMore: true, loading: false, loaded: false });

function activityKey(a: Activity): string {
  if (a.type === ActivityType.Post || a.type === ActivityType.Repost) {
    return `p-${a.postData?.id}-${a.occurredAt}`;
  }
  if (a.type === ActivityType.Review) return `r-${a.reviewData?.reviewId}-${a.occurredAt}`;
  if (a.type === ActivityType.ListCreated) return `l-${a.listData?.listId}-${a.occurredAt}`;
  return `f-${a.actor?.username}-${a.followData?.username}-${a.occurredAt}`;
}

const AnimatedFlatList = Animated.createAnimatedComponent(
  FlatList,
) as unknown as typeof FlatList;

interface TabbedActivityFeedProps {
  header: React.ReactElement;
  onRefreshHome: () => Promise<unknown> | void;
  refreshingHome: boolean;
  contentPaddingBottom: number;
}

export function TabbedActivityFeed({ header, onRefreshHome, refreshingHome, contentPaddingBottom }: TabbedActivityFeedProps) {
  const { colors } = useTheme();
  const { messages, locale } = useLocale();
  const { user, isAuthenticated } = useAuth();
  const { width, height } = useWindowDimensions();
  const { openSidebar, sidebarProgress } = useShell();
  const router = useRouter();
  const tt = messages.home.activityTabs;

  const [activeTab, setActiveTab] = useState<TabKey>('discover');
  // "Sadece insanlar": AI bot kartlari sunucuda suzulur.
  const [humansOnly, setHumansOnly] = useState(false);
  const humansOnlyRef = useRef(humansOnly);
  humansOnlyRef.current = humansOnly;
  const [feeds, setFeeds] = useState<Record<TabKey, TabState>>({
    discover: emptyTab(),
    posts: emptyTab(),
    reviews: emptyTab(),
  });
  const feedsRef = useRef(feeds);
  feedsRef.current = feeds;

  const listRef = useRef<FlatList<Activity>>(null);
  // Home tab'a tekrar basınca en üste kaydır (X davranışı).
  useScrollToTop(listRef);

  // UI-thread scroll takibi: sticky bar + FAB + sekme-değişim snap'i buradan beslenir.
  const scrollY = useSharedValue(0);
  // Pill bar'ın liste içeriğindeki gerçek y konumu (header + margin dahil).
  const barY = useSharedValue(0);
  const [fabVisible, setFabVisible] = useState(false);
  const [barPinned, setBarPinned] = useState(false);
  // Pill bar'in liste icindeki y'si JS tarafinda da lazim: icerigin asgari
  // yuksekligi buna gore hesaplaniyor (asagidaki minHeight notu).
  const [barOffset, setBarOffset] = useState(0);

  // SEKME BASINA kaydirma konumu. Tek bir konum tutmak yetmiyordu: kullanici
  // Kesfet'te asagida iken Gonderiler'e gecip geri donunce en basa dusuyordu.
  const scrollOffsets = useRef<Record<TabKey, number>>({ discover: 0, posts: 0, reviews: 0 });
  const previousTab = useRef<TabKey>('discover');

  // scrollY bir Reanimated shared value ve UI thread'de yaziliyor; JS'ten
  // okunan kopyasinin bir kac kare geriden gelmesi mumkun. Sekme degisim karari
  // JS tarafinda veriliyor ve "baslikta miyim yoksa feed'de miyim" sorusunun
  // yanlis cevaplanmasi kullaniciyi sayfanin tepesine atiyor. Bu yuzden ayrica
  // JS tarafinda tutulan bir ayna var: kaydirma dururken KESIN (native event),
  // kaydirma surerken 40px'te bir tazelenen yaklasik deger.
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

  // İnteraktif sekme sürüklemesi: içerik dampened kayar, pill parmağı izler.
  const dragX = useSharedValue(0);
  const tabIndexSV = useSharedValue(0);
  // Jest durumu: mod (yok/sekme/sidebar), niyet başlangıcı, commit bekliyor mu.
  const gestureMode = useSharedValue(MODE_NONE);
  const touchStartX = useSharedValue(0);
  const touchStartY = useSharedValue(0);
  const gestureRejected = useSharedValue(false);
  const pendingCommit = useSharedValue(false);
  const sidebarSettled = useSharedValue(true);
  // Kök konteynerin ekran üzerindeki y'si: pill bar'ın ekran konumunu
  // worklet'te hesaplayabilmek için (dokunuş bar'ın altında mı?).
  const rootPageY = useSharedValue(0);
  const rootRef = useRef<View>(null);
  const activeIndex = TAB_ORDER.indexOf(activeTab);

  useEffect(() => {
    tabIndexSV.value = withSpring(activeIndex, Springs.snappy);
  }, [activeIndex, tabIndexSV]);

  // Pill göstergesinin sürekli konumu: aktif indeks + sürükleme kesri.
  // Kesir YALNIZCA parmak ekrandayken (MODE_TABS) uygulanır; parmak kalkar
  // kalkmaz jest sonu kesri tabIndexSV'ye DEVREDER (bkz. absorbDragIntoPill),
  // böylece mod MODE_NONE'a düşerken pill'in konumu hiç zıplamaz.
  // Eşleme X gibi sayfa-oranlıdır: kartlar yarım ekran kaydıysa pill yarım pill kaymıştır.
  const pillProgress = useDerivedValue(() => {
    const dragFraction =
      gestureMode.value === MODE_TABS
        ? interpolate(-dragX.value, [-width, 0, width], [-1, 0, 1], Extrapolation.CLAMP)
        : 0;
    return tabIndexSV.value + dragFraction;
  });

  /**
   * Parmak kalkarken pill'in KESIRLI konumunu tabIndexSV'ye tasir ve kesri
   * kapatir. Ikisi ayni karede oldugu icin pill gorsel olarak yerinde kalir.
   *
   * Olmazsa "goz kirpma": pillProgress = tabIndexSV + dragFraction ve kesir
   * yalniz MODE_TABS iken uygulaniyor. onEnd'den hemen sonra onFinalize modu
   * MODE_NONE yapinca kesir ANINDA sifirlaniyor, tabIndexSV ise hala ESKI
   * indekste; pill once eski sekmeye geri firliyor. Yeni indeks de ancak
   * commitSwitch -> setActiveTab -> effect zincirinden birkac kare sonra
   * geldigi icin pill oraya tik diye atliyordu.
   *
   * @returns Devir oncesi yuvarlanmis (islenmis) sekme indeksi.
   */
  const absorbDragIntoPill = useCallback(() => {
    'worklet';
    const idx = Math.round(tabIndexSV.value);
    const fraction = interpolate(-dragX.value, [-width, 0, width], [-1, 0, 1], Extrapolation.CLAMP);
    tabIndexSV.value = tabIndexSV.value + fraction;
    gestureMode.value = MODE_NONE;
    return idx;
  }, [tabIndexSV, dragX, gestureMode, width]);

  const loadTab = useCallback(async (tab: TabKey, reset: boolean) => {
    const current = feedsRef.current[tab];
    if (current.loading) return;
    if (!reset && current.loaded && !current.hasMore) return;

    setFeeds((prev) => ({ ...prev, [tab]: { ...prev[tab], loading: true } }));

    try {
      const cursor = reset
        ? undefined
        : feedsRef.current[tab].items.reduce<string | undefined>(
            (min, a) => (min === undefined || a.occurredAt < min ? a.occurredAt : min),
            undefined,
          );
      const page = await getFeedByTab(tab, PAGE_SIZE, cursor, humansOnlyRef.current);

      setFeeds((prev) => {
        const base = reset ? [] : prev[tab].items;
        const seen = new Set(base.map(activityKey));
        const fresh = page.filter((a) => !seen.has(activityKey(a)));
        return {
          ...prev,
          [tab]: {
            items: [...base, ...fresh],
            // Tüm sayfa yinelenen geldiyse dur (aksi halde onEndReached döngüye girer).
            hasMore: fresh.length > 0 && page.length >= PAGE_SIZE,
            loading: false,
            loaded: true,
          },
        };
      });
    } catch {
      setFeeds((prev) => ({ ...prev, [tab]: { ...prev[tab], loading: false, loaded: true, hasMore: false } }));
    }
  }, []);

  // Açılışta önce varsayılan sekme (Keşfet), ardından diğer sekmeler arka
  // planda sırayla doldurulur; sekme değişince içerik ANINDA hazırdır.
  //
  // TAB_ORDER üzerinden dönüyor: sekme listesine yeni giriş eklendiğinde ön
  // yüklemeye eklemeyi unutmak mümkün olmasın.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await loadTab('discover', true);
      for (const tab of TAB_ORDER) {
        if (cancelled) return;
        if (!feedsRef.current[tab].loaded) await loadTab(tab, true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadTab]);

  // Filtre degisince tum sekmeler gecersiz: bosalt, aktif sekmeyi bastan cek. Diger sekmeler
  // girildiginde asagidaki emniyet efektiyle kendi ilk yuklemelerini yapar.
  const toggleHumansOnly = useCallback(
    (next: boolean) => {
      humansOnlyRef.current = next;
      setHumansOnly(next);
      const reset = { discover: emptyTab(), posts: emptyTab(), reviews: emptyTab() };
      feedsRef.current = reset;
      setFeeds(reset);
      void loadTab(activeTab, true);
    },
    [activeTab, loadTab],
  );

  // Dil degisince sunucu icerigi de degisir (bot dolgusu izleyicinin dilinde): "Sadece insanlar"
  // ile ayni yol, tum sekmeler bosaltilir ve aktif sekme yeni dille bastan cekilir.
  const localeRef = useRef(locale);
  useEffect(() => {
    if (localeRef.current === locale) return;
    localeRef.current = locale;
    const reset = { discover: emptyTab(), posts: emptyTab(), reviews: emptyTab() };
    feedsRef.current = reset;
    setFeeds(reset);
    void loadTab(activeTab, true);
  }, [locale, activeTab, loadTab]);

  // Emniyet: prefetch başarısız olduysa sekmeye girildiğinde yükle.
  useEffect(() => {
    const state = feedsRef.current[activeTab];
    if (!state.loaded && !state.loading) void loadTab(activeTab, true);
  }, [activeTab, loadTab]);

  // Oy senkronu: detay sayfası / oyun sayfası / feed kalbi nerede oy verirse
  // versin, TÜM sekmelerdeki kart kopyaları anında güncellenir.
  useEffect(() => {
    return onReviewVote((event) => {
      setFeeds((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const tab of TAB_ORDER) {
          const items = prev[tab].items;
          if (!items.some((a) => a.reviewData?.reviewId === event.reviewId)) continue;
          changed = true;
          next[tab] = {
            ...prev[tab],
            items: items.map((a) =>
              a.reviewData?.reviewId === event.reviewId
                ? {
                    ...a,
                    reviewData: {
                      ...a.reviewData,
                      likeCount: Math.max(0, (a.reviewData.likeCount ?? 0) + event.likeDelta),
                      myVote: event.myVote,
                    },
                  }
                : a,
            ),
          };
        }
        return changed ? next : prev;
      });
    });
  }, []);

  // Yeni gonderi ANINDA akisin basina. Sunucu yeniden cagrilmiyor: bekleme
  // olmaz, yuklenmis sayfalar ve kaydirma konumu korunur. Yalnizca kullanicinin
  // KENDI gonderilerinin dustugu sekmelere eklenir (Kesfet ve Gonderiler);
  // Incelemeler sekmesinde gonderi karti hic yok.
  //
  // Sonraki gercek yenilemede ayni kart sunucudan da gelir; activityKey
  // (id + occurredAt) ayni oldugu icin loadTab'in tekillestirmesi kopyayi eler.
  useEffect(() => {
    return onPostCreated((post) => {
      const activity = postToActivity(post);
      const key = activityKey(activity);

      setFeeds((prev) => {
        const next = { ...prev };
        let changed = false;

        for (const tab of ['discover', 'posts'] as const) {
          // Henuz yuklenmemis sekmeye dokunma: ilk yukleme zaten sunucudan
          // gonderiyi getirecek, araya eklemek reset ile silinirdi.
          if (!prev[tab].loaded) continue;
          if (prev[tab].items.some((a) => activityKey(a) === key)) continue;

          next[tab] = { ...prev[tab], items: [activity, ...prev[tab].items] };
          changed = true;
        }

        return changed ? next : prev;
      });
    });
  }, []);

  // Gonderi guncellemeleri: detayda yazilan yanit, baska bir kopyada verilen
  // begeni/repost/anket oyu ve silme akistaki karta da islenir. Eskiden detaydan
  // geri donunce yanit sayaci "0" kaliyordu; begeni ise kart yeniden cizilince
  // akisin eski nesnesinden baslayip kayboluyordu.
  useEffect(() => {
    return onPostUpdate((event) => {
      setFeeds((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const tab of TAB_ORDER) {
          let tabChanged = false;
          const items: Activity[] = [];
          for (const activity of prev[tab].items) {
            const post = activity.postData ? applyPostUpdate(activity.postData, event) : undefined;
            if (post === activity.postData) {
              items.push(activity);
              continue;
            }
            tabChanged = true;
            if (post) items.push({ ...activity, postData: post });
          }
          if (!tabChanged) continue;
          changed = true;
          next[tab] = { ...prev[tab], items };
        }
        return changed ? next : prev;
      });
    });
  }, []);

  // Inceleme detayinda eklenen/silinen kok yorum, inceleme kartinin sayacina.
  useEffect(() => {
    return onReviewCommentCount((event) => {
      setFeeds((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const tab of TAB_ORDER) {
          const items = prev[tab].items;
          if (!items.some((a) => a.reviewData?.reviewId === event.reviewId)) continue;
          changed = true;
          next[tab] = {
            ...prev[tab],
            items: items.map((a) =>
              a.reviewData?.reviewId === event.reviewId
                ? {
                    ...a,
                    reviewData: {
                      ...a.reviewData,
                      commentCount: Math.max(0, (a.reviewData.commentCount ?? 0) + event.delta),
                    },
                  }
                : a,
            ),
          };
        }
        return changed ? next : prev;
      });
    });
  }, []);

  /**
   * Sekme degisimi.
   *
   * Liste TEK bir kaydirma kabi ve icerigi iki bolge: ustte HER SEKMEDE AYNI
   * olan baslik (hero, karuseller, pill bar, gonderi girisi), altinda sekmeye
   * OZEL kartlar. Kural bu ayrimdan cikiyor:
   *
   * - Kullanici baslik bolgesindeyse HIC KIMILDATMA. Baktigi sey sekmeye gore
   *   degismiyor; onu oynatmak sebepsiz sicrama olur. Eski kod burada da
   *   scrollToOffset(saved) cagiriyordu ve az ziyaret edilen sekmenin kaydi 0
   *   oldugu icin kullaniciyi ANA SAYFANIN EN TEPESINE atiyordu. "Incelemeler"
   *   ucuncu sekme oldugu icin kaydi en sik 0 kalan da oydu.
   * - Feed'in icindeyse yeni sekmenin kendi konumu geri yuklenir, en az pin
   *   konumuna kadar: yoksa pill bar tepeden ekranin ortasina duserdi.
   */
  useEffect(() => {
    const previous = previousTab.current;
    if (previous === activeTab) return;
    previousTab.current = activeTab;

    const currentY = scrollYJs.current;
    scrollOffsets.current[previous] = currentY;

    const pinOffset = Math.max(barOffset - Spacing.sm, 0);
    if (barOffset <= 0 || currentY <= pinOffset) return;

    const saved = scrollOffsets.current[activeTab] ?? 0;
    listRef.current?.scrollToOffset({ offset: Math.max(saved, pinOffset), animated: false });
  }, [activeTab, barOffset]);

  // Commit'in JS fazı: eski kartlar ekran dışına akmışken veri değişir ve
  // yeni kartlar karşı kenardan girip oturur (X'in push geçişi). Header ve
  // pill bar bu sırada HİÇ kımıldamaz; kayan yalnızca kart hücreleridir.
  const commitSwitch = useCallback(
    (dir: 1 | -1) => {
      haptics.selection();
      setActiveTab((prev) => {
        const idx = TAB_ORDER.indexOf(prev);
        const next = Math.min(Math.max(idx + dir, 0), TAB_ORDER.length - 1);
        return TAB_ORDER[next];
      });
      dragX.value = dir === 1 ? width : -width;
      dragX.value = withSpring(0, Springs.snappy);
      pendingCommit.value = false;
    },
    [dragX, pendingCommit, width],
  );

  /**
   * Ana sayfanın TEK yatay jesti (X davranışı):
   * - İlk sekmede sağa çekiş: ekranın HER yerinden sidebar'ı parmakla sürer
   *   (yarım çek-bırak kapanır, eşik üstü yerleşir).
   * - Diğer durumlarda pill bar'ın ALTINDAN başlayan çekişler sekme değiştirir.
   * - Bar'ın üstündeki bölgede (hero/karuseller) yatay listeler doğal kayar:
   *   sola çekişler zaten jeste takılmaz, sağa çekişleri ise karusellerin
   *   HorizontalScrollGuard'ı bu pan'ı bekleterek kendine alır.
   * Manuel aktivasyon: niyet netleşmeden hiçbir native scroll iptal edilmez.
   */
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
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

          // Dikey niyet: FlatList kaydırsın.
          if (Math.abs(dy) > INTENT_DY && Math.abs(dy) > Math.abs(dx)) {
            gestureRejected.value = true;
            stateManager.fail();
            return;
          }
          if (Math.abs(dx) < INTENT_DX) return;

          const idx = Math.round(tabIndexSV.value);

          // İlk sekmede sağa çekiş = sidebar (yatay karuseller hariç her
          // yerden; onların üstünde bu pan native scroll'u bekler ve iptal
          // olur, aşağıdaki activate() hiç kazanmaz).
          if (dx > 0 && idx === 0) {
            gestureMode.value = MODE_SIDEBAR;
            sidebarSettled.value = false;
            stateManager.activate();
            return;
          }

          // Sekme modu yalnızca pill bar'ın altından başlayan dokunuşlarda:
          // üstte hero/karuseller kendi yatay scroll'unu korur.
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
          // Kenarda (son sekmeden ileri) kısa, dirençli esneme; içeride X gibi
          // parmağı 1:1'e yakın izleyen gerçek sayfa sürüklemesi.
          const atEdge = (raw > 0 && idx <= 0) || (raw < 0 && idx >= TAB_ORDER.length - 1);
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
          // Kesri pill'e devret (mod da burada MODE_NONE olur); idx devir
          // ONCESI işlenmiş sekmedir.
          const idx = absorbDragIntoPill();
          const target = idx + dir;
          const commit =
            (Math.abs(raw) > width * COMMIT_RATIO || Math.abs(event.velocityX) > COMMIT_VELOCITY) &&
            target >= 0 &&
            target < TAB_ORDER.length;

          if (commit) {
            // Faz 1 (UI thread): eski kartlar kaldıkları yerden ekran dışına
            // akar; bitince JS fazı veriyi değiştirir ve yenisi karşıdan girer.
            pendingCommit.value = true;
            // Pill kesirli konumundan hedefe KESİNTİSİZ akar ve React state
            // turunu BEKLEMEZ. commitSwitch sonrası effect'teki
            // withSpring(activeIndex) pill zaten hedefte olduğu için no-op.
            tabIndexSV.value = withTiming(target, { duration: 130 });
            dragX.value = withTiming(dir === 1 ? -width : width, { duration: 130 }, (finished) => {
              if (finished) runOnJS(commitSwitch)(dir);
            });
          } else {
            // Eşik altı: pill de kartlarla birlikte yaylanarak yerine döner.
            tabIndexSV.value = withSpring(idx, Springs.smooth);
            dragX.value = withSpring(0, Springs.smooth);
          }
        })
        .onFinalize(() => {
          // Emniyet: iptal edilen/yarım kalan jest asla kaymış ekran bırakmaz.
          // Buraya yalnızca onEnd HİÇ çalışmadığında (jest iptal) MODE_TABS ile
          // gelinir; onEnd kendi içinde devri yapıp modu düşürüyor. İptalde de
          // kesri devretmezsek pill yine geri fırlardı.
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
        }),
    [
      dragX,
      tabIndexSV,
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
      commitSwitch,
      absorbDragIntoPill,
      width,
    ],
  );

  const active = feeds[activeTab];

  const onRefresh = useCallback(async () => {
    await Promise.resolve(onRefreshHome());
    // Tüm sekmeleri tazele: önce aktif olan, diğerleri arkadan.
    await loadTab(activeTab, true);
    for (const tab of TAB_ORDER) {
      if (tab !== activeTab) void loadTab(tab, true);
    }
  }, [onRefreshHome, loadTab, activeTab]);

  const onEndReached = useCallback(() => {
    const state = feedsRef.current[activeTab];
    if (state.loaded && state.hasMore && !state.loading) {
      void loadTab(activeTab, false);
    }
  }, [activeTab, loadTab]);

  const scrollHandler = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  // Eşik geçişlerinde (yalnızca değişim anında) JS state'e in: FAB + pinned bar.
  useAnimatedReaction(
    () => scrollY.value > FAB_VISIBLE_OFFSET,
    (visible, prev) => {
      if (visible !== prev) runOnJS(setFabVisible)(visible);
    },
  );
  useAnimatedReaction(
    () => barY.value > 0 && scrollY.value >= barY.value - Spacing.sm,
    (pinned, prev) => {
      if (pinned !== prev) runOnJS(setBarPinned)(pinned);
    },
  );

  const scrollToTop = useCallback(() => {
    haptics.impactLight();
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  // Kayma dönüşümü YALNIZCA veri hücrelerine uygulanır (feed kartları).
  // ListHeader (hero, PYMK, liderlik, pill bar) render ağacında hücre
  // olmadığı için yerinden kımıldamaz: X'teki gibi sadece akış sayfalanır.
  const cardsSlideStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dragX.value }],
  }));

  const CardCellRenderer = useMemo(() => {
    return function CardCell({ children, style, ...props }: React.ComponentProps<typeof Animated.View>) {
      return (
        <Animated.View {...props} style={[style, cardsSlideStyle]}>
          {children}
        </Animated.View>
      );
    };
  }, [cardsSlideStyle]);

  // Pinned bar frame-perfect görünürlük (worklet); dokunuşlar state ile açılır.
  const pinnedBarStyle = useAnimatedStyle(() => ({
    opacity: barY.value > 0 && scrollY.value >= barY.value - Spacing.sm ? 1 : 0,
  }));

  const tabItems = useMemo(
    () => [
      { key: 'discover' as const, label: tt.discover },
      { key: 'posts' as const, label: tt.posts },
      { key: 'reviews' as const, label: tt.reviews },
    ],
    [tt],
  );

  const listHeader = (
    <View>
      {header}
      <View style={styles.tabBarWrap} onLayout={(e) => {
          barY.value = e.nativeEvent.layout.y;
          setBarOffset(e.nativeEvent.layout.y);
        }}>
        <SegmentedTabs<TabKey> tabs={tabItems} activeKey={activeTab} onChange={setActiveTab} progress={pillProgress} />
      </View>

      {/*
          Filtre bir cip: eskiden buyuk bir Switch kendi satirinda duruyordu,
          sekmelerle arasi bos, alttaki gonderi kartina ise yapisikti. Cip
          satiri ince ve sekmelere bagli; akisin bir ayari oldugu belli.
      */}
      {isAuthenticated ? (
        <View style={styles.filterRow}>
          <Pressable
            onPress={() => {
              haptics.selection();
              toggleHumansOnly(!humansOnly);
            }}
            hitSlop={6}
            style={[
              styles.filterChip,
              humansOnly
                ? { backgroundColor: `${colors.primary}1A`, borderColor: colors.primary }
                : { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            accessibilityRole="switch"
            accessibilityState={{ checked: humansOnly }}
            accessibilityLabel={messages.ai.humansOnly}
          >
            <Ionicons
              name={humansOnly ? 'checkmark-circle' : 'people-outline'}
              size={15}
              color={humansOnly ? colors.primary : colors.textSecondary}
            />
            <Text
              style={[
                styles.filterChipText,
                { color: humansOnly ? colors.primary : colors.textSecondary },
              ]}
            >
              {messages.ai.humansOnly}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/*
          Akisin en ustundeki gonderi girisi (X deseni). Tam composer DEGIL,
          yalnizca giris: dokununca /posts/new acilir. Boylece akis hafif kalir
          (klavye, tasla yukleme, anket duzenleyici listenin basinda durmaz) ve
          FAB ile ayni eyleme iki dogal yol olur. Anonim kullaniciya cizilmez;
          gonderemeyecegi bir alani gostermek bos vaat olurdu.
      */}
      {isAuthenticated ? (
        <Pressable
          onPress={() => {
            haptics.impactLight();
            router.push('/posts/new' as never);
          }}
          style={[styles.composerEntry, { backgroundColor: colors.card, borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel={messages.posts.newTitle}
        >
          {/* X deseni: ustte avatar + buyuk "Neler oluyor?", altta eklenebilecekler
              ve Paylas. Eskiden tek satirlik kucuk gri yazi bir arama kutusuna
              benziyordu, gonderi yazilacak yer oldugu anlasilmiyordu. */}
          <View style={styles.composerTop}>
            <Avatar uri={user?.profileImageUrl} name={user?.username ?? ''} size={40} />
            <Text style={[styles.composerEntryText, { color: colors.textSecondary }]} numberOfLines={1}>
              {messages.posts.placeholder}
            </Text>
          </View>
          <View style={[styles.composerBottom, { borderTopColor: colors.border }]}>
            <View style={styles.composerIcons}>
              <Ionicons name="image-outline" size={20} color={colors.primary} />
              <Ionicons name="stats-chart-outline" size={19} color={colors.primary} />
              <Ionicons name="at-outline" size={20} color={colors.primary} />
            </View>
            <View style={[styles.composerShare, { backgroundColor: colors.primary }]}>
              <Text style={styles.composerShareText}>{messages.posts.share}</Text>
            </View>
          </View>
        </Pressable>
      ) : null}
    </View>
  );

  const emptyComponent =
    active.loaded && !active.loading && active.items.length === 0 ? (
      <View style={styles.empty}>
        <Ionicons name="sparkles-outline" size={28} color={colors.textSecondary} />
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{messages.home.activityEmptyTitle}</Text>
        <Text style={[styles.emptySub, { color: colors.textSecondary }]}>{messages.home.activityEmptyDescription}</Text>
      </View>
    ) : (
      <View style={styles.empty}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );

  return (
    // Karuseller `header` içinde ama BU ağaçta render edilir; provider'ı
    // görürler ve pan'ı kendi native scroll'larına bekletirler.
    <HomePanProvider value={panGesture}>
      <View
        ref={rootRef}
        style={styles.root}
        onLayout={() => {
          // Pill bar'ın ekran-üstü konumunu worklet'te hesaplamak için kökün
          // pencere içindeki y'si gerekir (AppTopBar yüksekliği dahil).
          rootRef.current?.measureInWindow((_x, y) => {
            rootPageY.value = y;
          });
        }}
      >
        <GestureDetector gesture={panGesture}>
          <Animated.View style={styles.root}>
            <AnimatedFlatList
              ref={listRef}
              data={active.items}
              keyExtractor={activityKey}
              CellRendererComponent={CardCellRenderer}
              renderItem={({ item }) => (
                <View style={styles.cardWrap}>
                  <FeedCard activity={item} />
                </View>
              )}
              ListHeaderComponent={listHeader}
              ListEmptyComponent={emptyComponent}
              onEndReached={onEndReached}
              onEndReachedThreshold={0.8}
              onScroll={scrollHandler}
              // Kaydirma durdugu an JS tarafindaki aynayi KESIN degerle tazele:
              // sekmeye dokunmadan hemen once olan sey tam olarak budur.
              onScrollEndDrag={(e) => rememberScroll(e.nativeEvent.contentOffset.y)}
              onMomentumScrollEnd={(e) => rememberScroll(e.nativeEvent.contentOffset.y)}
              scrollEventThrottle={16}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingBottom: contentPaddingBottom + Spacing.xl,
                // Icerik BOS ya da kisa oldugunda liste kaydirilamaz hale
                // geliyordu; scrollToOffset(pinOffset) kirpiliyor ve pill bar
                // tepeden ekranin ortasina "cat" diye dusuyordu. Asgari
                // yukseklik, bar'i her zaman tepeye kaydirabilecek kadar alan
                // birakir; bos sekmede de bar yerinde kalir, gecis akici olur.
                minHeight: barOffset + height,
              }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshingHome}
                  onRefresh={onRefresh}
                  tintColor={colors.primary}
                  colors={[colors.primary]}
                />
              }
              ListFooterComponent={
                active.loading && active.items.length > 0 ? (
                  <View style={styles.footer}>
                    <ActivityIndicator color={colors.primary} size="small" />
                  </View>
                ) : !active.hasMore && active.items.length > 0 ? (
                  <Text style={[styles.feedEnd, { color: colors.textSecondary }]}>{messages.home.feedEnd}</Text>
                ) : null
              }
            />
          </Animated.View>
        </GestureDetector>

        {/* Pill bar, listedeki ikiziyle aynı hizaya gelince tepeye sabitlenir;
            akış artık bunun ALTINDAN kayar (X davranışı). */}
        <Animated.View
          style={[
            styles.pinnedBar,
            { backgroundColor: colors.background, borderBottomColor: colors.border, width },
            pinnedBarStyle,
          ]}
          pointerEvents={barPinned ? 'auto' : 'none'}
        >
          <SegmentedTabs<TabKey> tabs={tabItems} activeKey={activeTab} onChange={setActiveTab} progress={pillProgress} />
        </Animated.View>

        {/*
            Iki FAB ust uste. Yeni gonderi FAB'i (56px, diger ekranlardakiyle
            ayni olcu) EN ALTTA ve HER ZAMAN gorunur; yukari-kaydir FAB'i (42px)
            onun ustune tasindi ve yalnizca kullanici asagi indiginde cikiyor.
            Boylece "yeni gonderi" birincil eylem olarak basparmagin dogal
            noktasinda kaliyor.
        */}
        <ComposeFab bottom={contentPaddingBottom + Spacing.md} />

        {fabVisible ? (
          <Pressable
            onPress={scrollToTop}
            style={[
              styles.fab,
              {
                backgroundColor: colors.surfaceHighlight,
                borderColor: colors.border,
                bottom: contentPaddingBottom + Spacing.md + COMPOSE_FAB_SIZE + Spacing.sm,
              },
              Shadows.md,
            ]}
            accessibilityLabel={messages.home.backToTop}
          >
            <Ionicons name="arrow-up" size={20} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
    </HomePanProvider>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  root: {
    flex: 1,
  },
  tabBarWrap: {
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  composerEntry: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  composerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  composerEntryText: {
    flex: 1,
    fontSize: FontSize.xl,
  },
  composerBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    // Ikonlar metnin hizasindan baslar (avatar 40 + bosluk 12).
    marginLeft: 40 + Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
  },
  composerShare: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
  },
  composerShareText: {
    color: '#ffffff',
    fontSize: FontSize.sm,
    fontWeight: '700',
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
  cardWrap: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: Spacing.xxxl,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.xs,
  },
  emptyText: {
    fontSize: FontSize.md,
    fontWeight: '600',
    marginTop: Spacing.xs,
  },
  emptySub: {
    fontSize: FontSize.sm,
    textAlign: 'center',
  },
  footer: {
    paddingVertical: Spacing.lg,
  },
  feedEnd: {
    textAlign: 'center',
    fontSize: FontSize.xs,
    paddingVertical: Spacing.lg,
    opacity: 0.7,
  },
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
