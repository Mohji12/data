import { Pressable, StyleSheet, Text, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { colors, spacing } from '@/src/constants/theme';

type Props = PressableProps & {
  title: string;
  variant?: 'primary' | 'secondary';
  style?: StyleProp<ViewStyle>;
};

export function PrimaryButton({ title, variant = 'primary', disabled, style, ...rest }: Props) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.base,
        variant === 'primary' ? styles.primary : styles.secondary,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
        style,
      ]}
      disabled={disabled}
      {...rest}
    >
      <Text style={[styles.text, variant === 'secondary' && styles.textSecondary]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    paddingVertical: 16,
    paddingHorizontal: spacing.lg,
    borderRadius: 4,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.slate },
  secondary: {
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.92 },
  text: { color: colors.chalk, fontSize: 16, fontWeight: '600' },
  textSecondary: { color: colors.slate },
});