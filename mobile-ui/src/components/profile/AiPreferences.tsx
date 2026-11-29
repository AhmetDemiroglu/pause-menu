import React from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { updateAiPreferences } from '@/src/api/profile';
import { useToast } from '@/src/components/common/Toast';
import { BorderRadius, FontSize, Spacing } from '@/src/constants/theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import { AiInteractionLevel, type AiPreferencesDto, type Profile } from '@/src/models/profile';

const MUTATION_KEY = ['ai-preferences'];

/**
 * Acik AI etkilesiminin ayrintilari: botlar ne zaman mesaj atar, ne zaman yanit verir, takip ve
 * begeni izni. Secim aninda gorunur, sunucu reddederse eski haline doner.
 */
export function AiPreferences({ profile }: { profile: Profile }) {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const m = messages.ai;

  const { mutate } = useMutation({
    mutationKey: MUTATION_KEY,
    mutationFn: updateAiPreferences,
    // Art arda secimler siradan gider; ara yanit sonraki secimi ezmesin.
    scope: { id: 'ai-preferences' },
    onMutate: async (change: AiPreferencesDto) => {
      await queryClient.cancelQueries({ queryKey: ['myProfile'] });
      const previous = queryClient.getQueryData<Profile>(['myProfile']);
      queryClient.setQueryData<Profile>(['myProfile'], (old) =>
        old
          ? {
              ...old,
              aiMessageLevel: change.messageLevel ?? old.aiMessageLevel,
              aiReplyLevel: change.replyLevel ?? old.aiReplyLevel,
              aiFollowEnabled: change.allowFollow ?? old.aiFollowEnabled,
              aiLikeEnabled: change.allowLike ?? old.aiLikeEnabled,
            }
          : old,
      );
      return { previous };
    },
    onSuccess: () => showToast('success', m.prefSaved),
    onError: (_error, _change, context) => {
      if (context?.previous) queryClient.setQueryData(['myProfile'], context.previous);
      showToast('error', m.updateError);
    },
    onSettled: () => {
      // Sirada baska secim varsa tazeleme ona birakilir.
      if (queryClient.isMutating({ mutationKey: MUTATION_KEY }) > 1) return;
      void queryClient.invalidateQueries({ queryKey: ['myProfile'] });
    },
  });

  // Sunucu bu alanlari henuz dondurmuyorsa (yayin sirasi) bolum cizilmez.
  if (profile.aiMessageLevel == null || profile.aiReplyLevel == null) return null;

  const levels = [
    { value: AiInteractionLevel.Anytime, label: m.levelAnytime },
    { value: AiInteractionLevel.OnlyWhenIStart, label: m.levelOnlyWhenIStart },
    { value: AiInteractionLevel.Off, label: m.levelOff },
  ];

  const channels = [
    {
      key: 'messages',
      title: m.prefMessagesTitle,
      value: profile.aiMessageLevel,
      onlyHint: m.messagesOnlyHint,
      offHint: m.messagesOffHint,
      save: (level: AiInteractionLevel) => mutate({ messageLevel: level }),
    },
    {
      key: 'replies',
      title: m.prefRepliesTitle,
      value: profile.aiReplyLevel,
      onlyHint: m.repliesOnlyHint,
      offHint: m.repliesOffHint,
      save: (level: AiInteractionLevel) => mutate({ replyLevel: level }),
    },
  ];

  const toggles = [
    { key: 'follow', label: m.prefFollow, value: profile.aiFollowEnabled === true, save: (next: boolean) => mutate({ allowFollow: next }) },
    { key: 'like', label: m.prefLike, value: profile.aiLikeEnabled === true, save: (next: boolean) => mutate({ allowLike: next }) },
  ];

  return (
    <View style={[styles.container, { borderTopColor: colors.border }]}>
      {channels.map((channel) => (
        <View key={channel.key}>
          <Text style={[styles.label, { color: colors.text }]}>{channel.title}</Text>
          <View style={styles.optionsRow} accessibilityRole="radiogroup">
            {levels.map((level) => {
              const selected = channel.value === level.value;
              return (
                <TouchableOpacity
                  key={level.value}
                  style={[
                    styles.option,
                    {
                      backgroundColor: selected ? colors.primary : colors.surfaceHighlight,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => {
                    if (!selected) channel.save(level.value);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${channel.title} ${level.label}`}
                >
                  <Text
                    numberOfLines={2}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    style={[styles.optionText, { color: selected ? '#ffffff' : colors.text }]}
                  >
                    {level.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {channel.value === AiInteractionLevel.Anytime ? null : (
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              {channel.value === AiInteractionLevel.Off ? channel.offHint : channel.onlyHint}
            </Text>
          )}
        </View>
      ))}

      <View style={styles.toggles}>
        {toggles.map((toggle) => (
          <View key={toggle.key} style={styles.toggleRow}>
            <Text style={[styles.toggleLabel, { color: colors.text }]}>{toggle.label}</Text>
            <Switch
              value={toggle.value}
              onValueChange={toggle.save}
              trackColor={{ true: colors.primary, false: colors.border }}
              accessibilityLabel={toggle.label}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.lg,
  },
  label: { fontSize: FontSize.sm, fontWeight: '500', lineHeight: 18, marginBottom: Spacing.sm },
  optionsRow: { flexDirection: 'row', gap: Spacing.sm },
  option: {
    flex: 1,
    minHeight: 52,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: { fontSize: FontSize.sm, fontWeight: '600', lineHeight: 17, textAlign: 'center' },
  hint: { fontSize: FontSize.xs, lineHeight: 16, marginTop: Spacing.sm },
  toggles: { gap: Spacing.sm },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  toggleLabel: { flex: 1, fontSize: FontSize.sm, lineHeight: 18 },
});
