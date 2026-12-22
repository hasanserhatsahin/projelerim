/**
 * app.json üzerine ortam değişkenlerine bağlı ayarları ekler.
 *
 *   GOOGLE_MAPS_API_KEY  Google Maps Android/iOS anahtarı (.env.local dosyasına yazın, depoya koymayın)
 *   SERVER_URL           Uygulamanın varsayılan üyelik sunucusu adresi
 *                        (emülatör için http://10.0.2.2:4000, canlıda https://... olmalı)
 *   ALLOW_HTTP           "1" ise şifresiz HTTP'ye izin verilir (yalnızca yerel test için)
 */
const DROP = ['expo-build-properties', 'react-native-maps', 'expo-location'];

module.exports = ({ config }) => {
  const mapsKey = process.env.GOOGLE_MAPS_API_KEY || '';
  const serverUrl = process.env.SERVER_URL || 'http://10.0.2.2:4000';
  const allowHttp = process.env.ALLOW_HTTP !== '0' && serverUrl.startsWith('http://');

  const plugins = (config.plugins || []).filter((p) => !DROP.includes(Array.isArray(p) ? p[0] : p));
  // R8 küçültme kapalı: react-native-maps'in getirdiği WorkManager (Room) ve eski mimari yazıcı
  // kütüphaneleri yansıma (reflection) kullandığı için küçültmede sınıfları silinip uygulama açılışta çöküyordu.
  plugins.push(['expo-build-properties', { android: { usesCleartextTraffic: allowHttp, enableMinifyInReleaseBuilds: false } }]);
  plugins.push(['react-native-maps', mapsKey ? { androidGoogleMapsApiKey: mapsKey, iosGoogleMapsApiKey: mapsKey } : {}]);
  plugins.push(['expo-location', {
    locationWhenInUsePermission: 'Müşterinin konumunu kaydetmek ve rutu haritada göstermek için konumunuz kullanılır.',
  }]);

  // iOS: yerel test sunucusuna şifresiz HTTP ile bağlanabilmek için (canlıda HTTPS kullanılmalı)
  const ios = allowHttp
    ? { ...config.ios, infoPlist: { ...(config.ios?.infoPlist || {}), NSAppTransportSecurity: { NSAllowsArbitraryLoads: true, NSAllowsLocalNetworking: true } } }
    : config.ios;

  return {
    ...config,
    ios,
    plugins,
    extra: { ...(config.extra || {}), hasMapsKey: !!mapsKey, defaultServerUrl: serverUrl },
  };
};
