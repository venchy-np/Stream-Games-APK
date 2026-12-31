import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.venchy.ytlivestudio',
  appName: 'Stream Live Games',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#09090b',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
