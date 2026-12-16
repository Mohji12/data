import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  fetchBatches,
  fetchPackages,
  uploadRegistrationDocument,
} from '@/src/api/registration';
import { isRegistrationExcludedBatch } from '@/src/constants/batches';
import { FormField } from '@/src/components/FormField';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useRegisterFormStore } from '@/src/store/registerForm';

export default function RegisterProfessionalScreen() {
  const router = useRouter();
  const { form, patch, setField } = useRegisterFormStore();

  const { data: batches } = useQuery({
    queryKey: ['regBatches'],
    queryFn: fetchBatches,
  });

  const availableBatches = useMemo(
    () => (batches || []).filter((b) => !isRegistrationExcludedBatch({ slug: b.slug, title: b.title })),
    [batches],
  );

  const selectedBatch = availableBatches.find((b) => b.slug === form.batch_slug);

  const countryId = parseInt(form.country_id, 10);
  const { data: packages } = useQuery({
    queryKey: ['regPackages', form.batch_slug, form.country_id, form.registration_type],
    enabled: !!form.batch_slug && Number.isFinite(countryId),
    queryFn: () =>
      fetchPackages({
        batch_slug: form.batch_slug,
        country_id: countryId,
        registration_type: form.registration_type,
      }),
  });

  const packageList = packages || [];

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    try {
      const uploaded = await uploadRegistrationDocument(
        asset.uri,
        asset.name || 'document.jpg',
        asset.mimeType || 'application/octet-stream',
      );
      setField('document_file', uploaded.filename);
      Alert.alert('Uploaded', 'Document attached.');
    } catch (e) {
      Alert.alert('Upload failed', e instanceof Error ? e.message : 'Try again.');
    }
  };

  const onContinue = () => {
    if (!form.batch_slug || !form.hospital || !form.state || !form.city || !form.pin_code) {
      Alert.alert('Required', 'Enter batch, hospital, and address details.');
      return;
    }
    if (selectedBatch?.requires_document && !form.document_file) {
      Alert.alert('Document', 'Upload your registration certificate.');
      return;
    }
    if (packageList.length > 0 && !form.package_id) {
      Alert.alert('Package', 'Select a course package.');
      return;
    }
    router.push('/(auth)/register/payment');
  };

  return (
    <Screen>
      <Text style={styles.step}>Step 2 of 3</Text>
      <Text style={styles.sub}>Course & professional details</Text>

      <Text style={styles.label}>Batch / course</Text>
      <View style={styles.batchList}>
        {availableBatches.map((b) => (
          <Pressable
            key={b.slug}
            onPress={() => patch({ batch_slug: b.slug, package_id: '' })}
            style={[styles.batchItem, form.batch_slug === b.slug && styles.batchOn]}
          >
            <Text style={[styles.batchText, form.batch_slug === b.slug && styles.batchTextOn]}>
              {b.title}
            </Text>
          </Pressable>
        ))}
      </View>

      <FormField label="Hospital" value={form.hospital} onChangeText={(v) => setField('hospital', v)} />
      <FormField label="State" value={form.state} onChangeText={(v) => setField('state', v)} />
      <FormField label="City" value={form.city} onChangeText={(v) => setField('city', v)} />
      <FormField label="PIN code" value={form.pin_code} onChangeText={(v) => setField('pin_code', v)} />
      <FormField
        label="Qualification (optional)"
        value={form.qualification}
        onChangeText={(v) => setField('qualification', v)}
      />
      <FormField
        label="Speciality (optional)"
        value={form.speciality}
        onChangeText={(v) => setField('speciality', v)}
      />

      {selectedBatch?.requires_document ? (
        <View style={styles.docBlock}>
          <Text style={styles.label}>Registration certificate</Text>
          <PrimaryButton
            variant="secondary"
            title={form.document_file ? 'Document attached' : 'Upload document'}
            onPress={() => void pickDocument()}
          />
        </View>
      ) : null}

      {packageList.length > 0 ? (
        <>
          <Text style={styles.label}>Package</Text>
          {packageList.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => setField('package_id', String(p.id))}
              style={[styles.pkg, form.package_id === String(p.id) && styles.pkgOn]}
            >
              <Text style={styles.pkgName}>{p.name}</Text>
              <Text style={styles.pkgAmt}>
                ₹{p.total_amount.toLocaleString()} {p.duration_months ? `· ${p.duration_months} mo` : ''}
              </Text>
            </Pressable>
          ))}
        </>
      ) : null}

      <PrimaryButton title="Continue to payment" onPress={onContinue} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { fontSize: 11, color: colors.inkMuted, letterSpacing: 1 },
  sub: { fontSize: 20, fontWeight: '600', color: colors.slate, marginBottom: spacing.md },
  label: {
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.inkMuted,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  batchList: { gap: spacing.sm },
  batchItem: {
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    borderRadius: 4,
    backgroundColor: colors.chalk,
  },
  batchOn: { backgroundColor: colors.slate, borderColor: colors.slate },
  batchText: { color: colors.slate, fontWeight: '500' },
  batchTextOn: { color: colors.chalk },
  docBlock: { marginVertical: spacing.md },
  pkg: {
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    borderRadius: 4,
    marginBottom: spacing.sm,
    backgroundColor: colors.chalk,
  },
  pkgOn: { borderColor: colors.mint, backgroundColor: '#eef8f6' },
  pkgName: { fontWeight: '600', color: colors.slate },
  pkgAmt: { color: colors.inkMuted, marginTop: 4 },
});