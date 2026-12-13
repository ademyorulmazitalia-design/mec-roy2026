// ============================================
// SERVICE WORKER - MEC-ROY Gestione Ore
// Solo cache. Le notifiche sono gestite da firebase-messaging-sw.js
// ============================================

const CACHE_NAME = 'mecroy-cache-v49-fix40';

// File da mettere in cache (per funzionamento offline)
const FILES_TO_CACHE = [
  './',
  './index.html',
  './style.css?v=2026-fix40',
  './script.js?v=2026-fix40',
  './lingue.js?v=2026-fix40',
  './manifest.json',
  './images/logo.png',
  './images/logo-192.png',
  './images/logo-512.png',
  './login-foto.js?v=2026-fix40'
];

// ============================================
// INSTALLAZIONE
// ============================================
self.addEventListener('install', (event) => {
  console.log('📦 Service Worker: installazione...');
  
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('📦 Service Worker: cache aperta');
      return cache.addAll(FILES_TO_CACHE);
    }).then(() => {
      console.log('✅ Service Worker: installato');
      return self.skipWaiting();
    })
  );
});

// ============================================
// ATTIVAZIONE
// ============================================
self.addEventListener('activate', (event) => {
  console.log('🔄 Service Worker: attivazione...');
  
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            console.log('🗑️ Service Worker: rimuovo cache vecchia:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => {
      console.log('✅ Service Worker: attivato');
      return self.clients.claim();
    })
  );
});

// ============================================
// FETCH - STRATEGIA "NETWORK FIRST"
// ============================================
self.addEventListener('fetch', (event) => {
  // Non gestire richieste a Firebase
  if (event.request.url.includes('firebase') || 
      event.request.url.includes('googleapis') ||
      event.request.url.includes('gstatic') ||
      event.request.url.includes('cdnjs')) {
    return;
  }
  
  // Per HTML, JS, CSS → SEMPRE dalla rete (aggiornamento automatico)
  const url = event.request.url;
  const pathname = new URL(url).pathname;
  const isHTML = pathname.endsWith('.html') || pathname.endsWith('/');
  const isJS = pathname.endsWith('.js');
  const isCSS = pathname.endsWith('.css');
  
  if (isHTML || isJS || isCSS) {
    // NETWORK FIRST: prova la rete, se fallisce usa la cache
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          // Salva in cache per uso offline
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
          return response;
        })
        .catch(() => {
          // Se la rete fallisce (offline), usa la cache
          return caches.match(event.request);
        })
    );
    return;
  }
  
  // Per immagini e altri file → prima la cache, poi la rete
  event.respondWith(
    caches.match(event.request).then((response) => {
      return response || fetch(event.request).then((networkResponse) => {
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseToCache);
        });
        return networkResponse;
      });
    })
  );
});

// Click su notifica locale (app aperta): riporta all'app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './index.html';
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) return c.focus(); }
    if (clients.openWindow) return clients.openWindow(url);
  }));
});


// Background Sync (Android/Chrome): risveglia le finestre aperte;
// l'invio vero lo fa la pagina loggata, perché la coda è per utente
// e serve la sessione Firebase Auth. iPhone: invio a riapertura/online.
self.addEventListener('sync', (event) => {
  if (event.tag !== 'mecroy-coda-offline') return;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(clients => clients.forEach(c => c.postMessage({ tipo: 'mecroy-coda-offline-sync' }))));
});
