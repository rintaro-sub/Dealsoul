/** Keep API requests on the page's origin, under Vite's public app base. */
export function apiBase(baseUrl: string = '/') {
 // An asset CDN must not become the destination for session tokens or saves.
 const base = /^https?:\/\//i.test(baseUrl) ? new URL(baseUrl).pathname : baseUrl || './';
 return `${base.replace(/\/+$/, '')}/api`;
}
