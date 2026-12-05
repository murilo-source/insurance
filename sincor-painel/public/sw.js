// Service worker do painel. Regra única: a rede vem sempre primeiro.
// O cache só serve de reserva quando o aparelho fica sem sinal, então uma versão
// nova nunca fica presa atrás de arquivo antigo. Nada de /api entra no cache.
const CACHE = 'sincor-painel-2';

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
  // Convites, cédulas, presença e pedidos de filiação carregam dados de uma pessoa: ficam fora do cache.
  if (/^\/(i|v|c|e|cadastro)\//.test(url.pathname)) return;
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

// Aviso recebido (push): mostra a notificação.
self.addEventListener('push', (ev) => {
  let d = {};
  try { d = ev.data.json(); } catch { /* aviso sem conteúdo */ }
  ev.waitUntil(self.registration.showNotification(d.titulo || 'Sincor-GO', {
    body: d.mensagem || '',
    icon: '/icones/icone-192.png',
    badge: '/icones/icone-192.png',
    data: { url: d.url || '/admin' },
  }));
});

// Toque na notificação: abre a tela do painel (nunca um endereço de fora).
self.addEventListener('notificationclick', (ev) => {
  ev.notification.close();
  const destino = new URL(ev.notification.data?.url || '/admin', self.location.origin);
  if (destino.origin !== self.location.origin) return;
  ev.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const igual = abertas.find((c) => c.url === destino.href);
    return igual ? igual.focus() : self.clients.openWindow(destino.href);
  })());
});
