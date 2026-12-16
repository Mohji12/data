import { Image, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { brand, colors, spacing } from '@/src/constants/theme';

const BULLETS = [
  'Pre-recorded sessions, any time',
  'Exam-oriented MCQ bank',
  'Performance analytics',
];

export function LoginHero() {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.hero, { paddingTop: insets.top + spacing.lg }]}>
      <View style={styles.scanline} pointerEvents="none" />
      <View style={styles.topRow}>
        <Image source={brand.logo} style={styles.logo} resizeMode="contain" />
        <Text style={styles.brandMono}>DR. HARISH</Text>
      </View>

      <View style={styles.headlineBlock}>
        <Text style={styles.welcome}>WELCOME{'\n'}BACK,{'\n'}DOCTOR.</Text>
        {BULLETS.map((t) => (
          <View key={t} style={styles.bulletRow}>
            <Text style={styles.arrow}>→</Text>
            <Text style={styles.bulletText}>{t}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.monitorBg,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    overflow: 'hidden',
  },
  scanline: {
    ...StyleSheet.absoluteFill,
    opacity: 0.04,
    backgroundColor: colors.mint,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  logo: { width: 36, height: 36 },
  brandMono: {
    fontSize: 11,
    letterSpacing: 3,
    color: colors.chalkMutedOnDark,
    textTransform: 'uppercase',
  },
  headlineBlock: { marginTop: spacing.sm },
  welcome: {
    fontSize: 34,
    lineHeight: 36,
    fontWeight: '800',
    color: colors.chalk,
    letterSpacing: -0.5,
    marginBottom: spacing.lg,
  },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 8 },
  arrow: { color: colors.mint, fontSize: 13, marginTop: 1 },
  bulletText: { flex: 1, color: colors.chalkMutedOnDark, fontSize: 14, lineHeight: 20 },
});