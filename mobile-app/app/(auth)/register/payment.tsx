import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';
import {
  createPaymentOrder,
  fetchBatches,
  finalizePayment,
  initRegistration,
} from '@/src/api/registration';
import { openRazorpayCheckout } from '@/src/payments/razorpay';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useRegisterFormStore } from '@/src/store/registerForm';
import type { RegistrationInitBody } from '@/src/types/registration';

export default function RegisterPaymentScreen() {
  const router = useRouter();
  const { form, setRegistrationId } = useRegisterFormStore();
  const [loading, setLoading] = useState(false);

  const { data: batches } = useQuery({
    queryKey: ['regBatches'],
    queryFn: fetchBatches,
  });

  const subscription = useMemo(
    () => batches?.find((b) => b.slug === form.batch_slug)?.title || '',
    [batches, form.batch_slug],
  );

  const onPay = async () => {
    if (!form.package_id) {
      Alert.alert('Package', 'Select a package on the previous step.');
      return;
    }
    const countryId = parseInt(form.country_id, 10);
    const packageId = parseInt(form.package_id, 10);
    if (!Number.isFinite(countryId) || !Number.isFinite(packageId)) {
      Alert.alert('Invalid', 'Country or package is invalid.');
      return;
    }

    const body: RegistrationInitBody = {
      batch_slug: form.batch_slug,
      registration_type: form.registration_type,
      subscription,
      title: form.title,
      name: form.name,
      email: form.email.trim().toLowerCase(),
      password: form.password,
      contact_number: form.phone.trim(),
      country_id: countryId,
      package_id: packageId,
      hospital: form.hospital,
      qualification: form.qualification || undefined,
      speciality: form.speciality || undefined,
      state: form.state,
      city: form.city,
      pin_code: form.pin_code,
      coupon_code: form.coupon_code || undefined,
      document_file: form.document_file || undefined,
    };

    setLoading(true);
    try {
      const initRes = await initRegistration(body);
      const requestId = initRes.request_id;
      setRegistrationId(initRes.registration_id);

      const order = await createPaymentOrder(requestId);
      if (!order.key_id || !order.order_id) {
        Alert.alert(
          'Payment',
          'Razorpay is not configured on the server (missing key or order).',
        );
        return;
      }

      const amountPaise = Math.round(order.amount * 100);
      const paymentResult = await openRazorpayCheckout({
        key: order.key_id,
        amount: amountPaise,
        currency: order.currency || 'INR',
        name: 'Dr. Harish CCM',
        description: `Enrolment — ${form.batch_slug}`,
        order_id: order.order_id,
        prefill: {
          email: form.email,
          contact: form.phone,
          name: form.name,
        },
      });

      await finalizePayment({
        request_id: requestId,
        order_id: paymentResult.razorpay_order_id,
        payment_id: paymentResult.razorpay_payment_id,
        signature: paymentResult.razorpay_signature,
        raw_payload: paymentResult as unknown as Record<string, unknown>,
      });

      router.replace('/(auth)/register/success');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Payment failed';
      if (!msg.toLowerCase().includes('cancel')) {
        Alert.alert('Payment', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <Text style={styles.step}>Step 3 of 3</Text>
      <Text style={styles.sub}>Payment</Text>
      <Text style={styles.body}>
        Course: {subscription || form.batch_slug}
      </Text>
      <Text style={styles.body}>Email: {form.email}</Text>
      <Text style={styles.hint}>
        Pay securely with Razorpay (UPI, cards). Requires an Android development build — not Expo Go.
      </Text>
      <PrimaryButton
        title={loading ? 'Please wait…' : 'Pay with Razorpay'}
        disabled={loading}
        onPress={() => void onPay()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  step: { fontSize: 11, color: colors.inkMuted, letterSpacing: 1 },
  sub: { fontSize: 20, fontWeight: '600', color: colors.slate, marginBottom: spacing.md },
  body: { fontSize: 16, color: colors.ink, marginBottom: spacing.sm },
  hint: { fontSize: 14, color: colors.inkMuted, marginVertical: spacing.lg, lineHeight: 20 },
});