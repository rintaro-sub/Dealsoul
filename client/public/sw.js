/* Public static files only. Never cache HTML from the application or any game/auth request. */
const BASE = new URL('./', self.registration.scope);
const PREFIX = 'dealsoul-shell-' + encodeURIComponent(BASE.pathname) + '-';
const VERSION = PREFIX + '__BUILD_VERSION__';
const offline = new URL('offline.html', BASE).href;
function staticURL(url) {
  if(url.origin!==BASE.origin || !url.pathname.startsWith(BASE.pathname) || url.search)return false;
  const path=url.pathname.slice(BASE.pathname.length);
  return path==='offline.html' || path==='manifest.webmanifest' ||
    /^icons\/(?:icon-(?:192|512)|maskable-512)\.png$/.test(path) ||
    /^assets\/[\w-]+\.(?:js|css|woff2)$/.test(path);
}
self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache=>cache.add(new Request(offline,{cache:'reload',credentials:'same-origin'}))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET' || url.origin!==BASE.origin || !url.pathname.startsWith(BASE.pathname))return;
  const path=url.pathname.slice(BASE.pathname.length);
  if(path==='api' || path.startsWith('api/') || /(?:^|\/)(?:login|logout|save|load)(?:[/.?]|$)/.test(path))return;
  if(req.mode==='navigate') {
    // Network HTML is deliberately never written to Cache Storage, including login pages.
    event.respondWith(fetch(req).catch(()=>caches.match(offline).then(r=>r || Response.error())));
  } else if(staticURL(url)) {
    event.respondWith(fetch(req).then(async response=>{
      if(response.ok && !response.redirected && response.type!=='opaque' && !response.headers.has('set-cookie') && !/no-store/i.test(response.headers.get('cache-control')||'')) {
        const cache=await caches.open(VERSION);await cache.put(req,response.clone());
      }
      return response;
    }).catch(()=>caches.match(req).then(r=>r || Response.error())));
  }
});
