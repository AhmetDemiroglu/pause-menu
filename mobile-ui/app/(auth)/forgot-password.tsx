import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { requestPasswordReset } from '@/src/api/auth';
import { AuthScaffold } from '@/src/components/auth/AuthScaffold';
import { Input } from '@/src/components/common/Input';
import { Button } from '@/src/components/common/Button';
import { useToast } from '@/src/components/common/Toast';
import { FontSize, Spacing } from '@/src/constants/theme';
import * as haptics from '@/src/utils/haptics';
import { SwipeBackEdge } from '@/src/components/common/SwipeBackEdge';

export default function ForgotPasswordScreen() {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { showToast } = useToast();
  const t = messages.auth;

  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async () => {
    if (!email.trim()) {
      haptics.warning();
      showToast('error', t.forgotPasswordErrorTitle, t.forgotPasswordEmailRequired);
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      haptics.warning();
      showToast('error', t.forgotPasswordErrorTitle, t.forgotPasswordEmailInvalid);
      return;
    }

    setIsLoading(true);
    try {
      await requestPasswordReset({ email: email.trim() });
      haptics.success();
      setSent(true);
    } catch (error: unknown) {
      const axiosError = error as { response?: { data?: { message?: string } } };
      const message = axiosError.response?.data?.message || t.forgotPasswordErrorDescription;
      haptics.error();
      showToast('error', t.forgotPasswordErrorTitle, message);
    } finally {
      setIsLoading(false);
    }
  };

  if (sent) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <View style={styles.successContainer}>
          <Text style={[styles.successTitle, { color: colors.success }]}>
            {t.forgotPasswordSuccessTitle}
          </Text>
          <Text style={[styles.successDescription, { color: colors.textSecondary }]}>
            {t.forgotPasswordSuccessDescription}
          </Text>
          <Button
            title={t.resetPasswordTitle}
            onPress={() =>
              router.push({
                pathname: '/(auth)/reset-password',
                params: { email: email.trim() },
              })
            }
            variant="primary"
            size="lg"
            style={styles.actionButton}
          />
          <Link href="/(auth)/login" asChild>
            <Text style={StyleSheet.flatten([styles.backLink, { color: colors.primary }])}>{t.backToLogin}</Text>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SwipeBackEdge>
      <AuthScaffold
        title={t.forgotPasswordTitle}
        subtitle={t.forgotPasswordCardDescription}
        footer={
          <Link href="/(auth)/login" asChild>
            <Text style={StyleSheet.flatten([styles.backLink, { color: colors.text }])}>{t.backToLogin}</Text>
          </Link>
        }
      >
        <Input
          size="lg"
          icon="mail-outline"
          placeholder={t.forgotPasswordEmailLabel}
          accessibilityLabel={t.forgotPasswordEmailLabel}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="done"
          onSubmitEditing={handleSubmit}
        />

        <Button
          title={isLoading ? t.forgotPasswordSubmitPending : t.forgotPasswordSubmit}
          onPress={handleSubmit}
          loading={isLoading}
          disabled={isLoading}
          style={styles.submit}
          textStyle={styles.submitText}
          size="lg"
        />
      </AuthScaffold>
    </SwipeBackEdge>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  submit: {
    height: 54,
    borderRadius: 16,
    marginTop: Spacing.xs,
  },
  submitText: {
    fontWeight: '700',
  },
  backLink: {
    fontSize: FontSize.md,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: Spacing.xl,
    marginBottom: Spacing.md,
  },
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xxl,
  },
  successTitle: {
    fontSize: FontSize.xxl,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  successDescription: {
    fontSize: FontSize.md,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: Spacing.xxl,
  },
  actionButton: {
    minWidth: 200,
  },
});
