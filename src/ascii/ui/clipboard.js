// Clipboard shared by all text widgets. Always keeps an in-app copy (works headless / in tests) and mirrors
// to the system clipboard when the browser allows it.
let internal = '';

function legacyCopy(text) {
  if (typeof document === 'undefined') return;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch { /* clipboard unavailable */ }
}

export const clipboard = {
  get text() { return internal; },
  copy(text) {
    internal = String(text);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(internal).catch(() => legacyCopy(internal));
      } else legacyCopy(internal);
    } catch { legacyCopy(internal); }
  },
};
