import React, { useMemo } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';

import { getTopicPosts } from '@/src/api/topic';
import { EmptyState } from '@/src/components/common/EmptyState';
import { ScreenWrapper } from '@/src/components/common/ScreenWrapper';
import { PostCard } from '@/src/components/posts/PostCard';
import { ScreenHeader } from '@/src/components/shell';
import { FontSize, Spacing } from '@/src/constants/theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTabBarHeight } from '@/src/hooks/use-tab-bar-height';
import { useTheme } from '@/src/hooks/use-theme';
import type { Post } from '@/src/models/post';
import type { TopicKind } from '@/src/models/topic';

const PAGE_SIZE = 15;

/**
 * Bir konunun gonderileri: hashtag ya da gonderide etiketlenen oyun. Yanitlar da listelenir
 * (trend sayimina giriyorlar). Gorunurluk ve engel suzgeci tamamen sunucuda.
 */
export default function TopicScreen() {
  const params = useLocalSearchParams<{ kind: string; key: string }>();
  const kind: TopicKind = params.kind === 'game' ? 'game' : 'tag';
  const topicKey = params.key ?? '';
  const { colors } = useTheme();
  const { messages } = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const bottomInset = useTabBarHeight();

  const queryKey = useMemo(() => ['topic-posts', kind, topicKey], [kind, topicKey]);

  const { data, isLoading, isError, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => getTopicPosts(kind, topicKey, PAGE_SIZE, pageParam),
    initialPageParam: undefined as string | undefined,
    // Akisla ayni cursor: sayfadaki en eski createdAt. Sayfa dolmadiysa devami yok.
    getNextPageParam: (lastPage) =>
      lastPage.posts.length >= PAGE_SIZE ? lastPage.posts[lastPage.posts.length - 1].createdAt : undefined,
    enabled: topicKey.length > 0,
  });

  const posts = useMemo<Post[]>(() => {
    const seen = new Set<number>();
    return (data?.pages ?? []).flatMap((page) => page.posts).filter((post) => !seen.has(post.id) && seen.add(post.id));
  }, [data]);

  const label = data?.pages[0]?.label || (kind === 'tag' ? `#${topicKey}` : messages.topics.title);

  return (
    <ScreenWrapper noPadding safeArea={false}>
      <ScreenHeader title={label} onBack={() => router.back()} />

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : isError || posts.length === 0 ? (
        <EmptyState icon="chatbubbles-outline" title={messages.topics.empty} />
      ) : (
        <FlatList
          showsVerticalScrollIndicator={false}
          data={posts}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ paddingBottom: bottomInset + Spacing.xxl }}
          ListHeaderComponent={
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{messages.topics.pageSubtitle}</Text>
          }
          renderItem={({ item }) => (
            <View style={styles.section}>
              <PostCard post={item} onDeleted={() => void queryClient.invalidateQueries({ queryKey })} />
            </View>
          )}
          onEndReachedThreshold={0.8}
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
          }}
          ListFooterComponent={
            isFetchingNextPage ? <ActivityIndicator style={styles.footer} color={colors.primary} /> : null
          }
        />
      )}
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  subtitle: {
    fontSize: FontSize.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  footer: {
    paddingVertical: Spacing.lg,
  },
});
