
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),

    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',

      includeAssets: [
        'favicon.svg',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png'
      ],

      manifest: {
        lang: 'es-MX',
        id: 'com.pos.inventario',
        name: 'POS & Inventario Empresarial',
        short_name: 'POS & Inventario',

        description:
          'Sistema de Punto de Venta (POS) y Control de Inventarios con arquitectura Offline-First para Android, iOS y Web.',

        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',

        categories: [
          'business',
          'finance',
          'productivity'
        ],

        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: '/apple-touch-icon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          }
        ]
      },

      injectManifest: {
        rollupFormat: 'iife',

        globPatterns: [
          '**/*.{js,css,html,ico,png,svg,json,webmanifest}'
        ]
      }
    })
  ],

  server: {
    port: 3000,

    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8789',
        changeOrigin: true
      }
    }
  }
});
