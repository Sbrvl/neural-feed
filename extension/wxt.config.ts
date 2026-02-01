import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ mode }) => ({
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
    // End-to-end tests can't answer Chrome's permission prompt or click the toolbar button, so
    // their build is pre-granted the local mock service and the page the toolbar click would grant.
    ...(mode === 'e2e' && {
      host_permissions: ['http://127.0.0.1/*', 'https://www.youtube.com/*'],
    }),
  }),
});
