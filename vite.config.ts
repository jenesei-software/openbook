import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const iconSourceFile = path.resolve(appDirectory, 'resources/icon.svg');
const swTemplateFile = path.resolve(appDirectory, 'resources/sw-template.js');
const appleTouchSize = 180;
const iconSizes = [57, 64, 72, 76, 114, 120, 144, 152, 180, 192, 256, 384, 512];
const faviconSizes = [16, 32, 48];

/** Copies the SVG icon into the generated icons directory and writes a versioned manifest. */
function pwaAssetsPlugin(): Plugin {
  const manifestFile = path.join(publicDirectory, 'manifest.webmanifest');
  const iconQuery = `?v=${appVersion}`;
  const writeAssets = () => {
    mkdirSync(iconsDirectory, { recursive: true });
    copyFileSync(iconSourceFile, path.join(iconsDirectory, 'icon.svg'));
    // Version icon URLs so browsers and the service worker do not keep serving a cached
    // icon after the source SVG changes.
    const manifest = {
      name: 'OpenBook',
      short_name: 'OpenBook',
      description: 'Local-first reader for your Jellyfin books and comics',
      start_url: './',
      scope: './',
      display: 'standalone',
      background_color: '#F7F3EC',
      theme_color: '#6D4AC4',
      icons: iconSizes
        .filter((size) => size !== appleTouchSize)
        .map((size) => ({
          src: `./assets/icons/icon-${size}x${size}.png${iconQuery}`,
          sizes: `${size}x${size}`,
          type: 'image/png',
          purpose: size >= 192 ? 'any maskable' : 'any',
        })),
    };
    writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  };
  return {
    name: 'openbook-pwa-assets',
    buildStart() {
      writeAssets();
    },
    configureServer() {
      writeAssets();
    },
    transformIndexHtml(html) {
      return html.replace(
        /(href=["'](?:[^"']*\/)?(?:favicon\.ico|assets\/icons\/icon\.svg|assets\/icons\/icon-180x180\.png))(?:\?[^"']*)?(["'])/g,
        `$1${iconQuery}$2`,
      );
    },
  };
}

/** Emits a versioned service worker that precaches the built shell and all hashed assets. */
function pwaServiceWorkerPlugin(): Plugin {
  return {
    name: 'openbook-pwa-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const bundleFiles = Object.keys(bundle)
        .filter((fileName) => fileName !== 'index.html' && fileName !== '404.html' && !fileName.endsWith('.map'))
        .sort();
      const precache = [
        './',
        ...bundleFiles.map((fileName) => `./${fileName}`),
        './manifest.webmanifest',
        `./favicon.ico?v=${appVersion}`,
        `./assets/icons/icon.svg?v=${appVersion}`,
        `./assets/icons/icon-192x192.png?v=${appVersion}`,
        `./assets/icons/icon-512x512.png?v=${appVersion}`,
        `./books/the-great-gatsby.epub?v=${appVersion}`,
      ];
      const source = readFileSync(swTemplateFile, 'utf8')
        .replaceAll('__CACHE_VERSION__', appVersion)
        .replace('__PRECACHE_MANIFEST__', JSON.stringify([...new Set(precache)], null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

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
    pwaAssetsPlugin(),
    // Favicon/PWA icons and manifest are generated on build from resources/icon.svg.
    // Generated files in public/ are ignored by git and recreated by this plugin on dev/build.
    // Icons and favicon are transparent (background only in manifest background_color), except
    // apple-touch-icon 180x180: iOS fills transparency with black, so it is opaque (#F7F3EC)
    // and excluded from the manifest. Manifest URLs are relative so GitHub Pages subpaths work.
    pluginUpdateIcons({
      pathInputFile: iconSourceFile,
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
      // The manifest is written by pwaAssetsPlugin so icon URLs can include a version query.
    }),
    pwaServiceWorkerPlugin(),
    spaFallbackPlugin(),
  ],
  resolve: {
    alias: {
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
