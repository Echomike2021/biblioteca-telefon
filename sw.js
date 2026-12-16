// Pagina merge și fără internet: fișierele programului stau în memoria browserului (cărțile sunt în OPFS, nu aici).
const VERSIUNE = 'v5';
const FISIERE = ['./', 'index.html', 'app.js', 'db.js', 'stil.css', 'manifest.webmanifest', 'iconita-180.png', 'iconita-512.png',
  'sqlite/sqlite3.mjs', 'sqlite/sqlite3.wasm'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSIUNE).then((c) => c.addAll(FISIERE.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== VERSIUNE).map((x) => caches.delete(x))))
  .then(() => self.clients.claim())));
// întâi rețeaua (ca să vină versiunea nouă), iar fără internet, ce e păstrat
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  const rel = u.pathname.slice(new URL(self.registration.scope).pathname.length) || './';
  if (e.request.method !== 'GET' || u.origin !== location.origin || !FISIERE.includes(rel)) return;
  // no-cache: întreabă serverul de fiecare dată (GitHub Pages îi spune browserului să păstreze fișierele 10 minute)
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) { const copie = r.clone(); caches.open(VERSIUNE).then((c) => c.put(rel, copie)); } return r; })
    .catch(() => caches.match(rel)));
});
