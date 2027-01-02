/* Rajrup's Bookshelf — service worker
   v4: cache bumped so every phone drops the older page it kept
   v3: the page is network-first with a short timeout so a slow connection
   falls back to the copy on the phone instead of leaving a half-drawn screen,
   and every asset it asks for comes from one version of the app. */
var CACHE = 'bookshelf-v4';
var SHELL = ['./', './index.html', './manifest.webmanifest'];
/* how long the network gets before the cached page is used */
var PAGE_TIMEOUT = 3500;

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(SHELL).catch(function () { return c.add('./'); });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function cachePut(req, res) {
  if (!res || res.status !== 200 || res.type === 'opaque') return;
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
}

function cachedPage(req) {
  return caches.match(req).then(function (hit) {
    return hit || caches.match('./index.html') || caches.match('./');
  });
}

/* network first, but never wait longer than PAGE_TIMEOUT for it: the fresh
   copy is still stored for the next open */
function pageFromNetwork(req) {
  var net = fetch(req).then(function (res) {
    cachePut(req, res);
    return res;
  });
  return new Promise(function (resolve) {
    var settled = false;
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      cachedPage(req).then(function (hit) { resolve(hit || fetch(req)); });
    }, PAGE_TIMEOUT);
    net.then(function (res) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    }, function () {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cachedPage(req).then(function (hit) { resolve(hit || Response.error()); });
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  var accept = req.headers.get('accept') || '';
  var isPage = req.mode === 'navigate' || accept.indexOf('text/html') !== -1;

  if (isPage) {
    e.respondWith(pageFromNetwork(req));
    return;
  }

  /* assets: the cached copy paints instantly, the network refreshes it */
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        cachePut(req, res);
        return res;
      });
      if (hit) { net.catch(function () {}); return hit; }
      return net.catch(function () { return hit || Response.error(); });
    })
  );
});
