import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const appDirectory = path.dirname(fileURLToPath(import.meta.url));

/** Copies index.html to 404.html so deep links work on static hosts like GitHub Pages. */
function spaFallbackPlugin(): Plugin {
  return {
    name: 'openbook-spa-fallback',
    closeBundle() {
      const dist = path.resolve(appDirectory, 'dist');
      const index = path.join(dist, 'index.html');
      if (existsSync(index)) copyFileSync(index, path.join(dist, '404.html'));
    },
  };
}

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [
    tailwindcss(),
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routesDirectory: 'src/routes',
      generatedRouteTree: 'src/routeTree.gen.ts',
    }),
    react(),
    spaFallbackPlugin(),
  ],
  resolve: {
    alias: {
      '@ui': path.resolve(appDirectory, 'src/ui'),
      '@': path.resolve(appDirectory, 'src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
