import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Shadows, Spacing } from '@/src/constants/theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import * as haptics from '@/src/utils/haptics';

// Yeni gonderi FAB'i; uygulamadaki diger FAB'larla ayni olcu
// (lists.tsx, messages/index.tsx).
export const COMPOSE_FAB_SIZE = 56;

interface ComposeFabProps {
  bottom: number;
}

/** Yeni gonderi dugmesi: ana sayfa ve kendi profilinde ayni yerde, her zaman gorunur. */
export function ComposeFab({ bottom }: ComposeFabProps) {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const router = useRouter();

  return (
    <Pressable
      onPress={() => {
        haptics.impactLight();
        router.push('/posts/new' as never);
      }}
      style={[styles.fab, { backgroundColor: colors.primary, bottom }, Shadows.lg]}
      accessibilityLabel={messages.posts.newTitle}
    >
      <Ionicons name="add" size={26} color="#ffffff" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    width: COMPOSE_FAB_SIZE,
    height: COMPOSE_FAB_SIZE,
    borderRadius: COMPOSE_FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
