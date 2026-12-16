import { Tabs } from 'expo-router';
import { View, StyleSheet } from 'react-native';
import { AdminTopBar } from '@/src/components/admin/AdminTopBar';
import { colors } from '@/src/constants/theme';

export default function AdminTabsLayout() {
  return (
    <View style={styles.root}>
      <AdminTopBar />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.mint,
          tabBarInactiveTintColor: '#9ca3af',
          tabBarStyle: { backgroundColor: colors.chalk },
          tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Dashboard' }} />
        <Tabs.Screen name="menu" options={{ title: 'Sections' }} />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.chalkWarm },
});