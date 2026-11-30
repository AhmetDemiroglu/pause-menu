import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { AuthProvider } from '@/src/contexts/auth-context';
import { LocaleProvider } from '@/src/contexts/locale-context';
import { ThemeProvider } from '@/src/contexts/theme-context';
import { SignalRProvider } from '@/src/contexts/signalr-context';
import { ShellProvider } from '@/src/contexts/shell-context';
import { ToastProvider } from '@/src/components/common/Toast';
import { ConfirmProvider } from '@/src/components/common/ConfirmDialog';
import { AuthPromptProvider } from '@/src/contexts/auth-prompt-context';
import { AiConsentProvider } from '@/src/components/ai/AiConsentProvider';
import { AppReleaseGate } from '@/src/components/app-release/AppReleaseGate';
import { AppSidebar } from '@/src/components/shell';
import { useTheme } from '@/src/hooks/use-theme';
import { useAuth } from '@/src/hooks/use-auth';
import { usePushNotifications } from '@/src/hooks/use-push-notifications';
import { useCacheSync } from '@/src/hooks/use-cache-sync';
import { AnimatedSplash } from '@/src/components/brand/AnimatedSplash';
import { markBootReady } from '@/src/utils/boot-ready';
import { setGuestSession } from '@/src/utils/guest-session';

export { ErrorBoundary } from 'expo-router';

SplashScreen.preventAutoHideAsync().catch(() => {});
// AnimatedSplash'in ilk karesi native ekranla ayni: solma olmadan devralir.
SplashScreen.setOptions({ duration: 0, fade: false });

// Acilis yolundaki bir await beklenmedik sekilde asilsa bile uygulama acilis logosunda
// sonsuza kadar takili kalmasin diye emniyet subabi. Normal akista oturum SecureStore'dan
// ms'ler icinde okunur ve bu timer hic ates etmez.
const BOOT_FAILSAFE_MS = 2500;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 30,
    },
  },
});

function RootLayoutNav() {
  const { isDark } = useTheme();
  const { isLoading, isAuthenticated } = useAuth();
  const [bootTimedOut, setBootTimedOut] = useState(false);

  usePushNotifications();
  // Bir ekranda degisen sayac/durum (yanit, begeni, oy, yorum) diger ekranlarin
  // cache'ine de islensin: geri donuste bayat sayi gorunmesin.
  useCacheSync();

  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => setBootTimedOut(true), BOOT_FAILSAFE_MS);
    return () => clearTimeout(timer);
  }, [isLoading]);

  // Tek kapi: hem acilis perdesine "hazir" der hem <Stack>'i mount eder. Boylece navigator mount
  // olmadan deep-link push'lanmaya calisilmaz (bkz. use-push-notifications flush effect).
  // Native splash'i AnimatedSplash kaldirir.
  const bootReady = !isLoading || bootTimedOut;

  useEffect(() => {
    if (!bootReady) return;
    // Ilk ekran bir kac kare cizilsin, perde bos sahneye acilmasin.
    const timer = setTimeout(markBootReady, 120);
    return () => clearTimeout(timer);
  }, [bootReady]);

  // Cikis TEK yerden giris ekranina goturur: kenar menu, ayarlar, hesap silme, yonetim paneli ve oturumun
  // sunucuda dusmesi ayni yoldan gecer. Acik ekranlar yiginda kalmasin diye once kapatilir.
  const wasAuthenticated = useRef(false);
  useEffect(() => {
    if (isAuthenticated) {
      wasAuthenticated.current = true;
      setGuestSession(false);
      return;
    }
    if (!wasAuthenticated.current || !bootReady) return;
    wasAuthenticated.current = false;
    if (router.canDismiss()) router.dismissAll();
    router.replace('/(auth)/login');
  }, [isAuthenticated, bootReady]);

  // react-query "focus" kavramini RN AppState'e bagla: uygulama one gelince stale
  // query'ler (okunmamis sayaclari, konusma listesi) otomatik tazelensin. Arka planda
  // dusen SignalR event'leri sonrasi rozetler boylece kendini toparlar.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (status: AppStateStatus) => {
      if (Platform.OS !== 'web') {
        focusManager.setFocused(status === 'active');
      }
    });
    return () => sub.remove();
  }, []);

  if (!bootReady) {
    return null;
  }

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          gestureEnabled: true,
          // iOS: kenardan değil ekranın herhangi bir yerinden sağa çekince geri git.
          fullScreenGestureEnabled: true,
          // Android'de de push/pop kayarak aksın (yoksa "çat diye" geçiyor).
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(admin)" />
        <Stack.Screen name="game/[id]" />
        <Stack.Screen name="profiles/[username]" />
        <Stack.Screen name="reviews/user/[username]" />
        {/* Statik segment dinamigi yener: "/reviews/user/x" yukaridaki ekrana,
            "/reviews/123" buraya cozulur. */}
        <Stack.Screen name="reviews/[reviewId]" />
        {/* (tabs) disindaki ikincil ekranlar: hepsi stack'te kayarak acilir,
            iOS'ta native interaktif geri jesti alir (X mimarisi). */}
        <Stack.Screen name="messages/index" />
        <Stack.Screen name="messages/[username]" />
        {/* Statik segment dinamigi yener: "/posts/new" ilk ekrana,
            "/posts/123" ikinciye cozulur (reviews'taki ayni desen). */}
        <Stack.Screen name="posts/new" />
        <Stack.Screen name="posts/[postId]" />
        <Stack.Screen name="topics/[kind]/[key]" />
        {/* Hikaye izleyici: yana kaydirma daire degistirir, asagi cekis kapatir. Yigindaki geri
            jesti (ekranin her yerinden saga cekis) bunlarla cakisir, bu rotada kapali. */}
        <Stack.Screen
          name="story/[ring]"
          options={{ animation: 'fade', gestureEnabled: false, fullScreenGestureEnabled: false }}
        />
        <Stack.Screen name="notifications" />
        {/* Bildirim/push linki "/birthday" ile buraya coz: toMobileRoute onu
            oldugu gibi gecirir, web'de ayni yol locale onekiyle acilir. */}
        <Stack.Screen name="birthday" />
        <Stack.Screen name="lists/[listId]" />
        <Stack.Screen name="my-lists" />
        {/* Oyun Gundemi: web'deki /agenda ile ayni yol, derin baglanti 1:1 calisir. */}
        <Stack.Screen name="agenda" />
        {/* AI Kulubu: web'deki /ai-bots ile ayni yol. */}
        <Stack.Screen name="ai-bots" />
        {/* Oyun haberleri: web'deki /news ve /news/[slug] ile ayni yol. */}
        <Stack.Screen name="news/index" />
        <Stack.Screen name="news/[slug]" />
        <Stack.Screen name="wishlist" />
        <Stack.Screen name="favorites" />
        <Stack.Screen name="my-reports" />
        <Stack.Screen name="feedback" />
        <Stack.Screen name="profile/settings" />
        <Stack.Screen name="profile/edit" />
        <Stack.Screen name="notification-settings" />
        <Stack.Screen name="about" />
        <Stack.Screen name="terms" />
        <Stack.Screen name="privacy" />
        <Stack.Screen name="+not-found" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [introDone, setIntroDone] = useState(Platform.OS === 'web');
  const handleIntroDone = useCallback(() => setIntroDone(true), []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/*
        Prop VERILMIYOR, bilerek: kc statusBarTranslucent/navigationBarTranslucent/
        preserveEdgeToEdge degerlerini react-native-is-edge-to-edge ile kendisi
        cikariyor (gradle.properties'te edgeToEdgeEnabled=true). Elle vermek
        __DEV__'de "value is ignored" uyarisi bastirir.
      */}
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <LocaleProvider>
              <ThemeProvider>
                <SignalRProvider>
                  <ShellProvider>
                    <ToastProvider>
                      <ConfirmProvider>
                        <AuthPromptProvider>
                          {/* AI etkilesimi onay penceresi: interceptor bota yazma reddinde acar. */}
                          <AiConsentProvider>
                            {/* Surum/bakim kapisi: kapaliysa navigator yerine engel ekrani, oneride ustune pencere. */}
                            <AppReleaseGate>
                              <AppSidebar>
                                <RootLayoutNav />
                              </AppSidebar>
                            </AppReleaseGate>
                          </AiConsentProvider>
                        </AuthPromptProvider>
                      </ConfirmProvider>
                    </ToastProvider>
                  </ShellProvider>
                </SignalRProvider>
              </ThemeProvider>
            </LocaleProvider>
          </AuthProvider>
        </QueryClientProvider>
      </KeyboardProvider>
      {introDone ? null : <AnimatedSplash onDone={handleIntroDone} />}
    </GestureHandlerRootView>
  );
}
