const CACHE = 'cyber-royal-arcade-v22';
const ASSETS = [
    './',
    './index.html',
    './sanhcho.html',
    './banca.html',
    './doden.html',
    './admin.html',
    './tailwind.css',
    './mobile.css',
    './mobile.js',
    './supabase-client.js',
    './banca-rtp-config.js',
    './multiplayer-banca.js',
    './fishes.js',
    './game.js',
    './images/sanh-banca.png',
    './images/sanh-doden.png',
    './images/bg-banca.jpg',
    './images/bg-stage-lava.jpg',
    './images/fish_sprites/fish1.png',
    './images/fish_sprites/fish2.png',
    './images/fish_sprites/fish3.png',
    './images/fish_sprites/fish4.png',
    './images/fish_sprites/fish5.png',
    './images/fish_sprites/fish6.png',
    './images/fish_sprites/fish7.png',
    './images/fish_sprites/fish8.png',
    './images/fish_sprites/fish9.png',
    './images/fish_sprites/fish10.png',
    './images/fish_sprites/shark1.png',
    './images/fish_sprites/shark2.png',
    './images/fish_sprites/boss_megalodon.png',
    './images/fish_sprites/boss_sea_dragon.png',
    './images/fish_sprites/coinAni1.png',
    './images/fish_sprites/coinAni2.png',
    './images/fish_sprites/web.png',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png'
];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE)
            .then((c) => c.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        Promise.all([
            caches.keys().then((keys) =>
                Promise.all(
                    keys
                        .filter((k) => k !== CACHE && k.startsWith('cyber-royal-arcade-'))
                        .map((k) => caches.delete(k))
                )
            ),
            self.clients.claim()
        ])
    );
});

self.addEventListener('fetch', (e) => {
    if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
    e.respondWith(
        fetch(e.request, { cache: 'no-cache' })
            .then((response) => {
                if (response.ok) {
                    const copy = response.clone();
                    e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
                }
                return response;
            })
            .catch(() =>
                caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))
            )
    );
});
