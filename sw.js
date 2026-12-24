/* عامل الخدمة: تثبيت التطبيق + فتحه بدون نت من نسخة محفوظة */
var V = 'wd-shell-v11';
var SHELL = ['./', './index.html', './styles.css?v=153', './data.js?v=25', './app.js?v=160',
  './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './apple-touch-icon-180.png', './favicon-32.png'];
var EXT = [
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js',
  'https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap'
];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(V).then(function (c) {
    var jobs = SHELL.map(function (u) {
      return c.add(new Request(u, { cache: 'reload' })).catch(function () { });
    });
    EXT.forEach(function (u) {
      jobs.push(c.add(new Request(u, { mode: 'no-cors' })).catch(function () { }));
    });
    return Promise.all(jobs);
  }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  var host = url.hostname;
  if (url.origin === self.location.origin) {
    if (url.pathname.indexOf('/__/') === 0) return;      /* مساعد تسجيل الدخول */
    e.respondWith(networkFirst(req));
    return;
  }
  if (host === 'www.gstatic.com' && url.pathname.indexOf('/firebasejs/') === 0) { e.respondWith(cacheFirst(req)); return; }
  if (host === 'fonts.googleapis.com' || host === 'fonts.gstatic.com') { e.respondWith(cacheFirst(req)); return; }
});

function cacheFirst(req) {
  return caches.open(V).then(function (cache) {
    return cache.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && (res.status === 200 || res.type === 'opaque')) { try { cache.put(req, res.clone()); } catch (e) { } }
        return res;
      });
    });
  });
}

function networkFirst(req) {
  return caches.open(V).then(function (cache) {
    return fetch(req).then(function (res) {
      if (res && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(function (err) {
      return cache.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') {
          return cache.match('./index.html').then(function (idx) { if (idx) return idx; throw err; });
        }
        throw err;
      });
    });
  });
}
