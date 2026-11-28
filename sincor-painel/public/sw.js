// Service worker do painel. Regra única: a rede vem sempre primeiro.
// O cache só serve de reserva quando o aparelho fica sem sinal, então uma versão
// nova nunca fica presa atrás de arquivo antigo. Nada de /api entra no cache.
const CACHE = 'sincor-painel-1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Convites, cédulas e presença carregam dados de uma pessoa: ficam fora do cache.
  if (/^\/(i|v|c|e)\//.test(url.pathname)) return;
  ev.respondWith(
    fetch(req)
      .then((resposta) => {
        if (resposta.ok) {
          const copia = resposta.clone();
          caches.open(CACHE).then((c) => c.put(req, copia));
        }
        return resposta;
      })
      .catch(async () => (await caches.match(req)) || Response.error()),
  );
});
