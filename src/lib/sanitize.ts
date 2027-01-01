import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'blockquote',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'span',
  'div',
  'hr',
  'sub',
  'sup',
];

const ALLOWED_ATTR = ['href', 'title', 'target', 'rel'];

export interface OverviewContent {
  isHtml: boolean;
  content: string;
}

/**
 * Jellyfin book descriptions may come as plain text or as a small HTML fragment.
 * HTML is rendered sanitized; plain text keeps its line breaks.
 */
export function sanitizeOverview(raw: string | null | undefined): OverviewContent {
  const value = (raw ?? '').trim();
  if (!value) return { isHtml: false, content: '' };
  if (!/<\/?[a-z][\s\S]*>/i.test(value)) {
    return { isHtml: false, content: value };
  }
  try {
    let clean = DOMPurify.sanitize(value, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'input'],
    });
    clean = clean.replace(/<a\s/gi, '<a target="_blank" rel="noopener noreferrer" ');
    return { isHtml: true, content: clean };
  } catch {
    return { isHtml: false, content: value };
  }
}
