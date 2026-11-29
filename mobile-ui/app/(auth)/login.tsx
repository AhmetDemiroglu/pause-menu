import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useAuth } from '@/src/hooks/use-auth';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { login as loginApi } from '@/src/api/auth';
import { Input } from '@/src/components/common/Input';
import { Button } from '@/src/components/common/Button';
import { AuthScaffold } from '@/src/components/auth/AuthScaffold';
import { AuthStats } from '@/src/components/auth/AuthStats';
import { SocialAuthButtons } from '@/src/components/auth/SocialAuthButtons';
import { useToast } from '@/src/components/common/Toast';
import { FontSize, Spacing } from '@/src/constants/theme';
import * as haptics from '@/src/utils/haptics';
import { setGuestSession } from '@/src/utils/guest-session';

export default function LoginScreen() {
  const { login } = useAuth();
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { showToast } = useToast();
  const t = messages.auth;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async () => {
    if (!email.trim()) {
      haptics.warning();
      showToast('error', t.loginErrorTitle, t.validation.emailOrUsernameRequired);
      return;
    }
    if (!password.trim()) {
      haptics.warning();
      showToast('error', t.loginErrorTitle, t.validation.passwordRequired);
      return;
    }

    setIsLoading(true);
    try {
      const response = await loginApi({ email: email.trim(), password });
      await login(response.data);
      haptics.success();
      showToast('success', t.loginSuccess);
      router.replace('/(tabs)');
    } catch (error: unknown) {
      const axiosError = error as { response?: { data?: { message?: string } } };
      const message = axiosError.response?.data?.message || t.loginDefaultError;
      haptics.error();
      showToast('error', t.loginErrorTitle, message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGuest = () => {
    haptics.impactLight();
    const gw = messages.guestWelcome;
    showToast('info', gw.title, gw.message);
    setGuestSession(true);
    router.replace('/(tabs)');
  };

  return (
    <AuthScaffold
      subtitle={t.tagline}
      meta={<AuthStats />}
      footer={
        <>
          <View style={styles.footer}>
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>{t.noAccount} </Text>
            <Link href="/(auth)/register" asChild>
              <Text style={StyleSheet.flatten([styles.footerLink, { color: colors.text }])}>{t.createAccount}</Text>
            </Link>
          </View>
          <Button
            title={messages.guestWelcome.continue}
            onPress={handleGuest}
            variant="ghost"
            size="md"
            textStyle={{ color: colors.textSecondary }}
          />
        </>
      }
    >
      <Input
        size="lg"
        icon="mail-outline"
        placeholder={t.loginEmailLabel}
        accessibilityLabel={t.loginEmailLabel}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        keyboardType="email-address"
        textContentType="username"
        returnKeyType="next"
      />

      <Input
        size="lg"
        icon="lock-closed-outline"
        placeholder={t.passwordLabel}
        accessibilityLabel={t.passwordLabel}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="done"
        onSubmitEditing={handleLogin}
      />

      <Link href="/(auth)/forgot-password" asChild>
        <Text style={StyleSheet.flatten([styles.forgotPassword, { color: colors.textSecondary }])}>{t.forgotPassword}</Text>
      </Link>

      <Button
        title={isLoading ? t.loginPending : t.loginTitle}
        onPress={handleLogin}
        loading={isLoading}
        disabled={isLoading}
        style={styles.submit}
        textStyle={styles.submitText}
        size="lg"
      />

      <SocialAuthButtons />
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  forgotPassword: {
    fontSize: FontSize.md,
    textAlign: 'right',
    marginBottom: Spacing.lg,
  },
  submit: {
    height: 54,
    borderRadius: 16,
  },
  submitText: {
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.xl,
    marginBottom: Spacing.xs,
  },
  footerText: {
    fontSize: FontSize.md,
  },
  footerLink: {
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});
