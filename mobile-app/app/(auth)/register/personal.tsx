import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { checkIdentity, fetchCountries } from '@/src/api/registration';
import { FormField } from '@/src/components/FormField';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useRegisterFormStore } from '@/src/store/registerForm';

const PASSWORD_LEN = 8;

export default function RegisterPersonalScreen() {
  const router = useRouter();
  const { form, patch, setField } = useRegisterFormStore();
  const [checking, setChecking] = useState(false);

  const { data: countries } = useQuery({
    queryKey: ['regCountries'],
    queryFn: fetchCountries,
  });

  useEffect(() => {
    if (!countries?.length || form.country_id) return;
    const india = countries.find((c) => (c.name || '').trim().toLowerCase() === 'india');
    if (india && form.registration_type === 'Indian Delegates') {
      patch({ country_id: String(india.id) });
    }
  }, [countries, form.country_id, form.registration_type, patch]);

  const setDelegateType = (type: 'Indian Delegates' | 'Foreign Delegates') => {
    if (!countries?.length) {
      setField('registration_type', type);
      return;
    }
    const india = countries.find((c) => (c.name || '').trim().toLowerCase() === 'india');
    const foreign = countries.find((c) => (c.name || '').trim().toLowerCase() !== 'india');
    if (type === 'Indian Delegates' && india) {
      patch({ registration_type: type, country_id: String(india.id), package_id: '' });
    } else if (type === 'Foreign Delegates' && foreign) {
      patch({ registration_type: type, country_id: String(foreign.id), package_id: '' });
    } else {
      setField('registration_type', type);
    }
  };

  const onContinue = async () => {
    if (!form.title || !form.name || !form.email || !form.password || !form.phone) {
      Alert.alert('Required', 'Fill in all identity fields.');
      return;
    }
    if (form.password.length !== PASSWORD_LEN) {
      Alert.alert('Password', `Password must be exactly ${PASSWORD_LEN} characters.`);
      return;
    }
    if (form.password !== form.retype_password) {
      Alert.alert('Password', 'Passwords do not match.');
      return;
    }
    if (form.registration_type === 'Indian Delegates' && form.phone.length !== 10) {
      Alert.alert('Phone', 'Enter a valid 10-digit mobile number.');
      return;
    }
    setChecking(true);
    try {
      const identity = await checkIdentity(
        form.email.trim().toLowerCase(),
        form.phone.trim(),
      );
      if (!identity.available) {
        Alert.alert('Not available', identity.message || 'Email already registered.');
        return;
      }
      router.push('/(auth)/register/professional');
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Could not verify identity.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <Screen>
      <Text style={styles.step}>Step 1 of 3</Text>
      <Text style={styles.sub}>Personal details</Text>

      <View style={styles.row}>
        {(['Indian Delegates', 'Foreign Delegates'] as const).map((t) => (
          <Pressable
            key={t}
            onPress={() => setDelegateType(t)}
            style={[styles.chip, form.registration_type === t && styles.chipOn]}
          >
            <Text style={[styles.chipText, form.registration_type === t && styles.chipTextOn]}>
              {t === 'Indian Delegates' ? 'India' : 'Foreign'}
            </Text>
          </Pressable>
        ))}
      </View>

      <FormField label="Title (Dr./Mr./Ms.)" value={form.title} onChangeText={(v) => setField('title', v)} />
      <FormField label="Full name" value={form.name} onChangeText={(v) => setField('name', v)} />
      <FormField
        label="Email"
        value={form.email}
        onChangeText={(v) => setField('email', v)}
        autoCapitalize="none"
        keyboardType="email-address"
      />
      <FormField
        label="Password (8 characters)"
        value={form.password}
        onChangeText={(v) => setField('password', v)}
        secureTextEntry
        maxLength={8}
      />
      <FormField
        label="Retype password"
        value={form.retype_password}
        onChangeText={(v) => setField('retype_password', v)}
        secureTextEntry
        maxLength={8}
      />
      <FormField
        label="Mobile"
        value={form.phone}
        onChangeText={(v) => setField('phone', v)}
        keyboardType="phone-pad"
      />

      <PrimaryButton
        title={checking ? 'Checking…' : 'Continue'}
        disabled={checking}
        onPress={() => void onContinue()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { fontSize: 11, color: colors.inkMuted, letterSpacing: 1 },
  sub: { fontSize: 20, fontWeight: '600', color: colors.slate, marginBottom: spacing.md },
  row: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 4,
  },
  chipOn: { backgroundColor: colors.slate, borderColor: colors.slate },
  chipText: { color: colors.slate },
  chipTextOn: { color: colors.chalk },
});