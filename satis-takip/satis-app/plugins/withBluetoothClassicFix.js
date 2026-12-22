// react-native-bluetooth-classic kendi BuildConfig sınıfını kullanıyor; AGP 8+ bunu
// kütüphanelerde varsayılan olarak üretmediği için derleme hata veriyor.
// Bu eklenti android/build.gradle'a ilgili modül için buildConfig'i açan bir blok ekler.
const { withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '// @satis-app bluetooth-classic buildConfig fix';
const SNIPPET = `
${MARKER}
subprojects { p ->
  if (p.name == 'react-native-bluetooth-classic') {
    p.plugins.withId('com.android.library') {
      p.android.buildFeatures.buildConfig = true
    }
  }
}
`;

module.exports = function withBluetoothClassicFix(config) {
  return withProjectBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARKER)) cfg.modResults.contents += SNIPPET;
    return cfg;
  });
};
