import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginUpdateIcons } from '@jenesei-software/jenesei-plugin-vite';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const appDirectory = path.dirname(fileURLToPath(import.meta.url));
const appVersion = (JSON.parse(readFileSync(path.resolve(appDirectory, 'package.json'), 'utf8')) as { version: string })
  .version;
const iconsDirectory = path.resolve(appDirectory, 'public/assets/icons');
const publicDirectory = path.resolve(appDirectory, 'public');
const appleTouchSize = 180;
const iconSizes = [57, 64, 72, 76, 114, 120, 144, 152, 180, 192, 256, 384, 512];
const faviconSizes = [16, 32, 48];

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
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    tailwindcss(),
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      routesDirectory: 'src/routes',
      generatedRouteTree: 'src/routeTree.gen.ts',
    }),
    react(),
    // Favicon/PWA icons and manifest are generated on build from public/assets/icons/icon.svg.
    // Icons and favicon are transparent (background only in manifest background_color), except
    // apple-touch-icon 180x180: iOS fills transparency with black, so it is opaque (#F7F3EC)
    // and excluded from the manifest. Manifest URLs are relative so GitHub Pages subpaths work.
    pluginUpdateIcons({
      pathInputFile: path.join(iconsDirectory, 'icon.svg'),
      pathOutputDirectory: iconsDirectory,
      pathFaviconOutputDirectory: publicDirectory,
      prefix: 'icon',
      iconDensity: 300,
      faviconDensity: 300,
      sizesBackgroundTransparent: iconSizes.filter((size) => size !== appleTouchSize),
      sizesBackgroundWhite: [],
      backgroundIcons: [
        {
          sizes: [appleTouchSize],
          background: '#F7F3EC',
          suffix: '',
          includeInManifest: false,
        },
      ],
      sizesFavicon: faviconSizes,
      manifest: {
        path: path.join(publicDirectory, 'manifest.webmanifest'),
        name: 'OpenBook',
        shortName: 'OpenBook',
        description: 'Local-first reader for your Jellyfin books and comics',
        startUrl: './',
        scope: './',
        display: 'standalone',
        backgroundColor: '#F7F3EC',
        themeColor: '#6D4AC4',
        iconsPath: './assets/icons',
        maskableFromSize: 192,
        faviconInManifest: false,
        extra: {
          id: './',
          lang: 'ru',
          dir: 'ltr',
          categories: ['books', 'education'],
        },
      },
    }),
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
