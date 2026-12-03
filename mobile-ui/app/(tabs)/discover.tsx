import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { AppTopBar } from '@/src/components/shell';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTabBarHeight } from '@/src/hooks/use-tab-bar-height';
import { useDebounce } from '@/src/hooks/use-debounce';
import { FontSize, Spacing, BorderRadius } from '@/src/constants/theme';
import { gameApi } from '@/src/api/game';
import { FilterBar } from '@/src/components/discover/FilterBar';
import { GameCard } from '@/src/components/discover/GameCard';
import type { Game, DiscoverParams } from '@/src/models/game';

const PAGE_SIZE = 15;
const EMPTY_GAMES: Game[] = [];

export default function DiscoverScreen() {
  const { colors } = useTheme();
  const { messages, locale } = useLocale();
  const tabBarHeight = useTabBarHeight();
  const t = messages.discover;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [selectedPlatform, setSelectedPlatform] = useState('');
  const [selectedOrdering, setSelectedOrdering] = useState('');

  // Yazarken her harfte istek atilmaz; liste yalniz yazma durunca yenilenir.
  const debouncedSearch = useDebounce(searchQuery.trim(), 350);

  // Suzgec kimligi: arama, tur, platform ya da sira degisince sayfa ve liste bastan baslar.
  const filterKey = JSON.stringify([debouncedSearch, selectedGenre, selectedPlatform, selectedOrdering]);

  // Sayfa ve biriken liste suzgec kimligiyle birlikte tutulur. Kimlik tutmuyorsa deger gecersizdir
  // (sayfa 1, bos liste): boylece suzgec degisince ayrica sifirlama gerekmez ve iki durum ayrisamaz.
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const [loaded, setLoaded] = useState<{ key: string; games: Game[]; total: number }>({
    key: filterKey,
    games: [],
    total: 0,
  });
  const allGames = loaded.key === filterKey ? loaded.games : EMPTY_GAMES;
  const totalCount = loaded.key === filterKey ? loaded.total : 0;

  useEffect(() => {
    setPageState({ key: filterKey, page: 1 });
  }, [filterKey]);

  const params: DiscoverParams = useMemo(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      search: debouncedSearch || undefined,
      genres: selectedGenre || undefined,
      platforms: selectedPlatform || undefined,
      ordering: selectedOrdering || undefined,
    }),
    [page, debouncedSearch, selectedGenre, selectedPlatform, selectedOrdering],
  );

  const gamesQuery = useQuery({
    queryKey: ['discoverGames', params],
    queryFn: () => gameApi.discover(params),
    staleTime: 30000,
  });

  // Liste sorgunun VERISINDEN turetilir. Eskiden queryFn icinde dolduruluyordu: onbellekteki
  // (30 sn) bir aramaya donulunce queryFn calismadigi icin liste bos kaliyor, sayac ise onceki
  // aramadan kaldigi icin "1 oyun bulundu" yazip hicbir oyun gostermiyordu.
  const result = gamesQuery.data;
  useEffect(() => {
    if (!result) return;
    setLoaded((prev) => {
      const base = prev.key === filterKey && result.page > 1 ? prev.games : EMPTY_GAMES;
      const seen = new Set<number>(base.map((g) => g.rawgId));
      const fresh = result.items.filter((g) => {
        if (seen.has(g.rawgId)) return false;
        seen.add(g.rawgId);
        return true;
      });
      return { key: filterKey, games: [...base, ...fresh], total: result.totalCount };
    });
  }, [result, filterKey]);

  const handleSearchChange = useCallback((query: string) => setSearchQuery(query), []);
  const handleGenreChange = useCallback((genre: string) => setSelectedGenre(genre), []);
  const handlePlatformChange = useCallback((platform: string) => setSelectedPlatform(platform), []);
  const handleOrderingChange = useCallback((ordering: string) => setSelectedOrdering(ordering), []);

  const handleLoadMore = useCallback(() => {
    if (!gamesQuery.isFetching && allGames.length > 0 && allGames.length < totalCount) {
      setPageState({ key: filterKey, page: page + 1 });
    }
  }, [gamesQuery.isFetching, allGames.length, totalCount, filterKey, page]);

  // Genre ve platform seçenekleri - slug formatında (backend DB slug saklar, numeric ID slug'a çevirir)
  const genreOptions = useMemo(
    () => [
      { label: t.genres.action,              value: 'action' },
      { label: t.genres.adventure,           value: 'adventure' },
      { label: t.genres.rpg,                 value: 'role-playing-games-rpg' },
      { label: t.genres.strategy,            value: 'strategy' },
      { label: t.genres.shooter,             value: 'shooter' },
      { label: t.genres.simulation,          value: 'simulation' },
      { label: t.genres.puzzle,              value: 'puzzle' },
      { label: t.genres.sports,              value: 'sports' },
      { label: t.genres.racing,              value: 'racing' },
      { label: t.genres.indie,               value: 'indie' },
      { label: t.genres.fighting,            value: 'fighting' },
      { label: t.genres.arcade,              value: 'arcade' },
      { label: t.genres.platformer,          value: 'platformer' },
      { label: t.genres.massivelyMultiplayer, value: 'massively-multiplayer' },
    ],
    [t.genres],
  );

  const platformOptions = useMemo(
    () => [
      { label: 'PC',              value: 'pc' },
      { label: 'PlayStation 5',  value: 'playstation5' },
      { label: 'PlayStation 4',  value: 'playstation4' },
      { label: 'Xbox Series X',  value: 'xbox-series-x' },
      { label: 'Xbox One',       value: 'xbox-one' },
      { label: 'Nintendo Switch', value: 'nintendo-switch' },
      { label: 'iOS',            value: 'ios' },
      { label: 'Android',        value: 'android' },
      { label: 'macOS',          value: 'macos' },
      { label: 'Linux',          value: 'linux' },
    ],
    [],
  );

  const renderItem = useCallback(
    ({ item }: { item: Game }) => <GameCard game={item} variant="list" />,
    [],
  );

  const renderFooter = () => {
    // Sayfa 1 haricinde yükleniyorsa footer spinner göster
    if (!gamesQuery.isFetching || page === 1) return null;
    return (
      <ActivityIndicator
        size="small"
        color={colors.primary}
        style={styles.footerLoader}
      />
    );
  };

  const renderEmpty = () => {
    if (gamesQuery.isLoading) {
      return (
        <View style={styles.loadingState}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      );
    }
    if (gamesQuery.isError) {
      return (
        <View style={styles.emptyState}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.textMuted} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            {t.error.replace('{message}', '')}
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.emptyState}>
        <Ionicons name="search-outline" size={48} color={colors.textMuted} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>
          {t.noGames}
        </Text>
        <Text style={[styles.emptyDescription, { color: colors.textMuted }]}>
          {t.description}
        </Text>
      </View>
    );
  };

  const formattedCount = totalCount.toLocaleString(
    locale === 'tr' ? 'tr-TR' : 'en-US',
  );

  return (
    <View style={[styles.safe, { backgroundColor: colors.background }]}>
      <AppTopBar title={t.title} />
      <View style={styles.headerRow}>
        <Text style={[styles.description, { color: colors.textSecondary }]}>{t.description}</Text>
      </View>

      <FilterBar
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        selectedGenre={selectedGenre}
        onGenreChange={handleGenreChange}
        selectedPlatform={selectedPlatform}
        onPlatformChange={handlePlatformChange}
        selectedOrdering={selectedOrdering}
        onOrderingChange={handleOrderingChange}
        genres={genreOptions}
        platforms={platformOptions}
      />

      {totalCount > 0 && !gamesQuery.isLoading && (
        <Text style={[styles.countText, { color: colors.textSecondary }]}>
          {t.gamesFound.replace('{count}', formattedCount)}
        </Text>
      )}

      <FlatList
        data={allGames}
        renderItem={renderItem}
        keyExtractor={(item) => item.rawgId.toString()}
        contentContainerStyle={[styles.listContent, { paddingBottom: tabBarHeight + Spacing.md }]}
        showsVerticalScrollIndicator={false}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.5}
        ListFooterComponent={renderFooter}
        ListEmptyComponent={renderEmpty}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  headerRow: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.md,
  },
  title: {
    fontSize: FontSize.xxl,
    fontWeight: '700',
  },
  description: {
    fontSize: FontSize.md,
    marginTop: Spacing.xs,
  },
  countText: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
    fontSize: FontSize.sm,
  },
  listContent: {
    paddingHorizontal: Spacing.lg,
    flexGrow: 1,
  },
  footerLoader: {
    paddingVertical: Spacing.lg,
  },
  loadingState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: Spacing.xxxl * 2,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxxl * 2,
    gap: Spacing.md,
  },
  emptyTitle: {
    fontSize: FontSize.xl,
    fontWeight: '600',
  },
  emptyDescription: {
    fontSize: FontSize.md,
    textAlign: 'center',
    paddingHorizontal: Spacing.xxl,
  },
});
