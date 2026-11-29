import React, { useCallback } from 'react';
import { View, Text, ScrollView, RefreshControl, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Stack } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useAuth } from '@/src/hooks/use-auth';
import { useConfirm } from '@/src/components/common/ConfirmDialog';
import { Spacing, FontSize, BorderRadius } from '@/src/constants/theme';
import { LoadingScreen } from '@/src/components/common/LoadingScreen';
import { StatsCard } from '@/src/components/admin/StatsCard';
import { RecentReportsList } from '@/src/components/admin/RecentReportsList';
import { RecentUsersList } from '@/src/components/admin/RecentUsersList';
import { RecentReviewsList } from '@/src/components/admin/RecentReviewsList';
import { QuickSearch } from '@/src/components/admin/QuickSearch';
import { TopCards } from '@/src/components/admin/TopCards';
import { getDashboardStats, getRecentUsers, getRecentReviews, getReports } from '@/src/api/admin';
import { ReportStatus } from '@/src/models/report';
import { SwipeBackEdge } from '@/src/components/common/SwipeBackEdge';

export default function AdminDashboard() {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const router = useRouter();
  const { logout } = useAuth();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const m = messages.admin;

  const handleBackToApp = useCallback(() => {
    router.replace('/(tabs)');
  }, [router]);

  const handleLogout = useCallback(async () => {
    const ok = await confirm({
      title: messages.nav.logout,
      message: messages.nav.logout + '?',
      confirmLabel: messages.nav.logout,
      destructive: true,
    });
    if (!ok) return;
    // Giris ekranina yonlendirme kok yerlesimde (app/_layout.tsx).
    await logout();
  }, [confirm, messages, logout]);

  const statsQuery = useQuery({
    queryKey: ['admin', 'dashboard-stats'],
    queryFn: () => getDashboardStats().then((res) => res.data),
  });

  const recentReportsQuery = useQuery({
    queryKey: ['admin', 'recent-reports'],
    queryFn: () =>
      getReports({ page: 1, pageSize: 5, statusFilter: ReportStatus.Open }).then(
        (res) => res.data.items,
      ),
  });

  const recentUsersQuery = useQuery({
    queryKey: ['admin', 'recent-users', { humansOnly: true }],
    queryFn: () => getRecentUsers(5, true).then((res) => res.data),
  });

  const recentReviewsQuery = useQuery({
    queryKey: ['admin', 'recent-reviews', { humansOnly: true }],
    queryFn: () => getRecentReviews(5, true).then((res) => res.data),
  });

  const isLoading =
    statsQuery.isLoading &&
    recentReportsQuery.isLoading &&
    recentUsersQuery.isLoading &&
    recentReviewsQuery.isLoading;

  const isRefreshing =
    statsQuery.isFetching ||
    recentReportsQuery.isFetching ||
    recentUsersQuery.isFetching ||
    recentReviewsQuery.isFetching;

  const onRefresh = useCallback(() => {
    statsQuery.refetch();
    recentReportsQuery.refetch();
    recentUsersQuery.refetch();
    recentReviewsQuery.refetch();
    // Siralama kartlari TopCards icinde kendi sorgularini tutuyor; asagi cekince
    // onlar da tazelensin (eskiden ilk yuklemede kalip guncellenmiyorlardi).
    queryClient.invalidateQueries({ queryKey: ['admin', 'top-users'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'top-lists'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'top-games'] });
  }, [queryClient]);

  if (isLoading) {
    return <LoadingScreen />;
  }

  const stats = statsQuery.data;

  return (
    <SwipeBackEdge>
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <TouchableOpacity onPress={handleBackToApp} style={styles.headerBtn}>
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
          ),
          headerRight: () => (
            <TouchableOpacity onPress={handleLogout} style={styles.headerBtn}>
              <Ionicons name="log-out-outline" size={22} color={colors.error} />
            </TouchableOpacity>
          ),
        }}
      />
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.primary} />
      }
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.statsGrid}>
        <StatsCard
          icon="people"
          label={m.totalUsers}
          value={stats?.totalUsers ?? 0}
          color={colors.primary}
        />
        <StatsCard
          icon="ban"
          label={m.bannedUsers}
          value={stats?.bannedUsers ?? 0}
          color={colors.error}
        />
      </View>
      <View style={styles.statsGrid}>
        <StatsCard
          icon="flag"
          label={m.pendingReports}
          value={stats?.pendingReports ?? 0}
          color={colors.warning}
        />
        <StatsCard
          icon="chatbox"
          label={m.totalReviews}
          value={stats?.totalReviews ?? 0}
          color={colors.success}
        />
      </View>

      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{m.recentReportsTitle}</Text>
          <TouchableOpacity onPress={() => router.push('/(admin)/reports')}>
            <Text style={[styles.viewAll, { color: colors.primary }]}>{m.viewAll}</Text>
          </TouchableOpacity>
        </View>
        <RecentReportsList reports={recentReportsQuery.data ?? []} />
      </View>

      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{m.recentUsersTitle}</Text>
          <TouchableOpacity onPress={() => router.push('/(admin)/users')}>
            <Text style={[styles.viewAll, { color: colors.primary }]}>{m.viewAll}</Text>
          </TouchableOpacity>
        </View>
        <RecentUsersList users={recentUsersQuery.data ?? []} />
      </View>

      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>{m.recentReviewsTitle}</Text>
        <RecentReviewsList reviews={recentReviewsQuery.data ?? []} />
      </View>

      <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>{m.quickSearchTitle}</Text>
        <View style={styles.searchContainer}>
          <QuickSearch />
        </View>
      </View>

      {/*
          Kampanya analitigi kendi ekraninda: filtreler, huni, egilim ve
          kirilimlar dashboard'a sigmayacak kadar cok yer istiyor.

          `as never`: expo-router'in URETILMIS rota tipleri (.expo/types) yeni
          ekranlari ancak dev server bir kez calistiktan sonra taniyor. Projede
          yeni rotalar icin kullanilan desen bu (bkz. posts/new cagrilari).
      */}
      <TouchableOpacity
        style={[styles.section, styles.linkRow, { backgroundColor: colors.card, borderColor: colors.border }]}
        onPress={() => router.push('/(admin)/download-analytics' as never)}
      >
        <Ionicons name="analytics-outline" size={22} color={colors.primary} />
        <View style={styles.linkText}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{m.downloadAnalytics.title}</Text>
          <Text style={[styles.linkSubtitle, { color: colors.textMuted }]} numberOfLines={2}>
            {m.downloadAnalytics.description}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </TouchableOpacity>

      <TopCards />
    </ScrollView>
    </>
    </SwipeBackEdge>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBtn: {
    padding: 4,
  },
  content: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: Spacing.xxxl,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  section: {
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  viewAll: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  searchContainer: {
    marginTop: Spacing.sm,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  linkText: {
    flex: 1,
    minWidth: 0,
  },
  linkSubtitle: {
    fontSize: FontSize.xs,
    marginTop: 2,
  },
});
