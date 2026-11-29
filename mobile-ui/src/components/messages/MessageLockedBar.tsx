import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { unblockUser } from '@/src/api/social';
import { useToast } from '@/src/components/common/Toast';
import { BorderRadius, FontSize, Spacing } from '@/src/constants/theme';
import { useLocale } from '@/src/hooks/use-locale';
import { useTheme } from '@/src/hooks/use-theme';
import type { MessagePartnerState } from '@/src/models/message';

interface MessageLockedBarProps {
  username: string;
  state: Exclude<MessagePartnerState, 'open'>;
}

/** Yazilamayan sohbette mesaj kutusunun yerini alir: sebebi soyler, engeli ben koyduysam kaldirtir. */
export function MessageLockedBar({ username, state }: MessageLockedBarProps) {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const t = messages.messages.locked;

  const unblock = useMutation({
    mutationFn: () => unblockUser(username),
    onSuccess: () => {
      showToast('success', messages.profile.header.unblockSuccess);
      queryClient.invalidateQueries({ queryKey: ['messagePartner', username] });
      queryClient.invalidateQueries({ queryKey: ['publicProfile', username] });
      queryClient.invalidateQueries({ queryKey: ['blockedUsers'] });
    },
    onError: () => showToast('error', messages.profile.header.unblockError),
  });

  const hint = state === 'blockedMe' ? t.blockedMeHint : state === 'blockedByMe' ? t.blockedByMeHint : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
      <Ionicons name="lock-closed-outline" size={18} color={colors.textMuted} />
      <View style={styles.texts}>
        <Text style={[styles.title, { color: colors.text }]}>{t[state]}</Text>
        {hint ? <Text style={[styles.hint, { color: colors.textSecondary }]}>{hint}</Text> : null}
      </View>
      {state === 'blockedByMe' ? (
        <TouchableOpacity
          style={[styles.button, { borderColor: colors.border }]}
          onPress={() => unblock.mutate()}
          disabled={unblock.isPending}
        >
          <Text style={[styles.buttonText, { color: colors.text }]}>{t.unblock}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  texts: { flex: 1, gap: 2 },
  title: { fontSize: FontSize.sm, fontWeight: '600' },
  hint: { fontSize: FontSize.xs, lineHeight: 16 },
  button: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  buttonText: { fontSize: FontSize.sm, fontWeight: '600' },
});
