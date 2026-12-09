/* Service worker crottes.fr : tout le site en cache pour la montagne sans réseau. */
const VERSION = "crottes-v28";
const CORE = [
  "forum.js", "gallery.js", "vendor/supabase.js", "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css",
 "./",
 "index.html",
 "config.js",
 "manifest.webmanifest",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/maskable-512.png",
 "icons/apple-touch-icon.png",
 "img/blaireau.jpg",
 "img/bouquetin.jpg",
 "img/campagnol.jpg",
 "img/castor.jpg",
 "img/cerf.jpg",
 "img/chamois.jpg",
 "img/chat.jpg",
 "img/chevre.jpg",
 "img/chauvesouris.jpg",
 "img/cheval.jpg",
 "img/chevreuil.jpg",
 "img/chien.jpg",
 "img/ecureuil.jpg",
 "img/fouine.jpg",
 "img/herisson.jpg",
 "img/hermine.jpg",
 "img/lagopede.jpg",
 "img/lapin.jpg",
 "img/lievre.jpg",
 "img/lievreeu.jpg",
 "img/loup.jpg",
 "img/loutre.jpg",
 "img/lynx.jpg",
 "img/marmotte.jpg",
 "img/martre.jpg",
 "img/mouton.jpg",
 "img/ours.jpg",
 "img/putois.jpg",
 "img/ragondin.jpg",
 "img/rat.jpg",
 "img/renard.jpg",
 "img/sanglier.jpg",
 "img/souris.jpg",
 "img/vache.jpg"
];
self.addEventListener("install", e => {
  // cache: "reload" : on contourne le cache HTTP du navigateur pour ne pas remettre d'anciens fichiers en cache
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return; // les appels à l'IA (POST) passent directement
  const url = new URL(req.url);
  if (url.origin === location.origin && (url.pathname.startsWith("/api/") || url.pathname === "/stats")) return; // compteur et tableau de bord : jamais en cache
  // Pages : réseau d'abord (pour avoir la dernière version), cache si hors ligne
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put("index.html", copy)); return r; })
      .catch(() => caches.match("index.html")));
    return;
  }
  // Polices Google et fichiers du site : cache d'abord, mise à jour en arrière-plan
  if (url.origin === location.origin || url.host.endsWith("fonts.googleapis.com") || url.host.endsWith("fonts.gstatic.com")) {
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});
