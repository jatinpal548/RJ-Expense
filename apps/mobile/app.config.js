// Extends app.json. Cleartext HTTP is allowed only when the configured backend URL is http://
// (local development); production builds pointing at https:// keep Android's cleartext block.
module.exports = ({ config }) => {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  const cleartext = url.startsWith('http://');
  const plugins = (config.plugins ?? []).map((p) =>
    Array.isArray(p) && p[0] === 'expo-build-properties'
      ? ['expo-build-properties', { ...p[1], android: { ...p[1].android, usesCleartextTraffic: cleartext } }]
      : p,
  );
  return {
    ...config,
    plugins,
    extra: { ...config.extra, buildChannel: process.env.APP_BUILD_CHANNEL ?? 'development' },
  };
};
