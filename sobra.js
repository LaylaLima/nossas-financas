// Sobrou: o que fazer com o dinheiro que sobra no mês. Só regras e contas, nenhum valor de vocês fica aqui.
import { val, isPaid, r2, monthStats } from './data.js';
import { planTotals, savings, dueList, isNos } from './plano.js';
import { baseName, leftOf, qtyOf, haveOf } from './casa.js';

const shift = (m, k) => { const [y, mo] = m.split('-').map(Number), d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const openAfter = (l, m) => Object.entries(l.vals || {}).filter(([x, y]) => x > m && y && !y.p && Number(y.v) > 0).map(([x]) => x).sort();
export const RESERVA = 300; // primeira parte do que guardam, para imprevisto
// Divisão da renda depois das dívidas: contas e dia a dia, guardar (casamento), livre
export const REGRAS = { '70': { n: '70 / 20 / 10', contas: 70, guardar: 20, livre: 10 }, '50': { n: '50 / 30 / 20', contas: 50, guardar: 20, livre: 30 } };

export const usedOf = (model, m) => r2(model.sobras.filter(x => x.m === m).reduce((s, x) => s + (Number(x.v) || 0), 0));
export const leftover = (model, m) => r2(monthStats(model, m).saldo - usedOf(model, m));

// amount: quanto sobrou de verdade. Com dívida, tudo vai para ela; sem dívida, vale a regra escolhida
export function advise(model, m, amount, regra = '70', today = new Date()) {
  let left = r2(Math.max(0, Number(amount) || 0));
  const steps = [], add = (kind, v, o = {}) => { v = r2(Math.min(v, left)); if (v > 0) { steps.push({ kind, v, ...o }); left = r2(left - v); } return Math.max(0, v); };
  const late = dueList(model, today, 0).filter(x => x.days < 0);
  const nx = shift(m, 1), ns = monthStats(model, nx), st = monthStats(model, m), sv = savings(model, model.plano, m), T = planTotals(model, m);
  // 1. mês que vem no vermelho: segura o que vai faltar, para não virar dívida nova (só se a renda dele já foi lançada)
  if (ns.renda > 0 && ns.saldo < 0) add('segurar', -ns.saldo, { m: nx });
  // 2. dívidas: tudo, cartões primeiro, do menor saldo para o maior
  const rest = (l, noDate = 0) => r2(openAfter(l, m).reduce((s, x) => s + val(l, x), 0) + noDate);
  const by = (xs) => xs.filter(x => x.rest > 0).sort((a, b) => a.rest - b.rest);
  const debts = [...by(T.cards.map(x => ({ l: x.c, card: true, rest: rest(x.c) }))), ...by(T.debts.map(x => ({ l: x.l, card: false, rest: rest(x.l, x.noDate) })))];
  for (const d of debts) add('divida', d.rest, { l: d.l, card: d.card, rest: d.rest, ends: left >= d.rest });
  const all = model.allWishes().filter(w => !w.done && !w.mini).sort((a, b) => (a.pri || 4) - (b.pri || 4) || isNos(a) - isNos(b) || leftOf(a) - leftOf(b) || a.order - b.order);
  const out = { steps, late, debts: debts.length, owe: r2(debts.reduce((s, d) => s + d.rest, 0)), next: all[0] || null, noPrice: all.filter(w => w.pri === 1 && !leftOf(w)).slice(0, 3), sv, rule: null };
  if (debts.length && left <= 0) return out;
  // 3. sem dívida: a regra divide a renda do mês. O que já foi guardado, comprado ou separado neste mês conta
  const R = REGRAS[regra] || REGRAS['70'], part = (p) => r2(st.renda * p / 100), mine = model.sobras.filter(x => x.m === m), sum = (k) => r2(mine.filter(x => x.k === k).reduce((s, x) => s + (Number(x.v) || 0), 0));
  const kept = r2(model.savers.reduce((s, l) => s + val(l, m), 0)), rule = out.rule = { ...R, renda: st.renda, contas: { p: R.contas, max: part(R.contas), now: r2(st.despesas - kept) }, guardar: { p: R.guardar, max: part(R.guardar), now: r2(kept + sum('compra')) }, livre: { p: R.livre, max: part(R.livre), now: sum('livre') } };
  const save = Math.min(left, r2(Math.max(0, rule.guardar.max - rule.guardar.now))), free = Math.min(r2(left - save), r2(Math.max(0, rule.livre.max - rule.livre.now)));
  // o que passar das duas partes vai todo para o casamento
  let wed = r2(left - free), casa = wed;
  if (sv.now < RESERVA) { const v = add('reserva', Math.min(wed, RESERVA - sv.now), { now: Math.max(0, sv.now) }); wed = r2(wed - v); }
  casa = sv.falta > 0 ? r2(wed / 2) : wed;
  const priced = all.filter(w => leftOf(w) > 0), picks = [];
  for (const w of priced) { if (picks.length >= 4) break; const v = leftOf(w); if (v <= casa) { picks.push(w); add('compra', v, { w }); casa = r2(casa - v); wed = r2(wed - v); } }
  add('guardar', wed, { goal: picks.length ? null : priced.find(w => w.pri === 1) || priced[0] || null, falta: sv.falta });
  add('livre', free, { p: R.livre });
  return out;
}

// Dinheiro guardado: soma como já guardado no mês
export const deposit = (l, m, v) => ({ ...l, vals: { ...(l.vals || {}), [m]: { v: r2((Number(l.vals?.[m]?.v) || 0) + v), p: true } } });
// Adianta v: sai das últimas parcelas. Se a deste mês ainda está em aberto, ela não muda, e quem chama anota o uso à parte (solto)
export function anticipate(l, m, v) {
  const { auto, ...c } = l.vals?.[m] || {}, had = Number(c.v) || 0, solto = had > 0 && !c.p;
  const vals = { ...(l.vals || {}) }; if (!solto) vals[m] = { ...c, v: r2(had + v), p: true };
  let cut = v;
  for (const x of openAfter(l, m).reverse()) {
    if (cut <= 0) break;
    const k = Math.min(cut, Number(vals[x].v)), n = r2(Number(vals[x].v) - k); cut = r2(cut - k);
    if (n > 0) vals[x] = { ...vals[x], v: n }; else delete vals[x];
  }
  return { line: { ...l, vals, ...(solto && Number(l.total) ? { total: r2(Math.max(0, l.total - v)) } : {}) }, solto };
}
export const wishText = (w) => { const k = qtyOf(w) - haveOf(w); return baseName(w) + (k > 1 ? ` (${k})` : ''); };
