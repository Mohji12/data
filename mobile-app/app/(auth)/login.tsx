import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FormField } from '@/src/components/FormField';
import { LoginHero } from '@/src/components/LoginHero';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

const PASSWORD_LEN = 8;

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const login = useAuthStore((s) => s.login);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    if (!email.trim() || !password) {
      Alert.alert('Missing fields', 'Enter email and password.');
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password);
      router.replace('/(app)/(tabs)/home');
    } catch (e) {
      Alert.alert('Sign in failed', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <ScrollView
        bounces={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scroll}
      >
        <LoginHero />

        <View style={[styles.formPanel, { paddingBottom: insets.bottom + spacing.lg }]}>
          <Text style={styles.kicker}>SIGN IN</Text>
          <Text style={styles.title}>Sign In</Text>
          <Text style={styles.subtitle}>Enter credentials to continue.</Text>

          {reason ? (
            <Text style={styles.notice}>Your session ended. Please sign in again.</Text>
          ) : null}

          <FormField
            label="Email or username"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="doctor@hospital.com"
          />
          <FormField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="8 characters"
            maxLength={PASSWORD_LEN}
          />

          <Link href="/(auth)/forgot-password" asChild>
            <Text style={styles.forgotLink}>Forgot password?</Text>
          </Link>

          <PrimaryButton
            title={loading ? 'Signing in…' : 'Sign In'}
            disabled={loading}
            onPress={() => void onSubmit()}
            style={styles.submit}
          />

          <Text style={styles.footer}>
            No account?{' '}
            <Link href="/(auth)/register/personal">
              <Text style={styles.footerLink}>Register →</Text>
            </Link>
          </Text>
          <Text style={styles.staffFooter}>
            Staff?{' '}
            <Link href="/(auth)/admin-login">
              <Text style={styles.footerLink}>Admin sign in</Text>
            </Link>
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.chalkWarm },
  scroll: { flexGrow: 1 },
  formPanel: {
    flex: 1,
    backgroundColor: colors.chalkWarm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    marginTop: -12,
  },
  kicker: {
    fontSize: 11,
    letterSpacing: 3,
    color: colors.inkFaint,
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.slate,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: colors.inkMuted,
    marginBottom: spacing.lg,
  },
  notice: { color: colors.blush, marginBottom: spacing.md, fontSize: 14 },
  forgotLink: {
    color: colors.mint,
    fontSize: 13,
    textAlign: 'right',
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
    fontWeight: '500',
  },
  submit: { marginTop: spacing.sm },
  footer: {
    textAlign: 'center',
    marginTop: spacing.lg,
    fontSize: 13,
    color: colors.inkMuted,
  },
  footerLink: { color: colors.mint, fontWeight: '600' },
  staffFooter: {
    textAlign: 'center',
    marginTop: spacing.sm,
    fontSize: 12,
    color: colors.inkFaint,
  },
});