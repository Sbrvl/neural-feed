import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'NeuralFeed',
    description:
      'See what a research brain-encoding model predicts for the short videos you watch. A model estimate, not a measurement.',
    minimum_chrome_version: '126',
    permissions: ['tabCapture', 'offscreen', 'storage', 'activeTab'],
    optional_host_permissions: ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'],
    commands: {
      'toggle-session': {
        suggested_key: { default: 'Alt+Shift+R' },
        description: 'Start or stop a session in the current tab',
      },
      'open-dashboard': {
        suggested_key: { default: 'Alt+Shift+D' },
        description: 'Open the NeuralFeed dashboard',
      },
    },
  },
});
