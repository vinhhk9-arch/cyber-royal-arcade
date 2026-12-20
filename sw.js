const CACHE = 'cyber-royal-arcade-v25';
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
    './images/sanh-banca.webp',
    './images/sanh-doden.webp',
    './images/bg-banca.webp',
    './images/bg-stage-lava.webp',
    './images/fish_sprites/fish1.webp',
    './images/fish_sprites/fish2.webp',
    './images/fish_sprites/fish3.webp',
    './images/fish_sprites/fish4.webp',
    './images/fish_sprites/fish5.webp',
    './images/fish_sprites/fish6.webp',
    './images/fish_sprites/fish7.webp',
    './images/fish_sprites/fish8.webp',
    './images/fish_sprites/fish9.webp',
    './images/fish_sprites/fish10.webp',
    './images/fish_sprites/shark1.webp',
    './images/fish_sprites/boss_kraken.webp',
    './images/fish_sprites/boss_megalodon.webp',
    './images/fish_sprites/boss_leviathan_turtle.webp',
    './images/fish_sprites/boss_sea_dragon.webp',
    './images/fish_sprites/coinAni1.webp',
    './images/fish_sprites/coinAni2.webp',
    './images/fish_sprites/web.webp',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png'
];

function isStaticImageRequest(url) {
    return url.pathname.includes('/images/') ||
        url.pathname.includes('/icons/') ||
        /\.(webp|png|jpe?g|svg|gif)$/i.test(url.pathname);
}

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
    if (e.request.method !== 'GET') return;
    const url = new URL(e.request.url);
    if (url.origin !== self.location.origin) return;

    // Cache-first cho ảnh tĩnh (nhanh tức thì trên mobile 4G; tự đổi khi nâng CACHE version)
    if (isStaticImageRequest(url)) {
        e.respondWith(
            caches.match(e.request, { ignoreSearch: true }).then((cached) => {
                if (cached) return cached;
                return fetch(e.request).then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
                    }
                    return response;
                });
            })
        );
        return;
    }

    // Network-first cho HTML/JS/CSS/manifest (luôn nhận bản mới khi deploy Render)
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
