import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { fetchPayments } from '@/src/api/dashboard';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';

export default function PaymentsScreen() {
  const { data, isLoading } = useQuery({
    queryKey: ['payments'],
    queryFn: fetchPayments,
  });

  const rows = Array.isArray(data) ? data : data?.items || [];

  return (
    <Screen>
      <Text style={styles.title}>Payment history</Text>
      {isLoading ? (
        <ActivityIndicator color={colors.mint} />
      ) : rows.length === 0 ? (
        <Text style={styles.muted}>No payments recorded.</Text>
      ) : (
        rows.map((p, i) => (
          <View key={p.id ?? i} style={styles.row}>
            <Text style={styles.pkg}>{p.package_type || 'Payment'}</Text>
            <Text style={styles.meta}>
              {p.payment_date || '—'} · {p.payment_status || '—'}
            </Text>
            {p.amount != null ? (
              <Text style={styles.amt}>
                {p.currency_name || 'INR'} {p.amount}
              </Text>
            ) : null}
          </View>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '700', color: colors.slate, marginBottom: spacing.lg },
  row: {
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  pkg: { fontWeight: '600', color: colors.slate },
  meta: { fontSize: 12, color: colors.inkMuted, marginTop: 4 },
  amt: { marginTop: 4, color: colors.mint, fontWeight: '600' },
  muted: { color: colors.inkMuted },
});