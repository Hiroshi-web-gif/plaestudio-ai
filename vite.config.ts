import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { geminiApiPlugin } from './server/geminiApiPlugin';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), geminiApiPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
});
