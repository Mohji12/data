import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native';
import { AdminNavMenu } from '@/src/components/admin/AdminNavMenu';
import { colors } from '@/src/constants/theme';

export default function AdminSectionsTab() {
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <AdminNavMenu />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.chalkWarm },
});