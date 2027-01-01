# OpenBook

Локальное веб-приложение для чтения книг, комиксов и PDF из вашей библиотеки **Jellyfin**. Только фронтенд: свой бэкенд не нужен, все данные — в браузере, обмен с Jellyfin идёт напрямую.

## Возможности

- **Jellyfin**: вход по логину/паролю и Quick Connect, библиотека книг, обложки, избранное, прочитанное, синхронизация прогресса и аннотаций.
- **Читалка**: EPUB (epub.js), PDF (pdf.js), CBZ (JSZip) и CBR (unrar WASM, WebAssembly). Собственный интерфейс на HeroUI: темы, шрифт, размер, межстрочный интервал, поля, выравнивание, страничный/прокручиваемый режим, RTL, приглушение сканов, вписать/по ширине, масштаб, разворот, оглавление, поиск, закладки, выделения и заметки.
- **Скачивание**:
  - «Скачать на устройство» — файл сохраняется в OPFS и читается без сети;
  - «Сохранить файл на устройство» — оригинал сохраняется в файловую систему (File System Access API с прогрессом, иначе обычная загрузка браузера);
  - честные статусы: `На устройстве`, `Устарело` (ETag файла на сервере изменился после скачивания), `Файл отсутствует`, `Ошибка`, `Ожидает синхронизации`.
- **Синхронизация и офлайн**: TanStack DB (IndexedDB-коллекции) хранит книги, прогресс, аннотации, загрузки и очередь; изменения уходят в Jellyfin при возврате сети. Service worker кэширует оболочку приложения.
- **PWA**: устанавливается на телефон и десктоп, тёмная/светлая тема, русский и английский языки.

Поддерживаемые форматы: `epub`, `pdf`, `cbz`, `cbr`. Форматы `fb2`, `mobi`, `azw3` пока не открываются (показывается понятное сообщение).

## Стек

- React 19, Vite 8, TanStack Router (file-based), TanStack Query, TanStack DB (`@tanstack/react-db` 1.0 RC), TanStack Virtual
- HeroUI v3 + Tailwind CSS v4, lucide-react через реестр иконок
- Zod, Biome, Vitest, TypeScript 7

## Быстрый старт

Требования: Node.js 24+, pnpm 10 (через `corepack`).

```bash
corepack pnpm install
corepack pnpm dev
```

Откройте http://localhost:5173 и укажите адрес своего Jellyfin.

Проверки:

```bash
corepack pnpm check   # Biome + иконки + локали + карточки + типы + тесты
corepack pnpm build   # сборка в dist/
```

## Подключение к Jellyfin

1. В Jellyfin должна быть библиотека типа **Books** (Jellyfin 12 читает книги сам; для старых версий нужен Bookshelf).
2. Приложение обращается к Jellyfin API напрямую из браузера:
   - Jellyfin должен разрешать CORS для origin приложения (по умолчанию Jellyfin отвечает на запросы с любого origin; если в вашей конфигурации CORS ограничен — добавьте домен приложения).
   - **Mixed content**: если приложение открыто по `https://`, Jellyfin тоже должен быть доступен по `https://`. Для Jellyfin в локальной сети без HTTPS используйте свой сервер с reverse proxy (см. ниже) или отдавайте приложение по `http://` в локальной сети (тогда недоступны service worker и офлайн-оболочка, но чтение и скачивание работают).
   - Токен передаётся только в заголовке `Authorization`, в URL он не попадает.

## Хранилище

- **TanStack DB** (`@tanstack/react-db`) — коллекции `items`, `progress`, `annotations`, `downloads`, `queue` в IndexedDB и `settings` в localStorage. UI подписан на live-queries и обновляется мгновенно; мутации оптимистичны.
- **OPFS** — байты скачанных книг. При старте проверяется целостность: пропавшие файлы помечаются `Отсутствует`, потерянные версии — `Устарело`.
- **Очередь синхронизации** — устойчивый outbox для избранного, прочитанного, прогресса и аннотаций (`DisplayPreferences` Jellyfin, ключ `openbookAnnotations`). При офлайне копится и отправляется позже; при возврате сети выполняется повторная синхронизация библиотеки.
- «Очистить локальные данные» и «Отключиться» удаляют локальные метаданные, скачанные файлы, прогресс и заметки.

## Деплой

### GitHub Pages

В репозитории есть workflow `.github/workflows/deploy.yml`: деплой на GitHub Pages запускается **только по пушу тега версии** `vX.Y.Z` (обычные пуши в `main` ничего не публикуют).

Версионирование:

- единственный источник версии — `version` в `package.json`; она же показывается в приложении («Настройки → О приложении»);
- перед деплоем workflow проверяет, что тег совпадает с версией в `package.json` и является самым старшим среди тегов `v*.*.*` — то есть Pages обновляется только при увеличении версии;
- выпуск новой версии: `corepack pnpm release:patch` (или `release:minor` / `release:major`) — команда поднимает версию, делает коммит и тег `vX.Y.Z`; затем `git push --follow-tags`.

Workflow запускает проверки, собирает проект с `BASE_PATH` (имя репозитория, либо `/` для `*.github.io`) и публикует на GitHub Pages.

Особенности:

- `base` Vite и `basepath` роутера берутся из `BASE_PATH`;
- `404.html` копируется из `index.html` для deep links;
- service worker и manifest регистрируются относительно base path;
- помните: GitHub Pages — HTTPS, поэтому Jellyfin должен быть доступен по HTTPS.

Локальная сборка под Pages:

```bash
BASE_PATH=/openbook/ corepack pnpm build
```

(в PowerShell: `$env:BASE_PATH='/openbook/'; corepack pnpm build`).

### Свой сервер (Docker / nginx / Caddy)

```bash
docker build -t openbook .
docker run --rm -p 8080:80 openbook
```

`deploy/nginx.conf` раздаёт SPA с fallback на `index.html` и правильными cache-заголовками. Для доступа к Jellyfin по HTTPS поставьте reverse proxy (Caddy/nginx) перед Jellyfin и приложением; если приложение и Jellyfin на одном домене (например, `https://host/openbook/` и `https://host/jellyfin/`), CORS не нужен.

Переменные сборки:

- `BASE_PATH` — базовый путь приложения (по умолчанию `/`).

## Ограничения

- Только клиент: нет собственного сервера, аккаунты и права — на стороне Jellyfin. Токен сессии хранится в `localStorage` (следствие отказа от бэкенда).
- Форматы `fb2`, `mobi`, `azw3` в этой версии не поддерживаются.
- CBR поддерживает архивы RAR4/RAR5, читаемые `node-unrar-js`; повреждённые/запароленные архивы покажут ошибку.
- Прогресс для PDF/комиксов синхронизируется в пересчёте на процент (Jellyfin не хранит страницы книг).
- На iOS офлайн-оболочка и OPFS требуют HTTPS и установки PWA на домашний экран (iOS 16.4+).

## Структура

```text
src/
  routes/            # TanStack Router: sign-in, _app.*, read.$bookId
  components/        # AppShell, BookCover, BookCard, StateView, PageHeader
  reader/            # EpubView, PdfView, ComicView, ReaderSheet, протокол
  lib/
    jellyfin/        # клиент и типы Jellyfin
    db.ts            # коллекции TanStack DB
    sync.ts          # синхронизация, очередь, аннотации
    downloads.ts     # OPFS-загрузки, целостность, сохранение файла на диск
    opfs.ts          # работа с OPFS и Storage API
    auth.tsx         # сессия и жизненный цикл синхронизации
    settings.ts      # настройки и темы читалки
    covers.ts        # кэш обложек
  ui/                # базовые UI-компоненты поверх HeroUI
  locales/           # ru.json / en.json
scripts/             # проверки локалей, иконок, вложенности Card
```
