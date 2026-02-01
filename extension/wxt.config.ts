import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ mode }) => ({
    name: 'NeuralFeed',
    description:
      'See what a research brain-encoding model predicts for the short videos you watch. A model estimate, not a measurement.',
    minimum_chrome_version: '126',
    // tabCapture and offscreen serve the v2 lens and leave with it.
    permissions: [
      'tabCapture',
      'offscreen',
      'storage',
      'activeTab',
      'scripting',
      'alarms',
      'notifications',
    ],
    incognito: 'not_allowed',
    // For the desktop companion (D36), requested only when the user installs it.
    optional_permissions: ['nativeMessaging'],
    // The six platforms are each opted into separately (D23). https://*/* is requested only for the
    // "Whole browser" scope (D35), and also reaches the v2 lens server, as do the local hosts.
    optional_host_permissions: [
      'https://www.youtube.com/*',
      'https://www.tiktok.com/*',
      'https://www.instagram.com/*',
      'https://www.linkedin.com/*',
      'https://x.com/*',
      'https://www.reddit.com/*',
      'https://*/*',
      'http://localhost/*',
      'http://127.0.0.1/*',
    ],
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
