import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';

import { createPost, searchMentionTargets, uploadPostImage } from '@/src/api/post';
import { Avatar } from '@/src/components/common/Avatar';
import { Button } from '@/src/components/common/Button';
import { useToast } from '@/src/components/common/Toast';
import { PollEditor, type PollDraft } from '@/src/components/posts/PollEditor';
import { BorderRadius, FontSize, Spacing } from '@/src/constants/theme';
import { useVideoAttachment, VideoAttachmentCard } from '@/src/components/posts/VideoAttachment';
import { useAuth } from '@/src/hooks/use-auth';
import { useDebounce } from '@/src/hooks/use-debounce';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import { shrinkForUpload } from '@/src/utils/image';
import { emitPostCreated } from '@/src/utils/post-created-bus';
import { emitPostUpdate } from '@/src/utils/post-update-bus';
import {
  segmentComposerText,
  toTokenizedContent,
  type PickedMention,
} from '@/src/utils/composer-mentions';
import * as haptics from '@/src/utils/haptics';
import { isAiConsentDeclined } from '@/src/utils/ai-consent-bridge';
import {
  MentionTargetType,
  POLL_MIN_OPTIONS,
  POST_MAX_IMAGES,
  POST_MAX_LENGTH,
  type MentionSuggestion,
  type Post,
} from '@/src/models/post';
import { suggestHashtags } from '@/src/api/topic';
import { ACTIVE_HASHTAG_PATTERN_SOURCE, splitHashtags } from '@/src/utils/hashtags';

/**
 * Caret'in solunda yazilmakta olan "@..." parcasi. Oyun ve liste adlari BOSLUK
 * icerdigi icin desen bosluga izin verir. Ust sinir kisa (30), yoksa cumlenin
 * tamami sorgu haline gelirdi.
 *
 * Lookbehind YOK: Hermes desteklemeyebilir ve regex literal'i parse edilemezse
 * modul yuklenirken patlar (MentionText'teki ayni gerekce).
 */
const ACTIVE_MENTION_PATTERN = /(^|[^\p{L}\p{N}_.])@([^\n@]{0,30})$/u;

/** Caret'in solunda yazilmakta olan "#..." parcasi: hashtag onerisini acar. */
const ACTIVE_HASHTAG_PATTERN = new RegExp(ACTIVE_HASHTAG_PATTERN_SOURCE, 'u');

const POST_IMAGE_MAX_EDGE = 1280;

/**
 * Degisiklikten sonraki imlec yeri. Metin olayi ile secim olayinin sirasi platforma gore degisiyor; eski
 * secimle hesaplaninca "@" ancak bir sonraki harfte yakalaniyordu.
 */
function caretAfterEdit(previous: string, next: string): number {
  const limit = Math.min(previous.length, next.length);
  let suffix = 0;
  while (suffix < limit && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
  return next.length - suffix;
}

interface UploadedImage {
  url: string;
  width: number;
  height: number;
}

interface PostComposerProps {
  parentPostId?: number;
  placeholder?: string;
  autoFocus?: boolean;
  onCreated?: (post: Post) => void;
}

/**
 * Gonderi olusturma alani.
 *
 * Kullanici DUZ metin gorur ("@Elden Ring"), sunucuya TOKEN gider ("@[g:340]").
 * Cevrim gonderme aninda yapiliyor; token'i girdi alaninda tutmak ya kullaniciya
 * "@[g:340]" gostermeyi ya da metin genisligi tutmayan bir vurgu katmani
 * kurmayi gerektirirdi.
 *
 * Kullanici secilmis bir adi elle bozarsa etiket token'a cevrilemez ve duz
 * metin olarak kalir: yanlis hedefe link verilmez, veri bozulmaz.
 */
export function PostComposer({ parentPostId, placeholder, autoFocus, onCreated }: PostComposerProps) {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { user, isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const inputRef = useRef<TextInput | null>(null);
  const anchorRef = useRef<{ start: number; end: number } | null>(null);
  /** Ekrandaki metnin son hali: secim olayi geldiginde state henuz yenilenmemis olabilir. */
  const textRef = useRef('');

  const [value, setValue] = useState('');
  const [picked, setPicked] = useState<PickedMention[]>([]);
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [poll, setPoll] = useState<PollDraft | null>(null);
  const video = useVideoAttachment();
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);

  // Hashtag onerisi: mention kutusuyla ayni capa (anchorRef); ikisi ayni anda acilmaz.
  const [hashtagQuery, setHashtagQuery] = useState<string | null>(null);
  const debouncedHashtagQuery = useDebounce(hashtagQuery, 250);
  const { data: hashtagCandidates } = useQuery({
    queryKey: ['hashtag-suggest', debouncedHashtagQuery],
    queryFn: () => suggestHashtags(debouncedHashtagQuery as string),
    enabled: debouncedHashtagQuery !== null,
    staleTime: 30_000,
  });
  // Yazilanla birebir ayni tek oneri bilgi tasimaz; yeni etiket yazan kisinin onune kutu cikmasin.
  const hashtagSuggestions =
    hashtagQuery !== null && hashtagQuery === debouncedHashtagQuery
      ? (hashtagCandidates ?? []).filter(
          (tag, _, all) => !(all.length === 1 && tag.display.toLowerCase() === hashtagQuery.toLowerCase()),
        )
      : [];
  const isHashtagOpen = hashtagSuggestions.length > 0;

  const debouncedQuery = useDebounce(mentionQuery, 250);
  const isQueryable = !!debouncedQuery && debouncedQuery.trim().length >= 1;

  const { data: candidates, isFetching } = useQuery({
    queryKey: ['mention-targets', debouncedQuery],
    queryFn: () => searchMentionTargets(debouncedQuery as string),
    enabled: isQueryable,
    staleTime: 30_000,
  });

  const suggestions = isQueryable ? (candidates ?? []) : [];
  const isOpen = mentionQuery !== null && mentionQuery.trim().length >= 1;
  // "@" yazildi, henuz harf yok: ne aranabilecegini soyleyen satir. Bosluk ("@ ") ipucunu kapatir.
  const isHinting = mentionQuery === '';
  // Gecikme suresince de acik kalir: ipucu ile ilk sonuc arasinda kutu kaybolup geri gelmesin.
  const isSearching = isFetching || (isOpen && mentionQuery !== debouncedQuery);
  const isPopupOpen = isHinting || (isOpen && (isSearching || suggestions.length > 0)) || isHashtagOpen;

  const length = value.length;
  const isOverLimit = length > POST_MAX_LENGTH;
  const hasPoll = poll !== null && poll.options.filter((o) => o.trim()).length >= POLL_MIN_OPTIONS;
  const canSubmit =
    isAuthenticated &&
    !isOverLimit &&
    !video.busy &&
    (value.trim().length > 0 || images.length > 0 || hasPoll || video.videoId !== null);

  const colorFor = (type: MentionTargetType) => {
    if (type === MentionTargetType.Game) return colors.mentionGame;
    if (type === MentionTargetType.List) return colors.mentionList;
    return colors.primary;
  };

  const typeLabel = (type: MentionTargetType) => {
    if (type === MentionTargetType.Game) return messages.posts.mention.game;
    if (type === MentionTargetType.List) return messages.posts.mention.list;
    return messages.posts.mention.person;
  };

  const closeSuggestions = useCallback(() => {
    anchorRef.current = null;
    setMentionQuery(null);
    setHashtagQuery(null);
  }, []);

  const syncMentionState = useCallback(
    (text: string, caret: number) => {
      // Once etiket: mention deseni bosluga izin verdigi icin "@ahmet bak #so" yazarken metnin
      // tamamini mention sorgusu sayardi ve etiket onerisi hic acilmazdi.
      const tagMatch = ACTIVE_HASHTAG_PATTERN.exec(text.slice(0, caret));
      if (tagMatch) {
        anchorRef.current = { start: tagMatch.index + tagMatch[1].length, end: caret };
        setMentionQuery(null);
        setHashtagQuery(tagMatch[2]);
        return;
      }

      const match = ACTIVE_MENTION_PATTERN.exec(text.slice(0, caret));
      if (!match) {
        closeSuggestions();
        return;
      }
      setHashtagQuery(null);
      const start = match.index + match[1].length;
      // Secilmis etiketin arkasi arama degildir: desen bosluga izin verdigi icin "@Elden Ring " yeniden
      // sorgu sayiliyor ve kutu secimden hemen sonra tekrar aciliyordu.
      const tail = text.slice(start, caret);
      if (pickedRef.current.some((mention) => tail.startsWith(mention.text))) {
        closeSuggestions();
        return;
      }

      anchorRef.current = { start, end: caret };
      setMentionQuery(match[2]);
    },
    [closeSuggestions],
  );

  const insertMention = (suggestion: MentionSuggestion) => {
    const anchor = anchorRef.current;
    if (!anchor) return;

    const insertion = `@${suggestion.display}`;
    const next = `${value.slice(0, anchor.start)}${insertion} ${value.slice(anchor.end)}`;

    haptics.selection();
    setPicked((prev) => [...prev, { text: insertion, type: suggestion.type, id: suggestion.id }]);
    textRef.current = next;
    setValue(next);
    closeSuggestions();
  };

  const insertHashtag = (display: string) => {
    const anchor = anchorRef.current;
    if (!anchor) return;

    const next = `${value.slice(0, anchor.start)}#${display} ${value.slice(anchor.end)}`;
    haptics.selection();
    textRef.current = next;
    setValue(next);
    closeSuggestions();
  };

  const createMutation = useMutation({
    mutationFn: () =>
      createPost({
        content: value.trim().length > 0 ? toTokenizedContent(value, picked) : null,
        imageUrls: images.map((i) => i.url),
        videoId: video.videoId,
        poll: hasPoll
          ? {
              options: poll!.options.map((o) => o.trim()).filter(Boolean),
              durationDays: poll!.durationDays,
            }
          : null,
        parentPostId: parentPostId ?? null,
      }),
    onSuccess: (post) => {
      haptics.success();
      textRef.current = '';
      setValue('');
      setPicked([]);
      setImages([]);
      setPoll(null);
      video.consume();
      showToast('success', parentPostId ? messages.posts.replySent : messages.posts.created);

      // Profildeki gonderi listesi react-query'de: yeni gonderi orada da gorunsun.
      queryClient.invalidateQueries({ queryKey: ['userPosts'] });

      if (parentPostId) {
        // Yanit: ust gonderinin yanit sayaci akista ve diger ekranlarda da artsin.
        // Eskiden detaydan geri donulunce akista hala "0" yaziyordu.
        emitPostUpdate({ postId: parentPostId, replyDelta: 1 });
      } else {
        // Ana sayfa akisini haberdar et. YALNIZCA kok gonderiler: akis
        // WhereRootLevel() ile suzuluyor, yanitlar zaten oraya girmez.
        emitPostCreated(post);
        // Profilde postCount 0 iken Gonderiler sekmesi gizli; ilk gonderiden sonra acilsin.
        queryClient.invalidateQueries({ queryKey: ['publicProfile'] });
      }

      onCreated?.(post);
    },
    onError: (error) => {
      if (isAiConsentDeclined(error)) return;
      showToast('error', messages.posts.createError);
    },
  });

  const pickImages = async () => {
    const room = POST_MAX_IMAGES - images.length;
    if (room <= 0) {
      showToast('error', messages.posts.imageLimit.replace('{count}', String(POST_MAX_IMAGES)));
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 0.8,
    });

    if (result.canceled || result.assets.length === 0) return;

    setUploading(true);
    try {
      const uploads = await Promise.all(
        result.assets.map(async (asset) =>
          uploadPostImage(await shrinkForUpload(asset, POST_IMAGE_MAX_EDGE)),
        ),
      );
      setImages((prev) => [...prev, ...uploads]);
    } catch {
      showToast('error', messages.posts.imageUploadError);
    } finally {
      setUploading(false);
    }
  };

  // Her cizimde sifirdan: sunucunun saklayacagi ilk bes farkli etiket boyanir.
  const composerHashtags = new Set<string>();

  // Renkli parcalar: secilmis etiketler tipine gore boyanir, gerisi duz metin.
  const children = segmentComposerText(value, picked).map((segment, i) =>
    segment.kind === 'mention' ? (
      <Text key={i} style={{ color: colorFor(segment.type), fontWeight: '600' }}>
        {segment.value}
      </Text>
    ) : (
      // Duz parcada "#konu" da boyanir: gonderilince baglanti olacagi yazarken gorunsun.
      splitHashtags(segment.value, composerHashtags).map((part, j) => (
        <Text
          key={`${i}-${j}`}
          style={part.kind === 'hashtag' ? { color: colors.primary, fontWeight: '600' } : undefined}
        >
          {part.value}
        </Text>
      ))
    ),
  );

  if (!isAuthenticated) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Avatar uri={user?.profileImageUrl ?? null} name={user?.username ?? '?'} size={38} />

        <View style={styles.body}>
          {/*
              YAZARKEN canli vurgulama. RN'de TextInput'un ICERIGI cocuk
              <Text>'lerle verilebilir ve her parca ayri stillenebilir.

              `value` prop'u BILEREK verilmiyor: cocuklar zaten value'dan
              turetiliyor, yani alan hala kontrollu. Ikisi birden verilirse
              icerik iki kaynaktan beslenir ve imlec ziplar. Gonderim sonrasi
              value='' gelince cocuklar da bosalir, alan temizlenir.
              (Ayni desen MentionInput'ta da kullaniliyor.)

              Olmadan kullanici etiketinin tuttugunu ancak GONDERDIKTEN sonra
              anliyordu; secim yaptigina dair hicbir isaret yoktu.
          */}
          <TextInput
            ref={inputRef}
            autoFocus={autoFocus}
            multiline
            placeholder={placeholder ?? messages.posts.placeholder}
            placeholderTextColor={colors.placeholder}
            style={[styles.input, { color: colors.text }]}
            onChangeText={(text) => {
              const caret = caretAfterEdit(textRef.current, text);
              textRef.current = text;
              setValue(text);
              syncMentionState(text, caret);
            }}
            onSelectionChange={(event) => {
              const { start, end } = event.nativeEvent.selection;
              // Secim olayi metinden once gelebilir: eldeki metnin disinda kalan imlec yok sayilir.
              if (start === end && start <= textRef.current.length) syncMentionState(textRef.current, start);
            }}
          >
            {children}
          </TextInput>

          {isPopupOpen ? (
            <View style={[styles.suggestions, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {isHashtagOpen ? (
                <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.suggestionScroll}>
                  {hashtagSuggestions.map((tag) => (
                    <Pressable key={tag.key} onPress={() => insertHashtag(tag.display)} style={styles.suggestionRow}>
                      <View style={[styles.suggestionImage, styles.suggestionIcon, { backgroundColor: colors.surfaceHighlight }]}>
                        <Ionicons name="pricetag-outline" size={16} color={colors.textSecondary} />
                      </View>
                      <View style={styles.suggestionText}>
                        <Text style={[styles.suggestionTitle, { color: colors.primary }]} numberOfLines={1}>
                          #{tag.display}
                        </Text>
                        <Text style={[styles.suggestionSub, { color: colors.textSecondary }]} numberOfLines={1}>
                          {messages.topics.suggestPosts.replace('{count}', String(tag.postCount))}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : isHinting ? (
                <View style={styles.suggestionHint}>
                  <Ionicons name="search" size={16} color={colors.textSecondary} />
                  <Text style={[styles.suggestionHintText, { color: colors.textSecondary }]}>
                    {messages.posts.mention.hint}
                  </Text>
                </View>
              ) : suggestions.length === 0 ? (
                <View style={styles.suggestionLoading}>
                  <ActivityIndicator size="small" color={colors.textSecondary} />
                </View>
              ) : (
                <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.suggestionScroll}>
                  {suggestions.map((candidate) => (
                    <Pressable
                      key={`${candidate.type}-${candidate.id}`}
                      onPress={() => insertMention(candidate)}
                      style={styles.suggestionRow}
                    >
                      {candidate.imageUrl ? (
                        <Image source={{ uri: candidate.imageUrl }} style={styles.suggestionImage} />
                      ) : (
                        <View style={[styles.suggestionImage, { backgroundColor: colors.surfaceHighlight }]} />
                      )}
                      <View style={styles.suggestionText}>
                        <Text
                          style={[styles.suggestionTitle, { color: colorFor(candidate.type) }]}
                          numberOfLines={1}
                        >
                          {candidate.display}
                        </Text>
                        <Text style={[styles.suggestionSub, { color: colors.textSecondary }]} numberOfLines={1}>
                          {typeLabel(candidate.type)}
                          {candidate.subtitle ? ` · ${candidate.subtitle}` : ''}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
            </View>
          ) : null}

          {images.length > 0 ? (
            <View style={styles.imageRow}>
              {images.map((image, index) => (
                <View key={image.url} style={styles.imageThumbWrap}>
                  <Image source={{ uri: image.url }} style={styles.imageThumb} />
                  <Pressable
                    onPress={() => setImages((prev) => prev.filter((_, i) => i !== index))}
                    style={styles.imageRemove}
                    hitSlop={6}
                  >
                    <Ionicons name="close" size={12} color="#ffffff" />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          <VideoAttachmentCard attachment={video} />

          {poll ? <PollEditor draft={poll} onChange={setPoll} onRemove={() => setPoll(null)} /> : null}

          <View style={styles.toolbar}>
            <Pressable
              onPress={pickImages}
              disabled={images.length >= POST_MAX_IMAGES || poll !== null || video.draft !== null || uploading}
              style={styles.toolButton}
              hitSlop={6}
            >
              {uploading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons
                  name="image-outline"
                  size={20}
                  color={
                    images.length >= POST_MAX_IMAGES || poll !== null || video.draft !== null
                      ? colors.textMuted
                      : colors.primary
                  }
                />
              )}
            </Pressable>

            {video.enabled ? (
              <Pressable
                onPress={() => void video.pick()}
                disabled={images.length > 0 || poll !== null || video.draft !== null || uploading}
                style={styles.toolButton}
                hitSlop={6}
                accessibilityLabel={messages.posts.video.add}
              >
                <Ionicons
                  name="videocam-outline"
                  size={21}
                  color={
                    images.length > 0 || poll !== null || video.draft !== null ? colors.textMuted : colors.primary
                  }
                />
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => setPoll({ options: ['', ''], durationDays: 1 })}
              disabled={poll !== null || images.length > 0 || video.draft !== null}
              style={styles.toolButton}
              hitSlop={6}
            >
              <Ionicons
                name="stats-chart-outline"
                size={19}
                color={
                  poll !== null || images.length > 0 || video.draft !== null ? colors.textMuted : colors.primary
                }
              />
            </Pressable>

            <Text
              style={[
                styles.counter,
                { color: isOverLimit ? colors.error : colors.textSecondary, fontWeight: isOverLimit ? '700' : '400' },
              ]}
            >
              {length}/{POST_MAX_LENGTH}
            </Text>

            <Button
              title={parentPostId ? messages.posts.reply : messages.posts.share}
              size="sm"
              onPress={() => createMutation.mutate()}
              disabled={!canSubmit || uploading}
              loading={createMutation.isPending}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  body: {
    flex: 1,
    minWidth: 0,
  },
  input: {
    fontSize: FontSize.md,
    minHeight: 44,
    maxHeight: 140,
    paddingTop: Spacing.xs,
    textAlignVertical: 'top',
  },
  suggestions: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.xs,
    overflow: 'hidden',
  },
  suggestionScroll: {
    maxHeight: 200,
  },
  suggestionHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
  },
  suggestionHintText: {
    flexShrink: 1,
    fontSize: FontSize.sm,
  },
  suggestionLoading: {
    padding: Spacing.md,
    alignItems: 'center',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  suggestionImage: {
    width: 28,
    height: 28,
    borderRadius: BorderRadius.sm,
  },
  suggestionIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionText: {
    flex: 1,
    minWidth: 0,
  },
  suggestionTitle: {
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  suggestionSub: {
    fontSize: FontSize.xs,
  },
  imageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  imageThumbWrap: {
    position: 'relative',
  },
  imageThumb: {
    width: 72,
    height: 72,
    borderRadius: BorderRadius.md,
  },
  imageRemove: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: BorderRadius.full,
    padding: 3,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  toolButton: {
    padding: Spacing.xs,
  },
  counter: {
    marginLeft: 'auto',
    fontSize: FontSize.xs,
  },
});
