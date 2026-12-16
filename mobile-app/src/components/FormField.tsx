import { StyleSheet, Text, TextInput, type TextInputProps } from 'react-native';
import { colors, spacing } from '@/src/constants/theme';

type Props = TextInputProps & { label: string };

export function FormField({ label, style, ...rest }: Props) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, style]}
        placeholderTextColor={colors.inkFaint}
        {...rest}
      />
    </>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.inkFaint,
    marginBottom: spacing.sm,
    marginTop: spacing.md,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderSoft,
    backgroundColor: colors.chalk,
    borderRadius: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    fontSize: 15,
    color: colors.ink,
  },
});