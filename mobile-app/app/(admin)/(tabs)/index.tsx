import { useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StyleSheet } from 'react-native';
import { AdminDashboardNative } from '@/src/components/admin/AdminDashboardNative';
import { colors } from '@/src/constants/theme';

export default function AdminDashboardTab() {
  const router = useRouter();

  const openPanel = (path = '/admin', title = 'Admin') => {
    router.push({
      pathname: '/(admin)/panel',
      params: { path, title },
    } as Href);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <AdminDashboardNative
        onOpenFullPanel={() => openPanel('/admin', 'Dashboard')}
        onOpenSection={(path, title) => openPanel(path, title)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.chalkWarm },
});