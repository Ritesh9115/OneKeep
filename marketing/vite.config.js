import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const defaultShopUrl = 'https://shop.wynkie.in';

export default defineConfig(({ mode }) => {
  const { VITE_SHOP_URL } = loadEnv(mode, process.cwd());
  const shop = new URL(VITE_SHOP_URL || defaultShopUrl);
  if (!['https:', 'http:'].includes(shop.protocol) || shop.username || shop.password ||
      shop.pathname !== '/' || shop.search || shop.hash) {
    throw new Error('VITE_SHOP_URL must be an HTTP(S) origin.');
  }
  return {
    plugins: [
      react(),
      {
        name: 'wynkie-shop-links',
        transformIndexHtml: (html) => html.replaceAll(defaultShopUrl, shop.origin),
      },
    ],
    define: { __WYNKIE_SHOP_URL__: JSON.stringify(shop.origin) },
    server: {
      host: '0.0.0.0',
      port: 3001,
      strictPort: true,
      proxy: {
        '/api': {
          target: 'http://localhost:4000',
          changeOrigin: true,
          secure: false,
        },
      },
    },
    test: {
      include: ['src/test/**/*.test.{js,jsx}'],
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/test/setup.js',
      css: false,
    },
  };
});

