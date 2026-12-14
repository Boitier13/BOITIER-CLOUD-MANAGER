/** Comparaison stricte des URL locales après normalisation Chromium/Windows. */
export function localFileKey(value: string, windows: boolean): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'file:' || url.search || url.hash || url.username || url.password || url.port) return null;
    const path = decodeURIComponent(url.pathname);
    if (path.includes('\0') || path.includes('\\')) return null;
    return `${url.hostname.toLowerCase()}${windows ? path.toLowerCase() : path}`;
  } catch { return null; }
}
