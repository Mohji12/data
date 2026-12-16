import { Image, StyleSheet, View, type ImageStyle, type ViewStyle } from 'react-native';
import { brand } from '@/src/constants/theme';

type Props = {
  size?: number;
  style?: ViewStyle;
  imageStyle?: ImageStyle;
};

export function BrandLogo({ size = 48, style, imageStyle }: Props) {
  return (
    <View style={[styles.wrap, { width: size, height: size }, style]}>
      <Image
        source={brand.logo}
        style={[{ width: size * 0.75, height: size * 0.75 }, imageStyle]}
        resizeMode="contain"
        accessibilityLabel="Critical Care Medicine logo"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
});