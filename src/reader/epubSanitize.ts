const EPUB_CSP =
  "default-src 'none'; script-src 'none'; worker-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; style-src 'unsafe-inline' file: data: blob: https: http:; img-src file: data: blob: https: http:; font-src file: data: blob: https: http:; media-src file: data: blob: https: http:;";

// We enable the sandbox's allow-scripts flag solely so WebKit/iOS delivers events to
// listeners attached to the iframe window (without it, sandboxed content is isolated from
// parent-attached listeners and taps stop working after the first one). To keep EPUB content
// unable to run code, strip anything executable and inject a restrictive CSP.
export function sanitizeEpubDocument(doc: Document): void {
  try {
    if (!doc?.documentElement) return;
    for (const element of Array.from(doc.querySelectorAll('script, iframe, frame, object, embed, applet'))) {
      element.remove();
    }
    for (const meta of Array.from(doc.querySelectorAll('meta[http-equiv]'))) {
      if (/refresh/i.test(meta.getAttribute('http-equiv') ?? '')) meta.remove();
    }
    for (const element of Array.from(doc.querySelectorAll('*'))) {
      for (const attr of Array.from(element.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) {
          element.removeAttributeNode(attr);
        } else if (
          /^(?:href|src|xlink:href|poster|action|formaction|data|codebase)$/.test(name) &&
          /^\s*(?:javascript|vbscript|data:text\/html)/i.test(attr.value)
        ) {
          element.removeAttributeNode(attr);
        }
      }
    }
    const head = doc.head ?? doc.getElementsByTagName('head')[0] ?? doc.documentElement;
    const csp = doc.createElement('meta');
    csp.setAttribute('http-equiv', 'Content-Security-Policy');
    csp.setAttribute('content', EPUB_CSP);
    head.insertBefore(csp, head.firstChild);
  } catch {
    // Sanitising is best-effort; the CSP still blocks scripts in the rendered document.
  }
}
