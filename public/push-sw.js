/*
 * Phone notifications, added to the app's service worker with
 * importScripts('push-sw.js') (see vite.config.ts).
 *
 * The server sends an encrypted JSON message: { title, body, url, tag }.
 * Anything unreadable still shows a plain notification, so a push is never
 * silently dropped (browsers expect every push to show something).
 *
 * The morning briefing push (Phase 11) also carries `briefing` (date,
 * headline, lines, ...) and `briefingOwner` (the uid it belongs to). It is
 * kept in the cache 'agri-briefing' under '/__briefing/u/<owner>' (the owner
 * URI-encoded) so Home can show it with no network, and only to that account:
 * on a shared phone another account never reads it. A briefing without an
 * owner is not kept. The old shared '/__briefing/latest' entry is removed.
 * Storing it never stops or delays the notification for long: any failure is
 * ignored.
 */

var BRIEFING_CACHE = 'agri-briefing';
var BRIEFING_KEY_PREFIX = '/__briefing/u/';
var LEGACY_BRIEFING_KEY = '/__briefing/latest';

function briefingKeyFor(owner) {
  if (typeof owner !== 'string' || owner.length === 0 || owner.length > 128) return null;
  return BRIEFING_KEY_PREFIX + encodeURIComponent(owner);
}

function isBriefingLike(b) {
  return (
    !!b &&
    typeof b === 'object' &&
    typeof b.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(b.date) &&
    typeof b.headline === 'string' &&
    Array.isArray(b.lines)
  );
}

// A cache that hangs must not hold the notification back: give up after 2 s.
function storeBriefing(briefing, owner) {
  try {
    var key = briefingKeyFor(owner);
    if (!isBriefingLike(briefing) || typeof caches === 'undefined') return Promise.resolve();
    var giveUp = new Promise(function (resolve) {
      setTimeout(resolve, 2000);
    });
    var store = caches
      .open(BRIEFING_CACHE)
      .then(function (cache) {
        // The old shared entry goes either way; the briefing is kept only with an owner.
        var steps = [cache.delete(LEGACY_BRIEFING_KEY).catch(function () {})];
        if (key) {
          steps.push(
            cache.put(key, new Response(JSON.stringify(briefing), { headers: { 'Content-Type': 'application/json' } }))
          );
        }
        return Promise.all(steps);
      })
      .catch(function () {});
    return Promise.race([store, giveUp]);
  } catch (error) {
    return Promise.resolve();
  }
}

self.addEventListener('push', function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = {};
  }
  if (!data || typeof data !== 'object') data = {};

  var title = typeof data.title === 'string' && data.title ? data.title.slice(0, 120) : 'AgriCopilot';
  var body = typeof data.body === 'string' ? data.body.slice(0, 300) : '';
  var url = typeof data.url === 'string' && data.url.charAt(0) === '/' ? data.url : '/';
  var options = {
    body: body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    data: { url: url },
  };
  if (typeof data.tag === 'string' && data.tag) {
    options.tag = data.tag.slice(0, 100);
    options.renotify = true;
  }
  // Store first (failures swallowed), then always show the notification.
  event.waitUntil(
    storeBriefing(data.briefing, data.briefingOwner).then(
      function () {
        return self.registration.showNotification(title, options);
      },
      function () {
        return self.registration.showNotification(title, options);
      }
    )
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var path = (event.notification.data && event.notification.data.url) || '/';
  var target = new URL(path, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (windows) {
      for (var i = 0; i < windows.length; i++) {
        var client = windows[i];
        if (client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
          return client.focus().then(function (focused) {
            var win = focused || client;
            if ('navigate' in win) {
              return win.navigate(target).catch(function () {});
            }
          });
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    })
  );
});
