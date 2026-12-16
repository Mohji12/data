import { Redirect, Tabs } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { fetchDashboardSummary } from '@/src/api/auth';
import { colors } from '@/src/constants/theme';

export default function TabsLayout() {
  const { data: summary } = useQuery({
    queryKey: ['dashboardSummary'],
    queryFn: fetchDashboardSummary,
  });

  if (summary?.certificate_only) {
    return <Redirect href="/(app)/certificate" />;
  }

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.chalkWarm },
        headerTintColor: colors.slate,
        tabBarActiveTintColor: colors.mint,
        tabBarInactiveTintColor: '#9ca3af',
      }}
    >
      <Tabs.Screen name="home" options={{ title: 'Home' }} />
      <Tabs.Screen name="videos" options={{ title: 'Videos' }} />
      <Tabs.Screen name="tests" options={{ title: 'Tests' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}