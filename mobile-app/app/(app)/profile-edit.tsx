import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchProfile, updateProfile, type DashboardProfile } from '@/src/api/dashboard';
import { fetchCountries } from '@/src/api/registration';
import { FormField } from '@/src/components/FormField';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';

type FormState = {
  title: string;
  name: string;
  contact_number: string;
  hospital: string;
  qualification: string;
  speciality: string;
  country_id: string;
  state: string;
  city: string;
  pin_code: string;
};

function toForm(profile: DashboardProfile): FormState {
  return {
    title: profile.title || '',
    name: profile.name || '',
    contact_number: profile.contact_number || '',
    hospital: profile.hospital || '',
    qualification: profile.qualification || '',
    speciality: profile.speciality || '',
    country_id: profile.country_id != null ? String(profile.country_id) : '',
    state: profile.state || '',
    city: profile.city || '',
    pin_code: profile.pin_code || '',
  };
}

export default function ProfileEditScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const [form, setForm] = useState<FormState | null>(null);

  const { data: profile, isLoading } = useQuery({
    queryKey: ['dashboardProfile'],
    queryFn: fetchProfile,
  });

  const { data: countries } = useQuery({
    queryKey: ['regCountries'],
    queryFn: fetchCountries,
  });

  useEffect(() => {
    if (profile && !form) setForm(toForm(profile));
  }, [profile, form]);

  const saveMut = useMutation({
    mutationFn: () => {
      if (!form) return Promise.reject(new Error('Form not ready'));
      return updateProfile({
        title: form.title.trim() || null,
        name: form.name.trim() || null,
        contact_number: form.contact_number.trim() || null,
        hospital: form.hospital.trim() || null,
        qualification: form.qualification.trim() || null,
        speciality: form.speciality.trim() || null,
        country_id: form.country_id.trim() ? Number(form.country_id) : null,
        state: form.state.trim() || null,
        city: form.city.trim() || null,
        pin_code: form.pin_code.trim() || null,
      });
    },
    onSuccess: (next) => {
      qc.setQueryData(['dashboardProfile'], next);
      Alert.alert('Saved', 'Profile updated successfully.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    },
    onError: (e: Error) => Alert.alert('Save failed', e.message),
  });

  const setField = (key: keyof FormState, value: string) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  if (isLoading || !form || !profile) {
    return (
      <Screen scroll={false}>
        <Text style={styles.loading}>Loading…</Text>
      </Screen>
    );
  }

  return (
    <Screen>
      <FormField label="Title" value={form.title} onChangeText={(v) => setField('title', v)} />
      <FormField label="Full name" value={form.name} onChangeText={(v) => setField('name', v)} />
      <FormField label="Email" value={profile.email || ''} editable={false} style={styles.disabled} />
      <FormField
        label="Contact number"
        value={form.contact_number}
        onChangeText={(v) => setField('contact_number', v)}
        keyboardType="phone-pad"
      />
      <FormField label="Hospital" value={form.hospital} onChangeText={(v) => setField('hospital', v)} />
      <FormField
        label="Qualification"
        value={form.qualification}
        onChangeText={(v) => setField('qualification', v)}
      />
      <FormField label="Speciality" value={form.speciality} onChangeText={(v) => setField('speciality', v)} />

      {countries?.length ? (
        <>
          <Text style={styles.label}>Country</Text>
          <View style={styles.countryRow}>
            {countries.map((c) => {
              const on = form.country_id === String(c.id);
              return (
                <Pressable
                  key={c.id}
                  style={[styles.chip, on && styles.chipOn]}
                  onPress={() => setField('country_id', String(c.id))}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        <FormField
          label="Country ID"
          value={form.country_id}
          onChangeText={(v) => setField('country_id', v)}
          keyboardType="number-pad"
        />
      )}

      <FormField label="State" value={form.state} onChangeText={(v) => setField('state', v)} />
      <FormField label="City" value={form.city} onChangeText={(v) => setField('city', v)} />
      <FormField
        label="PIN code"
        value={form.pin_code}
        onChangeText={(v) => setField('pin_code', v)}
        keyboardType="number-pad"
      />
      <FormField
        label="Batch"
        value={profile.subscription || ''}
        editable={false}
        style={styles.disabled}
      />

      <PrimaryButton
        title={saveMut.isPending ? 'Saving…' : 'Save changes'}
        disabled={saveMut.isPending}
        onPress={() => saveMut.mutate()}
        style={{ marginTop: spacing.xl }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { color: colors.inkMuted, textAlign: 'center', marginTop: spacing.xl },
  disabled: { backgroundColor: colors.chalkWarm, color: colors.inkMuted },
  label: {
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.inkFaint,
    marginBottom: spacing.sm,
    marginTop: spacing.md,
  },
  countryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.borderSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 4,
    backgroundColor: colors.chalk,
  },
  chipOn: { borderColor: colors.mint, backgroundColor: '#eef8f6' },
  chipText: { fontSize: 13, color: colors.inkMuted },
  chipTextOn: { color: colors.mint, fontWeight: '600' },
});