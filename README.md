<p align="center">
  <img src="resources/icon.svg" width="96" height="96" alt="OpenBook icon" />
</p>

<h1 align="center">OpenBook</h1>

<p align="center">
  A local-first PWA reader for books, comics and PDFs from your <strong>Jellyfin</strong> library.
</p>

<p align="center">
  <a href="https://jenesei-software.github.io/openbook/"><img alt="Live demo" src="https://img.shields.io/badge/Live%20demo-OpenBook-6D4AC4?style=for-the-badge" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge" /></a>
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white" />
  <img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white" />
  <img alt="PWA" src="https://img.shields.io/badge/PWA-ready-5A0FC8?style=for-the-badge" />
</p>

OpenBook is a frontend-only application: there is no backend to host, all data stays in your browser, and requests go directly to your Jellyfin server. It works offline, supports a local library without Jellyfin, and ships as an installable PWA.

## Screenshots

Screenshots use public-domain books from [Project Gutenberg](https://www.gutenberg.org/) in the local library mode.

|                       Home                        |                     Library                      |
| :-----------------------------------------------: | :----------------------------------------------: |
| ![Home screen](docs/screenshots/home-desktop.png) | ![Library](docs/screenshots/library-desktop.png) |

|                    Book details                    |                       Reader                        |
| :------------------------------------------------: | :-------------------------------------------------: |
| ![Book details](docs/screenshots/book-desktop.png) | ![EPUB reader](docs/screenshots/reader-desktop.png) |

<p align="center">
  <img src="docs/screenshots/home-mobile.png" width="24%" alt="OpenBook home on mobile" />
  <img src="docs/screenshots/library-mobile.png" width="24%" alt="OpenBook library on mobile" />
  <img src="docs/screenshots/reader-mobile.png" width="24%" alt="OpenBook reader on mobile" />
</p>

## Features

- **Jellyfin integration** — password and Quick Connect sign-in, books library, covers, favorites, read state, reading progress and annotation sync, plus Jellyfin Collections (BoxSet).
- **Local library** — upload EPUB, PDF, CBZ and CBR files without a server, organize them into folders, and extract covers and metadata automatically. Local books remain available after signing in to Jellyfin.
- **Reader** - custom reading UI built on HeroUI for EPUB (`epub.js`), PDF (`pdf.js`), CBZ (`fflate`) and CBR (`node-unrar-js` WASM).
  - Themes: Original, Paper, Sepia, Bold, Quiet, Night.
  - Typography: font, text size, line height, margins, justification and paged/scrolled flow.
  - Layout: page/width fit, zoom, comic spreads and RTL.
  - Tools: table of contents, search, bookmarks, highlights, notes, annotations sync and reading progress.
  - Appearance can be stored per book or shared globally across all books.
- **Offline downloads** — books are stored in OPFS and read without a network connection.
  - Transparent statuses: on device, outdated (server ETag changed), missing file, error and pending sync.
  - Auto-save stores already-fetched bytes for offline reading.
  - Original files can also be saved to the device via the File System Access API or a regular browser download.
- **Sync and offline queue** — TanStack DB stores books, folders, progress, annotations, downloads, collections and the sync queue in IndexedDB. Offline mutations are queued and flushed when the network returns.
- **PWA** - installable on mobile and desktop, service worker app-shell caching, light/dark themes, and 9 UI languages: English, Russian, Spanish, German, Italian, Portuguese, Polish, Simplified Chinese and Hindi.

Supported formats: `epub`, `pdf`, `cbz`, `cbr`. The `fb2`, `mobi` and `azw3` formats are recognized but not rendered yet — OpenBook shows a clear unsupported-format message instead.

## Tech stack

- React 19, Vite 8, TanStack Router (file-based), TanStack Query, TanStack DB (`@tanstack/react-db`), TanStack Virtual
- HeroUI v3, Tailwind CSS v4, `@onlymoein/liquidglass`, `lucide-react` via a shared icon registry
- `epub.js`, `pdf.js`, `fflate`, `node-unrar-js`
- Zod, Biome, Vitest, TypeScript 7

## Quick start

Requirements: Node.js 24+ and pnpm 10 (via `corepack`).

```bash
corepack pnpm install
corepack pnpm dev
```

Open http://localhost:5173 and enter your Jellyfin server address, or choose **Continue locally** to use the local library without a server.

Checks and production build:

```bash
corepack pnpm check   # Biome + icons + locales + card nesting + types + tests
corepack pnpm build   # build into dist/
```

## Connecting to Jellyfin

1. Your Jellyfin server needs a library with the **Books** content type (Jellyfin 12 supports books natively; older versions need the Bookshelf plugin).
2. OpenBook calls the Jellyfin API directly from the browser:
   - Jellyfin must allow CORS for the app origin. By default Jellyfin accepts requests from any origin; if CORS is restricted in your setup, allow the app domain.
   - **Mixed content:** if the app is served over `https://`, Jellyfin must also be reachable over `https://`. For a local-network Jellyfin without HTTPS, put a reverse proxy in front of it (see below) or serve the app over `http://` on the local network. In the latter case service workers and the offline shell are unavailable, but reading and downloads still work.
   - The session token is sent only in the `Authorization` header, never in the URL.

## Storage and offline

- **TanStack DB** (`@tanstack/react-db`) — `items`, `folders`, `progress`, `annotations`, `downloads`, `collections` and `queue` collections in IndexedDB, plus `settings` in localStorage. The UI uses live queries, so updates are reflected immediately; mutations are optimistic.
- **OPFS** — downloaded book bytes. On startup OpenBook checks integrity and marks missing or outdated files accordingly.
- **Sync queue** — a durable outbox for favorites, read state, progress and annotations (`DisplayPreferences` in Jellyfin, key `openbookAnnotations`). Changes accumulate offline and are flushed later; the library is re-synced when the network returns.
- **Clear local data / Disconnect** removes local metadata, downloaded files, progress and notes. Locally imported books are preserved when disconnecting from Jellyfin.

## Deployment

### GitHub Pages

The repository includes `.github/workflows/deploy.yml`. A GitHub Pages deployment runs **only when a version tag `vX.Y.Z` is pushed**; regular pushes to `main` do not publish anything.

Versioning:

- the single source of truth is `version` in `package.json`; the app displays it under **Settings → About**;
- before deploying, the workflow verifies that the tag matches the `package.json` version and is the highest `v*.*.*` tag — Pages only updates when the version increases;
- to cut a release: `corepack pnpm release:patch` (or `release:minor` / `release:major`) bumps the version and creates a commit and tag `vX.Y.Z`, then run `git push --follow-tags`.

The workflow runs the checks, builds the app with `BASE_PATH` (the repository name, or `/` for `*.github.io`), and publishes it to GitHub Pages.

Details:

- Vite `base` and router `basepath` come from `BASE_PATH`;
- `404.html` is copied from `index.html` so deep links work on static hosting;
- the service worker and manifest use relative paths so subpath hosting works;
- remember that GitHub Pages is HTTPS-only, so Jellyfin must also be available over HTTPS.

Local Pages build:

```bash
BASE_PATH=/openbook/ corepack pnpm build
```

PowerShell:

```powershell
$env:BASE_PATH='/openbook/'; corepack pnpm build
```

### Self-hosting (Docker / nginx / Caddy)

```bash
docker build -t openbook .
docker run --rm -p 8080:80 openbook
```

`deploy/nginx.conf` serves the SPA with an `index.html` fallback and proper cache headers. For HTTPS access to Jellyfin, place a reverse proxy (Caddy/nginx) in front of Jellyfin and the app. If the app and Jellyfin share a domain (for example `https://host/openbook/` and `https://host/jellyfin/`), no CORS configuration is needed.

Build variable:

- `BASE_PATH` — base path of the application (default `/`).

## Limitations

- Frontend-only: there is no custom server; accounts and permissions are handled by Jellyfin. The session token lives in localStorage, which is a consequence of having no backend.
- `fb2`, `mobi` and `azw3` are not supported yet.
- CBR supports RAR4/RAR5 archives readable by `node-unrar-js`; damaged or password-protected archives produce an error.
- PDF and comic progress syncs as a percentage (Jellyfin does not store book page numbers).
- On iOS, the offline shell and OPFS require HTTPS and installing the PWA to the home screen (iOS 16.4+).

## Project structure

```text
src/
  routes/            # TanStack Router: sign-in, _app.*, read.$bookId
  components/        # app components (app-shell, mobile-top-bar, book-card, skeleton, ...)
    ui/              # HeroUI-based primitives, modals, notifications, icon registry
  reader/            # EPUB/PDF/comic views and reader UI
  lib/
    app/             # auth, settings, theme, chunk reload, transition direction
    data/            # db, queries, sync, downloads, opfs, book-source, covers, status, sanitize
    i18n/            # i18n provider, message keys, language detection
    jellyfin/        # Jellyfin API client and types
    __tests__/       # unit tests
  locales/           # en-US, ru-RU, es-ES, de-DE, it-IT, pt-BR, pl-PL, zh-Hans-CN, hi-IN
  styles.css
  main.tsx / router.tsx
resources/           # PWA source assets: icon.svg and service worker template
scripts/             # locale, icon and card-nesting checks
deploy/              # nginx configuration for self-hosting
```

## Contributing

Issues and pull requests are welcome. Before opening a PR, please run:

```bash
corepack pnpm check
```

Keep the existing code style (Biome, single quotes, 2-space indentation), add English comments, and update `src/locales/en-US.json` together with all other locale files when changing UI copy.

## Acknowledgements

OpenBook is built on the excellent open-source work of React, Vite, TanStack, HeroUI, Tailwind CSS, `@onlymoein/liquidglass`, `epub.js`, `pdf.js`, `fflate`, `node-unrar-js` and `lucide-react`.

## License

[MIT](LICENSE)
