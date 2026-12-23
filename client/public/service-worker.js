/* eslint-disable no-restricted-globals */

// Nom du cache mis à jour pour Mambo Premium
const CACHE_NAME = "livraison-moto-cache-v4";

// Ressources indispensables pour l'installation initiale (Splash screen & coquille de l'app)
const urlsToCache = [
  "/",
  "/index.html",
  "/manifest.json",
  "/favicon.ico",
  "/logo192.png",
  "/logo512.png"
];

// Installation : Mise en cache immédiate de la structure minimale
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(urlsToCache))
  );
});

// Activation : Nettoyage drastique des anciennes versions de caches de l'application
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME) {
            console.log("🧹 Suppression de l'ancien cache PWA :", name);
            return caches.delete(name);
          }
          return Promise.resolve();
        })
      );
    })
  );
  self.clients.claim();
});

// Interception des requêtes (Stratégie hybride optimisée pour la Côte d'Ivoire)
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // 1. IGNORER : API backend, Firestore, Authentification Firebase, extensions et non-GET
  if (
    request.method !== "GET" ||
    url.protocol === "chrome-extension:" ||
    url.pathname.startsWith("/api/") ||
    url.hostname.includes("firestore.googleapis.com") ||
    url.hostname.includes("identitytoolkit.googleapis.com") ||
    url.hostname.includes("securetoken.googleapis.com") ||
    url.hostname.includes("firebaseinstallations.googleapis.com")
  ) {
    return;
  }

  // 2. STRATÉGIE POUR LES ASSETS STATIQUES LOURDS (Images, Logos, Fonts) -> Cache-First
  if (
    request.destination === "image" ||
    /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(url.pathname) ||
    url.hostname === "placehold.co"
  ) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;

        return fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const cacheCopy = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, cacheCopy));
            }
            return networkResponse;
          })
          .catch(() => null);
      })
    );
    return;
  }

  // 3. STRATÉGIE POUR LE RESTE (HTML, JS, CSS) -> Network-First avec repli contrôlé
  event.respondWith(
    fetch(request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const cacheCopy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, cacheCopy));
        }
        return networkResponse;
      })
      .catch(async () => {
        const cachedResponse = await caches.match(request);
        if (cachedResponse) {
          return cachedResponse;
        }

        // Repli SPA uniquement pour les navigations de page (jamais pour manifest.json / JS / CSS / JSON)
        if (request.mode === "navigate") {
          return (await caches.match("/index.html")) || (await caches.match("/"));
        }

        return new Response("", { status: 504, statusText: "Offline" });
      })
  );
});