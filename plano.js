// Plano: quitar cartões, dívidas com pessoas, cofrinho, passo a passo, nome limpo e lista de enxoval.
// Este arquivo só tem cálculos e listas genéricas. Os valores de vocês ficam criptografados no cofre.
import { val, isPaid, r2, cardUse } from './data.js';

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const shift = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const monthDiff = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };

// Categorias do Orçamento usadas pelo plano (os valores têm mês certo, então não são copiados nem "previstos")
export const PLAN_KEYS = ['dividas', 'cofrinho'];
export const PLAN_GROUPS = {
  dividas: { key: 'dividas', name: 'Dívidas e empréstimos', kind: 'despesa', color: '#9A3F5E' },
  cofrinho: { key: 'cofrinho', name: 'Cofrinho', kind: 'despesa', color: '#4F7F86' }
};
// Linha que não deve ser repetida sozinha no mês seguinte
export const isPlanned = (model, l) => !!l.closed || PLAN_KEYS.includes(model.groupOf(l)?.key);

/* ---------- vencimentos ---------- */
// Faturas não pagas vencidas ou perto de vencer, inclusive as do começo do mês que vem
export function dueList(model, today = new Date(), ahead = 12) {
  const cur = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const out = [];
  for (const c of model.cards) {
    const due = Number(c.due); if (!due) continue;
    for (const k of [-1, 0, 1]) {
      const m = shift(cur, k), v = val(c, m);
      if (!v || isPaid(c, m)) continue;
      const [y, mo] = m.split('-').map(Number);
      const date = new Date(y, mo - 1, Math.min(due, new Date(y, mo, 0).getDate()));
      const days = Math.round((date - t0) / 864e5);
      if (days <= ahead) out.push({ c, m, v, date, days });
    }
  }
  return out.sort((a, b) => a.days - b.days);
}

/* ---------- cartões e dívidas ---------- */
export function cardPlan(c) {
  const open = Object.entries(c.vals || {}).filter(([, x]) => x && !x.p && Number(x.v) > 0).map(([m, x]) => [m, Number(x.v)]).sort((a, b) => a[0].localeCompare(b[0]));
  return { c, open, rest: r2(open.reduce((s, x) => s + x[1], 0)), last: open.length ? open[open.length - 1][0] : null, used: Object.values(c.vals || {}).some(x => Number(x?.v) > 0), over: cardUse(c).lim > 0 && cardUse(c).avail < 0 };
}
// Ordem sugerida: primeiro o que acaba antes; no empate, o de menor saldo
export function cardsPlan(model) {
  return model.cards.map(cardPlan).filter(x => x.used || x.c.closed)
    .sort((a, b) => (!a.rest - !b.rest) || String(a.last).localeCompare(String(b.last)) || a.rest - b.rest);
}
export function debtPlan(l) {
  const xs = Object.entries(l.vals || {}).filter(([, x]) => Number(x?.v) > 0);
  const paid = r2(xs.reduce((s, [, x]) => s + (x.p ? Number(x.v) : 0), 0));
  const planned = r2(xs.reduce((s, [, x]) => s + (x.p ? 0 : Number(x.v)), 0));
  const total = Math.max(Number(l.total) || 0, paid + (Number(l.total) ? 0 : planned));
  const rest = r2(Math.max(0, total - paid));
  const last = xs.filter(([, x]) => !x.p).map(([m]) => m).sort().pop() || null;
  return { l, total: r2(total), paid, planned, rest, noDate: r2(Math.max(0, rest - planned)), last };
}
export function planTotals(model, start) {
  const cards = cardsPlan(model), debts = model.debts.map(debtPlan);
  const rest = r2(cards.reduce((s, x) => s + x.rest, 0) + debts.reduce((s, x) => s + x.rest, 0));
  let paid = debts.reduce((s, x) => s + x.paid, 0);
  for (const { c } of cards) for (const [m, x] of Object.entries(c.vals || {})) if (m >= start && x?.p) paid += Number(x.v) || 0;
  const last = [...cards, ...debts].filter(x => x.rest > 0).map(x => x.last).filter(Boolean).sort().pop() || null;
  return { cards, debts, rest, paid: r2(paid), frac: rest + paid ? paid / (rest + paid) : 0, last, noDate: r2(debts.reduce((s, x) => s + x.noDate, 0)) };
}

/* ---------- parcelar fatura ---------- */
// Juros ao mês embutidos no parcelamento. first = 0: a 1ª parcela é paga já nesta fatura; 1: só na próxima
export function monthlyRate(value, parcel, n, first) {
  if (!(value > 0 && parcel > 0 && n >= 1) || parcel * n <= value + 0.009) return 0;
  const pv = (i) => { let s = 0; for (let k = 0; k < n; k++) s += parcel / (1 + i) ** (k + first); return s; };
  if (first === 0 && parcel >= value) return null;
  let lo = 0, hi = 5; if (pv(hi) > value) return null;
  for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; pv(mid) > value ? lo = mid : hi = mid; }
  return (lo + hi) / 2;
}
export function installInvoice(card, m, parcel, n, first) {
  const vals = { ...(card.vals || {}) };
  const { auto, ...cur } = vals[m] || {};
  vals[m] = { ...cur, v: 0, p: false, parc: true };
  for (let k = 0; k < n; k++) {
    const x = shift(m, k + first), { auto: _a, ...old } = vals[x] || {};
    // se aquele mês já estava pago, não mexe no "pago" do valor antigo: soma e volta a ficar em aberto
    vals[x] = { ...old, v: r2((Number(old.v) || 0) + parcel), p: false, parc: true };
  }
  return { ...card, vals };
}
// "Quitei tudo": junta o que falta no mês escolhido, marca como pago e zera os meses seguintes
export function payOff(card, m) {
  const p = cardPlan(card), vals = { ...(card.vals || {}) };
  for (const [x] of p.open) if (x > m) delete vals[x]; else if (x < m) vals[x] = { ...vals[x], p: true };
  const fut = p.open.filter(([x]) => x >= m).reduce((s, x) => s + x[1], 0);
  if (fut) { const { auto, ...cur } = vals[m] || {}; vals[m] = { ...cur, v: r2((cur.p ? Number(cur.v) || 0 : 0) + fut), p: true, parc: true }; }
  return { ...card, vals };
}

/* ---------- cofrinho ---------- */
// Meta do casal: vale até alguém salvar outra em Plano › Guardar
export const META = 5000;
export function savings(model, plano, nowM) {
  const ls = model.savers;
  const put = r2(ls.reduce((s, l) => s + Object.values(l.vals || {}).reduce((t, x) => t + (x?.p ? Number(x.v) || 0 : 0), 0), 0));
  const planned = r2(ls.reduce((s, l) => s + Object.values(l.vals || {}).reduce((t, x) => t + (x && !x.p ? Number(x.v) || 0 : 0), 0), 0));
  const used = r2(model.uses.reduce((s, u) => s + (Number(u.v) || 0), 0));
  const meta = (plano?.metaOk && Number(plano.meta)) || META, falta = r2(Math.max(0, meta - put));
  const months = plano?.mes ? Math.max(1, monthDiff(nowM, plano.mes) + 1) : 0;
  return { put, planned, used, now: r2(put - used), meta, falta, months, perMonth: months ? r2(falta / months) : 0, frac: meta ? put / meta : 0 };
}

/* ---------- listas prontas ---------- */
export const FASES = ['Fazer agora', 'Todo mês', 'Nome limpo'];
export const DEFAULT_STEPS = [
  ['Fazer agora', 'Tirar os cartões de crédito do celular (carteira digital)'],
  ['Fazer agora', 'Apagar os cartões salvos em aplicativos, lojas e assinaturas'],
  ['Fazer agora', 'Apagar os cartões virtuais'],
  ['Fazer agora', 'Tirar os cartões da carteira e quebrar (se for múltiplo, bloquear só o crédito para manter o débito)'],
  ['Todo mês', 'Dinheiro caiu: separar primeiro as faturas do mês'],
  ['Todo mês', 'Pagar as faturas inteiras. Se não der, parcelar antes do vencimento, nunca só o mínimo'],
  ['Todo mês', 'Olhar o plano juntos por 10 minutos'],
  ['Nome limpo', 'Consultar o CPF dos dois no app da Serasa (grátis)'],
  ['Nome limpo', 'Tirar o relatório de empréstimos no Registrato, do Banco Central (grátis)'],
  ['Nome limpo', 'Se aparecer dívida que não conhecem, contestar com a empresa antes de pagar'],
  ['Nome limpo', 'Se houver nome negativado, negociar só pelos canais oficiais e guardar o acordo'],
  ['Nome limpo', 'Depois de pagar, conferir se o nome saiu em até 5 dias úteis'],
  ['Nome limpo', 'Cancelar cada cartão quitado e guardar o protocolo'],
  ['Nome limpo', 'Não pagar a quem promete "limpar o nome" sem quitar a dívida: é golpe']
];
// Enxoval: [item, prioridade, observação, quantidade] · 1 essencial, 2 logo depois, 3 pode esperar, 0 já temos
export const ROOMS = [['Cozinha', '🍳'], ['Mesa e jantar', '🍽️'], ['Quarto', '🛏️'], ['Banheiro', '🚿'], ['Sala', '🛋️'], ['Lavanderia e limpeza', '🧺'], ['Extras', '🎁']];
const LISTA = {
  'Cozinha': [['Geladeira', 1], ['Botijão, mangueira e regulador', 1], ['Jogo de panelas com frigideira', 1], ['Faca boa', 1], ['Escorredor de louça', 1], ['Lixeira com tampa', 1],
    ['Panela de pressão', 2], ['Escorredor de macarrão', 2], ['Potes com tampa', 2, 'Um kit de tamanhos variados'], ['Liquidificador', 2], ['Assadeira', 2, '', 2], ['Garrafa de água', 2], ['Garrafa de café', 2],
    ['Fogão', 0], ['Micro-ondas', 0], ['Cafeteira', 0], ['Sanduicheira grill', 0], ['Utensílios de silicone', 0], ['Escumadeira', 0], ['Tábua de carne', 0], ['Tábua de frios', 0], ['Panos de prato', 0]],
  'Mesa e jantar': [['Copos', 0], ['Pratos rasos', 0], ['Pratos fundos', 0], ['Talheres', 0], ['Canecas', 2, '', 4], ['Jarra de suco', 2], ['Travessa para servir', 2, '', 2]],
  'Quarto': [['Colchão', 1, 'Confira o peso máximo por pessoa na etiqueta'], ['Base da cama', 1, 'Do mesmo tamanho do colchão, reforçada'], ['Travesseiros', 1, '', 2], ['Jogos de lençol', 1, 'Um na cama, outro lavando', 2], ['Ventilador', 1], ['Cômoda com espaço para os dois', 1], ['Cobertor ou edredom', 2], ['Protetor de colchão', 2], ['Cabides', 2, '', 30], ['Cortina', 2]],
  'Banheiro': [['Toalhas de banho', 1, 'Duas para cada um', 4], ['Lixeira com tampa', 1], ['Escova sanitária', 1], ['Tapete antiderrapante', 1], ['Toalhas de rosto', 2, '', 4], ['Cortina de box', 2, 'Só se a casa não tiver box'], ['Chuveiro', 2, 'Só se a casa não tiver']],
  'Sala': [['Mesa e cadeiras', 1], ['Sofá', 2], ['Televisão', 3], ['Rack ou painel', 3]],
  'Lavanderia e limpeza': [['Vassoura, rodo e pá', 1], ['Balde e panos de chão', 1], ['Varal e prendedores', 1], ['Cesto de roupa', 2], ['Ferro de passar', 2], ['Tanquinho ou máquina de lavar', 2]],
  'Extras': [['Extensão ou filtro de linha', 2]]
};
// Miudezas: coisas de quem mora na casa, do dia a dia, para organizar, deixar aconchegante e receber · [item, quantidade]
const MIUDEZAS = {
  'Cozinha': ['Tesoura de cozinha', 'Abridor de lata e garrafa', 'Descascador de legumes', 'Ralador', 'Espremedor de alho', 'Espremedor de limão', 'Peneira', 'Funil', 'Concha', 'Espátula', 'Pegador de massa', 'Batedor de arame (fouet)', 'Medidores', 'Forma de bolo', 'Panela pequena para molhos', 'Luva térmica', 'Descanso de panela', 'Forma de gelo', 'Porta-temperos', 'Porta-detergente e esponja', 'Tapete de pia', 'Organizador de gaveta de talheres', 'Organizador de geladeira', 'Organizador de tampas', 'Clipes para fechar embalagens', 'Cortador de pizza', 'Pegador de milho', 'Colher de sorvete', 'Cronômetro de cozinha'],
  'Mesa e jantar': [['Pratos de sobremesa', 6], ['Bowls', 4], ['Xícaras de café', 6], ['Taças', 6], ['Jogo americano', 4], ['Guardanapos de pano', 6], ['Porta-guardanapos', 6], 'Toalha de mesa', 'Saladeira', 'Bandeja', 'Prato de bolo com pé', 'Saleiro e açucareiro', 'Galheteiro'],
  'Quarto': [['Protetores de travesseiro', 2], 'Lençol avulso', 'Manta', 'Organizador de gaveta', 'Organizador de armário', 'Caixas organizadoras', 'Sapateira', 'Ganchos atrás da porta', 'Espelho de corpo inteiro', 'Abajur ou luminária', 'Tapete do quarto', 'Saia para cama'],
  'Banheiro': ['Porta-escova de dente', 'Saboneteira', 'Porta-sabonete líquido', 'Suporte de papel higiênico', 'Toalheiro ou gancho', 'Porta-xampu', 'Bandeja organizadora', 'Organizador de gaveta do banheiro', ['Toalha de piso', 2], 'Desentupidor'],
  'Sala': ['Tapete da sala', 'Almofadas', 'Manta para sofá', 'Cortina da sala', 'Mesa de centro ou lateral', 'Luminária', 'Porta-controles', 'Porta-retratos', 'Quadrinhos', 'Vaso ou planta', 'Espelho decorativo', 'Bandeja decorativa'],
  'Lavanderia e limpeza': ['Mop', 'Tábua de passar', 'Escova de lavar roupa', 'Saboneteira do tanque', 'Lixeira da lavanderia', ['Pulverizadores', 2], ['Flanelas e panos de microfibra', 4], 'Luvas de limpeza', 'Cesto para os produtos de limpeza', 'Vassoura de canto'],
  'Extras': ['Tesoura comum', 'Capacho', 'Porta-chaves', 'Chaveiro reserva', 'Guarda-chuva', 'Tranca para portas', 'Protetor de tomada', 'Cofrinho', 'Livro de receitas']
};
// Enxoval pessoal: [item, prioridade, quantidade, observação]
export const NOS = [['Para ela', '👩'], ['Para ele', '👨'], ['Para os dois', '💜']];
const NOS_LISTA = {
  'Para ela': [['Calcinhas do dia a dia', 1, 10, 'Algodão'], ['Sutiãs confortáveis', 1, 3], ['Pijamas ou camisolas', 1, 3, 'Tecido leve'], ['Sutiã para o vestido', 2, 1, 'Escolher na prova do vestido'], ['Shorts para usar por baixo', 2, 2], ['Lingerie especial', 2, 2, 'Casamento e lua de mel'], ['Robe', 2, 1], ['Chinelo de casa dela', 3, 1]],
  'Para ele': [['Cuecas', 1, 10], ['Pares de meia', 1, 7], ['Pijamas ou short com camiseta', 1, 3, 'Tecido leve'], ['Camisetas para ficar em casa', 2, 4], ['Chinelo de casa dele', 3, 1]],
  'Para os dois': [['Nécessaire', 2, 2], ['Roupão', 3, 2], ['Roupa de banho', 3, 2, 'Se a lua de mel for na praia'], ['Pijama combinando', 3, 2]]
};
export const ENX_NOS = Object.entries(NOS_LISTA).flatMap(([room, xs]) => xs.map(([name, pri, qty = 1, note = ''], k) => ({ room, name, pri, tem: false, note, qty, mini: false, order: k })));
export const isNos = (w) => NOS.some(r => r[0] === w.room);
export const ENXOVAL = [
  ...Object.entries(LISTA).flatMap(([room, xs]) => xs.map(([name, pri, note = '', qty = 1], k) => ({ room, name, pri: pri || null, tem: !pri, note, qty, mini: false, order: k }))),
  ...Object.entries(MIUDEZAS).flatMap(([room, xs]) => xs.map((x, k) => { const [name, qty = 1] = [].concat(x); return { room, name, pri: null, tem: false, note: '', qty, mini: true, order: 200 + k }; }))
];
// Cômodo de um item: o salvo nele ou, nos itens antigos, o da lista com o mesmo nome
export const roomOf = (w) => (isNos(w) || ROOMS.some(r => r[0] === w.room) ? w.room : ENXOVAL.find(e => norm(e.name) === norm(w.name))?.room || (w.list === 'eletro' ? 'Cozinha' : 'Lavanderia e limpeza'));
export const PRI = { 1: 'Essencial', 2: 'Logo depois', 3: 'Pode esperar' };

/* ---------- importar um plano pronto (.json) ---------- */
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const cleanVals = (o) => Object.fromEntries(Object.entries(o || {}).filter(([m, v]) => isMonth(m) && Number(v) > 0 && Number(v) < 1e8).map(([m, v]) => [m, r2(Number(v))]));
const txt = (s, n = 120) => String(s ?? '').trim().slice(0, n);
const arr = (a) => (Array.isArray(a) ? a.slice(0, 200) : []);
export function readPlan(json, names = {}) {
  let j; try { j = JSON.parse(json); } catch { throw new Error('Esse arquivo não é um plano do app.'); }
  if (j?.app !== 'nossas-financas-plano') throw new Error('Esse arquivo não é um plano do app.');
  const fill = (s) => txt(s).replace('{eu}', names.eu || 'Pessoa 1').replace('{par}', names.par || 'Pessoa 2');
  const row = (sec) => (x) => ({ sec, name: fill(x.nome), alias: arr(x.tambem).map(fill), vals: cleanVals(x.meses), limit: Number(x.limite) || null, due: x.vence >= 1 && x.vence <= 31 ? Number(x.vence) : null, total: Number(x.total) || null });
  return {
    meta: Number(j.cofrinho?.meta) || null, mes: isMonth(j.cofrinho?.ate) ? j.cofrinho.ate : null,
    rows: [...arr(j.cartoes).map(row('cartao')), ...arr(j.renda).map(row('renda')), ...arr(j.dividas).map(row('divida')), ...arr(j.cofrinho?.quem).map(row('cofrinho'))].filter(r => r.name),
    steps: arr(j.passos).map(p => ({ fase: txt(p.fase, 40) || 'Fazer agora', text: txt(p.texto, 200) })).filter(p => p.text),
    wishes: arr(j.enxoval).map(w => ({ name: txt(w.nome, 80), list: w.lista === 'eletro' ? 'eletro' : 'itens', price: Number(w.preco) || null, note: txt(w.obs), pri: [1, 2, 3].includes(w.prioridade) ? w.prioridade : 2 })).filter(w => w.name)
  };
}
// Acha a linha que já existe com o mesmo nome (ou um dos apelidos)
export function matchLine(row, lines) {
  for (const n of [row.name, ...row.alias].map(norm)) { const hit = lines.find(l => norm(l.name) === n); if (hit) return hit; }
  for (const n of row.alias.map(norm)) { const hits = lines.filter(l => norm(l.name).includes(n)); if (hits.length === 1) return hits[0]; }
  return null;
}
// Junta os valores: por padrão só preenche mês vazio; valor pago nunca é trocado
export function mergeVals(line, vals, replace) {
  const out = { ...(line?.vals || {}) }; let set = 0, kept = 0;
  for (const [m, v] of Object.entries(vals)) {
    const cur = out[m];
    if (cur && (Number(cur.v) > 0 || cur.p || cur.parc)) {
      if (r2(Number(cur.v)) === v) continue;
      if (!replace || cur.p || cur.parc) { kept++; continue; }
    }
    out[m] = { v, p: false }; set++;
  }
  return { vals: out, set, kept };
}

/* ---------- mudar valores e recalcular ---------- */
// Reparte v em n partes, com os centavos na última
export function split(v, n) { const c = Math.round(v * 100), b = Math.floor(c / n); return Array.from({ length: n }, (_, i) => (i === n - 1 ? c - b * (n - 1) : b) / 100); }
export function spread(total, n, from) { return Object.fromEntries(split(total, n).map((v, k) => [shift(from, k), { v, p: false }])); }
// Mudou o total ou um mês da dívida: o que falta é repartido nos meses em aberto depois de "fixo".
// Sem mês depois, cria o seguinte. O que já foi pago não muda.
export function rebalance(l, fixed) {
  const vals = { ...(l.vals || {}) }, isOpen = (m) => vals[m] && !vals[m].p && Number(vals[m].v) > 0;
  const d = debtPlan(l), open = Object.keys(vals).filter(isOpen).sort();
  const keep = fixed ? open.filter(m => m <= fixed) : open.length > 1 ? open.slice(0, 1) : [];
  let left = Math.round((d.total - d.paid - keep.reduce((s, m) => s + Number(vals[m].v), 0)) * 100) / 100;
  const later = open.filter(m => !keep.includes(m));
  if (left < 0) { // diminuiu mais do que havia para a frente: corta também dos meses fixos, do último para o primeiro
    for (const m of [...keep].reverse()) { const cut = Math.min(-left, Number(vals[m].v)); vals[m] = { ...vals[m], v: r2(vals[m].v - cut) }; left = r2(left + cut); if (!vals[m].v) delete vals[m]; if (left >= 0) break; }
    left = 0;
  }
  later.forEach(m => delete vals[m]);
  if (left > 0) {
    const last = Object.keys(vals).sort().pop(), ms = later.length ? later : [fixed || last ? shift([fixed, last].filter(Boolean).sort().pop(), 1) : null];
    if (ms[0]) split(left, ms.length).forEach((v, i) => { if (v) vals[ms[i]] = { v, p: false }; });
  }
  return { ...l, vals };
}
// Resultado mês a mês: tudo sai dos valores lançados, então muda junto com eles
export function timeline(model, monthStats, from, to) {
  const n = Math.min(24, Math.max(1, monthDiff(from, to) + 1)), out = [];
  let saved = 0; const T = [...model.cards, ...model.debts];
  for (const l of model.savers) for (const [m, x] of Object.entries(l.vals || {})) if (x?.p || m < from) saved += x?.p ? Number(x.v) || 0 : 0;
  for (let k = 0; k < n; k++) {
    const m = shift(from, k), st = monthStats(model, m);
    const pay = r2(T.reduce((s, l) => s + val(l, m), 0)), save = r2(model.savers.reduce((s, l) => s + val(l, m), 0));
    saved += model.savers.reduce((s, l) => s + (isPaid(l, m) ? 0 : val(l, m)), 0);
    const left = r2(T.reduce((s, l) => s + Object.entries(l.vals || {}).reduce((t, [x, y]) => t + (x > m && y && !y.p ? Number(y.v) || 0 : 0), 0), 0));
    out.push({ m, income: st.renda, pay, save, free: st.saldo, left, saved: r2(saved) });
  }
  return out;
}
