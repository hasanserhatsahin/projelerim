import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initDatabase } from '../lib/db';
import { C } from '../components/ui';
import { PinProvider } from '../components/PinProvider';
import { AuthProvider } from '../components/AuthProvider';

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    initDatabase().then(() => setReady(true)).catch((e) => setError(String(e?.message ?? e)));
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        {error ? <Text style={{ color: C.red, padding: 20 }}>Veritabanı açılamadı: {error}</Text> : <ActivityIndicator size="large" />}
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
      <PinProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.primary },
          headerTintColor: '#fff',
          headerTitleStyle: { fontWeight: '800' },
          contentStyle: { backgroundColor: C.bg },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Satış Takip' }} />
        <Stack.Screen name="products/index" options={{ title: 'Ürünler & Stok' }} />
        <Stack.Screen name="products/[id]" options={{ title: 'Ürün' }} />
        <Stack.Screen name="customers/index" options={{ title: 'Müşteriler' }} />
        <Stack.Screen name="customers/[id]" options={{ title: 'Müşteri' }} />
        <Stack.Screen name="sales/index" options={{ title: 'Sipariş & Faturalar' }} />
        <Stack.Screen name="sales/new" options={{ title: 'Yeni Satış' }} />
        <Stack.Screen name="sales/[id]" options={{ title: 'Belge' }} />
        <Stack.Screen name="collections/index" options={{ title: 'Tahsilatlar' }} />
        <Stack.Screen name="collections/new" options={{ title: 'Tahsilat Al' }} />
        <Stack.Screen name="collections/[id]" options={{ title: 'Tahsilat Makbuzu' }} />
        <Stack.Screen name="reports" options={{ title: 'Raporlar' }} />
        <Stack.Screen name="settings" options={{ title: 'Ayarlar' }} />
        <Stack.Screen name="route" options={{ title: 'Rut Planı' }} />
        <Stack.Screen name="returns/new" options={{ title: 'İade Al' }} />
        <Stack.Screen name="warehouses/index" options={{ title: 'Depolar' }} />
        <Stack.Screen name="warehouses/[id]" options={{ title: 'Depo' }} />
        <Stack.Screen name="team" options={{ title: 'Kullanıcılarım' }} />
        <Stack.Screen name="admin/index" options={{ title: 'Şirketler & Kullanıcılar' }} />
        <Stack.Screen name="admin/company/[id]" options={{ title: 'Şirket' }} />
      </Stack>
      </PinProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
