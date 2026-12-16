import { Link, useRouter, type Href } from 'expo-router';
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

export default function AdminLoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const loginAsAdmin = useAuthStore((s) => s.loginAsAdmin);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const onSubmit = async () => {
    if (!username.trim() || !password) {
      Alert.alert('Missing fields', 'Enter username and password.');
      return;
    }
    setLoading(true);
    try {
      await loginAsAdmin(username, password);
      router.replace('/(admin)/(tabs)' as Href);
    } catch (e) {
      Alert.alert('Sign in failed', e instanceof Error ? e.message : 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        bounces={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scroll}
      >
        <LoginHero />

        <View style={[styles.formPanel, { paddingBottom: insets.bottom + spacing.lg }]}>
          <Text style={styles.kicker}>STAFF ACCESS</Text>
          <Text style={styles.title}>Admin sign in</Text>
          <Text style={styles.subtitle}>Use your admin username and password — not student email.</Text>

          <FormField
            label="Username"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <FormField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          <PrimaryButton
            title={loading ? 'Signing in…' : 'Sign in'}
            disabled={loading}
            onPress={() => void onSubmit()}
            style={styles.submit}
          />

          <Text style={styles.footer}>
            <Link href="/(auth)/login">
              <Text style={styles.footerLink}>Student login →</Text>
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
    color: colors.mint,
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.slate,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: colors.inkMuted,
    marginBottom: spacing.lg,
  },
  submit: { marginTop: spacing.md },
  footer: {
    textAlign: 'center',
    marginTop: spacing.lg,
    fontSize: 13,
    color: colors.inkMuted,
  },
  footerLink: { color: colors.mint, fontWeight: '600' },
});