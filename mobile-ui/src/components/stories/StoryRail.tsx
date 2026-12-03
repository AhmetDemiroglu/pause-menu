import React, { useEffect, useMemo, useRef } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { getStoryFeed } from '@/src/api/story';
import { HorizontalScrollGuard } from '@/src/components/home/HorizontalScrollGuard';
import { Spacing } from '@/src/constants/theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import type { StoryRing } from '@/src/models/story';
import { getResizedGameImageUrl } from '@/src/utils/image';
import { storyBadge, storyOrderRings, storyRingSeen, storySanitizeRings } from '@/src/utils/story-logic';
import { STORY_QUERY_KEY, setStoryServerTime, useStoryOrderSeen, useStorySeen } from '@/src/utils/story-session';

const RING = 68;
const BRAND_MARK = require('@/assets/images/brand/mark.png');
const GLOW = ['#FF2E88', '#FF8A1F', '#7A1FD0'] as const;
const IGDB_IMAGE = /^(https:\/\/images\.igdb\.com\/igdb\/image\/upload\/)t_[a-z0-9_]+\//;

/** 68 px'lik daire icin katalogun orijinal gorseli inmesin. */
export function storyRingImage(url: string | null | undefined): string | undefined {
  return getResizedGameImageUrl(url, 420)?.replace(IGDB_IMAGE, '$1t_cover_big/');
}

/**
 * Ana sayfadaki hikaye sirasi. Hikaye yoksa HICBIR SEY cizmez.
 *
 * Yatay liste HorizontalScrollGuard icinde: ana sayfanin yatay pan'i (kenar menusu, sekme
 * degistirme) bu listenin kaydirmasini yutmasin.
 */
export function StoryRail() {
  const router = useRouter();
  const { colors } = useTheme();
  const { messages } = useLocale();
  const t = messages.stories;
  const localSeen = useStorySeen();
  const orderSeen = useStoryOrderSeen();
  const scroller = useRef<ScrollView>(null);

  const { data: feed } = useQuery({
    queryKey: STORY_QUERY_KEY,
    queryFn: async () => {
      const result = await getStoryFeed();
      setStoryServerTime(result.serverTime);
      return result;
    },
    staleTime: 60_000,
    retry: false,
  });

  const seen = useMemo(() => {
    const ids = new Set<number>(feed?.seenIds ?? []);
    localSeen.forEach((id) => ids.add(id));
    return ids;
  }, [feed?.seenIds, localSeen]);

  const rings = useMemo(() => storySanitizeRings(feed?.rings as StoryRing[] | undefined), [feed?.rings]);
  // Izlenmeyen daireler one gecer, ama izlerken DEGIL: sira, izleyici kapanirken alinan
  // izlenenlerle kurulur (commitStoryOrder). Halka rengi ise aninda soner (seen).
  const ordered = useMemo(() => {
    const ids = new Set<number>(feed?.seenIds ?? []);
    orderSeen.forEach((id) => ids.add(id));
    return storyOrderRings(rings, ids);
  }, [rings, feed?.seenIds, orderSeen]);

  // Sira yeniden kurulunca liste basa doner: izlenmeyenler bastadir.
  useEffect(() => {
    scroller.current?.scrollTo({ x: 0, animated: false });
  }, [orderSeen]);

  if (ordered.length === 0) return null;

  const now = Date.now();

  return (
    <HorizontalScrollGuard>
      <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityLabel={t.railLabel}>
        {ordered.map((ring) => {
          const isSeen = storyRingSeen(ring, seen);
          const title = ring.title ?? 'Pause Menu';
          const target = ring.targetUtc ? Date.parse(ring.targetUtc) : Number.NaN;
          const badge = Number.isNaN(target) ? null : storyBadge(target, now);
          const badgeText = badge
            ? badge.unit === 'done'
              ? t.badge.done
              : t.badge[badge.unit].replace('{count}', String(badge.value))
            : // Kesin tarih yok, yalniz yil belli: rozet "2027".
              ring.releaseYear
              ? String(ring.releaseYear)
              : null;
          const image = storyRingImage(ring.imageUrl);

          return (
            <Pressable
              key={ring.id}
              onPress={() => router.push(`/story/${encodeURIComponent(ring.id)}` as never)}
              accessibilityRole="button"
              accessibilityLabel={t.openRing.replace('{title}', title)}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            >
              {isSeen ? (
                <View style={[styles.ring, { backgroundColor: colors.border }]}>
                  <RingImage image={image} background={colors.background} />
                </View>
              ) : (
                <LinearGradient colors={GLOW} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.ring}>
                  <RingImage image={image} background={colors.background} />
                </LinearGradient>
              )}
              {badgeText ? (
                <View style={[styles.badge, { borderColor: colors.background }]}>
                  <Text style={styles.badgeText} numberOfLines={1}>
                    {badgeText}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </HorizontalScrollGuard>
  );
}

function RingImage({ image, background }: { image: string | undefined; background: string }) {
  return (
    <View style={[styles.gap, { backgroundColor: background }]}>
      {image ? (
        <Image source={{ uri: image }} style={styles.image} />
      ) : (
        <View style={[styles.image, styles.brand]}>
          <Image source={BRAND_MARK} style={styles.brandMark} resizeMode="contain" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: Spacing.lg,
    // Alt bosluk yok: aradaki araligi hemen alttaki kartlarin ust boslugu verir (ana sayfa).
    paddingTop: Spacing.md,
    gap: 14,
  },
  item: {
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.96 }],
  },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    padding: 3,
  },
  gap: {
    flex: 1,
    borderRadius: RING / 2,
    padding: 2,
  },
  image: {
    flex: 1,
    width: '100%',
    borderRadius: RING / 2,
  },
  brand: {
    backgroundColor: '#14101F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandMark: {
    width: 22,
    height: 30,
  },
  badge: {
    marginTop: -10,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    borderWidth: 2,
    backgroundColor: '#14101F',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
  },
});
