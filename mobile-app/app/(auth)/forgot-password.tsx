import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { requestPasswordOtp, resetPasswordWithOtp } from '@/src/api/password';
import { FormField } from '@/src/components/FormField';
import { LoginHero } from '@/src/components/LoginHero';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { colors, spacing } from '@/src/constants/theme';

const PASSWORD_LEN = 8;

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'verify'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  const requestOtp = async () => {
    if (!email.trim()) {
      Alert.alert('Email', 'Enter your registered email.');
      return;
    }
    setLoading(true);
    try {
      const res = await requestPasswordOtp(email);
      Alert.alert('Sent', res.message || 'Verification code sent.');
      setStep('verify');
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Could not send code.');
    } finally {
      setLoading(false);
    }
  };

  const reset = async () => {
    if (password.length !== PASSWORD_LEN) {
      Alert.alert('Password', `Password must be exactly ${PASSWORD_LEN} characters.`);
      return;
    }
    if (password !== confirm) {
      Alert.alert('Password', 'Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await resetPasswordWithOtp(email, otp, password);
      Alert.alert('Done', res.message || 'Password updated.', [
        { text: 'Sign in', onPress: () => router.replace('/(auth)/login') },
      ]);
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Could not reset.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.root}>
      <LoginHero />
      <View style={styles.panel}>
        <Text style={styles.kicker}>RESET</Text>
        <Text style={styles.title}>Reset password</Text>
        <Text style={styles.sub}>
          {step === 'email'
            ? 'We will email a one-time verification code.'
            : `Enter the code sent to ${email}`}
        </Text>

        {step === 'email' ? (
          <>
            <FormField
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <PrimaryButton title={loading ? 'Sending…' : 'Send code'} disabled={loading} onPress={() => void requestOtp()} />
          </>
        ) : (
          <>
            <FormField label="OTP code" value={otp} onChangeText={setOtp} keyboardType="number-pad" />
            <FormField label="New password (8 chars)" value={password} onChangeText={setPassword} secureTextEntry maxLength={8} />
            <FormField label="Confirm password" value={confirm} onChangeText={setConfirm} secureTextEntry maxLength={8} />
            <PrimaryButton title={loading ? 'Saving…' : 'Update password'} disabled={loading} onPress={() => void reset()} />
          </>
        )}

        <Link href="/(auth)/login" asChild>
          <Text style={styles.back}>← Back to sign in</Text>
        </Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.chalkWarm },
  panel: { flex: 1, padding: spacing.lg, marginTop: -12, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  kicker: { fontSize: 11, letterSpacing: 3, color: colors.inkFaint },
  title: { fontSize: 28, fontWeight: '800', color: colors.slate },
  sub: { color: colors.inkMuted, marginBottom: spacing.md, marginTop: 4 },
  back: { color: colors.mint, marginTop: spacing.xl, textAlign: 'center', fontWeight: '600' },
});