import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDirectory = path.join(root, 'public');
const sourceIcon = path.join(root, 'resources', 'icon.svg');
const swTemplate = path.join(root, 'resources', 'sw-template.js');
const sizes = [57, 64, 72, 76, 114, 120, 144, 152, 180, 192, 256, 384, 512];
const missingSources = [sourceIcon, swTemplate].filter((file) => !fs.existsSync(file) || fs.statSync(file).size === 0);
if (missingSources.length > 0) {
  console.error('Missing PWA source files:');
  for (const file of missingSources) console.error(` - ${path.relative(root, file)}`);
  process.exit(1);
}

// Generated public files are ignored and recreated by the Vite plugin on dev/build.
// If they are present locally, make sure the manifest still references all required sizes.
const manifestPath = path.join(publicDirectory, 'manifest.webmanifest');
if (fs.existsSync(manifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const manifestSizes = new Set((manifest.icons ?? []).map((icon) => icon.sizes));
  // 180x180 is the opaque apple-touch-icon and is intentionally not part of the manifest.
  const missingInManifest = sizes.filter((size) => size !== 180 && !manifestSizes.has(`${size}x${size}`));
  if (missingInManifest.length > 0) {
    console.error(`manifest.webmanifest is missing icons: ${missingInManifest.join(', ')}`);
    process.exit(1);
  }
  console.log(`app icons source check passed: resources/icon.svg and manifest (${sizes.length} sizes).`);
} else {
  console.log('app icons source check passed: resources/icon.svg and resources/sw-template.js (generated at build).');
}
