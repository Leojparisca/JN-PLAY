import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      manifestFilename: 'manifest.json',
      manifest: {
        name: 'JN PLAY',
        short_name: 'JN PLAY',
        description: 'Gestión de equipos de alabanza eclesiásticos',
        start_url: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#06172B',
        theme_color: '#004DA8',
        icons: [
          {
            src: 'icons/icon-192x192.png',
            type: 'image/png',
            sizes: '192x192',
          },
          {
            src: 'icons/icon-512x512.png',
            type: 'image/png',
            sizes: '512x512',
          },
          {
            src: 'icons/icon-512x512.png',
            type: 'image/png',
            sizes: '512x512',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: {
        // Solo activos estáticos del shell PWA; nunca guardar datos privados de equipos en Cache API
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
      },
    }),
  ],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  server: {
    open: true,
  },
});
