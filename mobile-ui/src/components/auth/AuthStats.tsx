import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { getSiteStats } from '@/src/api/home';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import { FontSize, Spacing } from '@/src/constants/theme';

/** Giris ekranindaki tek satirlik secki: katalog, topluluk, liste. Veri gelmezse satir yer tutar, gorunmez. */
export function AuthStats() {
  const { colors } = useTheme();
  const { messages, locale } = useLocale();
  const { data } = useQuery({ queryKey: ['site-stats', locale], queryFn: getSiteStats, staleTime: 60_000, refetchInterval: 60_000, retry: 1 });
  const t = messages.auth.stats;
  const format = (value: number) => value.toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-US');

  return (
    <Text style={[styles.text, { color: colors.textSecondary }]}>
      {data ? `${format(data.totalGames)} ${t.games}  ·  ${format(data.totalUsers)} ${t.players}  ·  ${format(data.totalLists)} ${t.lists}` : ' '}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: {
    fontSize: FontSize.sm + 1,
    marginTop: Spacing.sm,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
});
