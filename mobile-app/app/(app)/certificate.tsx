import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { fetchDashboardSummary } from '@/src/api/auth';
import { downloadCertificatePdf } from '@/src/api/dashboard';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

export default function CertificateScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [downloading, setDownloading] = useState(false);

  const { data: summary, isLoading } = useQuery({
    queryKey: ['dashboardSummary'],
    queryFn: fetchDashboardSummary,
  });

  const enabled = !!(summary as { certificate?: { enabled?: boolean } })?.certificate?.enabled;
  const canExtend = !!(summary as { extension?: { enabled?: boolean } })?.extension?.enabled;

  const onDownload = async () => {
    setDownloading(true);
    try {
      const safe = (summary?.name || user?.name || 'certificate').replace(/\s+/g, '_');
      await downloadCertificatePdf(`${safe}_certificate.pdf`);
    } catch (e) {
      Alert.alert('Download', e instanceof Error ? e.message : 'Failed');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Screen>
      <Text style={styles.title}>Course certificate</Text>
      {isLoading ? (
        <Text style={styles.muted}>Loading…</Text>
      ) : (
        <>
          <Text style={styles.body}>
            {summary?.certificate_only
              ? 'Your course access has ended. Download your certificate or extend access to continue learning.'
              : 'Download your completion certificate as a PDF.'}
          </Text>
          {canExtend ? (
            <PrimaryButton
              title="Extend subscription"
              variant="secondary"
              onPress={() => router.push('/(app)/extend')}
              style={{ marginBottom: spacing.md }}
            />
          ) : null}
          <PrimaryButton
            title={downloading ? 'Preparing…' : 'Download PDF'}
            disabled={!enabled || downloading}
            onPress={() => void onDownload()}
          />
          {!enabled ? (
            <Text style={styles.hint}>Certificate is not enabled for your account yet.</Text>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '700', color: colors.slate, marginBottom: spacing.md },
  body: { color: colors.inkMuted, lineHeight: 22, marginBottom: spacing.lg },
  muted: { color: colors.inkMuted },
  hint: { marginTop: spacing.md, color: colors.inkFaint, fontSize: 13 },
});