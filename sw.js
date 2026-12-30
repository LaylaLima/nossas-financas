importScripts('avisos.js');
// Deixa o app instalável e abrindo offline. Sempre tenta a rede primeiro (código atualizado).
const CACHE = 'financas-v21';
const ASSETS = ['./', 'index.html', 'style.css', 'app.js', 'crypto.js', 'backend.js', 'data.js', 'charts.js', 'xlsx.js', 'theme.js', 'insights.js', 'buys.js', 'plano.js', 'casa.js', 'sobra.js', 'avisos.js', 'config.js', 'manifest.json', 'icon.svg', 'icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // dados do Supabase nunca vão para o cache
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request)));
});

// Aviso chegou (vazio): a mensagem é escrita aqui, com o resumo mais novo
self.addEventListener('push', e => e.waitUntil((async () => {
  const sub = await self.registration.pushManager.getSubscription().catch(() => null);
  const s = await self.AVISOS.latest(sub?.endpoint), agora = new Date();
  if (s?.teste && agora - s.teste < 12e4) agora.setHours(5, 30); // botão de teste: mostra o bom dia a qualquer hora
  const m = self.AVISOS.compose(s, agora);
  await self.registration.showNotification(m.title, { body: m.body, icon: 'icon-192.png', tag: 'nossas-financas', renotify: true, lang: 'pt-BR' });
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(ws => (ws[0] ? ws[0].focus() : self.clients.openWindow('./'))));
});
