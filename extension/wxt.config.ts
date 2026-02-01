import { defineConfig } from 'wxt';
import { PLATFORM_ORIGINS } from '@neuralfeed/core/hosts';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ mode }) => ({
    name: 'NeuralFeed',
    description:
      'See how you spend your browser day: what your feeds show you, who chose it, and time to focus.',
    minimum_chrome_version: '126',
    permissions: [
      'storage',
      'scripting',
      'alarms',
      'notifications',
      // Site icons from Chrome's own favicon cache; never fetched from the network.
      'favicon',
      // Site rules and feature blocks; acts only on hosts the user has granted.
      'declarativeNetRequestWithHostAccess',
    ],
    // Blocked navigations are redirected here, which needs the page to be web accessible. A
    // dynamic URL keeps sites from probing for the extension through it.
    web_accessible_resources: [
      { resources: ['blocked.html'], matches: ['<all_urls>'], use_dynamic_url: true },
    ],
    action: { default_title: 'Open NeuralFeed' },
    incognito: 'not_allowed',
    // For the desktop companion (D36), requested only when the user installs it.
    optional_permissions: ['nativeMessaging'],
    // The six platforms are each opted into separately (D23). https://*/* and http://*/* are
    // requested only for the "Whole browser" scope (D35).
    optional_host_permissions: [
      ...Object.values(PLATFORM_ORIGINS).flat(),
      'https://*/*',
      'http://*/*',
    ],
    // End-to-end tests can't answer Chrome's permission prompt, so their build is pre-granted
    // the site the block page test blocks.
    ...(mode === 'e2e' && { host_permissions: ['https://www.youtube.com/*'] }),
  }),
});
