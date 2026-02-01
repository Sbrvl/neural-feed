import { defineConfig } from 'wxt';
import { PLATFORM_ORIGINS } from '@neuralfeed/core/hosts';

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
      // Site rules and feature blocks; acts only on hosts the user has granted.
      'declarativeNetRequestWithHostAccess',
    ],
    // Blocked navigations are redirected here, which needs the page to be web accessible. A
    // dynamic URL keeps sites from probing for the extension through it.
    web_accessible_resources: [
      { resources: ['blocked.html'], matches: ['<all_urls>'], use_dynamic_url: true },
    ],
    incognito: 'not_allowed',
    // For the desktop companion (D36), requested only when the user installs it.
    optional_permissions: ['nativeMessaging'],
    // The six platforms are each opted into separately (D23). https://*/* and http://*/* are
    // requested only for the "Whole browser" scope (D35); they also cover the v2 lens server.
    optional_host_permissions: [
      ...Object.values(PLATFORM_ORIGINS).flat(),
      'https://*/*',
      'http://*/*',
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
