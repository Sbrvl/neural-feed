import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Tauri serves the dev build on a fixed port and expects a clear screen of errors.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'safari15', outDir: 'dist' },
});
