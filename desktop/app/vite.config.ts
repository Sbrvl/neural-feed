import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Two pages: the tray panel (index.html) and the app window (app.html). Tauri serves the dev
// build on a fixed port.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: {
    target: 'safari15',
    outDir: 'dist',
    rolldownOptions: { input: { panel: 'index.html', app: 'app.html' } },
  },
});
