import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '@/src/hooks/use-theme';
import { useLocale } from '@/src/hooks/use-locale';
import { resetPassword, requestPasswordReset } from '@/src/api/auth';
import { AuthScaffold } from '@/src/components/auth/AuthScaffold';
import { Input } from '@/src/components/common/Input';
import { Button } from '@/src/components/common/Button';
import { useToast } from '@/src/components/common/Toast';
import { Spacing } from '@/src/constants/theme';
import * as haptics from '@/src/utils/haptics';
import { SwipeBackEdge } from '@/src/components/common/SwipeBackEdge';

export default function ResetPasswordScreen() {
  const { colors } = useTheme();
  const { messages } = useLocale();
  const { showToast } = useToast();
  const t = messages.auth;
  const params = useLocalSearchParams<{ email?: string }>();

  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [errors, setErrors] = useState<{
    code?: string;
    newPassword?: string;
    confirmPassword?: string;
  }>({});

  const validate = (): boolean => {
    const newErrors: typeof errors = {};

    if (code.trim().length !== 6) {
      newErrors.code = t.resetPasswordCodeLengthError;
    }

    if (newPassword.length < 6) {
      newErrors.newPassword = t.resetPasswordPasswordLengthError;
    }

    if (newPassword !== confirmPassword) {
      newErrors.confirmPassword = t.resetPasswordPasswordMismatch;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleReset = async () => {
    if (!validate()) {
      haptics.warning();
      return;
    }

    setIsLoading(true);
    try {
      await resetPassword({
        token: code.trim(),
        newPassword,
      });
      haptics.success();
      showToast('success', t.resetPasswordSuccessTitle, t.resetPasswordSuccessDescription);
      setTimeout(() => router.replace('/(auth)/login'), 1200);
    } catch (error: unknown) {
      const axiosError = error as { response?: { data?: { message?: string } } };
      const message = axiosError.response?.data?.message || t.resetPasswordErrorDescription;
      haptics.error();
      showToast('error', t.resetPasswordErrorTitle, message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!params.email) return;

    setIsSendingCode(true);
    try {
      await requestPasswordReset({ email: params.email });
      haptics.success();
      showToast('success', t.forgotPasswordSuccessTitle, t.forgotPasswordSuccessDescription);
    } catch {
      haptics.error();
      showToast('error', t.forgotPasswordErrorTitle, t.forgotPasswordErrorDescription);
    } finally {
      setIsSendingCode(false);
    }
  };

  return (
    <SwipeBackEdge>
      <AuthScaffold
        title={t.resetPasswordTitle}
        subtitle={t.resetPasswordDescription}
        footer={
          <Button
            title={t.backToLogin}
            onPress={() => router.replace('/(auth)/login')}
            variant="ghost"
            textStyle={{ color: colors.text }}
            style={styles.back}
          />
        }
      >
        <Input
          size="lg"
          icon="key-outline"
          placeholder={t.resetPasswordCodeLabel}
          accessibilityLabel={t.resetPasswordCodeLabel}
          value={code}
          onChangeText={(text) => {
            const digits = text.replace(/[^0-9]/g, '').slice(0, 6);
            setCode(digits);
            if (errors.code) setErrors((prev) => ({ ...prev, code: undefined }));
          }}
          error={errors.code}
          keyboardType="number-pad"
          maxLength={6}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          returnKeyType="next"
        />

        <Input
          size="lg"
          icon="lock-closed-outline"
          placeholder={t.resetPasswordNewPasswordLabel}
          accessibilityLabel={t.resetPasswordNewPasswordLabel}
          value={newPassword}
          onChangeText={(text) => {
            setNewPassword(text);
            if (errors.newPassword) setErrors((prev) => ({ ...prev, newPassword: undefined }));
          }}
          error={errors.newPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="next"
        />

        <Input
          size="lg"
          icon="lock-closed-outline"
          placeholder={t.resetPasswordConfirmPasswordLabel}
          accessibilityLabel={t.resetPasswordConfirmPasswordLabel}
          value={confirmPassword}
          onChangeText={(text) => {
            setConfirmPassword(text);
            if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
          }}
          error={errors.confirmPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={handleReset}
        />

        <Button
          title={isLoading ? t.resetPasswordPending : t.resetPasswordButton}
          onPress={handleReset}
          loading={isLoading}
          disabled={isLoading}
          style={styles.submit}
          textStyle={styles.submitText}
          size="lg"
        />

        {params.email ? (
          <Button
            title={isSendingCode ? t.forgotPasswordSubmitPending : t.resetPasswordNewCode}
            onPress={handleResendCode}
            loading={isSendingCode}
            disabled={isSendingCode}
            variant="ghost"
            style={styles.resendButton}
          />
        ) : null}
      </AuthScaffold>
    </SwipeBackEdge>
  );
}

const styles = StyleSheet.create({
  submit: {
    height: 54,
    borderRadius: 16,
    marginTop: Spacing.xs,
  },
  submitText: {
    fontWeight: '700',
  },
  resendButton: {
    marginTop: Spacing.sm,
  },
  back: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
});
