import { useRouter, type Href } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

export function AdminTopBar() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const onSignOut = () => {
    Alert.alert('Sign out', 'Leave admin on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () =>
          void logout().then(() => router.replace('/(auth)/admin-login' as Href)),
      },
    ]);
  };

  return (
    <View style={styles.bar}>
      <View style={styles.barLeft}>
        <Text style={styles.barTitle}>Admin</Text>
        {user?.email ? (
          <Text style={styles.barUser} numberOfLines={1}>
            @{user.email}
          </Text>
        ) : null}
      </View>
      <Pressable
        style={({ pressed }) => [styles.signOut, pressed && styles.signOutPressed]}
        onPress={onSignOut}
        accessibilityRole="button"
        accessibilityLabel="Sign out"
      >
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.monitorCard,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  barLeft: { flex: 1, minWidth: 0 },
  barTitle: { fontSize: 15, fontWeight: '700', color: colors.chalkOnDark },
  barUser: { fontSize: 11, color: colors.chalkMutedOnDark, marginTop: 2 },
  signOut: {
    borderWidth: 1,
    borderColor: 'rgba(196,92,92,0.55)',
    backgroundColor: 'rgba(196,92,92,0.15)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 4,
  },
  signOutPressed: { opacity: 0.85 },
  signOutText: { color: colors.blush, fontSize: 13, fontWeight: '700' },
});