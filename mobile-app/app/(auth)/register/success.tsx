import { useRouter } from 'expo-router';
import { StyleSheet, Text } from 'react-native';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useRegisterFormStore } from '@/src/store/registerForm';

export default function RegisterSuccessScreen() {
  const router = useRouter();
  const reset = useRegisterFormStore((s) => s.reset);
  const registrationId = useRegisterFormStore((s) => s.registrationId);

  const goLogin = () => {
    reset();
    router.replace('/(auth)/login');
  };

  return (
    <Screen>
      <Text style={styles.title}>Registration complete</Text>
      <Text style={styles.body}>
        Thank you — your payment was received
        {registrationId ? ` (reference #${registrationId})` : ''}. Sign in with your email and
        password to access the dashboard.
      </Text>
      <PrimaryButton title="Sign in" onPress={goLogin} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: '700', color: colors.slate, marginBottom: spacing.md },
  body: { fontSize: 16, lineHeight: 24, color: colors.inkMuted, marginBottom: spacing.xl },
});