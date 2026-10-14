import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icons/*.png'],
      manifest: {
        name: 'VBot — Trợ lý Khách sạn',
        short_name: 'VBot',
        description: 'Voice chatbot AI cho khách sạn & nhà hàng',
        theme_color: '#111827',
        background_color: '#030712',
        display: 'fullscreen',        // fullscreen = không có browser chrome
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        lang: 'vi',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        screenshots: [
          {
            src: 'icons/screenshot-portrait.png',
            sizes: '1080x1920',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'VBot Chat',
          },
        ],
        categories: ['productivity', 'utilities'],
        shortcuts: [
          {
            name: 'Chat mới',
            short_name: 'Chat',
            description: 'Bắt đầu hội thoại mới',
            url: '/?new=1',
            icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }],
          },
        ],
      },
      workbox: {
        // Cache shell app để chạy offline
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        runtimeCaching: [
          {
            // Cache API responses ngắn hạn
            urlPattern: /^https?:\/\/.*\/v1\/health/,
            handler:    'NetworkFirst',
            options: {
              cacheName:        'api-health',
              expiration:       { maxEntries: 1, maxAgeSeconds: 60 },
            },
          },
        ],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
      devOptions: {
        enabled: true,   // test PWA trong dev mode
        type: 'module',
      },
    }),
  ],
  server: {
    port: 5173,
    // HTTPS cho dev — mic cần secure context
    // https: true,  // bỏ comment nếu muốn test mic qua HTTPS local
  },
});
