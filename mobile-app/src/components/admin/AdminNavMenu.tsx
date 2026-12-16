import { useRouter, type Href } from 'expo-router';
import * as Linking from 'expo-linking';
import { ScrollView, Pressable, StyleSheet, Text, View } from 'react-native';
import { ADMIN_NAV_SECTIONS } from '@/src/constants/adminNav';
import { colors, spacing } from '@/src/constants/theme';

export function AdminNavMenu() {
  const router = useRouter();

  const openItem = (path: string, label: string, external?: boolean) => {
    if (external) {
      void Linking.openURL(path);
      return;
    }
    router.push({
      pathname: '/(admin)/panel',
      params: { path, title: label },
    } as Href);
  };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={styles.hint}>Tap a section to open it (same as web admin).</Text>
      {ADMIN_NAV_SECTIONS.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          {section.items.map((item) => (
            <Pressable
              key={item.path + item.label}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => openItem(item.path, item.label, item.external)}
            >
              <Text style={styles.rowLabel}>{item.label}</Text>
              <Text style={styles.rowArrow}>{item.external ? '↗' : '→'}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.chalkWarm },
  content: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  hint: { fontSize: 13, color: colors.inkMuted, marginBottom: spacing.md, lineHeight: 18 },
  section: { marginBottom: spacing.lg },
  sectionTitle: {
    fontSize: 10,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: colors.inkFaint,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    marginBottom: spacing.sm,
  },
  rowPressed: { backgroundColor: '#eef8f6', borderColor: colors.mint },
  rowLabel: { flex: 1, fontSize: 15, color: colors.slate, fontWeight: '500' },
  rowArrow: { color: colors.mint, fontSize: 16, marginLeft: spacing.sm },
});