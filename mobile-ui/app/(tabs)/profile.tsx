import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  StyleSheet,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ScreenWrapper } from '@/src/components/common/ScreenWrapper';
import { AppTopBar } from '@/src/components/shell';
import { LoadingScreen } from '@/src/components/common/LoadingScreen';
import { Card } from '@/src/components/common/Card';
import { ComposeFab, COMPOSE_FAB_SIZE } from '@/src/components/common/ComposeFab';
import { SwipeTabsScroll } from '@/src/components/profile/SwipeTabsScroll';
import { ProfilePostList } from '@/src/components/posts/ProfilePostList';
import { ProfileHeader } from '@/src/components/profile/ProfileHeader';
import { FollowersModal } from '@/src/components/profile/FollowersModal';
import { GamerDnaChart } from '@/src/components/profile/GamerDnaChart';
import { ActivityFeedList } from '@/src/components/profile/ActivityFeedList';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useAuth } from '@/src/hooks/use-auth';
import { useTabBarHeight } from '@/src/hooks/use-tab-bar-height';
import { AuthRequiredView } from '@/src/components/common/AuthRequiredView';
import { getMyProfile } from '@/src/api/profile';
import { getUserStats } from '@/src/api/stats';
import { getReviewsByUser } from '@/src/api/review';
import { getMyLists } from '@/src/api/list';
import { getUserActivityFeed } from '@/src/api/activity';
import { getUserPosts } from '@/src/api/post';
import { getImageUrl } from '@/src/utils/image';
import type { Review } from '@/src/models/review';
import type { UserList } from '@/src/models/list';
import { Spacing, FontSize, BorderRadius } from '@/src/constants/theme';
import { MentionText } from '@/src/components/common/MentionText';

type ProfileTab = 'overview' | 'posts' | 'reviews' | 'lists';

export default function OwnProfileScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { user, isAuthenticated, updateProfileImage } = useAuth();
  const tabBarHeight = useTabBarHeight();
  const h = messages.profile.header;
  const af = messages.profile.activityFeed;

  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [followersModal, setFollowersModal] = useState<'followers' | 'following' | null>(null);

  const username = user?.username ?? '';
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ['myProfile'],
    queryFn: getMyProfile,
    enabled: !!username,
  });

  const statsQuery = useQuery({
    queryKey: ['userStats', username],
    queryFn: () => getUserStats(username),
    enabled: !!username,
  });

  const activityQuery = useQuery({
    // Profilde yalniz kullanicinin KENDI aktiviteleri. Eskiden ana sayfa akisi
    // (takip edilenler + AI botlari) cekiliyordu; satirda aktor adi olmadigi icin
    // baskalarinin incelemeleri kullanicininmis gibi gorunuyordu. Web ile ayni uc.
    queryKey: ['userActivity', username],
    queryFn: () => getUserActivityFeed(username!),
    enabled: !!username && activeTab === 'overview',
  });

  // Ana sayfadaki gibi: acik sekme dolunca digerleri arkadan yuklenir, kaydirinca icerik hazirdir.
  const prefetchTabs = activityQuery.isFetched;

  const reviewsQuery = useQuery({
    queryKey: ['userReviews', username],
    queryFn: () => getReviewsByUser(username),
    enabled: !!username && (prefetchTabs || activeTab === 'reviews'),
  });

  const listsQuery = useQuery({
    queryKey: ['myLists'],
    queryFn: () => getMyLists(),
    enabled: !!username && (prefetchTabs || activeTab === 'lists'),
  });

  useEffect(() => {
    if (!prefetchTabs || !username) return;
    // Anahtar ProfilePostList ile ayni olmali.
    void queryClient.prefetchQuery({
      queryKey: ['userPosts', username],
      queryFn: () => getUserPosts(username, 20),
    });
  }, [prefetchTabs, username, queryClient]);

  const profile = profileQuery.data;
  const stats = statsQuery.data;

  const onRefresh = useCallback(() => {
    profileQuery.refetch();
    statsQuery.refetch();
  }, [profileQuery, statsQuery]);

  const handleAvatarUploaded = useCallback(
    (newUrl: string) => {
      // Sidebar ve oturum genelinde aninda guncelle, sonra sunucu halini tazele.
      updateProfileImage(newUrl);
      profileQuery.refetch();
    },
    [updateProfileImage, profileQuery],
  );

  if (!isAuthenticated) return <AuthRequiredView />;

  if (profileQuery.isLoading) return <LoadingScreen />;

  const tabs: { key: ProfileTab; label: string }[] = [
    { key: 'overview', label: messages.home.activityTitle },
    { key: 'posts', label: messages.posts.tabLabel },
    { key: 'reviews', label: messages.home.activityTabs.reviews },
    { key: 'lists', label: messages.home.activityTabs.lists },
  ];

  const renderReview = ({ item, index }: { item: Review; index: number }) => {
    const goToGame = () => {
      if (item.game?.slug) router.push(`/game/${item.game.slug}`);
    };
    return (
      <TouchableOpacity
        key={`${item.id}-${index}`}
        onPress={goToGame}
        activeOpacity={0.7}
        disabled={!item.game?.slug}
      >
        <Card style={styles.reviewCard}>
          <View style={styles.reviewRow}>
            {getImageUrl(item.game?.coverImage ?? item.game?.backgroundImage) ? (
              <Image
                source={{ uri: getImageUrl(item.game?.coverImage ?? item.game?.backgroundImage)! }}
                style={styles.cardImage}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.cardImageFallback, { backgroundColor: colors.surfaceHighlight }]}>
                <Ionicons name="game-controller-outline" size={20} color={colors.textMuted} />
              </View>
            )}
            <View style={styles.cardBody}>
              <View style={styles.reviewHeader}>
                <Text style={[styles.reviewGame, { color: colors.text }]} numberOfLines={1}>
                  {item.game?.name}
                </Text>
                <View style={styles.ratingBadge}>
                  <Ionicons name="star" size={14} color={colors.star} />
                  <Text style={[styles.ratingText, { color: colors.text }]}>{item.rating}/10</Text>
                </View>
              </View>
              {/* Kartin tamami dokunulabilir; bahis burada yalnizca boyanir, link DEGIL. */}
              <MentionText
                body={item.content}
                style={[styles.reviewText, { color: colors.textSecondary }]}
                numberOfLines={3}
                linkify={false}
              />
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const renderList = ({ item, index }: { item: UserList; index: number }) => {
    const listImage = getImageUrl(item.previewGames?.[0]?.coverImage ?? item.firstGameImageUrls?.[0]);

    return (
      <TouchableOpacity
        key={`${item.id}-${index}`}
        onPress={() => router.push(`/lists/${item.id}`)}
        activeOpacity={0.7}
      >
        <Card style={styles.listCard}>
          <View style={styles.listRow}>
            {listImage ? (
              <Image source={{ uri: listImage }} style={styles.cardImage} resizeMode="cover" />
            ) : (
              <View style={[styles.cardImageFallback, { backgroundColor: colors.surfaceHighlight }]}>
                <Ionicons name="list-outline" size={20} color={colors.textMuted} />
              </View>
            )}
            <View style={styles.cardBody}>
              <Text style={[styles.listName, { color: colors.text }]} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={[styles.listMeta, { color: colors.textSecondary }]}>
                {item.gameCount} {af.gamesLabel} · {item.followerCount} {h.followersLabel}
              </Text>
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  return (
    <ScreenWrapper noPadding safeArea={false}>
      <AppTopBar title={messages.nav.profile} />

      <SwipeTabsScroll<ProfileTab>
        tabs={tabs}
        activeKey={activeTab}
        onChange={setActiveTab}
        firstTabRightSwipe="sidebar"
        // FAB'in altinda kalan son kart da okunabilsin (ana sayfa ile ayni konum).
        contentPaddingBottom={tabBarHeight + Spacing.xxxl + COMPOSE_FAB_SIZE}
        refreshing={profileQuery.isRefetching}
        onRefresh={onRefresh}
        floating={<ComposeFab bottom={tabBarHeight + Spacing.md + Spacing.md} />}
        header={profile ? (
          <ProfileHeader
            username={profile.username}
            firstName={profile.firstName}
            lastName={profile.lastName}
            bio={profile.bio}
            status={profile.status}
            avatarUrl={profile.profileImageUrl}
            headerImageUrl={profile.headerImageUrl}
            editableBanner
            onBannerUploaded={() => profileQuery.refetch()}
            editableAvatar
            onAvatarUploaded={handleAvatarUploaded}
            topRightAction={
              <TouchableOpacity
                onPress={() => router.push('/profile/edit')}
                activeOpacity={0.7}
                style={[styles.editBtn, { borderColor: colors.border }]}
              >
                <Ionicons name="pencil" size={14} color={colors.text} />
                <Text style={[styles.editBtnText, { color: colors.text }]}>
                  {messages.common.edit}
                </Text>
              </TouchableOpacity>
            }
            createdAt={profile.createdAt}
            birthdayMonthDay={profile.birthdayMonthDay}
            level={stats?.currentLevel ?? 1}
            xp={stats?.currentXp ?? 0}
            xpToNextLevel={stats?.nextLevelXp ?? 100}
            followersCount={profile.followerCount ?? stats?.totalFollowers ?? 0}
            followingCount={profile.followingCount ?? 0}
            onFollowersPress={() => setFollowersModal('followers')}
            onFollowingPress={() => setFollowersModal('following')}
          >
            <View style={styles.statsGrid}>
              <View style={styles.statBox}>
                <Text style={[styles.statNum, { color: colors.text }]}>
                  {stats?.totalReviews ?? 0}
                </Text>
                <Text style={[styles.statLbl, { color: colors.textSecondary }]}>
                  {messages.home.activityTabs.reviews}
                </Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statNum, { color: colors.text }]}>
                  {stats?.totalLists ?? 0}
                </Text>
                <Text style={[styles.statLbl, { color: colors.textSecondary }]}>
                  {messages.home.activityTabs.lists}
                </Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statNum, { color: colors.text }]}>
                  {stats?.totalGamesListed ?? 0}
                </Text>
                <Text style={[styles.statLbl, { color: colors.textSecondary }]}>
                  {af.gamesLabel}
                </Text>
              </View>
            </View>
          </ProfileHeader>
        ) : null}
      >
        <View style={styles.tabContent}>
          {activeTab === 'overview' ? (
            <>
              <GamerDnaChart data={statsQuery.data?.gamerDna ?? []} username={username} />
              <View style={styles.sectionGap} />
              <ActivityFeedList activities={activityQuery.data ?? []} />
            </>
          ) : null}

          {activeTab === 'posts' ? (
            <ProfilePostList username={username} enabled={activeTab === 'posts'} />
          ) : null}

          {activeTab === 'reviews' ? (
            <FlatList
              data={reviewsQuery.data ?? []}
              renderItem={renderReview}
              keyExtractor={(item, index) => `${item.id}-${index}`}
              scrollEnabled={false}
              ItemSeparatorComponent={() => <View style={{ height: Spacing.md }} />}
              ListEmptyComponent={
                reviewsQuery.isLoading ? (
                  <ActivityIndicator color={colors.primary} style={styles.loading} />
                ) : (
                  <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                    {messages.reviewList.emptyTitle}
                  </Text>
                )
              }
            />
          ) : null}

          {activeTab === 'lists' ? (
            <FlatList
              data={listsQuery.data ?? []}
              renderItem={renderList}
              keyExtractor={(item, index) => `${item.id}-${index}`}
              scrollEnabled={false}
              ItemSeparatorComponent={() => <View style={{ height: Spacing.md }} />}
              ListEmptyComponent={
                listsQuery.isLoading ? (
                  <ActivityIndicator color={colors.primary} style={styles.loading} />
                ) : (
                  <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                    {messages.lists.noMyLists}
                  </Text>
                )
              }
            />
          ) : null}
        </View>
      </SwipeTabsScroll>

      {/* Surekli cizili: kosullu cizim kapanista pencereyi animasyonsuz yok ediyordu. */}
      <FollowersModal
        visible={followersModal !== null}
        onClose={() => setFollowersModal(null)}
        username={username}
        initialTab={followersModal ?? 'followers'}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  editBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  statsGrid: {
    flexDirection: 'row',
    marginTop: Spacing.lg,
    gap: Spacing.xl,
  },
  statBox: {
    alignItems: 'center',
  },
  statNum: {
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  statLbl: {
    fontSize: FontSize.xs,
    marginTop: 2,
  },
  tabContent: {
    paddingTop: Spacing.lg,
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.lg,
  },
  sectionGap: {
    height: Spacing.xxl,
  },
  reviewCard: {
    marginBottom: Spacing.md,
  },
  reviewRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  reviewGame: {
    fontSize: FontSize.md,
    fontWeight: '600',
    flex: 1,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  reviewText: {
    fontSize: FontSize.md,
    lineHeight: 20,
  },
  listCard: {
    marginBottom: Spacing.md,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  cardImage: {
    width: 58,
    height: 58,
    borderRadius: BorderRadius.md,
  },
  cardImageFallback: {
    width: 58,
    height: 58,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: {
    flex: 1,
  },
  listName: {
    fontSize: FontSize.md,
    fontWeight: '600',
    marginBottom: 4,
  },
  listMeta: {
    fontSize: FontSize.sm,
  },
  loading: {
    paddingVertical: Spacing.xxxl,
  },
  emptyText: {
    fontSize: FontSize.md,
    textAlign: 'center',
    paddingVertical: Spacing.xxxl,
  },
});
