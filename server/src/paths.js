// Caddy strips the public mount before proxying. The upstream URL cannot reveal it.
// Use explicit configuration, never a browser-controlled forwarding header.
export function publicBase(value = '') {
  if (typeof value !== 'string' || (value && (!value.startsWith('/') || value.startsWith('//'))) ||
      /[\\?#%\s<>"'&]/.test(value) || value.split('/').some(part => part === '.' || part === '..'))
    throw new Error('DEALSOUL_BASE_PATH must be an absolute URL path without query, escapes or dot segments');
  const parts = value.split('/').filter(Boolean);
  return '/' + (parts.length ? parts.join('/') + '/' : '');
}

export function withBase(html, base) {
  // The configured base is validated, and must precede every URL-bearing element.
  const tag = `<base href="${base}">`;
  if (/<base\b/i.test(html)) throw new Error('Client HTML must not supply its own base element');
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, match => match + tag);
  return html.replace(/<!doctype[^>]*>/i, match => match + tag);
}
