// Avisos no celular. O servidor manda um "toque"; o aparelho busca o resumo do casal e escreve a mensagem.
// Sem internet na hora, usa a última cópia guardada nele.
(() => {
  const BOM_DIA = [
    'Menos Uber, mais ônibus: seu bolso agradece. 🚌', 'Café em casa hoje? A geladeira nova agradece. ☕', 'O cartão está de folga hoje. Deixa ele descansar. 💳😴',
    'Marmita: feia por fora, rica por dentro. 🍱', 'Promoção boa é a que você não precisou comprar. 😌', 'Antes do "finalizar compra", respira e fecha a aba. 🧘‍♀️',
    'O iFood sente sua falta. O cofrinho, não. 🐷', 'Hoje o look é o que já está no guarda-roupa. 👗', 'Um dia sem gastar à toa é um tijolinho da casa de vocês. 🧱',
    'Frete grátis não é motivo. É armadilha. 📦', 'Vai de carona, de ônibus ou de fé. De Uber, só se chover muito. ☔', '"É só 20 reais" já disse isso cinco vezes esta semana? 👀',
    'Pix na hora dói menos que fatura no fim do mês. 💸', 'Vocês dois contra a fatura. Eu aposto em vocês. 💜', 'Água da garrafinha: a bebida oficial de quem vai casar. 💧',
    'O shopping estará lá em 2028. Pode ir com calma. 🛍️', 'Desconto de 50% em algo inútil é 100% de prejuízo. 🤓', 'Quem guarda tem. Quem parcela, lembra. 📅',
    'Lista de mercado na mão e barriga cheia: combo da economia. 🛒', 'Hoje é um bom dia para não abrir a Shopee. 🙈', 'Seu eu de novembro mandou um beijo e um obrigado. 👰🤵',
    'Dinheiro parado no cofrinho também é romance. 💍', 'Caminhar 10 minutos: grátis e ainda faz bem. 🚶‍♀️', 'A cama nova não vai se comprar sozinha. Segura firme! 🛏️',
    'Nada de "eu mereço" no crédito. Você merece paz. 🕊️', 'Cinema em casa: pipoca de panela e coberta. 🍿', 'Cupom é igual ex: aparece quando você está indo bem. 😂', 'Vocês estão indo bem. Um dia de cada vez. 🌱'
  ];
  const SEXTA = [
    'Fim de semana chegando! O rolê pode ser bom e barato. 😎', 'Sextou, mas o cartão não. 💃', 'Combinado do fim de semana: gastar só o que está no Pix. 🤝',
    'Praia, praça e risada continuam de graça. 🏖️', 'Antes de pedir comida: tem ovo em casa? Tem jantar. 🍳', 'Que tal 10 minutinhos olhando o plano juntos? 💜'
  ];
  const DAY = 864e5;
  const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const days = (iso, now) => { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY); };
  // igual nos dois celulares no mesmo dia e sem repetir até acabar a lista
  const pick = (list, now) => list[Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY) % list.length];
  const pickWeek = (list, now) => list[Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY / 7) % list.length];

  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  // lista dos cartões em aberto, com o nome que está no app: deste mês ou, se já estiver tudo pago, do próximo
  function cards(s, now) {
    const key = (k) => { const d = new Date(now.getFullYear(), now.getMonth() + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
    const all = s?.cartoes || {}, m = [key(0), key(1)].find(x => (all[x] || []).some(c => !c.pago));
    if (!m) return (all[key(0)] || []).length ? '\n\n🎉 Cartões do mês: tudo pago!' : '';
    const open = all[m].filter(c => !c.pago), show = s.valores !== false, tot = open.reduce((t, c) => t + c.v, 0);
    return `\n\n💳 Cartões de ${MES[Number(m.slice(5)) - 1]}\n${open.map(c => `${c.nome}${show ? `: ${brl(c.v)}` : ''}${c.dia ? ` · dia ${c.dia}` : ''}`).join('\n')}${show && open.length > 1 ? `\nTotal: ${brl(tot)}` : ''}`;
  }

  // s: resumo do aparelho (pode faltar) · now: data local
  function compose(s, now = new Date()) {
    const m = message(s, now);
    return now.getHours() >= 15 ? m : { ...m, body: m.body + cards(s, now) };
  }
  function message(s, now) {
    const money = (n) => (s?.valores === false ? '' : brl(n)), nome = s?.nome ? `, ${s.nome}` : '';
    if (now.getHours() >= 15) return { title: `Oi${nome}! 💜`, body: now.getDay() === 5 ? pickWeek(SEXTA, now) : pick(BOM_DIA, now) };
    const title = `Bom dia${nome}! ☀️`, joke = pick(BOM_DIA, now);
    if (!s) return { title, body: joke };
    const old = Math.floor((now - s.at) / DAY);
    const dues = (s.vence || []).map(x => ({ ...x, k: days(x.dia, now) })).filter(x => x.k <= 3).sort((a, b) => a.k - b.k);
    if (dues.length) {
      const x = dues[0], v = money(x.v), when = x.k < 0 ? 'já venceu. Se pagou, marque no app.' : x.k === 0 ? 'vence hoje!' : x.k === 1 ? 'vence amanhã.' : `vence em ${x.k} dias.`;
      return { title: x.k <= 0 ? `⏰ ${x.nome}` : title, body: `${x.nome}${v ? ` (${v})` : ''} ${when}${dues.length > 1 ? ` E mais ${dues.length - 1} perto de vencer.` : ''}` };
    }
    if (old >= 8) return { title, body: `Faz ${old} dias que você não abre o app. Bora dar uma olhadinha? ${joke}` };
    if (now.getDay() === 1 && s.valores !== false && (s.falta || s.guardado)) {
      const p = []; if (s.falta) p.push(`falta quitar ${brl(s.falta)}`); if (s.guardado) p.push(`${brl(s.guardado)} no cofrinho`);
      return { title, body: `Semana nova: ${p.join(' e ')}. Firmes no plano! 💪` };
    }
    return { title, body: joke };
  }

  // resumo guardado só neste aparelho
  const open = () => new Promise((ok, no) => { const r = indexedDB.open('nf-avisos', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, fn) => { const db = await open(); try { return await new Promise((ok, no) => { const t = db.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); }); } finally { db.close(); } };
  // pede o resumo mais novo ao servidor; se falhar, fica com o do aparelho
  async function latest(endpoint) {
    const mine = await self.AVISOS.load().catch(() => null);
    if (!mine?.api || !endpoint) return mine;
    const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
    try {
      const r = await fetch(mine.api.url, { method: 'POST', signal: c.signal, headers: { 'Content-Type': 'application/json', apikey: mine.api.key, Authorization: `Bearer ${mine.api.key}` }, body: JSON.stringify({ op: 'resumo', endpoint }) });
      const d = r.ok ? (await r.json()).dados : null;
      return d && d.at >= mine.at ? { ...mine, ...d } : mine;
    } catch { return mine; } finally { clearTimeout(t); }
  }
  self.AVISOS = { compose, latest, BOM_DIA, SEXTA, load: () => tx('readonly', st => st.get('resumo')), store: (v) => tx('readwrite', st => st.put(v, 'resumo')), clear: () => tx('readwrite', st => st.delete('resumo')) };
})();
