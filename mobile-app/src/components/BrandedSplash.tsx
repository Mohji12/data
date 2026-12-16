import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { BrandLogo } from '@/src/components/BrandLogo';
import { colors } from '@/src/constants/theme';

type Props = {
  ready: boolean;
  onFinish: () => void;
};

const MIN_VISIBLE_MS = 1400;

export function BrandedSplash({ ready, onFinish }: Props) {
  const ringRotation = useSharedValue(0);
  const logoScale = useSharedValue(0.72);
  const logoOpacity = useSharedValue(0);
  const overlayOpacity = useSharedValue(1);
  const labelOpacity = useSharedValue(0);

  useEffect(() => {
    logoOpacity.value = withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) });
    logoScale.value = withTiming(1, { duration: 650, easing: Easing.out(Easing.back(1.4)) });
    labelOpacity.value = withDelay(280, withTiming(1, { duration: 400 }));
    ringRotation.value = withRepeat(
      withTiming(360, { duration: 1100, easing: Easing.linear }),
      -1,
      false,
    );
  }, [labelOpacity, logoOpacity, logoScale, ringRotation]);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      overlayOpacity.value = withTiming(
        0,
        { duration: 420, easing: Easing.in(Easing.cubic) },
        (finished) => {
          if (finished) runOnJS(onFinish)();
        },
      );
      logoScale.value = withSequence(
        withTiming(1.06, { duration: 200 }),
        withTiming(0.92, { duration: 220 }),
      );
    }, MIN_VISIBLE_MS);
    return () => clearTimeout(t);
  }, [ready, onFinish, overlayOpacity, logoScale]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${ringRotation.value}deg` }],
  }));

  const logoWrapStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ scale: logoScale.value }],
  }));

  const labelStyle = useAnimatedStyle(() => ({
    opacity: labelOpacity.value,
  }));

  return (
    <Animated.View style={[styles.overlay, overlayStyle]} pointerEvents={ready ? 'none' : 'auto'}>
      <View style={styles.center}>
        <View style={styles.ringHost}>
          <View style={styles.ringTrack} />
          <Animated.View style={[styles.ringSpin, ringStyle]} />
          <Animated.View style={[styles.logoCenter, logoWrapStyle]}>
            <BrandLogo size={88} />
          </Animated.View>
        </View>
        <Animated.Text style={[styles.brand, labelStyle]}>DR. HARISH</Animated.Text>
        <Animated.Text style={[styles.tag, labelStyle]}>CRITICAL CARE CLASSES</Animated.Text>
      </View>
    </Animated.View>
  );
}

const RING = 96;

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.monitorBg,
    zIndex: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { alignItems: 'center' },
  ringHost: {
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  ringTrack: {
    position: 'absolute',
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 2,
    borderColor: colors.mintDim,
  },
  ringSpin: {
    position: 'absolute',
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 2,
    borderColor: 'transparent',
    borderTopColor: colors.mint,
  },
  logoCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {
    fontSize: 11,
    letterSpacing: 4,
    color: colors.chalkMutedOnDark,
    marginBottom: 6,
  },
  tag: {
    fontSize: 10,
    letterSpacing: 2,
    color: colors.mintLine,
    textTransform: 'uppercase',
  },
});