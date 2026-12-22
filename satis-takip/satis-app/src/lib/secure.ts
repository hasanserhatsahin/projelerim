import * as SecureStore from 'expo-secure-store';

/** Keychain (iOS) / Keystore (Android) üzerinde şifreli anahtar-değer deposu */
export const secureStore = {
  async get(key: string): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    if (value) await SecureStore.setItemAsync(key, value);
    else await SecureStore.deleteItemAsync(key);
  },
};
