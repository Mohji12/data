import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchProfile } from '@/src/api/dashboard';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

export default function ProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const { data: profile } = useQuery({
    queryKey: ['dashboardProfile'],
    queryFn: fetchProfile,
  });

  const onLogout = () => {
    Alert.alert('Sign out', 'Leave this account on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => void logout().then(() => router.replace('/(auth)/login')),
      },
    ]);
  };

  return (
    <Screen>
      <View style={styles.card}>
        <Text style={styles.name}>{profile?.name || user?.name}</Text>
        <Text style={styles.email}>{profile?.email || user?.email}</Text>
        <Text style={styles.course}>{profile?.subscription || user?.course}</Text>
        {profile?.hospital ? <Text style={styles.meta}>{profile.hospital}</Text> : null}
      </View>

      <MenuLink label="Edit profile" onPress={() => router.push('/(app)/profile-edit')} />
      <MenuLink label="Payments" onPress={() => router.push('/(app)/payments')} />
      <MenuLink label="Extend subscription" onPress={() => router.push('/(app)/extend')} />
      <MenuLink label="Certificate" onPress={() => router.push('/(app)/certificate')} />

      <PrimaryButton title="Sign out" variant="secondary" onPress={onLogout} style={{ marginTop: spacing.xl }} />
    </Screen>
  );
}

function MenuLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.menu} onPress={onPress}>
      <Text style={styles.menuLabel}>{label}</Text>
      <Text style={styles.menuArrow}>→</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    borderRadius: 6,
    marginBottom: spacing.lg,
  },
  name: { fontSize: 20, fontWeight: '700', color: colors.slate },
  email: { color: colors.inkMuted, marginTop: 4 },
  course: { color: colors.mint, marginTop: spacing.sm, fontWeight: '500' },
  meta: { color: colors.inkMuted, marginTop: 4, fontSize: 14 },
  menu: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuLabel: { fontSize: 16, color: colors.slate },
  menuArrow: { color: colors.mint },
});