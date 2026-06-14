import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'esnext',
    assetsInlineLimit: 0,
    rollupOptions: {
      external: (id) => id.startsWith('https://'),
    },
  },
  server: {
    port: 5173,
    host: 'localhost',
  },
});
