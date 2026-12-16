import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { createPaymentOrder } from '@/src/api/registration';
import { confirmExtensionPayment, fetchExtensionOffer, initExtensionPayment } from '@/src/api/dashboard';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { openRazorpayCheckout } from '@/src/payments/razorpay';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

export default function ExtendScreen() {
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const [loading, setLoading] = useState(false);

  const { data: offer, isLoading } = useQuery({
    queryKey: ['extensionOffer'],
    queryFn: fetchExtensionOffer,
  });

  const onPay = async () => {
    setLoading(true);
    try {
      const init = await initExtensionPayment();
      const order = await createPaymentOrder(init.request_id);
      if (!order.key_id || !order.order_id) {
        Alert.alert('Payment', 'Razorpay not configured.');
        return;
      }
      const result = await openRazorpayCheckout({
        key: order.key_id,
        amount: Math.round(order.amount * 100),
        currency: order.currency || 'INR',
        name: 'Dr. Harish CCM',
        description: 'Subscription extension',
        order_id: order.order_id,
        prefill: { email: user?.email, name: user?.name },
      });
      await confirmExtensionPayment({
        request_id: init.request_id,
        order_id: result.razorpay_order_id,
        payment_id: result.razorpay_payment_id,
        signature: result.razorpay_signature,
        raw_payload: result as unknown as Record<string, unknown>,
      });
      await qc.invalidateQueries({ queryKey: ['dashboardSummary'] });
      Alert.alert('Success', 'Access extended.');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Payment failed';
      if (!msg.toLowerCase().includes('cancel')) Alert.alert('Payment', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <Text style={styles.title}>Extend access</Text>
      {isLoading ? (
        <Text style={styles.muted}>Loading offer…</Text>
      ) : !offer?.enabled ? (
        <Text style={styles.muted}>{offer?.reason || 'Extension is not available right now.'}</Text>
      ) : (
        <View style={styles.card}>
          <Text style={styles.headline}>{offer.headline || 'Extend your subscription'}</Text>
          {offer.offer_type === 'admin_quote' && offer.extension_days ? (
            <Text style={styles.meta}>{offer.extension_days} days · {offer.feature_labels?.join(', ')}</Text>
          ) : (
            <Text style={styles.meta}>{offer.extension_months || 2} months extension</Text>
          )}
          <Text style={styles.price}>
            ₹{(offer.payment_amount_inr ?? offer.estimated_amount ?? 0).toLocaleString()}
          </Text>
          <PrimaryButton
            title={loading ? 'Please wait…' : 'Pay with Razorpay'}
            disabled={loading}
            onPress={() => void onPay()}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '700', color: colors.slate, marginBottom: spacing.lg },
  muted: { color: colors.inkMuted, lineHeight: 22 },
  card: {
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: spacing.lg,
  },
  headline: { fontSize: 16, fontWeight: '600', color: colors.slate },
  meta: { color: colors.inkMuted, marginTop: 8 },
  price: { fontSize: 28, fontWeight: '800', color: colors.mint, marginVertical: spacing.lg },
});