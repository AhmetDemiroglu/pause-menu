import React from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthWall } from './AuthWall';
import { BrandWordmark } from '@/src/components/brand/BrandWordmark';
import { BRAND_INK } from '@/src/components/brand/logo-paths';
import { useTheme } from '@/src/hooks/use-theme';
import { FontSize, Spacing } from '@/src/constants/theme';

interface AuthScaffoldProps {
  /** Logonun altindaki baslik. Verilmezse yalniz alt metin gorunur (giris ekrani). */
  title?: string;
  subtitle?: string;
  /** Alt metnin altindaki ek satir (giris ekraninda site sayaclari). */
  meta?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * Giris, kayit ve sifre ekranlarinin ortak iskeleti: ustte kayan kapaklar, altinda duz koyu zeminde logo
 * ve form. Form ekranin altina yaslanir (basparmak mesafesi); klavye acilinca odaktaki alan gorunur kalir.
 */
export function AuthScaffold({ title, subtitle, meta, children, footer }: AuthScaffoldProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const wallHeight = Math.round(height * (height < 720 ? 0.4 : 0.52));

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <AuthWall height={wallHeight} />
      <KeyboardAwareScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.round(wallHeight * 0.5), paddingBottom: insets.bottom + Spacing.md },
        ]}
        bottomOffset={Spacing.xxl}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <View style={styles.header}>
          <BrandWordmark width={236} />
          {title ? <Text style={[styles.title, { color: colors.text }]}>{title}</Text> : null}
          {subtitle ? (
            <Text style={[title ? styles.subtitle : styles.tagline, { color: title ? colors.textSecondary : colors.text }]}>{subtitle}</Text>
          ) : null}
          {meta}
        </View>
        {children}
        {footer}
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BRAND_INK,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.xxl,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: Spacing.xxl,
  },
  title: {
    fontSize: FontSize.xxl,
    fontWeight: '700',
    marginTop: Spacing.lg,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: FontSize.md,
    lineHeight: 20,
    marginTop: Spacing.xs,
    textAlign: 'center',
  },
  tagline: {
    fontSize: FontSize.lg,
    lineHeight: 22,
    marginTop: Spacing.md,
    textAlign: 'center',
  },
});
