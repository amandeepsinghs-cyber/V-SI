import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.VSI_API_PORT ?? '8080';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    // Allow access via the Cloudtop hostname (Vite otherwise rejects non-localhost Host headers).
    allowedHosts: true,
    proxy: {
      '/api': `http://localhost:${apiPort}`,
    },
  },
  build: { outDir: 'dist' },
});
