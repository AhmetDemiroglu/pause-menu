import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { AiInteractionSetting } from '@/src/components/profile/AiInteractionSetting';
import { useAiConsent } from '@/src/components/ai/AiConsentProvider';
import {
  View,
  Text,
  Image,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  StyleSheet,
  RefreshControl,
  FlatList,
} from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenWrapper } from '@/src/components/common/ScreenWrapper';
import { ScreenHeader } from '@/src/components/shell';
import { LoadingScreen } from '@/src/components/common/LoadingScreen';
import { Card } from '@/src/components/common/Card';
import { Button } from '@/src/components/common/Button';
import { ProfilePostList } from '@/src/components/posts/ProfilePostList';
import { ProfileHeader } from '@/src/components/profile/ProfileHeader';
import { FollowersModal } from '@/src/components/profile/FollowersModal';
import { SwipeTabsScroll } from '@/src/components/profile/SwipeTabsScroll';
import { GamerDnaChart } from '@/src/components/profile/GamerDnaChart';
import { ActivityFeedList } from '@/src/components/profile/ActivityFeedList';
import { BottomSheet } from '@/src/components/common/BottomSheet';
import { useToast } from '@/src/components/common/Toast';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useAuth } from '@/src/hooks/use-auth';
import { getProfileByUsername } from '@/src/api/profile';
import { getUserStats } from '@/src/api/stats';
import { followUser, unfollowUser, blockUser, unblockUser } from '@/src/api/social';
import { useRequireAuth } from '@/src/contexts/auth-prompt-context';
import { reportUser } from '@/src/api/report';
import { getReviewsByUser } from '@/src/api/review';
import { getListsByUsername } from '@/src/api/list';
import { getUserActivityFeed } from '@/src/api/activity';
import { getUserPosts } from '@/src/api/post';
import { getImageUrl } from '@/src/utils/image';
import { ProfileVisibilitySetting } from '@/src/models/profile';
import * as haptics from '@/src/utils/haptics';
import type { Review } from '@/src/models/review';
import type { UserList } from '@/src/models/list';
import { Spacing, FontSize, BorderRadius } from '@/src/constants/theme';
import { MentionText } from '@/src/components/common/MentionText';
import { invalidateFollowGraph } from '@/src/utils/query-invalidation';

type ProfileTab = 'overview' | 'posts' | 'reviews' | 'lists';

/** Ilk sekme disinda geri hareketinin basladigi sol kenar seridi (Android). */
const BACK_EDGE_WIDTH = 24;

export default function PublicProfileScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { user, isAuthenticated } = useAuth();
  const { open: openAiConsent } = useAiConsent();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const h = messages.profile.header;
  const rp = messages.report.dialog;
  const af = messages.profile.activityFeed;
  const requireAuth = useRequireAuth();

  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [followersModal, setFollowersModal] = useState<'followers' | 'following' | null>(null);
  const reportAfterMenuRef = useRef(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [reportVisible, setReportVisible] = useState(false);
  const [reportReason, setReportReason] = useState('');

  const profileQuery = useQuery({
    queryKey: ['publicProfile', username],
    queryFn: () => getProfileByUsername(username!),
    enabled: !!username,
  });

  const statsQuery = useQuery({
    queryKey: ['userStats', username],
    queryFn: () => getUserStats(username!),
    enabled: !!username,
  });

  const activityQuery = useQuery({
    queryKey: ['userActivity', username],
    queryFn: () => getUserActivityFeed(username!),
    enabled: !!username && activeTab === 'overview',
  });

  // Ana sayfadaki gibi: acik sekme dolunca digerleri arkadan yuklenir, kaydirinca icerik hazirdir.
  const prefetchTabs = activityQuery.isFetched;

  const reviewsQuery = useQuery({
    queryKey: ['userReviews', username],
    queryFn: () => getReviewsByUser(username!),
    enabled: !!username && (prefetchTabs || activeTab === 'reviews'),
  });

  const listsQuery = useQuery({
    queryKey: ['userLists', username],
    queryFn: () => getListsByUsername(username!),
    enabled: !!username && (prefetchTabs || activeTab === 'lists'),
  });

  const profile = profileQuery.data;
  const stats = statsQuery.data;

  // Gonderisi olmayan profilde Gonderiler sekmesi cizilmez. Sekme gizliyken
  // activeTab orada takili kalirsa hicbir icerik gorunmez (profil kullanici
  // degistirmeden gezilebiliyor), o yuzden Genel Bakis'a dusulur.
  const hasPosts = (profile?.postCount ?? 0) > 0;
  const effectiveTab: ProfileTab = activeTab === 'posts' && !hasPosts ? 'overview' : activeTab;

  useEffect(() => {
    if (!prefetchTabs || !hasPosts || !username) return;
    // Anahtar ProfilePostList ile ayni olmali.
    void queryClient.prefetchQuery({
      queryKey: ['userPosts', username],
      queryFn: () => getUserPosts(username, 20),
    });
  }, [prefetchTabs, hasPosts, username, queryClient]);

  // Ilk sekmede saga cekmek ekranin her yerinden geri goturur (bugunku davranis). Diger sekmelerde saga
  // cekmek onceki sekmeye gecer; geri hareketi yalniz sol kenardan baslar.
  const fullSwipeBack = effectiveTab === 'overview';
  const navigation = useNavigation();
  useLayoutEffect(() => {
    navigation.setOptions({ fullScreenGestureEnabled: fullSwipeBack });
  }, [navigation, fullSwipeBack]);

  const followMutation = useMutation({
    mutationFn: () => (profile?.isFollowing ? unfollowUser(username!) : followUser(username!)),
    onSuccess: () => {
      if (profile?.isFollowing) {
        haptics.impactLight();
      } else {
        haptics.success();
      }
      // Yalnizca bu profil degil: kendi takip sayim, takipci pencereleri ve ana
      // sayfadaki oneri seridi de ayni iliskiyi gosteriyor.
      invalidateFollowGraph(queryClient);
    },
  });

  const blockMutation = useMutation({
    mutationFn: () => (profile?.isBlockedByMe ? unblockUser(username!) : blockUser(username!)),
    onSuccess: () => {
      haptics.impactHeavy();
      queryClient.invalidateQueries({ queryKey: ['publicProfile', username] });
      setMenuVisible(false);
    },
  });

  const reportMutation = useMutation({
    mutationFn: () => reportUser(profile?.id ?? 0, { reason: reportReason }),
    onSuccess: () => {
      haptics.success();
      showToast('success', rp.success);
      setReportVisible(false);
      setReportReason('');
    },
  });

  const onRefresh = useCallback(() => {
    profileQuery.refetch();
    statsQuery.refetch();
    if (activeTab === 'overview') activityQuery.refetch();
    if (activeTab === 'reviews') reviewsQuery.refetch();
    if (activeTab === 'lists') listsQuery.refetch();
  }, [activeTab, activityQuery, listsQuery, profileQuery, reviewsQuery, statsQuery]);

  if (profileQuery.isLoading) return <LoadingScreen />;

  if (!profile) {
    return (
      <ScreenWrapper>
        <Text style={[styles.errorText, { color: colors.textMuted }]}>
          {messages.common.genericError}
        </Text>
      </ScreenWrapper>
    );
  }

  const isBlockedByThem = profile.isBlockingMe;
  const isBlockedByMe = profile.isBlockedByMe;
  const isPrivate =
    profile.profileVisibility === ProfileVisibilitySetting.Private && !profile.isFollowing;
  const isMe = user?.username === username;

  if (isBlockedByThem) {
    return (
      <ScreenWrapper noPadding safeArea={false}>
        <ScreenHeader title={`@${username}`} />
        <View style={styles.blockedContainer}>
          <Ionicons name="ban-outline" size={48} color={colors.textMuted} />
          <Text style={[styles.blockedText, { color: colors.textMuted }]}>{h.blockedByThemTitle}</Text>
        </View>
      </ScreenWrapper>
    );
  }

  const renderReview = (item: Review, index: number) => {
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
              {item.description ? (
                <Text style={[styles.listDescription, { color: colors.textSecondary }]} numberOfLines={1}>
                  {item.description}
                </Text>
              ) : null}
              <Text style={[styles.listMeta, { color: colors.textSecondary }]}>
                {item.gameCount} {af.gamesLabel} · {item.followerCount} {h.followersLabel}
              </Text>
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const header = (
    <ProfileHeader
      username={profile.username}
      isAiAgent={!!profile.isAiAgent}
      firstName={profile.firstName}
      lastName={profile.lastName}
      bio={profile.bio}
      status={profile.status}
      avatarUrl={profile.profileImageUrl}
      headerImageUrl={profile.headerImageUrl}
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
            {profile.reviewCount ?? stats?.totalReviews ?? 0}
          </Text>
          <Text style={[styles.statLbl, { color: colors.textSecondary }]}>
            {messages.home.activityTabs.reviews}
          </Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statNum, { color: colors.text }]}>
            {profile.listCount ?? stats?.totalLists ?? 0}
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

      {profile.isAiAgent ? (
        <View style={styles.aiNotice}>
          <Text style={[styles.statLbl, { color: colors.textSecondary }]}>{messages.ai.aboutAgent}</Text>
          {isAuthenticated && profile.aiInteractionBlockReason && profile.aiInteractionBlockReason !== 'loginRequired' ? (
            <AiInteractionSetting variant="compact" />
          ) : null}
        </View>
      ) : null}

      {!isMe ? (
        <View style={styles.actionRow}>
          <Button
            title={profile.isFollowing ? h.unfollow : h.follow}
            variant={profile.isFollowing ? 'outline' : 'primary'}
            onPress={() => requireAuth(() => {
              followMutation.mutate();
            })}
            loading={followMutation.isPending}
            style={styles.actionBtn}
          />
          {profile.messageSetting !== 2 && !(profile.isAiAgent && profile.aiInteractionBlockReason === 'underage') ? (
            <Button
              title={h.messageOpen}
              variant="secondary"
              onPress={() =>
                requireAuth(async () => {
                  // AI botu: riza yoksa once onay penceresi (dogum tarihi + tik).
                  const block = profile.isAiAgent ? profile.aiInteractionBlockReason : null;
                  if (block && block !== 'loginRequired') {
                    const accepted = await openAiConsent(block);
                    if (!accepted) return;
                  }
                  router.push(`/messages/${username}`);
                })
              }
              style={styles.actionBtn}
              icon={<Ionicons name="chatbubble-outline" size={16} color={colors.text} />}
            />
          ) : null}
        </View>
      ) : null}
    </ProfileHeader>
  );

  const tabs: { key: ProfileTab; label: string }[] = [
    { key: 'overview', label: messages.home.activityTitle },
    // Gonderisi olmayan profilde sekme hic cizilmez; sayi sunucudan
    // okuyucunun gorebildigi haliyle geliyor (ProfileDto.postCount).
    ...(hasPosts ? [{ key: 'posts' as const, label: messages.posts.tabLabel }] : []),
    { key: 'reviews', label: messages.home.activityTabs.reviews },
    { key: 'lists', label: messages.home.activityTabs.lists },
  ];

  return (
    <ScreenWrapper noPadding safeArea={false} swipeBackEdgeWidth={fullSwipeBack ? undefined : BACK_EDGE_WIDTH}>
      <ScreenHeader
        title={`@${username}`}
        rightExtra={
          !isMe ? (
            <TouchableOpacity
              onPress={() => requireAuth(() => setMenuVisible(true))}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="ellipsis-vertical" size={22} color={colors.text} />
            </TouchableOpacity>
          ) : undefined
        }
      />

      {isPrivate ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.xxxl }}
          refreshControl={
            <RefreshControl refreshing={profileQuery.isRefetching} onRefresh={onRefresh} />
          }
        >
          {header}
          <View style={styles.privateContainer}>
            <Ionicons name="lock-closed-outline" size={40} color={colors.textMuted} />
            <Text style={[styles.privateTitle, { color: colors.text }]}>{messages.profile.followersModal.hiddenProfile}</Text>
            <Text style={[styles.privateDesc, { color: colors.textSecondary }]}>
              {messages.profile.followersModal.hiddenProfileDescription}
            </Text>
          </View>
        </ScrollView>
      ) : (
        <SwipeTabsScroll<ProfileTab>
          header={header}
          tabs={tabs}
          activeKey={effectiveTab}
          onChange={setActiveTab}
          firstTabRightSwipe="release"
          contentPaddingBottom={insets.bottom + Spacing.xxxl}
          refreshing={profileQuery.isRefetching}
          onRefresh={onRefresh}
        >
          <View style={styles.tabContent}>
            {effectiveTab === 'overview' ? (
              <>
                <GamerDnaChart data={statsQuery.data?.gamerDna ?? []} username={username} />
                <View style={styles.sectionGap} />
                <ActivityFeedList activities={activityQuery.data ?? []} />
              </>
            ) : null}

            {effectiveTab === 'posts' ? (
              <ProfilePostList username={username} enabled={effectiveTab === 'posts'} />
            ) : null}

            {effectiveTab === 'reviews' ? (
              reviewsQuery.data && reviewsQuery.data.length > 0 ? (
                reviewsQuery.data.map((r, i) => renderReview(r, i))
              ) : reviewsQuery.isLoading ? (
                <ActivityIndicator color={colors.primary} style={styles.loading} />
              ) : (
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  {messages.reviewList.emptyTitle}
                </Text>
              )
            ) : null}

            {effectiveTab === 'lists' ? (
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
                      {messages.lists.noListsForCriteria}
                    </Text>
                  )
                }
              />
            ) : null}
          </View>
        </SwipeTabsScroll>
      )}

      {/* Surekli cizili: kosullu cizim kapanista pencereyi animasyonsuz yok ediyordu. */}
      <FollowersModal
        visible={followersModal !== null}
        onClose={() => setFollowersModal(null)}
        username={username!}
        initialTab={followersModal ?? 'followers'}
      />

      <BottomSheet
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        title={messages.common.edit}
        // Rapor penceresi menu tamamen kapandiktan sonra acilir; ikisi ayni anda
        // acik kalirsa iOS ikinci Modal'i gostermeyebiliyor.
        onDismissed={() => {
          if (!reportAfterMenuRef.current) return;
          reportAfterMenuRef.current = false;
          setReportVisible(true);
        }}
      >
        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => blockMutation.mutate()}
        >
          <Ionicons
            name={isBlockedByMe ? 'checkmark-circle-outline' : 'ban-outline'}
            size={22}
            color={colors.error}
          />
          <Text style={[styles.menuItemText, { color: colors.error }]}>
            {isBlockedByMe ? h.unblockTooltip : h.blockTooltip}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.menuItem, { borderBottomColor: colors.border }]}
          onPress={() => {
            reportAfterMenuRef.current = true;
            setMenuVisible(false);
          }}
        >
          <Ionicons name="flag-outline" size={22} color={colors.warning} />
          <Text style={[styles.menuItemText, { color: colors.warning }]}>{rp.title.user}</Text>
        </TouchableOpacity>
      </BottomSheet>

      <BottomSheet
        visible={reportVisible}
        onClose={() => setReportVisible(false)}
        title={rp.title.user}
      >
        <TextInput
          style={[
            styles.reportInput,
            {
              backgroundColor: colors.inputBackground,
              borderColor: colors.inputBorder,
              color: colors.text,
            },
          ]}
          placeholder={rp.reasonPlaceholder}
          placeholderTextColor={colors.placeholder}
          value={reportReason}
          onChangeText={setReportReason}
          multiline
          numberOfLines={4}
        />
        <Button
          title={messages.common.submit}
          variant="danger"
          onPress={() => reportMutation.mutate()}
          loading={reportMutation.isPending}
          disabled={reportReason.trim().length < 3}
          fullWidth
          style={styles.reportBtn}
        />
      </BottomSheet>
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  aiNotice: {
    marginTop: Spacing.md,
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: 'rgba(162, 75, 255, 0.35)',
    backgroundColor: 'rgba(162, 75, 255, 0.06)',
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    width: 32,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: FontSize.lg,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    marginTop: Spacing.lg,
    gap: Spacing.md,
  },
  actionBtn: {
    flex: 1,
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
  blockedContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  blockedText: {
    fontSize: FontSize.md,
  },
  privateContainer: {
    alignItems: 'center',
    paddingVertical: Spacing.xxxl,
    paddingHorizontal: Spacing.xxl,
    gap: Spacing.md,
  },
  privateTitle: {
    fontSize: FontSize.lg,
    fontWeight: '600',
  },
  privateDesc: {
    fontSize: FontSize.md,
    textAlign: 'center',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.md,
  },
  tabText: {
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  tabContent: {
    paddingTop: Spacing.lg,
    paddingHorizontal: Spacing.xl,
    paddingBottom: Spacing.lg,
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
  listDescription: {
    fontSize: FontSize.sm,
    lineHeight: 18,
    marginBottom: 6,
  },
  listMeta: {
    fontSize: FontSize.sm,
  },
  sectionGap: {
    height: Spacing.xxl,
  },
  loading: {
    paddingVertical: Spacing.xxxl,
  },
  emptyText: {
    fontSize: FontSize.md,
    textAlign: 'center',
    paddingVertical: Spacing.xxxl,
  },
  errorText: {
    fontSize: FontSize.md,
    textAlign: 'center',
    paddingVertical: Spacing.xxxl,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.md,
  },
  menuItemText: {
    fontSize: FontSize.md,
    fontWeight: '500',
  },
  reportInput: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    fontSize: FontSize.md,
    height: 100,
    textAlignVertical: 'top',
    marginBottom: Spacing.lg,
  },
  reportBtn: {
    marginTop: Spacing.sm,
  },
});
