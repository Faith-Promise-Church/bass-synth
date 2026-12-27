// Keeps Bass Synth playable with no network once it has been opened online.
// Sounds and fonts come from the cache first. The app's own files come from the network when it answers within 3 seconds, so an update shows up on the next open.
const CACHE = 'bass-synth-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/tokens.css', 'css/app.css', 'js/app.js', 'js/audio.js', 'js/midi.js', 'js/model.js', 'js/clockout.js', 'js/flac.js', 'js/store.js', 'js/ui/kit.js', 'js/ui/perform.js', 'js/ui/edit.js', ...['worklet', 'core', 'dsp', 'voices', 'fx', 'notes', 'time', 'click'].map(f => `js/engine/${f}.js`),
  ...[300, 400, 500, 600, 700].map(w => `fonts/barlow-latin-${w}-normal.woff2`), 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'samples/finger.json', 'samples/finger-1.flac', 'samples/finger-2.flac', 'samples/finger-3.flac', 'samples/pick.json', 'samples/pick-1.flac', 'samples/pick-2.flac', 'samples/upright.json', 'samples/upright-1.flac', 'samples/upright-2.flac', 'samples/upright-3.flac'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('bass-synth-') && k !== CACHE) await caches.delete(k); await self.clients.claim(); })()); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), hit = await c.match(e.request, { ignoreSearch: true }); if (hit && /\/(samples|fonts|icons)\//.test(u.pathname)) return hit;
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }); if (!hit) return net;
    return Promise.race([net.catch(() => hit), new Promise(ok => setTimeout(() => ok(hit), 3000))]);
  })());
});
