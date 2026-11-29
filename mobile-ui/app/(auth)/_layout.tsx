import React, { useMemo } from 'react';
import { Stack } from 'expo-router';
import { useTheme } from '@/src/hooks/use-theme';
import { ThemeContext } from '@/src/contexts/theme-context';
import { Colors } from '@/src/constants/theme';

/**
 * Giris ekranlari her temada koyudur (web ile ayni sahne: kayan kapaklar koyu zeminde okunur).
 * Tema tercihi degismez; yalniz bu dalin renkleri koyu paletten okunur, boylece ortak Input/Button
 * bilesenleri oldugu gibi kullanilir.
 */
export default function AuthLayout() {
  const theme = useTheme();
  const dark = useMemo(() => ({ ...theme, isDark: true, colors: Colors.dark }), [theme]);

  return (
    <ThemeContext.Provider value={dark}>
      <Stack
        screenOptions={{
          gestureEnabled: true,
          fullScreenGestureEnabled: true,
          headerShown: false,
          contentStyle: { backgroundColor: Colors.dark.background },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="login" />
        <Stack.Screen name="register" />
        <Stack.Screen name="forgot-password" />
        <Stack.Screen name="reset-password" />
      </Stack>
    </ThemeContext.Provider>
  );
}
