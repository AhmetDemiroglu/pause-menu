import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { register as registerApi } from '@/src/api/auth';
import { Input } from '@/src/components/common/Input';
import { Button } from '@/src/components/common/Button';
import { AuthScaffold } from '@/src/components/auth/AuthScaffold';
import { SocialAuthButtons } from '@/src/components/auth/SocialAuthButtons';
import { useToast } from '@/src/components/common/Toast';
import { FontSize, Spacing } from '@/src/constants/theme';
import * as haptics from '@/src/utils/haptics';
import { SwipeBackEdge } from '@/src/components/common/SwipeBackEdge';

export default function RegisterScreen() {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { showToast } = useToast();
  const t = messages.auth;

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errors, setErrors] = useState<{ username?: string; email?: string; password?: string }>(
    {},
  );

  const validate = (): boolean => {
    const newErrors: typeof errors = {};

    if (username.trim().length < 3) {
      newErrors.username = t.registerUsernameMin;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim()) {
      newErrors.email = t.registerEmailRequired;
    } else if (!emailRegex.test(email.trim())) {
      newErrors.email = t.registerEmailInvalid;
    }

    if (password.length < 6) {
      newErrors.password = t.registerPasswordMin;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleRegister = async () => {
    if (!validate()) {
      haptics.warning();
      return;
    }

    setIsLoading(true);
    try {
      await registerApi({
        username: username.trim(),
        email: email.trim(),
        password,
      });
      haptics.success();
      setSuccess(true);
    } catch (error: unknown) {
      const axiosError = error as { response?: { data?: { message?: string } } };
      const message = axiosError.response?.data?.message || t.registerErrorDescription;
      haptics.error();
      showToast('error', t.registerErrorTitle, message);
    } finally {
      setIsLoading(false);
    }
  };

  if (success) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <View style={styles.successContainer}>
          <Text style={[styles.successTitle, { color: colors.success }]}>
            {t.registrationSuccessTitle}
          </Text>
          <Text style={[styles.successDescription, { color: colors.textSecondary }]}>
            {t.registrationSuccessDescription}
          </Text>
          <Button
            title={t.backToLogin}
            onPress={() => router.replace('/(auth)/login')}
            variant="primary"
            size="lg"
            style={styles.backButton}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SwipeBackEdge>
      <AuthScaffold
        title={t.registerCreateTitle}
        subtitle={t.registerSubtitle}
        footer={
          <View style={styles.footer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>{t.registerHaveAccount} </Text>
            <Link href="/(auth)/login" asChild>
              <Text style={StyleSheet.flatten([styles.footerLink, { color: colors.text }])}>{t.loginTitle}</Text>
            </Link>
          </View>
        }
      >
        <Input
          size="lg"
          icon="person-outline"
          placeholder={t.registerUsernameLabel}
          accessibilityLabel={t.registerUsernameLabel}
          value={username}
          onChangeText={(text) => {
            setUsername(text);
            if (errors.username) setErrors((prev) => ({ ...prev, username: undefined }));
          }}
          error={errors.username}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          textContentType="username"
          returnKeyType="next"
        />

        <Input
          size="lg"
          icon="mail-outline"
          placeholder={t.registerEmailLabel}
          accessibilityLabel={t.registerEmailLabel}
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
          }}
          error={errors.email}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="next"
        />

        <Input
          size="lg"
          icon="lock-closed-outline"
          placeholder={t.registerPasswordLabel}
          accessibilityLabel={t.registerPasswordLabel}
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={errors.password}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={handleRegister}
        />

        <Button
          title={isLoading ? t.registerSubmitPending : t.registerTitle}
          onPress={handleRegister}
          loading={isLoading}
          disabled={isLoading}
          style={styles.submit}
          textStyle={styles.submitText}
          size="lg"
        />

        <SocialAuthButtons />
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
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.xl,
    marginBottom: Spacing.md,
  },
  footerText: {
    fontSize: FontSize.md,
  },
  footerLink: {
    fontSize: FontSize.md,
    fontWeight: '600',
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
  backButton: {
    minWidth: 200,
  },
});
