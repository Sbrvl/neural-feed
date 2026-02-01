import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// One page per window: the menu bar panel (index.html), the app window, Settings and first run.
// Tauri serves the dev build on a fixed port.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    target: 'safari15',
    outDir: 'dist',
    rolldownOptions: {
      input: {
        panel: 'index.html',
        app: 'app.html',
        settings: 'settings.html',
        welcome: 'welcome.html',
      },
    },
  },
});
