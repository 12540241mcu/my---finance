import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * 規範化部署子路徑：
 * - GitHub Pages 專案頁由環境變數 VITE_BASE_PATH 帶入（例如 `/my---finance/`），確保 SW scope 與 manifest 路徑正確
 * - 未設定時維持相對路徑 `./`，搭配 HashRouter (#/) 亦可直接佈署於任意子目錄
 */
function resolveBasePath(): string {
  const raw = process.env.VITE_BASE_PATH?.trim();
  if (!raw || raw === './') return './';
  if (raw === '/') return '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

const base = resolveBasePath();
const manifestScope = base === './' ? './' : base;
const manifestStartUrl = base === './' ? './#/' : `${base}#/`;

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 採 prompt 模式搭配「有新版本 → 立即更新」按鈕，避免記帳途中被強制重新整理
      registerType: 'prompt',
      injectRegister: 'auto',
      includeAssets: [
        'favicon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
      ],
      manifest: {
        id: manifestScope,
        name: 'WealthNote',
        short_name: 'WealthNote',
        description:
          '個人資產與財務管理系統：快速記帳、預算進度、週期收支、資產配置與投資績效（含 XIRR）',
        lang: 'zh-Hant',
        dir: 'ltr',
        display: 'standalone',
        orientation: 'portrait-primary',
        theme_color: '#0a0a0a',
        background_color: '#0a0a0a',
        start_url: manifestStartUrl,
        scope: manifestScope,
        categories: ['finance', 'productivity'],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/__/],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          firebase: [
            'firebase/app',
            'firebase/auth',
            'firebase/firestore',
            'firebase/app-check',
          ],
          echarts: [
            'echarts/core',
            'echarts/charts',
            'echarts/components',
            'echarts/renderers',
          ],
        },
      },
    },
  },
});
