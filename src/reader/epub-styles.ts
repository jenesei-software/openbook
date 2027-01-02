import type { ReaderSettings, ReaderThemeColors } from '../lib/app/settings';

function styleCss(settings: ReaderSettings, theme: ReaderThemeColors, withMargins = true): string {
  const font =
    settings.font === 'publisher'
      ? null
      : (() => {
          switch (settings.font) {
            case 'serif':
              return "Georgia, 'Iowan Old Style', 'Times New Roman', serif";
            case 'sans':
              return "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
            case 'mono':
              return "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
            default:
              return null;
          }
        })();
  const textAlign = settings.justify ? 'justify' : 'start';
  const textAlignLast = settings.justify ? 'start' : 'auto';
  const hyphens = settings.justify ? 'auto' : 'manual';
  return `
    html, body { background: ${theme.bg} !important; color: ${theme.fg} !important; }
    html { font-size: ${settings.fontSize}% !important; }
    body {
      font-size: 1rem !important;
      line-height: ${settings.lineHeight} !important;
      text-align: start !important;
      ${withMargins ? `padding-left: ${settings.margin}px !important;\n      padding-right: ${settings.margin}px !important;` : ''}
      ${settings.flow === 'scrolled' ? 'max-width: 760px !important; margin-left: auto !important; margin-right: auto !important;' : ''}
      ${theme.bold ? 'font-weight: 600 !important;' : ''}
      box-sizing: border-box;
    }
    body p:not([data-ob-align-preserve]),
    body div:not([data-ob-align-preserve]),
    body li:not([data-ob-align-preserve]),
    body dd:not([data-ob-align-preserve]),
    body dt:not([data-ob-align-preserve]),
    body blockquote:not([data-ob-align-preserve]) {
      text-align: ${textAlign} !important;
      text-align-last: ${textAlignLast} !important;
      -webkit-hyphens: ${hyphens};
      hyphens: ${hyphens};
      word-break: ${settings.justify ? 'break-word' : 'normal'};
    }
    ${font ? `body, body *:not(code):not(pre):not(kbd):not(samp) { font-family: ${font} !important; }` : ''}
    a, a * { color: ${theme.accent} !important; }
    img, svg, video { max-width: 100% !important; height: auto !important; }
    pre, code { white-space: pre-wrap !important; word-break: break-word; }
    ::selection { background: ${theme.accent}55; }
  `;
}

// Remember prose that the publisher centred/right-aligned (titles, captions, verses)
// before our reader styles override text alignment, so justification/ragged-right
// only affects normal paragraphs.
function markPublisherAlignment(contents: any): void {
  try {
    const doc: Document = contents.document;
    const win: Window | undefined = contents.window ?? doc?.defaultView ?? undefined;
    if (!doc?.documentElement || !win || doc.documentElement.dataset.obAlignmentMarked) return;
    for (const element of Array.from(doc.querySelectorAll('p, div, li, dd, dt, blockquote'))) {
      const align = win.getComputedStyle(element).textAlign;
      if (align === 'center' || align === 'right' || align === 'end') {
        element.setAttribute('data-ob-align-preserve', align);
      }
    }
    doc.documentElement.dataset.obAlignmentMarked = '1';
  } catch {
    // Best-effort; alignment overrides still work for everything else.
  }
}

const marginPatchedContents = new WeakSet<object>();

function applyBodyMargin(contents: any, margin: number): void {
  try {
    const body = contents?.document?.body as HTMLElement | undefined;
    if (!body) return;
    // epub.js writes padding-left/right inline with !important on every layout pass
    // (gap/2), so a stylesheet rule alone cannot change the margins.
    body.style.setProperty('padding-left', `${margin}px`, 'important');
    body.style.setProperty('padding-right', `${margin}px`, 'important');
    // Column width is (pageWidth - 2 * margin), so the gap must be 2 * margin for the
    // next column to land exactly at the start of the next page with the same margin.
    body.style.setProperty('column-gap', `${margin * 2}px`, 'important');
  } catch {
    // The content document can be detached mid-navigation.
  }
}

function installMarginOverride(contents: any, margin: number): void {
  contents.__obMargin = margin;
  applyBodyMargin(contents, margin);
  if (!contents || typeof contents !== 'object' || marginPatchedContents.has(contents)) return;
  marginPatchedContents.add(contents);
  for (const method of ['columns', 'size'] as const) {
    const original = contents[method];
    if (typeof original !== 'function') continue;
    contents[method] = function patchedLayout(this: any, ...args: any[]) {
      const result = original.apply(this, args);
      applyBodyMargin(contents, contents.__obMargin ?? margin);
      return result;
    };
  }
}

/** Applies reader typography/theme CSS to a Foliate-rendered document. */
export function applyFoliateContentStyles(doc: Document, settings: ReaderSettings, theme: ReaderThemeColors): void {
  try {
    if (!doc?.head) return;
    markPublisherAlignment({ document: doc, window: doc.defaultView ?? undefined });
    let style = doc.getElementById('openbook-reader-style') as HTMLStyleElement | null;
    if (!style) {
      style = doc.createElement('style');
      style.id = 'openbook-reader-style';
      doc.head.appendChild(style);
    }
    style.textContent = styleCss(settings, theme, false);
  } catch {
    // The content document can be detached mid-navigation.
  }
}

export function applyEpubContentStyles(contents: any, settings: ReaderSettings, theme: ReaderThemeColors): void {
  try {
    const doc: Document = contents.document;
    if (!doc?.head) return;
    markPublisherAlignment(contents);
    let style = doc.getElementById('openbook-reader-style') as HTMLStyleElement | null;
    if (!style) {
      style = doc.createElement('style');
      style.id = 'openbook-reader-style';
      doc.head.appendChild(style);
    }
    style.textContent = styleCss(settings, theme);
    installMarginOverride(contents, settings.margin);
  } catch {
    // The content document can be detached mid-navigation.
  }
}
