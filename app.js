import { authPassword, deriveKEK, inviteKey, importDataKey, encryptBytes, decryptBytes, encryptJSON, decryptJSON, randomBytes, newSalt, b64url, unb64url } from './crypto.js';
import { createBackend } from './backend.js';
import { MESES, MESES_LONGOS, WISH_LISTS, EXTRA_COLORS, templateItems, corDoGrupo, val, isPaid, r2, monthStats, yearStats, parsePlanilha, cardUse } from './data.js';
import { brl, donut, hbars, timeChart, gauge } from './charts.js';
import { analyze, parseQuick, incomeStats } from './insights.js';
import { BUY_CATS, catOf, categorize, parseItems, parcelIn, parcelIdx, monthsOf, isoToday } from './buys.js';
import { ETAPAS, OBRA_KINDS, kindOf, PAYS, payLabel, guessKind, guessEtapa, parseObra, obraStats, terrenoParcelas } from './obra.js';

import { debtPlan, PLAN_GROUPS, FASES, DEFAULT_STEPS, ENXOVAL, PRI, norm, isPlanned, dueList, planTotals, cardPlan, monthlyRate, installInvoice, payOff, spread, rebalance, timeline, savings, readPlan, matchLine, mergeVals } from './plano.js';

/* ================= utilidades ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const nowMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const mLabel = (m) => { const [y, mo] = m.split('-').map(Number); return `${MESES_LONGOS[mo - 1]} ${y}`; };
const mShort = (m) => { const [y, mo] = m.split('-').map(Number); return `${MESES[mo - 1]}/${String(y).slice(2)}`; };
const num = (n) => (Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parseMoney = (s) => {
  s = String(s ?? '').trim().replace(/[R$\s]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 120.000 = cento e vinte mil
  const n = Number(s); return Number.isFinite(n) ? r2(n) : NaN;
};
const pct = (a, b) => (b ? Math.round((a - b) / Math.abs(b) * 100) : null);
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
function toast(msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.l = btn.textContent; btn.textContent = label || 'Aguarde…'; } else if (btn.dataset.l) btn.textContent = btn.dataset.l;
  btn.disabled = on;
}
function errMsg(e) {
  const m = e?.message || String(e);
  if (/Invalid login/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/already registered/i.test(m)) return 'Esse e-mail já tem conta. Use "Entrar".';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que chegou na sua caixa de entrada.';
  if (/row-level security|violates/i.test(m)) return 'Esse cofre já tem 2 pessoas ou o convite está errado.';
  if (/foreign key|invalid input syntax/i.test(m)) return 'Convite não encontrado.';
  if (/Failed to fetch|NetworkError|Load failed|abort/i.test(m)) return 'Sem conexão com o servidor.';
  return m;
}

/* ================= estado ================= */
const S = {
  be: null, user: null, mem: null, hid: null, dk: null, dkRaw: null, pw: null,
  items: new Map(), tab: ({ casamento: 'casa' })[LS.get('tab')] || LS.get('tab') || 'painel', casaSeg: LS.get('casaSeg') || 'obra', month: nowMonth(), edit: false,
  unsub: null, live: false, online: [], pending: false, flash: new Set(), cardView: null, prefill: null
};
const chartPref = (k, def) => LS.get('chart_' + k) || def;

const model = {
  get groups() { return [...S.items.values()].filter(i => i.type === 'group').sort((a, b) => a.order - b.order); },
  linesOf(gid) { return [...S.items.values()].filter(i => i.type === 'line' && i.group === gid).sort((a, b) => a.order - b.order || String(a.name).localeCompare(b.name)); },
  get cardGroup() { return this.groups.find(g => g.kind === 'cartao'); },
  get cards() { const g = this.cardGroup; return g ? this.linesOf(g.id) : []; },
  allLines() { return [...S.items.values()].filter(i => i.type === 'line'); },
  groupOf(l) { return S.items.get(l.group); },
  get etapas() { return [...S.items.values()].filter(i => i.type === 'etapa').sort((a, b) => a.order - b.order); },
  get obra() { return [...S.items.values()].filter(i => i.type === 'obra').sort((a, b) => (b._at || 0) - (a._at || 0))[0] || null; },
  get obraBuys() { return this.allBuys().filter(b => b.obra); },
  sysLine(k) { return [...S.items.values()].find(i => i.type === 'line' && i.sys === k) || null; },
  groupByKey(k) { return this.groups.find(g => g.key === k) || null; },
  get debts() { const g = this.groupByKey('dividas'); return g ? this.linesOf(g.id) : []; },
  get savers() { const g = this.groupByKey('cofrinho'); return g ? this.linesOf(g.id) : []; },
  get plano() { return [...S.items.values()].filter(i => i.type === 'plano').sort((a, b) => (b._at || 0) - (a._at || 0))[0] || null; },
  get steps() { return [...S.items.values()].filter(i => i.type === 'passo').sort((a, b) => a.order - b.order); },
  get uses() { return [...S.items.values()].filter(i => i.type === 'saque').sort((a, b) => (b._at || 0) - (a._at || 0)); },
  allBuys() { return [...S.items.values()].filter(i => i.type === 'buy'); },
  buysOf(cid) { return this.allBuys().filter(b => b.card === cid); },
  allWishes() { return [...S.items.values()].filter(i => i.type === 'wish'); },
  wishes(list) { return [...S.items.values()].filter(i => i.type === 'wish' && i.list === list).sort((a, b) => a.order - b.order); },
  get settings() {
    const s = [...S.items.values()].filter(i => i.type === 'settings').sort((a, b) => String(b._u).localeCompare(String(a._u)))[0];
    return { p1: s?.p1 || 'Pessoa 1', p2: s?.p2 || 'Pessoa 2', id: s?.id, people: s?.people || {}, raw: s };
  }
};

/* ================= criptografia dos itens ================= */
const aadItem = (id) => `item:${S.hid}:${id}`;
const aadDK = (hid, uid) => `dk:${hid}:${uid}`;

async function load() {
  const rows = await S.be.listItems(S.hid);
  const next = new Map();
  await Promise.all(rows.map(async r => {
    try { next.set(r.id, { ...(await decryptJSON(S.dk, r, aadItem(r.id))), id: r.id, _u: r.updated_at }); } catch { /* ignorado: inválido */ }
  }));
  S.items = next;
}
async function saveMany(objs, what) {
  const at = Date.now();
  const boxes = await Promise.all(objs.map(async o => {
    const id = o.id || crypto.randomUUID();
    const { id: _i, _u, ...clean } = o;
    clean._by = S.user.id; clean._at = at;
    if (what) clean._what = what; else delete clean._what;
    return { id, clean, ...(await encryptJSON(S.dk, clean, aadItem(id))) };
  }));
  await S.be.upsertItems(S.hid, boxes.map(({ id, iv, data }) => ({ id, iv, data })));
  const now = new Date().toISOString();
  boxes.forEach(b => S.items.set(b.id, { ...b.clean, id: b.id, _u: now }));
}
const save = (o, what) => saveMany([o], what);
async function removeMany(ids) { if (!ids.length) return; await S.be.deleteItems(ids); ids.forEach(id => S.items.delete(id)); }

/* ================= tema claro/escuro ================= */
const SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
const sysDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
const themePref = () => LS.get('theme') || 'auto';
const isDark = () => { const t = themePref(); return t === 'dark' || (t === 'auto' && sysDark()); };
function setTheme(t) {
  LS.set('theme', t);
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
  paintTheme();
}
function paintTheme() {
  const b = $('#themeBtn'); if (b) { b.innerHTML = isDark() ? SUN : MOON; b.title = isDark() ? 'Deixar claro' : 'Deixar escuro'; }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark() ? '#171419' : '#F5F1EC');
  $$('[data-theme-opt]').forEach(x => x.classList.toggle('on', x.dataset.themeOpt === themePref()));
}
$('#themeBtn')?.addEventListener('click', () => setTheme(isDark() ? 'light' : 'dark'));
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', paintTheme);
paintTheme();

/* ================= fluxo de acesso ================= */
const START_MS = 20000;
const inTime = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('O servidor não respondeu.')), ms))]);
async function start() {
  try { S.be = await inTime(createBackend(window.APP_CONFIG || {}), START_MS); }
  catch (e) { app.innerHTML = `<section class="card narrow"><h2>Não consegui carregar</h2><p>${esc(errMsg(e))}</p><p class="muted small">Confira a internet e abra o app de novo.</p></section>`; return; }
  $('#mode').textContent = S.be.remote ? '🔒 criptografado' : 'modo teste · só neste aparelho';
  $('#mode').classList.toggle('warn', !S.be.remote);
  try { await inTime(route(), START_MS); }
  catch (e) { app.innerHTML = `<section class="card narrow center"><h2>Não consegui conectar</h2><p class="muted">${esc(errMsg(e))}</p><button class="btn" id="retry">Tentar de novo</button>
    ${S.be.remote ? `<div class="offhelp"><p><b>Os dados de vocês continuam guardados.</b> Se a internet está boa, o servidor grátis pode ter sido pausado por falta de uso:</p>
    <ol><li>Abra <a href="https://supabase.com/dashboard" target="_blank" rel="noopener noreferrer">supabase.com/dashboard</a></li><li>Entre no projeto do app</li><li>Toque em <b>Resume project</b> e espere alguns minutos</li></ol><p>Não apague o projeto.</p></div>` : ''}</section>`; $('#retry').addEventListener('click', () => location.reload()); }
}

async function route() {
  S.user = await S.be.getUser();
  if (!S.user) return viewAuth();
  if (!S.dk) {
    S.mem = await S.be.myMembership();
    if (!S.mem || !S.mem.wrapped_key) return viewHousehold();
    return viewUnlock();
  }
  viewMain();
}

async function unlock(pw) {
  try {
    const kek = await deriveKEK(pw, S.mem.kek_salt);
    const raw = await decryptBytes(kek, JSON.parse(S.mem.wrapped_key), aadDK(S.mem.household_id, S.user.id));
    S.dkRaw = raw; S.dk = await importDataKey(raw); S.hid = S.mem.household_id;
    return true;
  } catch { return false; }
}
async function wrapForMe(hid, raw, pw) {
  const salt = newSalt(), kek = await deriveKEK(pw, salt);
  return { kek_salt: salt, wrapped_key: JSON.stringify(await encryptBytes(kek, raw, aadDK(hid, S.user.id))) };
}

function viewAuth() {
  app.innerHTML = `
  <section class="card narrow hero-auth">
    <div class="lockicon">🔐</div>
    <h2>Entrar</h2>
    <p class="muted">Cada um de vocês tem o próprio e-mail e a própria senha.</p>
    <form id="f-auth" autocomplete="on">
      <label>E-mail<input name="email" type="email" autocomplete="username" required></label>
      <label>Senha<input name="pw" type="password" autocomplete="current-password" minlength="8" required></label>
      <button class="btn full" data-act="in">Entrar</button>
      <button class="btn ghost full" data-act="up">Criar minha conta</button>
    </form>
    <p class="muted small">Sua senha nunca sai do aparelho: ela é usada para destrancar os dados criptografados.
    <b>Não existe "esqueci a senha"</b> — se um esquecer, o outro consegue enviar um novo convite.</p>
  </section>`;
  const f = $('#f-auth');
  $$('button', f).forEach(b => b.addEventListener('click', async (ev) => {
    ev.preventDefault();
    if (!f.reportValidity()) return;
    const email = f.email.value.trim(), pw = f.pw.value;
    busy(b, true, 'Protegendo…');
    try {
      const apw = await authPassword(email, pw);
      if (b.dataset.act === 'in') await S.be.signIn(email, apw);
      else if (!(await S.be.signUp(email, apw))) { toast('Conta criada! Confirme pelo link no seu e-mail e depois entre.', 7000); busy(b, false); return; }
      S.user = await S.be.getUser();
      S.mem = await S.be.myMembership();
      if (S.mem?.wrapped_key) {
        if (!(await unlock(pw))) { busy(b, false); return toast('Não consegui destrancar o cofre com essa senha.'); }
        await load(); startSync(); return viewMain();
      }
      S.pw = pw; viewHousehold();
    } catch (e) { toast(errMsg(e)); busy(b, false); }
  }));
}

function viewHousehold() {
  const needPw = !S.pw;
  const pwField = needPw ? '<label>Sua senha<input name="pw" type="password" autocomplete="current-password" required></label>' : '';
  app.innerHTML = `
  <section class="card narrow">
    <h2>Criar nosso cofre</h2>
    <p class="muted">Faça isso só uma vez, em um de vocês. O outro entra pelo convite.</p>
    <form id="f-new">
      <label>Seu nome<input name="me" maxlength="30" required></label>
      <label>Nome do seu par<input name="par" maxlength="30" required></label>
      ${pwField}
      <button class="btn full">Criar cofre</button>
    </form>
  </section>
  <section class="card narrow">
    <h2>Recebi um convite</h2>
    <form id="f-join">
      <label>Código do convite<input name="code" required autocomplete="off" placeholder="cole aqui o código"></label>
      ${pwField}
      <button class="btn ghost full">Entrar no cofre</button>
    </form>
  </section>
  <p class="center"><button class="link" id="logout">Sair</button></p>`;
  $('#logout').addEventListener('click', logout);
  const getPw = (f) => S.pw || f.pw.value;

  $('#f-new').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target, b = $('button', f); busy(b, true, 'Criando…');
    try {
      const hid = crypto.randomUUID(), raw = randomBytes(32);
      const mine = await wrapForMe(hid, raw, getPw(f));
      await S.be.createHousehold(hid, mine);
      S.mem = { household_id: hid, ...mine };
      S.hid = hid; S.dkRaw = raw; S.dk = await importDataKey(raw); S.pw = null;
      const p1 = f.me.value.trim(), p2 = f.par.value.trim();
      await saveMany([{ type: 'settings', p1, p2, people: { [S.user.id]: p1 } }, ...templateItems(p1, p2)], 'criou o cofre');
      startSync();
      S.tab = 'ajustes'; viewMain();
      toast('Cofre criado! Agora gere o convite para seu par.', 5000);
    } catch (e) { toast(errMsg(e)); busy(b, false); }
  });

  $('#f-join').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target, b = $('button', f); busy(b, true, 'Entrando…');
    try {
      const [hid, secret] = f.code.value.trim().split('.');
      if (!hid || !secret) throw new Error('Código do convite incompleto.');
      const box = await S.be.joinHousehold(hid);
      if (!box) throw new Error('Convite já usado ou cancelado. Peça um novo.');
      let raw;
      try { raw = await decryptBytes(await inviteKey(secret, hid), JSON.parse(box), 'invite:' + hid); }
      catch { throw new Error('Código do convite inválido.'); }
      const mine = await wrapForMe(hid, raw, getPw(f));
      await S.be.setMyKey(hid, mine.kek_salt, mine.wrapped_key);
      S.mem = { household_id: hid, ...mine };
      await S.be.setInvite(hid, null);
      S.hid = hid; S.dkRaw = raw; S.dk = await importDataKey(raw); S.pw = null;
      await load();
      const st = model.settings;
      if (st.raw) await save({ ...st.raw, people: { ...st.people, [S.user.id]: st.p2 } }, 'entrou no cofre');
      startSync(); S.tab = 'painel'; viewMain(); toast('Pronto! Vocês estão no mesmo cofre. 💚');
    } catch (e) { toast(errMsg(e)); busy(b, false); }
  });
}

function viewUnlock() {
  app.innerHTML = `
  <section class="card narrow hero-auth">
    <div class="lockicon">🔒</div>
    <h2>Cofre trancado</h2>
    <p class="muted">${esc(S.user?.email || '')}</p>
    <form id="f-unlock">
      <label>Sua senha<input name="pw" type="password" autocomplete="current-password" required autofocus></label>
      <button class="btn full">Destrancar</button>
    </form>
    <p class="center"><button class="link" id="logout">Entrar com outra conta</button></p>
  </section>`;
  $('#logout').addEventListener('click', logout);
  $('#f-unlock').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const b = $('button', ev.target); busy(b, true, 'Destrancando…');
    if (!(await unlock(ev.target.pw.value))) { busy(b, false); return toast('Senha incorreta.'); }
    // sem os dados, não abre: um cofre vazio na tela daria a impressão de que tudo sumiu
    try { await load(); } catch (e) { S.dk = null; S.dkRaw = null; busy(b, false); return toast(errMsg(e), 5000); }
    startSync(); viewMain();
  });
}

function lock() { $('#sheet')?.remove(); stopSync(); S.dk = null; S.dkRaw = null; S.items.clear(); route(); }
async function logout() { stopSync(); await avOff(); S.dk = null; S.dkRaw = null; S.items.clear(); S.pw = null; await S.be.signOut(); route(); }

/* ================= tempo real ================= */
const nameOf = (uid) => (uid === S.user?.id ? 'Você' : model.settings.people[uid] || 'Seu par');
function partnerName() { const st = model.settings; return Object.entries(st.people).find(([k]) => k !== S.user?.id)?.[1] || (st.people[S.user?.id] === st.p1 ? st.p2 : st.p1); }
function startSync() {
  stopSync();
  S.unsub = S.be.subscribe(S.hid, {
    onRow: async (r) => {
      try {
        const obj = await decryptJSON(S.dk, r, aadItem(r.id));
        const prev = S.items.get(r.id);
        if (prev && prev._at === obj._at && prev._by === obj._by) return; // já tenho
        S.items.set(r.id, { ...obj, id: r.id, _u: r.updated_at });
        if (obj._by && obj._by !== S.user.id) {
          notify(`${nameOf(obj._by)} ${obj._what || 'atualizou ' + (obj.name || 'um item')}`, obj._at);
          S.flash.add(r.id); scheduleRender();
        }
      } catch { /* inválido */ }
    },
    onDelete: (id) => { if (id && S.items.has(id)) { S.items.delete(id); notify(`${partnerName()} removeu um item`, 'del'); scheduleRender(); } },
    onPresence: (ids) => { S.online = ids.filter(i => i !== S.user.id); paintPresence(); },
    onStatus: (ok) => { S.live = ok; paintPresence(); }
  });
}
// junta avisos que chegam em sequência (ex.: importação de planilha) num aviso só
const N = { msgs: new Map(), t: null };
function notify(msg, key) {
  N.msgs.set(String(key ?? msg) + msg, msg);
  clearTimeout(N.t);
  N.t = setTimeout(() => {
    const list = [...new Set(N.msgs.values())]; N.msgs.clear();
    const main = [...list].reverse().find(x => !/removeu um item$/.test(x)) || list[list.length - 1];
    toast(`🔔 ${main}${list.length > 1 ? ` (+${list.length - 1} mudança${list.length > 2 ? 's' : ''})` : ''}`, 4500);
  }, 350);
}
function stopSync() { try { S.unsub?.(); } catch {} S.unsub = null; S.live = false; S.online = []; paintPresence(); }
function paintPresence() {
  const el = $('#mode'); if (!el) return;
  if (!S.dk) { el.textContent = S.be?.remote ? '🔒 criptografado' : 'modo teste · só neste aparelho'; el.classList.toggle('warn', !S.be?.remote); return; }
  el.classList.remove('warn');
  el.textContent = S.online.length ? `🟢 ${partnerName()} online` : S.live ? '🔒 ao vivo' : '🔒 criptografado';
}
const typing = () => { const a = document.activeElement; return !!a && app.contains(a) && (/SELECT|TEXTAREA/.test(a.tagName) || (a.tagName === 'INPUT' && !/checkbox|radio|range|button|file/.test(a.type))); };
let renderT = null;
function scheduleRender() {
  if (!S.dk) return;
  clearTimeout(renderT);
  renderT = setTimeout(() => {
    if (!S.dk) return;
    if (typing()) { S.pending = true; return; }
    S.pending = false; const y = scrollY; viewMain(); scrollTo(0, y);
  }, 120);
}
document.addEventListener('focusout', () => setTimeout(() => { if (S.pending && !typing()) scheduleRender(); }, 250));
function applyFlash(root) {
  if (!S.flash.size) return;
  S.flash.forEach(id => $$(`[data-val="${CSS.escape(id)}"],[data-wprice="${CSS.escape(id)}"],[data-act-id="${CSS.escape(id)}"]`, root).forEach(el => {
    (el.closest('.ln,.ccard,li') || el).classList.add('flash');
  }));
  S.flash.clear();
}

/* ================= app principal ================= */
const TAB_ICONS = {'plano': `<svg viewBox="0 0 24 24"><path d="M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M4 20l1.5 1.5L8 19"/><path d="M12 6.5h8M12 13.5h8M12 20.5h8"/></svg>`, 'painel': `<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`, 'orcamento': `<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>`, 'cartoes': `<svg viewBox="0 0 24 24"><rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M2.5 10h19M6 15h4"/></svg>`, 'casa': `<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>`, 'ajustes': `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>`};
TAB_ICONS.contas = TAB_ICONS.cartoes; TAB_ICONS.painel = TAB_ICONS.casa.replace('M10 20v-5h4v5', 'M9 14h6'); TAB_ICONS.casa = `<svg viewBox="0 0 24 24"><path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M3 11h18v6H3zM5 17v2M19 17v2"/></svg>`;
const NAV = [['painel', 'Início'], ['contas', 'Contas'], ['add', 'Lançar'], ['plano', 'Plano'], ['casa', 'Casa']];
const CONTAS = ['cartoes', 'orcamento'];

function viewMain() {
  LS.set('tab', S.tab === 'analise' ? 'painel' : S.tab); if (CONTAS.includes(S.tab)) LS.set('contasSeg', S.tab);
  const on = CONTAS.includes(S.tab) ? 'contas' : S.tab === 'analise' ? 'painel' : S.tab;
  app.innerHTML = `${CONTAS.includes(S.tab) && !S.cardView ? `<div class="segtabs">${[['cartoes', 'Cartões'], ['orcamento', 'Orçamento']].map(([k, l]) => `<button data-ct="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
  ${['analise', 'ajustes'].includes(S.tab) ? '<button class="link back" id="home">‹ Voltar ao início</button>' : ''}<div id="tab"></div>
  <nav class="tabbar">${NAV.map(([k, l]) => `<button data-nav="${k}" class="${on === k ? 'on' : ''} ${k === 'add' ? 'plus' : ''}" ${on === k ? 'aria-current="page"' : ''}>${k === 'add' ? '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>' : TAB_ICONS[k]}${l}</button>`).join('')}</nav>`;
  const go = (t) => { if (t !== S.tab && t !== 'ajustes') S.month = focusMonth(); S.tab = t; S.edit = false; S.cardView = null; viewMain(); scrollTo(0, 0); };
  $$('[data-nav]').forEach(b => b.addEventListener('click', () => (b.dataset.nav === 'add' ? openAdd() : go(b.dataset.nav === 'contas' ? LS.get('contasSeg') || 'cartoes' : b.dataset.nav))));
  $$('[data-ct]').forEach(b => b.addEventListener('click', () => go(b.dataset.ct)));
  $('#home')?.addEventListener('click', () => go('painel'));
  ({ painel: tabInicio, analise: tabPainel, plano: tabPlano, orcamento: tabOrcamento, cartoes: tabCartoes, casa: tabCasa, ajustes: tabAjustes }[S.tab] || tabInicio)($('#tab'));
  applyFlash(app); paintPresence(); avSync();
}
$('#setBtn')?.addEventListener('click', () => { if (!S.dk) return toast('Entre no cofre primeiro.'); S.tab = 'ajustes'; viewMain(); scrollTo(0, 0); });

function monthBar() {
  return `<div class="monthbar">
    <button class="icon" data-m="-1" aria-label="Mês anterior">‹</button>
    <b>${mLabel(S.month)}</b>
    <button class="icon" data-m="1" aria-label="Próximo mês">›</button>
    ${S.month !== nowMonth() ? '<button class="link small" data-m="0">hoje</button>' : ''}
  </div>`;
}
function bindMonth(root) {
  $$('[data-m]', root).forEach(b => b.addEventListener('click', () => {
    S.month = b.dataset.m === '0' ? nowMonth() : shiftMonth(S.month, Number(b.dataset.m)); viewMain();
  }));
}
function chartToggle(key, opts, cur) {
  return `<div class="seg-mini" data-chart="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function bindToggles(root) {
  $$('[data-chart]', root).forEach(el => $$('button', el).forEach(b => b.addEventListener('click', () => { LS.set('chart_' + el.dataset.chart, b.dataset.v); viewMain(); })));
}

/* ---------- PAINEL ---------- */
function tabPainel(root) {
  const st = monthStats(model, S.month);
  const prev = monthStats(model, shiftMonth(S.month, -1));
  const year = S.month.slice(0, 4);
  const ys = yearStats(model, year);
  const acum = ys[Number(S.month.slice(5)) - 1].acumulado;
  const despGroups = st.byGroup.filter(x => x.g.kind !== 'renda' && x.total > 0).sort((a, b) => b.total - a.total);
  const top = despGroups[0];
  const cards = model.cards.map(c => ({ c, v: val(c, S.month), pv: val(c, shiftMonth(S.month, -1)), paid: isPaid(c, S.month) }));
  const cardTotal = r2(cards.reduce((s, x) => s + x.v, 0));
  const cardPrev = r2(cards.reduce((s, x) => s + x.pv, 0));
  const ok = st.saldo >= 0;
  const dpct = pct(st.despesas, prev.despesas);

  const pOnde = chartPref('onde', 'rosca'), pAno = chartPref('ano', 'bar'), pCard = chartPref('cards', 'barras');
  const ondeData = despGroups.map(x => ({ label: x.g.name, value: x.total, color: corDoGrupo(x.g) }));
  const cardColors = ['#7A5C99', '#B08A5E', '#9C86B5', '#6C86A8', '#B5657D', '#CF9AAB', '#8F8799', '#CDAF86', '#5B3F78', '#A98BA8'];
  const cardData = cards.map((x, i) => ({
    label: x.c.name + (x.paid ? ' ✓' : ''), value: x.v, color: cardColors[i % cardColors.length], max: x.c.limit || 0,
    extra: [x.c.limit ? `disponível ${brl(cardUse(x.c).avail)} de ${brl(x.c.limit)}` : '', x.pv ? `${x.v >= x.pv ? '▲' : '▼'} ${brl(Math.abs(x.v - x.pv))} vs mês anterior` : ''].filter(Boolean).join(' · ')
  }));
  const labels = MESES.map(m => m[0].toUpperCase() + m.slice(1));
  const wishAll = WISH_LISTS.flatMap(l => model.wishes(l.key));
  const wTotal = r2(wishAll.reduce((s, w) => s + (Number(w.price) || 0), 0));
  const wDone = r2(wishAll.filter(w => w.done).reduce((s, w) => s + (Number(w.price) || 0), 0));

  const ai = analyze(model, S.month);
  const mBuys = model.allBuys().filter(b => parcelIn(b, S.month) > 0);
  const bCat = {}; mBuys.forEach(b => bCat[b.cat] = r2((bCat[b.cat] || 0) + parcelIn(b, S.month)));
  const bData = Object.entries(bCat).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ label: `${catOf(k).i} ${catOf(k).n}`, value: v, color: catOf(k).c }));
  const bTot = r2(bData.reduce((s, x) => s + x.value, 0));
  if (bData.length) ai.items.push({ level: 'info', icon: catOf(Object.keys(bCat).sort((x, y) => bCat[y] - bCat[x])[0]).i, text: `Nos gastos detalhados dos cartões, o que mais pesou foi <b>${esc(bData[0].label.replace(/^\S+\s/, ''))}</b> (${brl(bData[0].value)}, ${Math.round(bData[0].value / bTot * 100)}%).` });
  const fut = r2(model.allBuys().reduce((s, b) => s + monthsOf(b).filter(x => x > S.month).reduce((t, x) => t + parcelIn(b, x), 0), 0));
  if (fut) ai.items.push({ level: 'info', icon: '📆', text: `Já existem <b>${brl(fut)}</b> em parcelas marcadas para os próximos meses.` });
  if (model.obra && model.etapas.length) {
    const os = obraStats(model.etapas, model.obraBuys);
    if (os.bUsed != null && os.bUsed > os.bPct + 10) ai.items.unshift({ level: 'warn', icon: '🏗️', text: `Obra: nas etapas orçadas, <b>${os.bUsed}% do valor</b> já foi gasto, mas o avanço é de <b>${os.bPct}%</b>. Vale revisar os custos.` });
    model.etapas.forEach(e => { const sp = os.spentBy[e.id] || 0; if (e.budget && sp > e.budget) ai.items.unshift({ level: 'warn', icon: '🧱', text: `A etapa <b>${esc(e.name)}</b> passou do orçado em ${brl(sp - e.budget)}.` }); });
    const obM = r2(model.obraBuys.reduce((s, b) => s + parcelIn(b, S.month), 0));
    if (obM) ai.items.push({ level: 'info', icon: '🏗️', text: `A obra pesa <b>${brl(obM)}</b> neste mês (${st.despesas ? Math.round(obM / st.despesas * 100) : 0}% das despesas).` });
    const t = model.obra.terreno, tl = model.sysLine('terreno');
    if (t?.dia && S.month === nowMonth() && val(tl, S.month) && !isPaid(tl, S.month)) {
      const d = Number(t.dia) - new Date().getDate();
      if (d < 0) ai.items.unshift({ level: 'bad', icon: '📍', text: `A parcela do terreno (${brl(val(tl, S.month))}) venceu dia ${t.dia} e não está marcada como paga.` });
      else if (d <= 5) ai.items.unshift({ level: 'warn', icon: '📍', text: `A parcela do terreno (${brl(val(tl, S.month))}) vence ${d === 0 ? '<b>hoje</b>' : `em <b>${d} dia${d > 1 ? 's' : ''}</b>`}.` });
    }
  }
  const acts = [...S.items.values()].filter(i => i._at && i._what).sort((a, b) => b._at - a._at).slice(0, 6);
  root.innerHTML = `
  ${monthBar()}
  <form id="quick" class="quick" autocomplete="off">
    <input name="q" placeholder="⚡ Lance rápido: ex. bradesco 1250" aria-label="Lançamento rápido">
    <button class="btn small">OK</button>
  </form>
  <div id="quick-res"></div>
  <section class="hero ${ok ? 'good' : 'bad'}">
    <small>${ok ? 'Sobra este mês' : 'Falta este mês'}</small>
    <div class="hero-v">${brl(Math.abs(st.saldo))}</div>
    <div class="hero-sub">${ok ? '✅ As contas cabem na renda' : '⚠️ As despesas passaram da renda'}</div>
    <div class="hero-split"><span>Entrou <b>${brl(st.renda)}</b></span><span>Saiu <b>${brl(st.despesas)}</b></span></div>
  </section>

  ${ai.items.length ? `<section class="card ai">
    <div class="card-h"><h3>🧠 O que o app percebeu</h3>${ai.label ? `<span class="score ${ai.label[1]}">Saúde ${ai.score} · ${ai.label[0]}</span>` : ''}</div>
    <ul class="ai-list">${ai.items.map((x, i) => `<li class="${x.level}"><span>${x.icon}</span><div>${x.text}${x.action === 'fill' ? `<br><button class="btn small ghost" data-ai="${i}">🪄 Preencher com os valores do mês passado</button>` : ''}</div></li>`).join('')}</ul>
  </section>` : ''}

  <div class="kpis">
    <div class="kpi"><small>💳 Cartões</small><b>${brl(cardTotal)}</b>${cardPrev ? `<em class="${cardTotal > cardPrev ? 'neg' : 'pos'}">${cardTotal > cardPrev ? '▲' : '▼'} ${Math.abs(pct(cardTotal, cardPrev))}%</em>` : ''}</div>
    <div class="kpi"><small>📈 Saldo no ano</small><b class="${acum >= 0 ? 'pos' : 'neg'}">${brl(acum)}</b></div>
    <div class="kpi"><small>🧾 Despesas vs mês anterior</small><b>${dpct == null ? '—' : (dpct > 0 ? '▲ ' : dpct < 0 ? '▼ ' : '') + Math.abs(dpct) + '%'}</b></div>
    <div class="kpi"><small>🏆 Maior gasto</small><b class="ell">${top ? esc(top.g.name) : '—'}</b>${top ? `<em>${brl(top.total)}</em>` : ''}</div>
  </div>

  <section class="card">
    <div class="card-h"><h3>Contas do mês</h3><span class="muted small">${brl(st.pago)} pagos de ${brl(st.despesas)}</span></div>
    <div class="pay">
      ${gauge(st.despesas ? st.pago / st.despesas : 0)}
      <div><p class="big ${st.falta > 0 ? 'neg' : 'pos'}">${st.falta > 0 ? `Falta pagar ${brl(st.falta)}` : st.despesas ? 'Tudo pago! 🎉' : 'Nada lançado'}</p>
      <p class="muted small">Marque "pago" no Orçamento ou nos Cartões.</p></div>
    </div>
  </section>

  <div class="ornament">o nosso mês</div>
  <section class="card">
    <div class="card-h"><h3>Para onde vai o dinheiro</h3>${chartToggle('onde', [['rosca', 'Rosca'], ['barras', 'Barras']], pOnde)}</div>
    ${pOnde === 'rosca' ? donut(ondeData, brl(st.despesas).replace(',00', ''), 'despesas') : hbars(ondeData)}
  </section>

  <section class="card">
    <div class="card-h"><h3>Cartões em ${mShort(S.month)}</h3>${chartToggle('cards', [['barras', 'Barras'], ['rosca', 'Rosca']], pCard)}</div>
    ${(() => { const L = limitTotals(); return L.n ? `<div class="lim-sum"><div class="lim-top"><span>Limite disponível (todos os cartões)</span><b class="${L.avail < 0 ? 'neg' : ''}">${brl(L.avail)}</b></div>
      <div class="prog small ${L.pct > .8 ? 'warn' : ''}"><i style="width:${Math.min(100, L.pct * 100).toFixed(1)}%"></i></div><small class="muted">Usado ${brl(L.used)} de ${brl(L.lim)} (${Math.round(L.pct * 100)}%)</small></div>` : ''; })()}
    ${cards.length ? (pCard === 'rosca' ? donut(cardData, brl(cardTotal).replace(',00', ''), 'nos cartões') : hbars(cardData, { showZero: true })) : '<p class="muted">Nenhum cartão cadastrado.</p>'}
  </section>

  ${bData.length ? `<section class="card">
    <div class="card-h"><h3>🛍️ No que gastamos nos cartões</h3><span class="muted small">${brl(bTot)} detalhados</span></div>
    ${chartPref('bcat', 'rosca') === 'rosca' ? donut(bData, brl(bTot).replace(',00', ''), 'detalhado') : hbars(bData)}
    ${chartToggle('bcat', [['rosca', 'Rosca'], ['barras', 'Barras']], chartPref('bcat', 'rosca'))}
  </section>` : ''}

  ${(() => { const inc = incomeStats(model, S.month, 12); if (!inc || inc.n < 2) return '';
    const ms = Array.from({ length: 12 }, (_, i) => shiftMonth(S.month, i - 11)).filter(x => monthStats(model, x).renda > 0 || x === S.month);
    const vs = ms.map(x => monthStats(model, x).renda);
    return `<section class="card">
    <div class="card-h"><h3>Como a renda variou</h3><span class="muted small">${inc.variable ? 'renda variável' : 'renda estável'}</span></div>
    <div class="kpis three"><div class="kpi"><small>Mês mais fraco</small><b>${brl(inc.min)}</b></div><div class="kpi"><small>Média</small><b>${brl(inc.avg)}</b></div><div class="kpi"><small>Mês mais forte</small><b>${brl(inc.max)}</b></div></div>
    ${timeChart(ms.map(mShort), [{ name: 'Renda', color: '#7A5C99', values: vs }], 'line', { name: 'Média', color: '#B08A5E', values: ms.map(() => inc.avg) })}
    <p class="muted small">Dica: planejem as contas fixas pelo mês mais fraco. O que entrar acima disso vai para a reserva ou para a obra.</p>
  </section>`; })()}

  <section class="card">
    <div class="card-h"><h3>Ano ${year}: entrou x saiu</h3>${chartToggle('ano', [['bar', 'Colunas'], ['line', 'Linhas']], pAno)}</div>
    ${timeChart(labels, [{ name: 'Renda', color: '#7A5C99', values: ys.map(s => s.renda) }, { name: 'Despesas', color: '#B5657D', values: ys.map(s => s.despesas) }], pAno, { name: 'Saldo acumulado', color: '#B08A5E', values: ys.map(s => s.acumulado) })}
  </section>

  ${model.obra && model.etapas.length ? (() => { const os = obraStats(model.etapas, model.obraBuys); const t = model.obra.terreno; return `<section class="card casa-sum" data-go="casa">
    <div class="card-h"><h3>🏡 Nossa casa</h3><span class="muted small">ver detalhes ›</span></div>
    <div class="kpis two"><div class="kpi"><small>🏗️ Obra</small><b>${os.pct}% pronta</b><em>${brl(os.spent)} gastos</em></div>
    <div class="kpi"><small>📍 Terreno</small><b>${t?.valor ? brl(t.valor) : '—'}</b><em>${t?.parcelas ? `${t.parcelas} parcelas de ${brl(t.valorParcela)}` : t?.valor ? 'à vista' : 'cadastre em Casa'}</em></div></div>
    <div class="prog"><i style="width:${os.pct}%"></i></div></section>`; })() : ''}

  ${wishAll.length ? `<section class="card">
    <div class="card-h"><h3>🛋️ Compras da casa</h3><span class="muted small">${wishAll.filter(w => w.done).length} de ${wishAll.length} itens</span></div>
    <div class="prog"><i style="width:${wTotal ? (wDone / wTotal * 100).toFixed(1) : 0}%"></i></div>
    <p class="small">${brl(wDone)} comprados de ${brl(wTotal)} · <b>faltam ${brl(wTotal - wDone)}</b></p>
  </section>` : ''}

  ${acts.length ? `<section class="card">
    <h3>🕑 Últimas mudanças</h3>
    <ul class="acts">${acts.map(x => `<li><b>${esc(nameOf(x._by))}</b> ${esc(x._what)} <small class="muted">${ago(x._at)}</small></li>`).join('')}</ul>
  </section>` : ''}`;
  bindMonth(root); bindToggles(root);

  $$('[data-ai]', root).forEach(b => b.addEventListener('click', async () => {
    const it = ai.items[Number(b.dataset.ai)];
    busy(b, true, 'Preenchendo…');
    try {
      await saveMany(it.fill.map(f => { const l = S.items.get(f.id); return { ...l, vals: { ...l.vals, [S.month]: { v: f.v, p: false } } }; }), `preencheu ${it.fill.length} contas fixas de ${mShort(S.month)}`);
      toast('Contas fixas preenchidas! Confira no Orçamento.'); viewMain();
    } catch (e) { toast(errMsg(e)); busy(b, false); }
  }));
  bindQuick(root);
  $$('[data-go]', root).forEach(el => el.addEventListener('click', () => { S.tab = el.dataset.go; viewMain(); scrollTo(0, 0); }));
}

function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function bindQuick(root) {
  const f = $('#quick', root), out = $('#quick-res', root);
  const lines = model.allLines().map(l => ({ ...l, _group: model.groupOf(l)?.kind }));
  const show = (q) => {
    const r = parseQuick(q, lines);
    if (!r.matches.length) { out.innerHTML = `<p class="quick-msg">Não achei nenhuma conta parecida com "${esc(r.words.join(' ') || q)}". Tente o nome do cartão ou da linha do Orçamento.</p>`; return; }
    if (r.amount == null) { out.innerHTML = `<p class="quick-msg">Faltou o valor. Ex.: "${esc(r.matches[0].name.toLowerCase())} 150".</p>`; return; }
    const pick = (l) => {
      const cur = val(l, S.month), g = model.groupOf(l);
      out.innerHTML = `<div class="quick-card">
        <div><b>${esc(l.name)}</b> <small class="muted">${esc(g?.name || '')} · ${mShort(S.month)}</small><br>
        <small class="muted">Hoje: ${brl(cur)}${r.paid ? ' · vai marcar como pago' : ''}</small></div>
        <div class="row wrap">
          ${cur ? `<button class="btn small" data-q="add">Somar ${brl(r.amount)} → ${brl(r2(cur + r.amount))}</button>` : ''}
          <button class="btn small ${cur ? 'ghost' : ''}" data-q="set">${cur ? 'Trocar para' : 'Lançar'} ${brl(r.amount)}</button>
        </div>
        ${g?.kind === 'cartao' ? `<button class="btn small ghost" data-q="detail">🧾 Registrar como gasto detalhado no ${esc(l.name)}</button>` : ''}
        ${r.matches.length > 1 ? `<small class="muted">Não é essa? ${r.matches.filter(m => m.id !== l.id).map(m => `<button class="chip" data-alt="${esc(m.id)}">${esc(m.name)}</button>`).join(' ')}</small>` : ''}
      </div>`;
      $$('[data-q]', out).forEach(b => b.addEventListener('click', async () => {
        if (b.dataset.q === 'detail') { S.tab = 'cartoes'; S.cardView = l.id; S.prefill = q; viewMain(); scrollTo(0, 0); return; }
        const v = b.dataset.q === 'add' ? r2(cur + r.amount) : r.amount;
        try { await setVal(l.id, S.month, r.paid ? { v, p: true } : { v }); toast(`✔ ${l.name}: ${brl(v)}`); S.flash.add(l.id); viewMain(); }
        catch (e) { toast(errMsg(e)); }
      }));
      $$('[data-alt]', out).forEach(b => b.addEventListener('click', () => pick(lines.find(x => x.id === b.dataset.alt))));
    };
    pick(r.matches[0]);
  };
  f.addEventListener('submit', (ev) => { ev.preventDefault(); if (f.q.value.trim()) show(f.q.value); });
}

/* ---------- INÍCIO: só o que importa agora ---------- */
// Mês em foco: o atual, ou o próximo quando o atual já está pago (ou vazio)
function focusMonth() {
  const c = nowMonth(), n = shiftMonth(c, 1), a = monthStats(model, c), b = monthStats(model, n);
  return a.falta <= 0 && b.falta > 0 ? n : c;
}
const billsOf = (m) => model.allLines().filter(l => val(l, m) && !isPaid(l, m) && !['renda'].includes(model.groupOf(l)?.kind) && model.groupOf(l)?.key !== 'cofrinho')
  .sort((a, b) => (Number(a.due) || (model.groupOf(a)?.key === 'dividas' ? 0 : 99)) - (Number(b.due) || (model.groupOf(b)?.key === 'dividas' ? 0 : 99)));
const billSub = (l, m) => (l.due ? `vence ${pad(l.due)}/${m.slice(5)}` : model.groupOf(l)?.kind === 'cartao' ? 'sem dia de vencimento' : model.groupOf(l)?.key === 'dividas' ? 'dívida' : model.groupOf(l)?.name || '');

function tabInicio(root) {
  const m = focusMonth(), st = monthStats(model, m), bills = billsOf(m), P = model.plano;
  const T = planTotals(model, P?.inicio || nowMonth()), sv = savings(model, P, nowMonth());
  const wishes = model.allWishes(), wd = wishes.filter(w => w.done).length, step = model.steps.find(s => !s.done);
  const mes = MESES_LONGOS[Number(m.slice(5)) - 1].toLowerCase(), all = S.allBills, shown = all ? bills : bills.slice(0, 4);
  const late = dueList(model, new Date(), 5), over = model.cards.filter(c => cardUse(c).lim && cardUse(c).avail < 0);
  const none = !st.despesas && !st.renda;
  root.innerHTML = `
  <p class="hi">Oi, ${esc(me())}! <span>Suas contas de ${mes}</span></p>
  <section class="hero home ${st.saldo < 0 ? 'bad' : ''}">
    <small>${none ? 'Tudo vazio por aqui' : st.saldo >= 0 ? 'Depois de pagar tudo, sobram' : 'Para pagar tudo, faltam'}</small>
    <div class="hero-v">${brl(Math.abs(st.saldo))}</div>
    <div class="eq"><span>Entra<b>${brl(st.renda)}</b></span><i>−</i><span>Contas<b>${brl(st.despesas)}</b></span></div>
  </section>
  ${late.length && late[0].days < 0 ? `<p class="alert warn">⏰ <b>${esc(late[0].c.name)}</b> venceu e não está marcada como paga.</p>` : ''}
  ${st.saldo < 0 ? '<p class="alert warn">Não dá para pagar tudo este mês. Em <b>Plano › Quitar</b>, simule o parcelamento de uma fatura.</p>' : ''}
  <section class="card">
    <div class="card-h"><h3>O que pagar</h3>${st.despesas ? `<span class="muted small">falta ${brl(bills.reduce((s, l) => s + val(l, m), 0))}</span>` : ''}</div>
    ${bills.length ? `<ul class="bills">${shown.map(l => `<li data-act-id="${esc(l.id)}"><div><b>${esc(l.name)}</b><small>${esc(billSub(l, m))}</small></div><strong>${brl(val(l, m))}</strong><button class="btn small ghost" data-pay="${esc(l.id)}">Paguei</button></li>`).join('')}</ul>
      ${bills.length > 4 ? `<button class="link" id="allb">${all ? 'Mostrar menos' : `Ver as outras ${bills.length - 4}`}</button>` : ''}` : `<p class="muted">${st.despesas ? '🎉 Tudo pago!' : 'Nenhuma conta lançada. Toque em Lançar para começar.'}</p>`}
  </section>
  ${step ? `<section class="card next"><small>Próximo passo · ${esc(step.fase)}</small><label class="chk step"><input type="checkbox" id="nextstep"><b>${esc(step.text)}</b></label></section>` : ''}
  <div class="goals">
    <button data-to="plano:quitar"><span>Falta quitar</span><b>${brl(T.rest)}</b><div class="prog small"><i style="width:${(T.frac * 100).toFixed(0)}%"></i></div><small>${T.rest ? (T.last ? `até ${mShort(T.last)}` : 'sem data ainda') : 'nada em aberto'}</small></button>
    <button data-to="plano:guardar"><span>Guardado</span><b>${brl(sv.now)}</b><div class="prog small"><i style="width:${Math.min(100, sv.frac * 100).toFixed(0)}%"></i></div><small>${sv.meta ? `meta ${brl(sv.meta).replace(',00', '')}` : 'criar meta'}</small></button>
    <button data-to="casa:enxoval" class="wide"><span>Enxoval</span><b>${wd} de ${wishes.length} itens</b><div class="prog small"><i style="width:${wishes.length ? (wd / wishes.length * 100).toFixed(0) : 0}%"></i></div></button>
  </div>
  ${over.length ? `<p class="muted small center">💳 ${over.map(c => esc(c.name)).join(' e ')} ${over.length > 1 ? 'passaram' : 'passou'} do limite. Não usem até quitar.</p>` : ''}
  ${pushOk() && LS.get('avOn') !== '1' ? '<button class="btn ghost full" id="goav">🔔 Ativar bom-dia e avisos</button>' : ''}
  <button class="btn ghost full" id="more">📊 Ver gráficos e análises</button>`;
  $$('[data-pay]', root).forEach(b => b.addEventListener('click', act(b, async () => { const l = S.items.get(b.dataset.pay); await save({ ...l, vals: { ...l.vals, [m]: { ...l.vals[m], p: true } } }, `marcou ${l.name} como pago ✅`); }, 'Pago! ✅ Para desfazer, abra Contas.')));
  $('#allb', root)?.addEventListener('click', () => { S.allBills = !all; const y = scrollY; viewMain(); scrollTo(0, y); });
  $('#nextstep', root)?.addEventListener('change', act(null, () => save({ ...step, done: true }, `concluiu "${step.text}"`), 'Feito! ✅'));
  $$('[data-to]', root).forEach(b => b.addEventListener('click', () => { const [t, s] = b.dataset.to.split(':'); S.month = m; S.tab = t; if (t === 'plano') S.planSeg = s; else { S.casaSeg = s; LS.set('casaSeg', s); } viewMain(); scrollTo(0, 0); }));
  $('#goav', root)?.addEventListener('click', () => { S.tab = 'ajustes'; viewMain(); scrollTo(0, 0); });
  $('#more', root).addEventListener('click', () => { S.month = m; S.tab = 'analise'; viewMain(); scrollTo(0, 0); });
}

/* ---------- LANÇAR: um botão, quatro perguntas simples ---------- */
function openAdd(kind) {
  $('#sheet')?.remove();
  const m = focusMonth(), el = document.createElement('div'); el.id = 'sheet';
  const close = () => { el.remove(); document.removeEventListener('keydown', esck); $('[data-nav=add]')?.focus(); };
  const esck = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esck);
  const frame = (t, body) => { el.innerHTML = `<div class="sh-bg"></div><div class="sh" role="dialog" aria-modal="true" aria-label="${t}"><div class="sh-h"><h2>${t}</h2><button class="icon" data-close aria-label="Fechar">✕</button></div>${body}</div>`; $('.sh-bg', el).addEventListener('click', close); $('[data-close]', el).addEventListener('click', close); };
  const done = (msg) => { close(); toast(msg); viewMain(); };
  const submit = (fn) => { const f = $('form', el), b = $('.btn', f); f.addEventListener('submit', async (ev) => { ev.preventDefault(); busy(b, true, 'Salvando…'); try { const r = await fn(f); if (r) return done(r); } catch (e) { toast(errMsg(e), 5000); } busy(b, false); }); };
  const amount = (s) => { const v = parseMoney(s); if (Number.isNaN(v) || v <= 0) { toast('Escreva o valor.'); return 0; } return v; };
  const views = {
    menu() {
      frame('O que aconteceu?', `<div class="sh-menu">${[['gastei', '🛍️', 'Gastei', 'uma compra ou gasto'], ['paguei', '✅', 'Paguei uma conta', 'fatura, dívida ou conta'], ['recebi', '💰', 'Recebi dinheiro', 'salário ou extra'], ['divida', '➕', 'Tenho uma dívida nova', 'entra no plano de quitar']].map(([k, i, t, s]) => `<button data-k="${k}"><span>${i}</span><div><b>${t}</b><small>${s}</small></div></button>`).join('')}</div>`);
      $$('[data-k]', el).forEach(b => b.addEventListener('click', () => views[b.dataset.k]()));
    },
    gastei() {
      const lines = model.groups.filter(g => g.kind === 'despesa' && !['dividas', 'cofrinho'].includes(g.key));
      frame('Gastei', `<form><label>Quanto<input name="v" class="huge" inputmode="decimal" placeholder="0,00" required></label><label>Com o quê<input name="d" maxlength="80" placeholder="ex.: mercado" required></label>
        <label>Como pagou<select name="p"><option value="">Pix, débito ou dinheiro</option>${model.cards.filter(c => !c.closed).map(c => `<option value="${esc(c.id)}">Cartão ${esc(c.name)}</option>`).join('')}</select></label>
        <label data-w="l">Tipo de gasto<select name="l"><option value="new">➕ criar um tipo com esse nome</option>${lines.map(g => `<optgroup label="${esc(g.name)}">${model.linesOf(g.id).map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label data-w="n" hidden>Parcelas<input name="n" type="number" min="1" max="48" value="1" inputmode="numeric"></label>
        <label data-w="f" hidden>Entra na fatura de<select name="f">${[0, 1, 2].map(k => shiftMonth(nowMonth(), k)).map(x => `<option value="${x}" ${x === m ? 'selected' : ''}>${mLabel(x)}</option>`).join('')}</select></label>
        <p class="alert warn" data-w="f" hidden>Vocês estão quitando os cartões. Dá para pagar no Pix?</p><button class="btn full">Salvar gasto</button></form>`);
      const f = $('form', el), ls = lines.flatMap(g => model.linesOf(g.id));
      f.l.addEventListener('change', () => { f.l.dataset.t = 1; });
      f.d.addEventListener('input', () => { if (f.l.dataset.t) return; const hit = parseQuick(f.d.value, ls).matches[0]; f.l.value = hit ? hit.id : 'new'; });
      f.p.addEventListener('change', () => $$('[data-w]', f).forEach(x => { x.hidden = (x.dataset.w === 'l') === !!f.p.value; }));
      submit(async () => { const v = amount(f.v.value); if (!v) return; const d = f.d.value.trim();
        if (f.p.value) { const c = S.items.get(f.p.value), n = Math.min(48, Math.max(1, Math.round(Number(f.n.value)) || 1)), b = { id: crypto.randomUUID(), type: 'buy', card: c.id, date: isoToday(), desc: d, cat: categorize(d, model.allBuys()), total: v, n, first: f.f.value, order: Date.now() };
          await saveMany([b, cardWithSums(addToManual(c, [b], 1), monthsOf(b), [...model.buysOf(c.id), b])], `gastou ${brl(v)} no ${c.name}: ${d}`); return `Gasto lançado no ${c.name}.`; }
        let l = S.items.get(f.l.value);
        if (!l) { const g = lines.find(x => x.key === 'despesas') || lines[0]; if (!g) { toast('Crie uma categoria em Contas › Orçamento.'); return; } l = { id: crypto.randomUUID(), type: 'line', group: g.id, name: (d.charAt(0).toUpperCase() + d.slice(1)).slice(0, 50), order: model.linesOf(g.id).length, vals: {} }; }
        const k = nowMonth(), cur = l.vals?.[k], open = cur && !cur.p && Number(cur.v) > 0;
        await save({ ...l, vals: { ...l.vals, [k]: { v: r2((open ? 0 : Number(cur?.v) || 0) + v), p: true } } }, `gastou ${brl(v)}: ${d}`); return `Gasto lançado em ${l.name}.`; });
    },
    paguei() {
      const bs = billsOf(m); frame('O que você pagou?', bs.length ? `<p class="muted">Contas de ${mLabel(m).toLowerCase()}. Toque para marcar.</p><div class="sh-menu">${bs.map(l => `<button data-b="${esc(l.id)}"><div><b>${esc(l.name)}</b><small>${esc(billSub(l, m))}</small></div><strong>${brl(val(l, m))}</strong></button>`).join('')}</div>` : '<p>🎉 Não há contas em aberto neste mês.</p>');
      $$('[data-b]', el).forEach(b => b.addEventListener('click', async () => { b.disabled = true; const l = S.items.get(b.dataset.b); try { await save({ ...l, vals: { ...l.vals, [m]: { ...l.vals[m], p: true } } }, `marcou ${l.name} como pago ✅`); done(`${l.name}: pago! ✅`); } catch (e) { toast(errMsg(e)); b.disabled = false; } }));
    },
    recebi() {
      const ls = model.groups.filter(g => g.kind === 'renda').flatMap(g => model.linesOf(g.id)).sort((a, b) => !!val(b, m) - !!val(a, m)); if (!ls.length) { frame('Recebi dinheiro', '<p>Crie uma linha de renda em Contas › Orçamento.</p>'); return; }
      frame('Recebi dinheiro', `<form><label>De onde veio<select name="l">${ls.map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></label><label>Quanto caiu<input name="v" class="huge" inputmode="decimal" placeholder="0,00" required></label><p class="muted small" id="rx"></p><button class="btn full">Salvar</button></form>`);
      const f = $('form', el), sync = () => { const l = S.items.get(f.l.value), p = isPaid(l, m); f.v.value = val(l, m) && !p ? num(val(l, m)) : ''; $('#rx', el).textContent = p ? `Já recebido em ${mShort(m)}: ${brl(val(l, m))}. O valor novo será somado.` : val(l, m) ? `Previsto para ${mShort(m)}: ${brl(val(l, m))}. Corrija se caiu diferente.` : `Entra em ${mLabel(m)}.`; };
      f.l.addEventListener('change', sync); sync();
      submit(async () => { const v = amount(f.v.value); if (!v) return; const l = S.items.get(f.l.value); await save({ ...l, vals: { ...l.vals, [m]: { v: r2((isPaid(l, m) ? val(l, m) : 0) + v), p: true } } }, `recebeu ${brl(v)} de ${l.name}`); return 'Dinheiro lançado! 💰'; });
    },
    divida() { close(); S.month = m; S.tab = 'plano'; S.planSeg = 'quitar'; viewMain(); $('#f-debt').scrollIntoView({ block: 'center' }); $('#f-debt [name=n]').focus({ preventScroll: true }); }
  };
  document.body.append(el); (views[kind] || views.menu)(); $('.sh button, .sh input', el)?.focus({ preventScroll: true });
}

/* ---------- PLANO: quitar cartões, dívidas, cofrinho e passo a passo ---------- */
async function ensureGroup(key) {
  const g = model.groupByKey(key); if (g) return g;
  const n = { id: crypto.randomUUID(), type: 'group', ...PLAN_GROUPS[key], order: Math.max(-1, ...model.groups.map(x => x.order || 0)) + 1 };
  await save(n); return n;
}
async function savePlano(patch, what) { const p = model.plano; await save({ ...(p || { type: 'plano', inicio: nowMonth() }), ...patch }, what); }
const n0 = (n) => Math.round(n).toLocaleString('pt-BR');
const me = () => model.settings.people[S.user?.id] || model.settings.p1;
// executa, avisa se der erro e redesenha
const act = (b, fn, ok) => async (ev) => { ev?.preventDefault?.(); if (b) busy(b, true, 'Salvando…'); const y = scrollY; try { if ((await fn(ev)) === false) { if (b) busy(b, false); return; } if (ok) toast(ok); viewMain(); scrollTo(0, y); } catch (e) { toast(errMsg(e), 5000); if (b) busy(b, false); } };

function tabPlano(root) {
  const m = S.month, st = monthStats(model, m), P = model.plano, start = P?.inicio || nowMonth();
  const T = planTotals(model, start), sv = savings(model, P, nowMonth());
  const steps = model.steps, fases = [...new Set([...FASES.filter(f => steps.some(s => s.fase === f)), ...steps.map(s => s.fase)])];
  const nome = steps.filter(s => s.fase === 'Nome limpo'), outros = fases.filter(f => f !== 'Nome limpo');
  const dayOf = (x) => Number(x.due) || 99;
  const pays = [...model.debts.filter(l => val(l, m)).map(l => ({ l, sub: 'dívida' })), ...model.cards.filter(c => val(c, m)).sort((a, b) => dayOf(a) - dayOf(b)).map(l => ({ l, sub: l.due ? `vence dia ${l.due}` : 'vencimento não informado' }))];
  const paySum = r2(pays.reduce((s, x) => s + val(x.l, m), 0));
  const other = r2(st.despesas - paySum);
  const empty = !T.cards.length && !T.debts.length && !steps.length && !model.savers.length;
  const stepList = (fase) => { const xs = steps.filter(s => s.fase === fase); return `<div class="fase"><h4>${esc(fase)} <small class="muted">${xs.filter(s => s.done).length}/${xs.length}</small></h4>
    <ul class="wl steps">${xs.map(s => `<li class="${s.done ? 'done' : ''}"><label class="chk step"><input type="checkbox" data-step="${esc(s.id)}" ${s.done ? 'checked' : ''}><b>${esc(s.text)}</b></label><button class="icon del" data-stepedit="${esc(s.id)}" aria-label="Mudar passo">✎</button><button class="icon del" data-stepdel="${esc(s.id)}" aria-label="Excluir passo">✕</button></li>`).join('')}</ul></div>`; };

  // valores de cada mês em aberto, para mudar ali mesmo
  const editBox = (l, total) => { const ms = Object.keys(l.vals || {}).filter(k => Number(l.vals[k]?.v) > 0 && (!l.vals[k].p || k >= start)).sort(), nx = ms.length ? shiftMonth(ms[ms.length - 1], 1) : m;
    return `<details class="more edit" data-ed="${esc(l.id)}" ${S.planOpen?.has(l.id) ? 'open' : ''}><summary>Mudar valores</summary><div class="edit-g">
      <label class="full">Nome<input data-pname="${esc(l.id)}" value="${esc(l.name)}" maxlength="50"></label>
      ${total != null ? `<label class="full">Total da dívida<input inputmode="decimal" data-debttot="${esc(l.id)}" value="${total ? num(total) : ''}"></label>` : ''}
      ${[...ms, nx].map(k => { const x = l.vals?.[k]; return `<label>${mLabel(k)}${x?.p ? ' ✓ pago' : k === nx ? ' (novo)' : ''}<input inputmode="decimal" data-mval="${esc(l.id)}" data-mm="${k}" value="${x?.v ? num(x.v) : ''}" placeholder="0,00" ${x?.p ? 'disabled' : ''}></label>`; }).join('')}
      <p class="muted small full">${total != null ? 'Mudou o total ou um mês? O que falta é repartido nos meses seguintes.' : 'Cada mês é o valor da fatura. O total e a data final mudam na hora.'}</p>
      <button class="link small danger full" data-debtdel="${esc(l.id)}">Tirar ${esc(l.name)} do plano</button></div></details>`; };
  const TL = timeline(model, monthStats, nowMonth(), [P?.mes, T.last, nowMonth()].filter(Boolean).sort().pop());
  const inc = model.groups.filter(g => g.kind === 'renda').flatMap(g => model.linesOf(g.id)).filter(l => Object.values(l.vals || {}).some(x => Number(x?.v) > 0));
  const last = TL[TL.length - 1];

  const seg = S.planSeg || 'quitar', part = (k, h) => (seg === k ? h : '');
  root.innerHTML = `
  <div class="segtabs">${[['quitar', 'Quitar'], ['mes', 'Mês a mês'], ['guardar', 'Guardar'], ['passos', 'Passos']].map(([k, l]) => `<button data-ps="${k}" class="${seg === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${part('quitar', `  <section class="hero">
    <small>Falta quitar</small>
    <div class="hero-v">${brl(T.rest)}</div>
    <div class="hero-sub">${T.rest ? (T.last ? `No ritmo lançado, a última parcela é em <b>${mLabel(T.last)}</b>` : 'Lance os meses de pagamento para ver quando acaba') : (T.paid ? '🎉 Tudo quitado!' : 'Nenhuma dívida lançada')}</div>
    ${T.rest + T.paid ? `<div class="prog light"><i style="width:${(T.frac * 100).toFixed(1)}%"></i></div><div class="hero-split"><span>Já pago <b>${brl(T.paid)}</b></span>${last.saved ? `<span>Guardado até ${mShort(last.m)} <b>${brl(last.saved)}</b></span>` : ''}</div>` : ''}
  </section>
  ${T.noDate ? `<p class="alert warn">${brl(T.noDate)} em dívidas ainda sem mês para pagar.</p>` : ''}

  <p class="muted small center">Toque em um cartão ou dívida para pagar, parcelar ou mudar o valor.</p>
  <h4 class="sec">Cartões</h4>
  ${T.cards.length ? T.cards.map((x, i) => { const c = x.c, inv = !isPaid(c, m) ? val(c, m) : 0; return `<details class="etapa fold ${x.rest ? 'doing' : 'done'}" data-ed="c${esc(c.id)}" data-act-id="${esc(c.id)}" ${S.planOpen?.has('c' + c.id) ? 'open' : ''}>
    <summary>${i === 0 && x.rest ? '<em>Comece por este</em>' : ''}<div><b>${esc(c.name)}</b><small>${c.closed ? 'cancelado' : x.rest ? `acaba em ${mShort(x.last)}` : 'quitado, falta cancelar'}</small></div><strong>${x.rest ? brl(x.rest) : '🎉'}</strong></summary>
    ${x.rest ? `<div class="et-m"><small class="muted">${x.open.map(([k, v]) => `${mShort(k)} ${num(v)}`).join(' · ')}</small></div>
    <div class="row wrap"><button class="btn small" data-payoff="${esc(c.id)}">Quitei tudo</button>${inv ? `<button class="btn small ghost" data-inst="${esc(c.id)}">Parcelar ${mShort(m)}</button>` : ''}</div><div class="inst"></div>${editBox(c)}` :
    `<label class="paid"><input type="checkbox" data-closed="${esc(c.id)}" ${c.closed ? 'checked' : ''}><span>já cancelei e guardei o protocolo</span></label>`}
  </details>`; }).join('') : '<p class="muted center">Lance as faturas na aba Cartões para montar a ordem.</p>'}
  ${T.cards.length ? '<p class="muted small center">A ordem começa pelo cartão que acaba antes. Quebrar o cartão não cancela: cancele quando zerar.</p>' : ''}

  <h4 class="sec">Outras dívidas</h4>
  ${T.debts.map(d => `<details class="etapa fold ${d.rest ? 'doing' : 'done'}" data-ed="${esc(d.l.id)}" data-act-id="${esc(d.l.id)}" ${S.planOpen?.has(d.l.id) ? 'open' : ''}>
    <summary><div><b>${esc(d.l.name)}</b><small>${d.rest ? (d.last ? `acaba em ${mShort(d.last)}` : 'sem mês para pagar') : 'quitada'}</small></div><strong>${d.rest ? brl(d.rest) : '🎉'}</strong></summary>
    <p class="muted small">Pago ${brl(d.paid)} de ${brl(d.total)}</p>
    <div class="prog small"><i style="width:${d.total ? (d.paid / d.total * 100).toFixed(1) : 0}%"></i></div>
    ${editBox(d.l, d.total)}
  </details>`).join('') || '<p class="muted center">Nenhuma outra dívida lançada.</p>'}
  <section class="card">
    <h3>+ Adicionar algo para quitar</h3>
    <form id="f-debt" class="debt-f two">
      <label>O que é<select name="k"><option value="divida">Pessoa, loja ou empréstimo</option><option value="cartao">Cartão</option></select></label>
      <label>Nome<input name="n" maxlength="50" placeholder="ex.: tia, carnê" required></label>
      <label>Total que falta<input name="t" inputmode="decimal" placeholder="R$" required></label>
      <label>Em quantas vezes<input name="x" type="number" min="1" max="48" value="1" inputmode="numeric" required></label>
      <p class="muted small add-r" aria-live="polite">1ª parcela em ${mLabel(m)}.</p>
      <button class="btn small">Adicionar ao plano</button>
    </form>
  </section>

  <details class="more"><summary>Importar um plano (.json)</summary>  <section class="card">
    <h3>${empty ? 'Começar o plano' : 'Importar plano'}</h3>
    <p class="muted small">Recebeu um arquivo de plano (.json)? Ele é lido aqui no aparelho e criptografado antes de salvar. Você confere tudo antes.</p>
    <label class="btn small ghost filebtn">📄 Escolher arquivo do plano<input type="file" id="plan-file" accept=".json,application/json"></label>
    
    <div id="plan-prev"></div>
  </section>

</details>`)}
  ${part('mes', `${monthBar()}  <section class="card">
    <div class="card-h"><h3>Pagar em ${mShort(m)}</h3><b>${brl(paySum)}</b></div>
    ${pays.length ? `<ul class="wl steps">${pays.map(({ l, sub }) => `<li class="${isPaid(l, m) ? 'done' : ''}"><label class="chk step"><input type="checkbox" data-paid="${esc(l.id)}" ${isPaid(l, m) ? 'checked' : ''}><b>${esc(l.name)}<small class="muted">${sub}</small></b></label><span class="val">${brl(val(l, m))}</span></li>`).join('')}</ul>` : '<p class="muted">Nada lançado neste mês.</p>'}
    <div class="flow"><span>Entra</span><b>${brl(st.renda)}</b><span>Cartões e dívidas</span><b>− ${brl(paySum)}</b><span>Outras contas e cofrinho</span><b>− ${brl(other)}</b><span class="tot">${st.saldo >= 0 ? 'Sobra' : 'Falta'}</span><b class="tot ${st.saldo >= 0 ? 'pos' : 'neg'}">${brl(Math.abs(st.saldo))}</b></div>
    ${inc.length ? `<details class="more" data-ed="renda" ${S.planOpen?.has('renda') ? 'open' : ''}><summary>Mudar a renda de ${mShort(m)}</summary>${inc.map(l => `<div class="ln"><span class="ln-n">${esc(l.name)}</span>${moneyInput(l, m)}</div>`).join('')}</details>` : ''}
    ${st.saldo < 0 && pays.length ? '<p class="muted small">Se não der para pagar tudo, use "Parcelar" abaixo antes do vencimento. Evitem pagar só o mínimo.</p>' : ''}
  </section>

  ${T.cards.length || T.debts.length || model.savers.length ? `<section class="card"><p class="small">${T.last ? `Dívidas zeradas em <b>${mLabel(T.last)}</b>` : 'Sem dívidas em aberto'}${last.saved ? ` e <b>${brl(last.saved)}</b> guardados até ${mLabel(last.m)}` : ''}.${TL.some(x => x.free < 0) ? ` <span class="neg">Atenção: falta dinheiro em ${TL.filter(x => x.free < 0).map(x => mShort(x.m)).join(', ')}.</span>` : ''}</p>
    <div class="tl-w"><table class="tl"><thead><tr><th>Mês</th><th>Pagar</th><th>Guardar</th><th>Livre</th><th>Falta quitar</th></tr></thead><tbody>${TL.map(x => `<tr class="${x.m === m ? 'on' : ''}"><td>${mShort(x.m)}</td><td>${n0(x.pay)}</td><td>${n0(x.save)}</td><td class="${x.free < 0 ? 'neg' : ''}">${n0(x.free)}</td><td>${n0(x.left)}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small">"Livre" é o que sobra da renda lançada para comida, casa e transporte. Tudo aqui muda junto com os valores acima.</p></section>` : ''}

`)}
  ${part('guardar', `${monthBar()}  <section class="card">
    <div class="card-h"><h3>${brl(sv.now)} guardados</h3>${sv.meta ? `<span class="muted small">meta ${brl(sv.meta)}</span>` : ''}</div>
    ${sv.meta ? `<div class="prog"><i style="width:${Math.min(100, sv.frac * 100).toFixed(1)}%"></i></div>
      <p class="small">${sv.falta ? `Faltam <b>${brl(sv.falta)}</b>${sv.months ? `: em média ${brl(sv.perMonth)} por mês até ${mLabel(P.mes)}, os dois juntos` : ''}.${sv.planned ? ` Já planejado: ${brl(sv.planned)}.` : ''}` : '🎉 Meta alcançada!'}</p>` : '<p class="muted small">Defina a meta e quanto cada um guarda por mês.</p>'}
    ${sv.used ? `<p class="muted small">Entrou ${brl(sv.put)} e vocês usaram ${brl(sv.used)}.</p>` : ''}
    <form id="f-meta" class="debt-f two"><label>Meta<input name="v" inputmode="decimal" value="${sv.meta ? num(sv.meta) : ''}" placeholder="R$" required></label><label>Até<input name="mes" type="month" value="${esc(P?.mes || '')}"></label><div class="row wrap full"><button class="btn small ghost">Salvar meta</button>${sv.falta && sv.months && model.savers.length ? '<button type="button" class="btn small ghost" id="resave">🪄 Recalcular por mês</button>' : ''}</div></form>
    ${model.savers.map(l => `<div class="ln"><span class="ln-n">${esc(l.name)}<small class="muted"> · ${mShort(m)}</small></span>${moneyInput(l, m)}<label class="paid"><input type="checkbox" data-paid="${esc(l.id)}" ${isPaid(l, m) ? 'checked' : ''}><span class="show">guardei</span></label></div>`).join('')}
    ${model.savers.length ? `<form id="f-use" class="debt-add"><input name="n" placeholder="Usei em (ex.: geladeira)" maxlength="60" required><input name="t" inputmode="decimal" placeholder="R$" required><button class="btn small ghost">Tirar do cofrinho</button></form>
      ${model.uses.length ? `<ul class="acts">${model.uses.map(u => `<li class="due-li"><span>${esc(u.desc)}</span><span>− ${brl(u.v)} <button class="icon del" data-usedel="${esc(u.id)}" aria-label="Excluir retirada">✕</button></span></li>`).join('')}</ul>` : ''}` : '<button class="btn small" id="mk-sav">🐷 Criar cofrinho dos dois</button>'}
  </section>

`)}
  ${part('passos', `${outros.length ? `<section class="card">${outros.map(stepList).join('')}</section>` : ''}
  <div class="ornament">nome limpo</div>
  <section class="card">
    ${nome.length ? stepList('Nome limpo') : `<p class="muted">Uma lista do que fazer agora, todo mês e para manter o nome limpo.</p>${steps.length ? '' : '<button class="btn small" id="def-steps">✅ Usar o passo a passo pronto</button>'}`}
    <p class="muted small">Conta em dia não suja o nome. Dívida negativada pode ficar no cadastro por até 5 anos.</p>
  </section>
  <form id="f-step" class="card step-add"><input name="t" placeholder="+ novo passo" maxlength="200" required><select name="f" aria-label="Parte do plano">${[...new Set([...fases, ...FASES])].map(f => `<option>${esc(f)}</option>`).join('')}</select><button class="btn small">Adicionar</button></form>`)}`;
  $$('[data-ps]', root).forEach(b => b.addEventListener('click', () => { S.planSeg = b.dataset.ps; viewMain(); scrollTo(0, 0); }));

  bindMonth(root);
  bindValueInputs(root, scheduleRender);
  const on = (sel, ev, fn) => $$(sel, root).forEach(el => el.addEventListener(ev, fn(el)));
  const money = (s) => { const v = parseMoney(s); if (Number.isNaN(v) || v <= 0) { toast('Valor inválido.'); return null; } return v; };

  on('[data-step]', 'change', cb => act(null, () => { const s = S.items.get(cb.dataset.step); return save({ ...s, done: cb.checked }, `${cb.checked ? 'concluiu' : 'reabriu'} "${s.text}"`); }));
  $$('[data-ed]', root).forEach(d => d.addEventListener('toggle', () => { S.planOpen ||= new Set(); d.open ? S.planOpen.add(d.dataset.ed) : S.planOpen.delete(d.dataset.ed); }));
  on('[data-stepedit]', 'click', b => act(null, async () => { const s = S.items.get(b.dataset.stepedit), t = prompt('Mudar o passo:', s.text)?.trim(); if (!t || t === s.text) return false; await save({ ...s, text: t.slice(0, 200) }, `mudou o passo para "${t}"`); }));
  on('[data-pname]', 'change', inp => act(null, () => { const l = S.items.get(inp.dataset.pname), n = inp.value.trim(); if (!n) return false; return save({ ...l, name: n }, `renomeou ${l.name} para ${n}`); }));
  on('[data-mval]', 'change', inp => act(null, async () => {
    const l = S.items.get(inp.dataset.mval), k = inp.dataset.mm, v = parseMoney(inp.value); if (Number.isNaN(v) || v < 0) { toast('Valor inválido.'); return false; }
    const vals = { ...(l.vals || {}) }; if (v) { const { auto, ...cur } = vals[k] || {}; vals[k] = { ...cur, v, p: false }; } else delete vals[k];
    let o = { ...l, vals };
    if (model.groupOf(l)?.key === 'dividas' && Number(l.total)) {
      const rest = debtPlan(l).rest; if (v > rest + 0.009) { toast(`Isso passa do que falta (${brl(rest)}). Mude o total primeiro.`, 5000); return false; }
      o = rebalance(o, k);
    }
    await save(o, `mudou ${l.name} (${mShort(k)}) para ${brl(v)}`);
  }, 'Plano recalculado.'));
  $('#resave', root)?.addEventListener('click', act($('#resave', root), async () => {
    const from = nowMonth(), ms = Array.from({ length: sv.months }, (_, k) => shiftMonth(from, k)).filter(k => k >= m && k <= P.mes);
    if (!ms.length) { toast('Escolha um mês antes da data da meta.'); return false; }
    const each = Math.ceil(sv.falta / ms.length / model.savers.length);
    if (!confirm(`Guardar ${brl(each)} por mês cada um, de ${mShort(ms[0])} a ${mShort(P.mes)}? Isso troca os valores do cofrinho ainda não guardados.`)) return false;
    await saveMany(model.savers.map(l => { const vals = Object.fromEntries(Object.entries(l.vals || {}).filter(([, x]) => x?.p)); ms.forEach(k => { if (!vals[k]) vals[k] = { v: each, p: false }; }); return { ...l, vals }; }), `recalculou o cofrinho: ${brl(each)} por mês cada um`);
  }, 'Cofrinho recalculado.'));
  on('[data-stepdel]', 'click', b => act(null, async () => { const s = S.items.get(b.dataset.stepdel); if (!confirm(`Excluir "${s.text}"?`)) return false; await removeMany([s.id]); }));
  on('[data-closed]', 'change', cb => act(null, () => { const c = S.items.get(cb.dataset.closed); return save({ ...c, closed: cb.checked }, `${cb.checked ? 'cancelou' : 'reabriu'} o cartão ${c.name}`); }));
  on('[data-payoff]', 'click', b => act(b, async () => {
    const c = S.items.get(b.dataset.payoff), p = cardPlan(c);
    if (!confirm(`Você já pagou ${brl(p.rest)} do ${c.name}, com todas as parcelas?\n\nO valor entra como pago em ${mShort(m)} e os meses seguintes ficam zerados. Se o banco deu desconto, ajuste o valor depois em Cartões.`)) return false;
    await save(payOff(c, m), `quitou o ${c.name} 🎉`);
  }, 'Cartão quitado! 🎉'));
  on('[data-inst]', 'click', b => () => {
    const c = S.items.get(b.dataset.inst), v = val(c, m), box = $('.inst', b.closest('.etapa'));
    if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = `<form class="inst-f"><p class="muted small">Copie do app do banco a simulação da fatura de <b>${brl(v)}</b>. Nada é contratado por aqui.</p>
      <div class="debt-f two"><label>Parcelas<input name="n" type="number" min="1" max="48" inputmode="numeric" required></label><label>Valor de cada<input name="p" inputmode="decimal" placeholder="R$" required></label></div>
      <label>1ª parcela<select name="f"><option value="0">já nesta fatura (${mShort(m)})</option><option value="1">na próxima (${mShort(shiftMonth(m, 1))})</option></select></label>
      <p class="inst-r small" aria-live="polite"></p><button class="btn small">Salvar parcelamento</button></form>`;
    const f = $('form', box), read = () => ({ n: Math.round(Number(f.n.value)), p: parseMoney(f.p.value), k: Number(f.f.value) });
    const show = () => { const { n, p, k } = read(), r = $('.inst-r', f); if (!(n >= 1 && p > 0)) { r.textContent = ''; return; }
      const tot = r2(n * p), i = monthlyRate(v, p, n, k); r.innerHTML = tot < v - 0.05 ? `As parcelas somam ${brl(tot)}, menos que a fatura. Confira os valores.` : `Total: <b>${brl(tot)}</b> · juros: <b class="neg">${brl(Math.max(0, tot - v))}</b>${i ? ` (cerca de ${(i * 100).toFixed(1).replace('.', ',')}% ao mês)` : ''}`; };
    f.addEventListener('input', show);
    const btn = $('button', f);
    f.addEventListener('submit', act(btn, async () => { const { n, p, k } = read(); if (!(n >= 1 && n <= 48 && p > 0)) { toast('Preencha as parcelas e o valor.'); return false; }
      if (!confirm(`Trocar a fatura de ${brl(v)} por ${n}x de ${brl(p)} no ${c.name}?`)) return false;
      await save(installInvoice(S.items.get(c.id), m, p, n, k), `parcelou a fatura do ${c.name} em ${n}x de ${brl(p)}`); }, 'Parcelas lançadas nos próximos meses.'));
  });
  on('[data-debttot]', 'change', inp => act(null, () => { const v = money(inp.value); if (!v) return false; const l = S.items.get(inp.dataset.debttot); const d = debtPlan(l); if (v < d.paid) { toast(`Vocês já pagaram ${brl(d.paid)} dessa dívida.`); return false; } return save(rebalance({ ...l, total: v }), `mudou o total de ${l.name} para ${brl(v)}`); }, 'Plano recalculado.'));
  on('[data-debtdel]', 'click', b => act(null, async () => { const l = S.items.get(b.dataset.debtdel); if (!confirm(`Tirar "${l.name}" do app, com todos os valores lançados, de todos os meses?`)) return false; await removeMany([l.id]); }));
  const fd = $('#f-debt', root);
  fd?.addEventListener('input', () => { const v = parseMoney(fd.t.value), n = Math.round(Number(fd.x.value)), r = $('.add-r', fd); if (v > 0 && n >= 1) r.innerHTML = `${n}x de <b>${brl(v / n)}</b>, de ${mShort(m)} a ${mShort(shiftMonth(m, n - 1))}.`; });
  fd?.addEventListener('submit', act(fd && $('button', fd), async () => {
    const v = money(fd.t.value), n = Math.min(48, Math.max(1, Math.round(Number(fd.x.value)) || 1)), name = fd.n.value.trim(); if (!v || !name) return false;
    const card = fd.k.value === 'cartao'; let g = card ? model.cardGroup : await ensureGroup('dividas');
    if (!g) { g = { id: crypto.randomUUID(), type: 'group', key: 'cartoes', name: 'Cartões', kind: 'cartao', color: '#B08A5E', order: 1 }; await save(g); }
    if (!model.plano) await savePlano({});
    await save({ type: 'line', group: g.id, name, ...(card ? {} : { total: v }), order: model.linesOf(g.id).length, vals: spread(v, n, m) }, `adicionou ${name} ao plano: ${brl(v)}`);
  }, 'Adicionado! O plano foi recalculado.'));
  $('#f-meta', root)?.addEventListener('submit', act($('#f-meta button', root), async () => { const f = $('#f-meta', root), v = money(f.v.value); if (!v) return false; await savePlano({ meta: v, mes: f.mes.value || null }, `definiu a meta do cofrinho: ${brl(v)}`); }, 'Meta salva!'));
  $('#mk-sav', root)?.addEventListener('click', act($('#mk-sav', root), async () => { const g = await ensureGroup('cofrinho'), s = model.settings; await saveMany([s.p1, s.p2].map((n, i) => ({ type: 'line', group: g.id, name: n, order: i, vals: {} })), 'criou o cofrinho'); }));
  $('#f-use', root)?.addEventListener('submit', act($('#f-use button', root), async () => { const f = $('#f-use', root), v = money(f.t.value); if (!v) return false; if (v > sv.now + 0.009) { toast(`O cofrinho tem ${brl(sv.now)}.`); return false; } await save({ type: 'saque', v, desc: f.n.value.trim() }, `tirou ${brl(v)} do cofrinho para ${f.n.value.trim()}`); }));
  on('[data-usedel]', 'click', b => act(null, async () => { if (!confirm('Excluir esta retirada? O valor volta para o cofrinho.')) return false; await removeMany([b.dataset.usedel]); }));
  $('#def-steps', root)?.addEventListener('click', act($('#def-steps', root), async () => { await saveMany(DEFAULT_STEPS.map(([fase, text], i) => ({ type: 'passo', fase, text, done: false, order: i })), 'criou o passo a passo'); }));
  $('#f-step', root)?.addEventListener('submit', act($('#f-step button', root), async () => { const f = $('#f-step', root); await save({ type: 'passo', fase: f.f.value, text: f.t.value.trim(), done: false, order: Date.now() }, `adicionou o passo "${f.t.value.trim()}"`); }));
  $('#plan-file', root)?.addEventListener('change', async (ev) => {
    try { const s = model.settings, eu = me(); showPlan($('#plan-prev', root), readPlan(await ev.target.files[0].text(), { eu, par: eu === s.p1 ? s.p2 : s.p1 })); }
    catch (e) { toast(errMsg(e), 5000); }
    ev.target.value = '';
  });
}

// Prévia da importação: cada linha pode ir para uma que já existe, virar nova ou ser ignorada
function showPlan(box, plan) {
  const gOf = { cartao: () => model.cards, renda: () => model.groups.filter(g => g.kind === 'renda').flatMap(g => model.linesOf(g.id)), divida: () => model.debts, cofrinho: () => model.savers };
  const secs = [['cartao', 'Cartões'], ['renda', 'Renda prevista'], ['divida', 'Outras dívidas'], ['cofrinho', 'Cofrinho']];
  const newSteps = plan.steps.filter(p => !model.steps.some(s => norm(s.text) === norm(p.text)));
  const newWishes = plan.wishes.filter(w => !model.allWishes().some(x => norm(x.name) === norm(w.name)));
  box.innerHTML = `<form class="prev imp"><p class="alert info">Confira para onde vai cada linha. Meses que já têm valor não mudam, a não ser que você marque a opção no fim.</p>
    ${secs.map(([k, t]) => { const rs = plan.rows.map((r, i) => [r, i]).filter(([r]) => r.sec === k); if (!rs.length) return '';
      const ls = gOf[k](); return `<h4>${t}</h4>${rs.map(([r, i]) => { const hit = matchLine(r, ls), vs = Object.entries(r.vals); return `<div class="imp-r"><div><b>${esc(r.name)}</b><small class="muted">${vs.map(([m, v]) => `${mShort(m)} ${num(v)}`).join(' · ')}</small></div>
        <select data-r="${i}" aria-label="Destino de ${esc(r.name)}"><option value="new">➕ criar "${esc(r.name)}"</option>${ls.map(l => `<option value="${esc(l.id)}" ${hit?.id === l.id ? 'selected' : ''}>usar "${esc(l.name)}"</option>`).join('')}<option value="skip">não importar</option></select></div>`; }).join('')}`; }).join('')}
    <p class="small">${newSteps.length} passos e ${newWishes.length} itens de enxoval novos${plan.meta ? ` · meta do cofrinho: ${brl(plan.meta)}` : ''}</p>
    <label class="paid"><input type="checkbox" name="rep"><span class="show">Trocar também os valores já lançados e ainda não pagos</span></label>
    <div class="row wrap"><button class="btn small">Importar</button><button type="button" class="link small" data-x>cancelar</button></div></form>`;
  $('[data-x]', box).addEventListener('click', () => { box.innerHTML = ''; });
  const f = $('form', box), b = $('button', f);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pick = $$('[data-r]', f).map(s => [plan.rows[Number(s.dataset.r)], s.value]).filter(([, v]) => v !== 'skip');
    const used = pick.map(([, v]) => v).filter(v => v !== 'new');
    if (new Set(used).size !== used.length) return toast('Duas linhas estão indo para o mesmo lugar. Mude uma delas.', 5000);
    busy(b, true, 'Importando…');
    try {
      const gid = {}, out = []; let kept = 0;
      const need = (k) => pick.some(([r, v]) => r.sec === k && v === 'new');
      if (need('divida')) gid.divida = (await ensureGroup('dividas')).id;
      if (need('cofrinho')) gid.cofrinho = (await ensureGroup('cofrinho')).id;
      if (need('cartao')) { let g = model.cardGroup; if (!g) { g = { id: crypto.randomUUID(), type: 'group', key: 'cartoes', name: 'Cartões', kind: 'cartao', color: '#B08A5E', order: 1 }; await save(g); } gid.cartao = g.id; }
      if (need('renda')) { let g = model.groups.find(x => x.kind === 'renda'); if (!g) { g = { id: crypto.randomUUID(), type: 'group', key: 'renda', name: 'Renda da família', kind: 'renda', color: '#7A5C99', order: -1 }; await save(g); } gid.renda = g.id; }
      pick.forEach(([r, v], i) => {
        const cur = v === 'new' ? { type: 'line', group: gid[r.sec], name: r.name, order: 100 + i, vals: {} } : S.items.get(v);
        const mv = mergeVals(cur, r.vals, f.rep.checked); kept += mv.kept;
        const o = { ...cur, vals: mv.vals };
        if (r.sec === 'cartao') { if (r.limit && !cur.limit) o.limit = r.limit; if (r.due && !cur.due) o.due = r.due; }
        if (r.sec === 'divida' && r.total && !cur.total) o.total = r.total;
        out.push(o);
      });
      const base = model.steps.length ? Math.max(...model.steps.map(s => s.order || 0)) + 1 : 0;
      newSteps.forEach((p, i) => out.push({ type: 'passo', ...p, done: false, order: base + i }));
      newWishes.forEach((w, i) => out.push({ type: 'wish', ...w, link: '', done: false, order: model.wishes(w.list).length + i }));
      const P = model.plano; out.push({ ...(P || { type: 'plano', inicio: nowMonth() }), meta: P?.meta || plan.meta, mes: P?.mes || plan.mes });
      await saveMany(out, 'importou o plano'); S.month = focusMonth();
      toast(`Plano importado! ✅${kept ? ` ${kept} valor${kept > 1 ? 'es' : ''} que já existia${kept > 1 ? 'm' : ''} não mud${kept > 1 ? 'aram' : 'ou'}.` : ''}`, 6000); viewMain(); scrollTo(0, 0);
    } catch (e) { toast(errMsg(e), 5000); busy(b, false); }
  });
}

/* ---------- LISTA PRONTA DE ENXOVAL ---------- */
function bindEnxoval(root) {
  const box = $('#enx', root);
  $('#enx-open', root).addEventListener('click', () => {
    if (box.innerHTML) { box.innerHTML = ''; return; }
    const have = new Set(model.allWishes().map(w => norm(w.name)));
    const items = ENXOVAL.map((w, i) => ({ ...w, i })).filter(w => !have.has(norm(w.name)));
    if (!items.length) { box.innerHTML = '<p class="ok">✅ Toda a lista pronta já está aqui.</p>'; return; }
    box.innerHTML = `<form class="prev">${[...new Set(items.map(w => w.room))].map(r => `<h4>${r}</h4>${items.filter(w => w.room === r).map(w => `<div class="enx-r"><span>${esc(w.name)}<small class="pri p${w.pri}">${PRI[w.pri]}</small></span><select data-e="${w.i}" aria-label="${esc(w.name)}"><option value="falta">falta</option><option value="tem">já temos</option><option value="nao">não quero</option></select></div>`).join('')}`).join('')}
      <button class="btn">Adicionar à nossa lista</button></form>`;
    const f = $('form', box), b = $('button', f);
    f.addEventListener('submit', act(b, async () => {
      const out = $$('[data-e]', f).filter(s => s.value !== 'nao').map((s, k) => { const w = ENXOVAL[Number(s.dataset.e)]; return { type: 'wish', list: w.list, name: w.name, pri: w.pri, note: w.room, price: null, link: '', done: s.value === 'tem', order: 500 + k }; });
      if (!out.length) return false;
      await saveMany(out, `adicionou ${out.length} itens ao enxoval`);
    }, 'Enxoval atualizado!'));
  });
}

/* ---------- ORÇAMENTO ---------- */
function moneyInput(line, m, cls = '') {
  const v = line.vals?.[m]?.v;
  return `<input class="money ${cls}" inputmode="decimal" data-val="${esc(line.id)}" value="${v ? num(v) : ''}" placeholder="0,00" aria-label="Valor de ${esc(line.name)}">`;
}
async function setVal(lineId, m, patch) {
  const l = S.items.get(lineId); if (!l) return;
  const vals = { ...(l.vals || {}) };
  const cur = { ...(vals[m] || {}) , ...patch };
  if ('v' in patch && !patch.auto) delete cur.auto; // valor digitado à mão
  if (!cur.v && !cur.p) delete vals[m]; else vals[m] = cur;
  const what = 'v' in patch ? `mudou ${l.name} (${mShort(m)}) para ${brl(cur.v || 0)}` : `marcou ${l.name} como ${cur.p ? 'pago ✅' : 'não pago'}`;
  await save({ ...l, vals }, what);
}
// Recalcula a fatura pela soma dos gastos detalhados (só se a fatura estiver vazia ou já for automática)
// Fatura com valor digitado à mão: compra nova soma nela (e compra apagada subtrai), assim o limite acompanha
function addToManual(card, buys, sign) {
  const vals = { ...(card.vals || {}) };
  for (const b of buys) for (const m of monthsOf(b)) {
    const cur = vals[m];
    if (cur && !cur.auto && (Number(cur.v) > 0 || cur.parc)) vals[m] = { ...cur, v: r2(Math.max(0, Number(cur.v) + sign * parcelIn(b, m))) };
  }
  return { ...card, vals };
}
function cardWithSums(card, months, buys) { return lineWithSums(card, months, buys.filter(b => b.card === card.id)); }
function lineWithSums(card, months, buys) {
  const vals = { ...(card.vals || {}) };
  for (const m of new Set(months)) {
    const sum = r2(buys.reduce((s, b) => s + parcelIn(b, m), 0));
    const cur = vals[m];
    if (!cur || cur.auto || (!cur.v && !cur.parc)) {
      if (sum) vals[m] = { ...(cur || {}), v: sum, auto: true };
      else if (cur?.auto) { const { v, auto, ...rest } = cur; if (rest.p) vals[m] = rest; else delete vals[m]; }
    }
  }
  return { ...card, vals };
}
const fmtD = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '';

function bindValueInputs(root, after) {
  $$('[data-val]', root).forEach(inp => {
    inp.addEventListener('focus', () => inp.select());
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('change', async () => {
      const v = parseMoney(inp.value);
      if (Number.isNaN(v) || v < 0) { toast('Valor inválido.'); return; }
      inp.value = v ? num(v) : '';
      try { await setVal(inp.dataset.val, S.month, { v }); after?.(); inp.classList.add('saved'); setTimeout(() => inp.classList.remove('saved'), 900); }
      catch (e) { toast(errMsg(e)); }
    });
  });
  $$('[data-paid]', root).forEach(cb => cb.addEventListener('change', async () => {
    try { await setVal(cb.dataset.paid, S.month, { p: cb.checked }); after?.(); } catch (e) { toast(errMsg(e)); cb.checked = !cb.checked; }
  }));
}

function tabOrcamento(root) {
  const st = monthStats(model, S.month);
  const open = new Set(JSON.parse(LS.get('open_groups') || '[]'));
  root.innerHTML = `
  ${monthBar()}
  <div class="sumbar">
    <div><small>Renda</small><b class="pos" id="s-r">${brl(st.renda)}</b></div>
    <div><small>Despesas</small><b class="neg" id="s-d">${brl(st.despesas)}</b></div>
    <div><small>Saldo</small><b id="s-s" class="${st.saldo >= 0 ? 'pos' : 'neg'}">${brl(st.saldo)}</b></div>
  </div>
  <div class="row wrap toolbar">
    <button class="btn small ghost" id="copyprev">⤵ Copiar valores de ${mShort(shiftMonth(S.month, -1))}</button>
    <button class="btn small ${S.edit ? '' : 'ghost'}" id="edit">${S.edit ? '✓ Concluir edição' : 'Editar categorias'}</button>
  </div>
  ${model.groups.map(g => {
    const tot = st.byGroup.find(x => x.g.id === g.id);
    const lines = model.linesOf(g.id);
    return `<details class="grp" data-g="${esc(g.id)}" ${open.has(g.id) || S.edit ? 'open' : ''}>
      <summary><span class="dot" style="background:${corDoGrupo(g)}"></span>
        ${S.edit ? `<input class="gname" data-gname="${esc(g.id)}" value="${esc(g.name)}" maxlength="40">` : `<span class="gn">${esc(g.name)}</span>`}
        <b class="gt" data-gt="${esc(g.id)}">${brl(tot?.total)}</b></summary>
      ${g.kind === 'renda' ? (() => { const inc = incomeStats(model, S.month); const rec = r2(lines.reduce((s, l) => s + (isPaid(l, S.month) ? val(l, S.month) : 0), 0));
        return `<p class="muted small inc-note">${tot?.total ? `Já recebido: <b>${brl(rec)}</b> de ${brl(tot.total)}. ` : ''}${inc?.variable ? `Nos últimos ${inc.n} meses a renda foi de ${brl(inc.min)} a ${brl(inc.max)} (média ${brl(inc.avg)}).` : ''} Lance o valor quando o dinheiro cair; renda variável não é copiada automaticamente.</p>`; })() : ''}
      <div class="lines">
      ${lines.map(l => `<div class="ln">
          ${S.edit ? `<input class="lname" data-lname="${esc(l.id)}" value="${esc(l.name)}" maxlength="50">` : `<span class="ln-n">${esc(l.name)}</span>`}
          ${moneyInput(l, S.month)}
          <label class="paid" title="${g.kind === 'renda' ? 'Recebido' : 'Pago'}"><input type="checkbox" data-paid="${esc(l.id)}" ${isPaid(l, S.month) ? 'checked' : ''}><span>${g.kind === 'renda' ? 'recebido' : 'pago'}</span></label>
          ${S.edit ? `<button class="icon del" data-ldel="${esc(l.id)}" aria-label="Excluir linha">✕</button>` : ''}
        </div>`).join('')}
      ${S.edit ? `<form class="addline row" data-addline="${esc(g.id)}"><input name="n" placeholder="+ nova linha em ${esc(g.name)}" maxlength="50" required><button class="btn small">Adicionar</button></form>
        <p class="right"><button class="link small danger" data-gdel="${esc(g.id)}">Excluir categoria inteira</button></p>` : ''}
      </div></details>`;
  }).join('')}
  ${S.edit ? `<form id="f-addgroup" class="card row"><input name="n" placeholder="+ nova categoria (ex.: Casa, Pets)" maxlength="40" required><button class="btn small">Criar</button></form>` : ''}`;
  bindMonth(root);

  $$('details.grp', root).forEach(d => d.addEventListener('toggle', () => {
    if (S.edit) return;
    const s = new Set(JSON.parse(LS.get('open_groups') || '[]'));
    d.open ? s.add(d.dataset.g) : s.delete(d.dataset.g); LS.set('open_groups', JSON.stringify([...s]));
  }));
  const refreshTotals = () => {
    const s = monthStats(model, S.month);
    $('#s-r', root).textContent = brl(s.renda); $('#s-d', root).textContent = brl(s.despesas);
    const ss = $('#s-s', root); ss.textContent = brl(s.saldo); ss.className = s.saldo >= 0 ? 'pos' : 'neg';
    s.byGroup.forEach(x => { const el = $(`[data-gt="${CSS.escape(x.g.id)}"]`, root); if (el) el.textContent = brl(x.total); });
  };
  bindValueInputs(root, refreshTotals);

  $('#edit', root).addEventListener('click', () => { S.edit = !S.edit; viewMain(); });
  $('#copyprev', root).addEventListener('click', async () => {
    const pm = shiftMonth(S.month, -1);
    const lines = [...S.items.values()].filter(i => i.type === 'line' && val(i, pm) && !val(i, S.month) && model.groupOf(i)?.kind !== 'renda' && !isPlanned(model, i));
    if (!lines.length) return toast(`Nada para copiar (os valores de ${mShort(pm)} já estão aqui ou estão vazios).`);
    if (!confirm(`Copiar ${lines.length} valor(es) de ${mShort(pm)} para ${mShort(S.month)}? (Só preenche o que está vazio, sem marcar como pago. A renda não é copiada, porque varia.)`)) return;
    try { await saveMany(lines.map(l => ({ ...l, vals: { ...l.vals, [S.month]: { v: val(l, pm), p: false } } })), `copiou os valores de ${mShort(pm)} para ${mShort(S.month)}`); viewMain(); toast('Valores copiados!'); }
    catch (e) { toast(errMsg(e)); }
  });

  if (!S.edit) return;
  $$('[data-gname]', root).forEach(inp => {
    inp.addEventListener('click', e => e.preventDefault());
    inp.addEventListener('keydown', e => { if (e.key === ' ') e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    inp.addEventListener('change', async () => { const g = S.items.get(inp.dataset.gname); if (inp.value.trim()) await save({ ...g, name: inp.value.trim() }).catch(e => toast(errMsg(e))); });
  });
  $$('[data-lname]', root).forEach(inp => inp.addEventListener('change', async () => {
    const l = S.items.get(inp.dataset.lname); if (inp.value.trim()) await save({ ...l, name: inp.value.trim() }).catch(e => toast(errMsg(e)));
  }));
  $$('[data-ldel]', root).forEach(b => b.addEventListener('click', async () => {
    const l = S.items.get(b.dataset.ldel);
    if (!confirm(`Excluir a linha "${l.name}" e todos os valores dela (todos os meses)?`)) return;
    await removeMany([l.id]).catch(e => toast(errMsg(e))); viewMain();
  }));
  $$('[data-addline]', root).forEach(f => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const gid = f.dataset.addline, n = model.linesOf(gid).length;
    await save({ type: 'line', group: gid, name: f.n.value.trim(), order: n, vals: {} }).catch(e => toast(errMsg(e))); viewMain();
  }));
  $$('[data-gdel]', root).forEach(b => b.addEventListener('click', async () => {
    const g = S.items.get(b.dataset.gdel);
    if (!confirm(`Excluir a categoria "${g.name}" com todas as linhas e valores?`)) return;
    await removeMany([g.id, ...model.linesOf(g.id).map(l => l.id)]).catch(e => toast(errMsg(e))); viewMain();
  }));
  $('#f-addgroup', root).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = model.groups.length;
    await save({ type: 'group', key: 'extra-' + Date.now(), name: ev.target.n.value.trim(), kind: 'despesa', color: EXTRA_COLORS[n % EXTRA_COLORS.length], order: n }).catch(e => toast(errMsg(e)));
    viewMain();
  });
}

/* ---------- CARTÕES ---------- */
function limitTotals() {
  const us = model.cards.map(cardUse).filter(u => u.lim);
  const lim = r2(us.reduce((s, u) => s + u.lim, 0)), used = r2(us.reduce((s, u) => s + u.used, 0));
  return { n: us.length, lim, used, avail: r2(lim - used), pct: lim ? used / lim : 0 };
}
function limitBlock(c) {
  const u = cardUse(c);
  if (!u.lim) return `<button class="link small lim-add" data-climfocus="${esc(c.id)}">+ informar o limite total deste cartão</button>`;
  return `<div class="limit">
    <div class="lim-top"><span>Limite disponível</span><b class="${u.avail < 0 ? 'neg' : ''}">${brl(u.avail)}</b></div>
    <div class="prog small ${u.pct > .8 ? 'warn' : ''}"><i style="width:${Math.min(100, u.pct * 100).toFixed(1)}%"></i></div>
    <small class="muted">Usado ${brl(u.used)} de ${brl(u.lim)} (${Math.round(u.pct * 100)}%) · volta quando marcar a fatura como paga · <button class="link small" data-cadj="${esc(c.id)}">conferir com o banco</button></small>
  </div>`;
}
function tabCartoes(root) {
  if (S.cardView && S.items.get(S.cardView)) return tabCardDetail(root, S.items.get(S.cardView));
  S.cardView = null;
  let g = model.cardGroup;
  const cards = [...model.cards].sort((x, y) => !val(x, S.month) - !val(y, S.month)); // com fatura primeiro
  const pm = shiftMonth(S.month, -1);
  const total = r2(cards.reduce((s, c) => s + val(c, S.month), 0));
  const totalPrev = r2(cards.reduce((s, c) => s + val(c, pm), 0));
  const paid = r2(cards.reduce((s, c) => s + (isPaid(c, S.month) ? val(c, S.month) : 0), 0));
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(S.month, i - 5));
  const d = pct(total, totalPrev);

  root.innerHTML = `
  ${monthBar()}
  <section class="hero cards-hero">
    <small>Total nos cartões</small>
    <div class="hero-v" id="c-tot">${brl(total)}</div>
    <div class="hero-sub">${d == null ? '' : `${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${Math.abs(d)}% vs ${mShort(pm)} (${brl(totalPrev)})`}</div>
    <div class="hero-split"><span>Pago <b id="c-pago">${brl(paid)}</b></span><span>A pagar <b id="c-falta">${brl(total - paid)}</b></span></div>
    ${(() => { const L = limitTotals(); return L.n ? `<div class="hero-lim"><div class="hero-split"><span>Limite total <b>${brl(L.lim)}</b></span><span>Disponível <b>${brl(L.avail)}</b></span></div>
      <div class="prog light"><i style="width:${Math.min(100, L.pct * 100).toFixed(1)}%"></i></div><div class="hero-sub">Usado ${brl(L.used)} (${Math.round(L.pct * 100)}%)${L.n < model.cards.length ? ` · ${L.n} de ${model.cards.length} cartões com limite informado` : ''}</div></div>` : ''; })()}
  </section>
  <p class="muted small center">Toque no valor para alterar. Os dois veem a mudança na hora.</p>
  <div class="cardgrid">
  ${cards.map(c => {
    const v = val(c, S.month), lim = Number(c.limit) || 0, pv = val(c, pm);
    return `<section class="ccard ${isPaid(c, S.month) ? 'is-paid' : ''}">
      <div class="cc-h"><input class="cc-name" data-cname="${esc(c.id)}" value="${esc(c.name)}" maxlength="30" aria-label="Nome do cartão">
        <button class="icon del" data-cdel="${esc(c.id)}" aria-label="Excluir cartão">✕</button></div>
      <label class="cc-val">Fatura de ${mShort(S.month)}<span class="money-wrap">R$ ${moneyInput(c, S.month, 'big')}</span></label>
      ${pv ? `<small class="muted">Mês anterior: ${brl(pv)}</small>` : ''}
      ${limitBlock(c)}
      ${(() => { const bs = model.buysOf(c.id).filter(b => parcelIn(b, S.month) > 0); const det = r2(bs.reduce((s, b) => s + parcelIn(b, S.month), 0));
        return `<button class="btn small ghost full gastos-btn" data-cview="${esc(c.id)}">🧾 ${bs.length ? `${bs.length} gasto${bs.length > 1 ? 's' : ''} detalhado${bs.length > 1 ? 's' : ''} · ${brl(det)}` : 'Detalhar gastos desta fatura'} ›</button>
        ${bs.length && v && Math.abs(v - det) > 0.009 ? `<small class="muted">${v > det ? `${brl(v - det)} ainda sem detalhe` : `detalhado passa a fatura em ${brl(det - v)}`}</small>` : ''}`; })()}
      <div class="cc-f">
        <label class="paid"><input type="checkbox" data-paid="${esc(c.id)}" ${isPaid(c, S.month) ? 'checked' : ''}><span>fatura paga</span></label>
        <label class="lim">Limite total <input inputmode="decimal" data-climit="${esc(c.id)}" value="${lim ? num(lim) : ''}" placeholder="R$"></label>
        <label class="lim">Vence dia <input class="due" type="number" min="1" max="31" inputmode="numeric" data-cdue="${esc(c.id)}" value="${esc(c.due || '')}" placeholder="—"></label>
      </div>
    </section>`;
  }).join('')}
  </div>
  <form id="f-card" class="card row"><input name="n" placeholder="+ nome do novo cartão" maxlength="30" required><button class="btn small">Adicionar cartão</button></form>
  <section class="card">
    <h3>Faturas dos últimos 6 meses</h3>
    ${timeChart(months.map(mShort), [{ name: 'Total cartões', color: '#B08A5E', values: months.map(m => r2(cards.reduce((s, c) => s + val(c, m), 0))) }], chartPref('cardhist', 'bar'))}
    ${chartToggle('cardhist', [['bar', 'Colunas'], ['line', 'Linha']], chartPref('cardhist', 'bar'))}
  </section>`;
  bindMonth(root); bindToggles(root);
  const refresh = () => {
    const t = r2(model.cards.reduce((s, c) => s + val(c, S.month), 0));
    const p = r2(model.cards.reduce((s, c) => s + (isPaid(c, S.month) ? val(c, S.month) : 0), 0));
    $('#c-tot', root).textContent = brl(t); $('#c-pago', root).textContent = brl(p); $('#c-falta', root).textContent = brl(t - p);
    $$('[data-paid]', root).forEach(cb => cb.closest('.ccard').classList.toggle('is-paid', cb.checked));
    scheduleRender(); // atualiza o limite disponível
  };
  bindValueInputs(root, refresh);
  $$('[data-climfocus]', root).forEach(b => b.addEventListener('click', () => { const i = $(`[data-climit="${CSS.escape(b.dataset.climfocus)}"]`, root); i?.focus(); i?.scrollIntoView({ block: 'center' }); }));
  $$('[data-cadj]', root).forEach(b => b.addEventListener('click', async () => {
    const c = S.items.get(b.dataset.cadj), u = cardUse(c);
    const ans = prompt(`Quanto o app do banco mostra de LIMITE DISPONÍVEL no ${c.name} agora?\n(O app calculou ${num(u.avail)})`, num(u.avail));
    if (ans == null) return;
    const bank = parseMoney(ans); if (Number.isNaN(bank)) return toast('Valor inválido.');
    // ajuste = diferença entre o que o banco diz e o que o app calcula (antes de qualquer ajuste)
    const adj = r2(bank - (u.lim - u.raw));
    try { await save({ ...c, limAdj: adj || null }, `ajustou o limite disponível do ${c.name} para ${brl(bank)}`); toast('Limite ajustado com o banco.'); viewMain(); } catch (e) { toast(errMsg(e)); }
  }));
  $$('[data-cview]', root).forEach(b => b.addEventListener('click', () => { S.cardView = b.dataset.cview; viewMain(); scrollTo(0, 0); }));
  $$('[data-cname]', root).forEach(inp => inp.addEventListener('change', async () => {
    const c = S.items.get(inp.dataset.cname); if (inp.value.trim()) await save({ ...c, name: inp.value.trim() }).catch(e => toast(errMsg(e)));
  }));
  $$('[data-climit]', root).forEach(inp => inp.addEventListener('change', async () => {
    const v = parseMoney(inp.value); if (Number.isNaN(v)) return toast('Valor inválido.');
    const c = S.items.get(inp.dataset.climit); await save({ ...c, limit: v || null }, `definiu o limite total do ${c.name}: ${brl(v)}`).catch(e => toast(errMsg(e))); viewMain();
  }));
  $$('[data-cdue]', root).forEach(inp => inp.addEventListener('change', async () => {
    const d = Number(inp.value); if (inp.value && !(d >= 1 && d <= 31)) return toast('Dia inválido (1 a 31).');
    const c = S.items.get(inp.dataset.cdue); await save({ ...c, due: d || null }, `definiu o vencimento do ${c.name} para dia ${d}`).catch(e => toast(errMsg(e)));
  }));
  $$('[data-cdel]', root).forEach(b => b.addEventListener('click', async () => {
    const c = S.items.get(b.dataset.cdel);
    if (!confirm(`Excluir o cartão "${c.name}" e as faturas de todos os meses?`)) return;
    await removeMany([c.id]).catch(e => toast(errMsg(e))); viewMain();
  }));
  $('#f-card', root).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      if (!g) { g = { id: crypto.randomUUID(), type: 'group', key: 'cartoes', name: 'Cartões', kind: 'cartao', color: '#B08A5E', order: 1 }; await save(g); }
      await save({ type: 'line', group: g.id, name: ev.target.n.value.trim(), order: model.cards.length, vals: {} }, `adicionou o cartão ${ev.target.n.value.trim()}`); viewMain();
    } catch (e) { toast(errMsg(e)); }
  });
}

/* ---------- GASTOS DETALHADOS DE UM CARTÃO ---------- */
function catOptions(sel) { return BUY_CATS.map(c => `<option value="${c.k}" ${c.k === sel ? 'selected' : ''}>${c.i} ${esc(c.n)}</option>`).join(''); }

function tabCardDetail(root, c) {
  const m = S.month;
  const list = model.buysOf(c.id).filter(b => parcelIn(b, m) > 0).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b._at || 0) - (a._at || 0));
  const det = r2(list.reduce((s, b) => s + parcelIn(b, m), 0));
  const fat = val(c, m), auto = !!c.vals?.[m]?.auto;
  const future = r2(model.buysOf(c.id).reduce((s, b) => s + monthsOf(b).filter(x => x > m).reduce((t, x) => t + parcelIn(b, x), 0), 0));
  const byCat = {}; list.forEach(b => byCat[b.cat] = r2((byCat[b.cat] || 0) + parcelIn(b, m)));
  const catData = Object.entries(byCat).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ label: `${catOf(k).i} ${catOf(k).n}`, value: v, color: catOf(k).c }));

  root.innerHTML = `
  <button class="link back" id="back">‹ Voltar aos cartões</button>
  ${monthBar()}
  <section class="hero cards-hero">
    <small>${esc(c.name)} · fatura de ${mShort(m)}</small>
    <div class="hero-v">${brl(fat)}</div>
    <div class="hero-sub">${list.length ? `${list.length} gasto${list.length > 1 ? 's' : ''} detalhado${list.length > 1 ? 's' : ''} = ${brl(det)}` : 'Nenhum gasto detalhado ainda'}${auto ? ' · fatura somada automaticamente' : ''}</div>
    ${!auto && fat && list.length && Math.abs(fat - det) > 0.009 ? `<div class="hero-split"><span>${fat > det ? `Ainda sem detalhe: <b>${brl(fat - det)}</b>` : `O detalhado passa a fatura em <b>${brl(det - fat)}</b>`}</span></div>
      <button class="btn small light" id="usesum">Usar a soma dos gastos (${brl(det)}) como valor da fatura</button>` : ''}
    ${future ? `<div class="hero-sub">📆 Parcelas já marcadas para os próximos meses: <b>${brl(future)}</b></div>` : ''}
    ${(() => { const u = cardUse(c); return u.lim ? `<div class="hero-split"><span>Limite disponível <b>${brl(u.avail)}</b></span><span>de ${brl(u.lim)}</span></div><div class="prog light"><i style="width:${Math.min(100, u.pct * 100).toFixed(1)}%"></i></div>` : ''; })()}
  </section>

  <section class="card">
    <h3>✍️ Adicionar gastos</h3>
    <p class="muted small">Escreva do seu jeito, que o app separa tudo. Ex.: <i>dia 03/11 500 paçoca, 700 2x calças, 400 pasta de dente</i> · <i>tv 1200 em 3x</i> · <i>ontem uber 35</i></p>
    <form id="f-smart">
      <textarea name="t" rows="3" placeholder="dia 03/11 500 paçoca 700 2x calças 400 pasta de dente"></textarea>
      <div class="row wrap"><button class="btn small">✨ Entender</button><button type="button" class="btn small ghost" id="blank">+ Adicionar um por um</button></div>
    </form>
    <div id="prev"></div>
  </section>

  <section class="card">
    <div class="card-h"><h3>Gastos da fatura</h3><span class="muted small">${brl(det)}</span></div>
    ${list.length ? `<ul class="buys">${list.map(b => {
      const ct = catOf(b.cat), n = b.n || 1;
      return `<li data-act-id="${esc(b.id)}">
        <span class="bcat" style="background:${ct.c}22">${ct.i}</span>
        <div class="b-m"><b>${esc(b.desc)}</b>
          <small class="muted">${fmtD(b.date)}${n > 1 ? ` · parcela ${parcelIdx(b, m)}/${n} de ${brl(b.total)}` : ''}</small>
          <select class="catsel" data-bcat="${esc(b.id)}" aria-label="Categoria">${catOptions(b.cat)}</select></div>
        <span class="val">${brl(parcelIn(b, m))}</span>
        <button class="icon del" data-bdel="${esc(b.id)}" aria-label="Excluir gasto">✕</button>
      </li>`;
    }).join('')}</ul>` : '<p class="muted">Use o campo acima para detalhar o que foi comprado nesta fatura.</p>'}
  </section>
  ${catData.length ? `<section class="card"><h3>No que foi gasto</h3>${donut(catData, brl(det).replace(',00', ''), 'detalhado')}</section>` : ''}`;
  bindMonth(root);
  $('#back', root).addEventListener('click', () => { S.cardView = null; viewMain(); });
  $('#usesum', root)?.addEventListener('click', async () => {
    try { await setVal(c.id, m, { v: det, auto: true }); viewMain(); } catch (e) { toast(errMsg(e)); }
  });
  $$('[data-bcat]', root).forEach(s => s.addEventListener('change', async () => {
    const b = S.items.get(s.dataset.bcat); await save({ ...b, cat: s.value }, `classificou "${b.desc}" como ${catOf(s.value).n}`).catch(e => toast(errMsg(e))); viewMain();
  }));
  $$('[data-bdel]', root).forEach(btn => btn.addEventListener('click', async () => {
    const b = S.items.get(btn.dataset.bdel);
    if (!confirm(`Excluir "${b.desc}" (${brl(b.total)})${(b.n || 1) > 1 ? ' e todas as parcelas' : ''}?`)) return;
    try {
      await removeMany([b.id]);
      await save(cardWithSums(addToManual(S.items.get(c.id), [b], -1), monthsOf(b), model.buysOf(c.id)), `removeu "${b.desc}" do ${c.name}`);
      viewMain();
    } catch (e) { toast(errMsg(e)); }
  }));

  // prévia editável
  let rows = [], note = '';
  const fatOpts = [-1, 0, 1, 2].map(k => shiftMonth(m, k));
  let fatM = isPaid(c, m) ? shiftMonth(m, 1) : m; // fatura já paga → a compra vai para a próxima
  const history = model.allBuys();
  const renderPrev = () => {
    const box = $('#prev', root);
    if (!rows.length) { box.innerHTML = note ? `<p class="quick-msg">${note}</p>` : ''; return; }
    const sum = r2(rows.reduce((s, r) => s + (r.total || 0), 0));
    box.innerHTML = `
    <div class="prev">
      ${note ? `<p class="quick-msg">${note}</p>` : ''}
      ${rows.map((r, i) => `<div class="prow" data-i="${i}">
        <input type="date" data-f="date" value="${esc(r.date)}" aria-label="Data">
        <input data-f="desc" value="${esc(r.desc)}" placeholder="o que foi" maxlength="80" aria-label="Descrição">
        <select data-f="cat" aria-label="Categoria">${catOptions(r.cat)}</select>
        <input data-f="total" inputmode="decimal" value="${r.total ? num(r.total) : ''}" placeholder="R$" aria-label="Valor" class="pv">
        <label class="pn">em <input data-f="n" type="number" min="1" max="48" value="${r.n}" aria-label="Parcelas">x</label>
        <button type="button" class="icon del" data-rm="${i}" aria-label="Tirar">✕</button>
      </div>`).join('')}
      <div class="row wrap prev-f">
        ${isPaid(c, m) ? `<small class="muted">A fatura de ${mShort(m)} já está paga, então estas compras entram na próxima.</small>` : ''}
        <label class="lim">Entra na fatura de <select id="fatm">${fatOpts.map(x => `<option value="${x}" ${x === fatM ? 'selected' : ''}>${mShort(x)}</option>`).join('')}</select></label>
        <b>Total: ${brl(sum)}</b>
      </div>
      <div class="row wrap"><button type="button" class="btn small" id="savebuys">Salvar ${rows.length} gasto${rows.length > 1 ? 's' : ''}</button>
      <button type="button" class="btn small ghost" id="addrow">+ linha</button><button type="button" class="link small" id="cancel">cancelar</button></div>
    </div>`;
    $$('.prow', box).forEach(el => {
      const i = Number(el.dataset.i);
      $$('[data-f]', el).forEach(inp => inp.addEventListener('change', () => {
        const f = inp.dataset.f;
        if (f === 'total') { const v = parseMoney(inp.value); rows[i].total = Number.isNaN(v) ? 0 : v; renderPrev(); }
        else if (f === 'n') rows[i].n = Math.max(1, Math.min(48, Number(inp.value) || 1));
        else if (f === 'desc') { rows[i].desc = inp.value; if (!rows[i].catTouched) { rows[i].cat = categorize(inp.value, history); renderPrev(); } }
        else if (f === 'cat') { rows[i].cat = inp.value; rows[i].catTouched = true; }
        else rows[i][f] = inp.value;
      }));
    });
    $$('[data-rm]', box).forEach(b => b.addEventListener('click', () => { rows.splice(Number(b.dataset.rm), 1); renderPrev(); }));
    $('#fatm', box).addEventListener('change', (e) => { fatM = e.target.value; });
    $('#addrow', box).addEventListener('click', () => { rows.push(blankRow()); renderPrev(); });
    $('#cancel', box).addEventListener('click', () => { rows = []; note = ''; renderPrev(); });
    $('#savebuys', box).addEventListener('click', async (ev) => {
      const ok = rows.filter(r => r.desc.trim() && r.total > 0);
      if (!ok.length) return toast('Preencha o que foi e o valor.');
      busy(ev.target, true, 'Salvando…');
      try {
        const buys = ok.map((r, k) => ({ id: crypto.randomUUID(), type: 'buy', card: c.id, date: r.date || isoToday(), desc: r.desc.trim(), cat: r.cat, total: r2(r.total), n: r.n || 1, first: fatM, order: Date.now() + k }));
        const months = buys.flatMap(monthsOf);
        const updated = cardWithSums(addToManual(S.items.get(c.id), buys, 1), months, [...model.buysOf(c.id), ...buys]);
        await saveMany([...buys, updated], `adicionou no ${c.name}: ${buys.map(b => `${b.desc} ${brl(b.total)}${b.n > 1 ? ` em ${b.n}x` : ''}`).join(', ')}`);
        toast(`✔ ${buys.length} gasto${buys.length > 1 ? 's' : ''} salvo${buys.length > 1 ? 's' : ''} no ${c.name}`);
        S.month = fatM; viewMain();
      } catch (e) { toast(errMsg(e)); busy(ev.target, false); }
    });
  };
  const defDate = () => (m === nowMonth() ? isoToday() : `${m}-01`);
  const blankRow = () => ({ date: defDate(), desc: '', cat: 'outros', total: 0, n: 1 });
  const understand = (text) => {
    const names = [c.name, ...c.name.split(/\s+/).filter(w => w.length >= 3)];
    const r = parseItems(text, names);
    if (!r.items.length) { rows = []; note = 'Não consegui separar os itens. Tente algo como: <i>500 paçoca, 700 calças</i>.'; return renderPrev(); }
    rows = r.items.map(it => ({ date: r.date || defDate(), desc: it.desc, cat: categorize(it.desc, history), total: it.total, n: it.n }));
    const sum = r2(rows.reduce((s, x) => s + x.total, 0));
    note = `Entendi <b>${rows.length} gasto${rows.length > 1 ? 's' : ''}</b>${r.date ? ` no dia ${fmtD(r.date)}` : ''}. Confira e salve.`;
    if (r.statedTotal != null && Math.abs(r.statedTotal - sum) > 0.009) {
      note += ` <br>⚠️ Você falou <b>${brl(r.statedTotal)}</b>, mas os itens somam <b>${brl(sum)}</b>${r.statedTotal > sum ? ` — faltam <b>${brl(r.statedTotal - sum)}</b>.` : '.'}`;
      if (r.statedTotal > sum) rows.push({ date: rows[0].date, desc: 'Outros (sem detalhe)', cat: 'outros', total: r2(r.statedTotal - sum), n: 1 });
    }
    renderPrev();
  };
  $('#f-smart', root).addEventListener('submit', (ev) => { ev.preventDefault(); const t = ev.target.t.value.trim(); if (t) understand(t); });
  $('#blank', root).addEventListener('click', () => { rows.push(blankRow()); note = ''; renderPrev(); });
  if (S.prefill) { const t = S.prefill; S.prefill = null; $('#f-smart', root).t.value = t; understand(t); }
}

/* ---------- CASA: OBRA, TERRENO E ENXOVAL ---------- */
const PAY_OPTS = () => [...PAYS.filter(p => p.k !== 'cartao').map(p => [p.k, `${p.i} ${p.n}`]), ...model.cards.map(c => ['card:' + c.id, `💳 ${c.name}`])];
const payValue = (b) => (b.card ? 'card:' + b.card : (b.pay || 'pix'));
const payLabelOf = (b) => payLabel(b, b.card ? S.items.get(b.card)?.name : null);

// Cria grupo "Terreno e obra" com as linhas automáticas e as etapas padrão
function obraSetupItems() {
  const out = [];
  let g = model.groups.find(x => x.key === 'obra');
  if (!g) { g = { id: crypto.randomUUID(), type: 'group', key: 'obra', name: 'Terreno e obra', kind: 'despesa', color: '#5B3F78', order: model.groups.length }; out.push(g); }
  if (!model.sysLine('obra')) out.push({ id: crypto.randomUUID(), type: 'line', group: g.id, sys: 'obra', name: 'Obra (PIX, dinheiro, boleto…)', order: 0, vals: {} });
  if (!model.sysLine('terreno')) out.push({ id: crypto.randomUUID(), type: 'line', group: g.id, sys: 'terreno', name: 'Parcela do terreno', order: 1, vals: {} });
  if (!model.etapas.length) ETAPAS.forEach(([name], i) => out.push({ id: crypto.randomUUID(), type: 'etapa', name, order: i, pct: 0, budget: null }));
  if (!model.obra) out.push({ id: crypto.randomUUID(), type: 'obra', started: true, terreno: null });
  return out;
}
// Recalcula a linha que recebe um gasto: o cartão (se pago no cartão) ou a linha "Obra" do orçamento
// changes: compras novas (sinal +1) ou removidas (sinal -1). Aceita também uma lista simples de compras (= +1).
function affectedLines(buys, allBuys, sign = 1) {
  const ch = buys.map(x => (x && x.b ? x : { b: x, sign }));
  const out = [];
  const months = ch.flatMap(x => monthsOf(x.b));
  const cardIds = new Set(ch.filter(x => x.b.card).map(x => x.b.card));
  cardIds.forEach(id => {
    let c = S.items.get(id); if (!c) return;
    ch.filter(x => x.b.card === id).forEach(x => { c = addToManual(c, [x.b], x.sign); });
    out.push(cardWithSums(c, months, allBuys));
  });
  if (ch.some(x => !x.b.card && x.b.obra)) { const l = model.sysLine('obra'); if (l) out.push(lineWithSums(l, months, allBuys.filter(b => b.obra && !b.card))); }
  return out;
}

function tabCasa(root) {
  const seg = S.casaSeg || 'obra';
  root.innerHTML = `<div class="segtabs">${[['obra', '🏗️ Obra'], ['terreno', '📍 Terreno'], ['enxoval', '🛋️ Enxoval']].map(([k, l]) => `<button data-seg="${k}" class="${seg === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="casa"></div>`;
  $$('[data-seg]', root).forEach(b => b.addEventListener('click', () => { S.casaSeg = b.dataset.seg; LS.set('casaSeg', S.casaSeg); viewMain(); }));
  const box = $('#casa', root);
  if (seg === 'terreno') return viewTerreno(box);
  if (seg === 'enxoval') return tabCasamento(box);
  return viewObra(box);
}

function viewObra(root) {
  if (!model.obra || !model.etapas.length) {
    root.innerHTML = `<section class="card center">
      <div class="lockicon">🏗️</div><h2>Acompanhar a obra</h2>
      <p class="muted">Vou criar as etapas comuns de uma obra (projeto, fundação, alvenaria, telhado, elétrica, hidráulica, pisos, pintura…). Depois vocês podem renomear, apagar ou criar outras.</p>
      <button class="btn" id="start">Começar</button></section>`;
    $('#start', root).addEventListener('click', async (ev) => { busy(ev.target, true); try { await saveMany(obraSetupItems(), 'começou o acompanhamento da obra'); viewMain(); } catch (e) { toast(errMsg(e)); busy(ev.target, false); } });
    return;
  }
  const etapas = model.etapas, buys = model.obraBuys, st = obraStats(etapas, buys);
  const finPct = st.bUsed;
  const projected = st.pct >= 10 && st.spent ? r2(st.spent / (st.pct / 100)) : null;
  const curEtapa = etapas.find(e => e.pct > 0 && e.pct < 100) || etapas.find(e => !e.pct);
  const doing = etapas.find(e => e.pct > 0 && e.pct < 100) || null;
  const recent = [...buys].sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b._at || 0) - (a._at || 0));
  const kindData = OBRA_KINDS.map(k => ({ label: `${k.i} ${k.n}`, value: r2(buys.filter(b => (b.okind || 'material') === k.k).reduce((s, b) => s + b.total, 0)), color: k.c })).filter(x => x.value);
  const payMap = {}; buys.forEach(b => { const l = payLabelOf({ ...b, n: 1 }).replace(' · à vista', ''); payMap[l] = r2((payMap[l] || 0) + b.total); });
  const payColors = ['#7A5C99', '#B08A5E', '#6C86A8', '#9C86B5', '#B5657D', '#CF9AAB', '#8F8799'];
  const payData = Object.entries(payMap).sort((a, b) => b[1] - a[1]).map(([l, v], i) => ({ label: l, value: v, color: payColors[i % payColors.length] }));
  const etData = etapas.map((e, i) => ({ label: e.name, value: st.spentBy[e.id] || 0, color: '#B08A5E', max: Number(e.budget) || 0 })).filter(x => x.value);
  const months = Array.from({ length: 9 }, (_, i) => shiftMonth(nowMonth(), i - 5));
  const flow = months.map(m => r2(buys.reduce((s, b) => s + parcelIn(b, m), 0)));
  let acc = r2(buys.filter(b => b.first < months[0]).reduce((s, b) => s + monthsOf(b).filter(x => x < months[0]).reduce((t, x) => t + parcelIn(b, x), 0), 0));
  const accLine = flow.map(v => (acc = r2(acc + v)));

  root.innerHTML = `
  <section class="hero obra">
    <small>Evolução da obra</small>
    <div class="hero-v">${st.pct}% concluída</div>
    <div class="prog light"><i style="width:${st.pct}%"></i></div>
    <div class="hero-split"><span>Gasto <b>${brl(st.spent)}</b></span>${st.budget ? `<span>Orçado <b>${brl(st.budget)}</b>${st.nBudget < etapas.length ? ` (${st.nBudget} etapa${st.nBudget > 1 ? 's' : ''})` : ''} · ${finPct}% usado</span>` : '<span>Coloque o orçado das etapas para comparar</span>'}</div>
    ${curEtapa ? `<div class="hero-sub">🔨 Agora: <b>${esc(curEtapa.name)}</b> (${curEtapa.pct || 0}%)</div>` : ''}
  </section>
  ${finPct != null && finPct > st.bPct + 10 ? `<p class="alert warn">⚠️ O dinheiro está andando mais rápido que a obra: nas etapas orçadas, ${finPct}% do valor já foi gasto e o avanço é de ${st.bPct}%.</p>` : ''}
  ${projected ? `<p class="alert info">🔮 No ritmo atual, a obra deve custar <b>~${brl(projected)}</b> no total${st.budget ? ` (orçado: ${brl(st.budget)})` : ''}.</p>` : ''}

  <section class="card">
    <h3>✍️ Registrar compra da obra</h3>
    <p class="muted small">Escreva do seu jeito. Ex.: <i>hoje 30 sacos de cimento 1.150 no pix</i> · <i>pedreiro 2.000 dinheiro</i> · <i>porcelanato 4.800 no itau em 6x</i></p>
    <form id="f-obra"><textarea name="t" rows="2" placeholder="cimento 1150 pix, areia 600 pix"></textarea>
      <div class="row wrap"><button class="btn small">✨ Entender</button><button type="button" class="btn small ghost" id="oblank">+ Adicionar um por um</button></div></form>
    <div id="oprev"></div>
  </section>

  <div class="card-h etapas-h"><h3>Etapas</h3><button class="btn small ${S.edit ? '' : 'ghost'}" id="oedit">${S.edit ? '✓ Concluir' : 'Editar etapas'}</button></div>
  ${etapas.map(e => {
    const sp = st.spentBy[e.id] || 0, bud = Number(e.budget) || 0, p = Number(e.pct) || 0;
    const eb = recent.filter(b => b.etapa === e.id);
    return `<section class="etapa ${p >= 100 ? 'done' : p > 0 ? 'doing' : ''}" data-act-id="${esc(e.id)}">
      <div class="et-h">
        ${S.edit ? `<input class="lname" data-ename="${esc(e.id)}" value="${esc(e.name)}" maxlength="50">` : `<b>${esc(e.name)}</b>`}
        <span class="chip-st">${p >= 100 ? '✅ Concluída' : p > 0 ? '🔨 Em andamento' : '⏳ Não iniciada'}</span>
        ${S.edit ? `<button class="icon del" data-edel="${esc(e.id)}" aria-label="Excluir etapa">✕</button>` : ''}
      </div>
      <div class="et-pct"><input type="range" min="0" max="100" step="5" value="${p}" style="--v:${p}%" data-epct="${esc(e.id)}" aria-label="Progresso de ${esc(e.name)}"><b data-epl="${esc(e.id)}">${p}%</b></div>
      <div class="et-m">
        <span>Gasto <b>${brl(sp)}</b></span>
        <label class="lim">Orçado <input inputmode="decimal" data-ebud="${esc(e.id)}" value="${bud ? num(bud) : ''}" placeholder="R$"></label>
      </div>
      ${bud ? `<div class="prog small ${sp > bud ? 'warn' : ''}"><i style="width:${Math.min(100, sp / bud * 100).toFixed(1)}%"></i></div>${sp > bud ? `<small class="neg">Passou do orçado em ${brl(sp - bud)}</small>` : ''}` : ''}
      ${eb.length ? `<details class="et-buys"><summary>${eb.length} compra${eb.length > 1 ? 's' : ''}</summary><ul class="buys">${eb.map(buyRow).join('')}</ul></details>` : ''}
    </section>`;
  }).join('')}
  ${S.edit ? `<form id="f-etapa" class="card row"><input name="n" placeholder="+ nova etapa" maxlength="50" required><button class="btn small">Criar</button></form>` : ''}

  ${buys.length ? `
  <section class="card"><div class="card-h"><h3>Para onde foi o dinheiro da obra</h3>${chartToggle('obraEt', [['barras', 'Etapas'], ['tipo', 'Tipo'], ['pag', 'Pagamento']], chartPref('obraEt', 'barras'))}</div>
    ${chartPref('obraEt', 'barras') === 'barras' ? hbars(etData) : chartPref('obraEt', 'barras') === 'tipo' ? donut(kindData, brlShortTxt(st.spent), 'na obra') : donut(payData, brlShortTxt(st.spent), 'na obra')}
  </section>
  <section class="card"><h3>Quanto sai do bolso por mês (com parcelas)</h3>
    ${timeChart(months.map(mShort), [{ name: 'Pago no mês', color: '#B08A5E', values: flow }], 'bar', { name: 'Acumulado', color: '#7A5C99', values: accLine })}
  </section>
  <section class="card"><div class="card-h"><h3>Todas as compras</h3><span class="muted small">${buys.length} · ${brl(r2(buys.reduce((s, b) => s + b.total, 0)))}</span></div>
    <ul class="buys">${recent.slice(0, 40).map(buyRow).join('')}</ul></section>` : ''}`;

  // etapas
  $('#oedit', root).addEventListener('click', () => { S.edit = !S.edit; viewMain(); });
  $$('[data-epct]', root).forEach(r => {
    r.addEventListener('input', () => { $(`[data-epl="${CSS.escape(r.dataset.epct)}"]`, root).textContent = r.value + '%'; r.style.setProperty('--v', r.value + '%'); });
    r.addEventListener('change', async () => { const e = S.items.get(r.dataset.epct); await save({ ...e, pct: Number(r.value) }, `atualizou "${e.name}" para ${r.value}%`).catch(x => toast(errMsg(x))); r.blur(); viewMain(); });
  });
  $$('[data-ebud]', root).forEach(inp => inp.addEventListener('change', async () => {
    const v = parseMoney(inp.value); if (Number.isNaN(v)) return toast('Valor inválido.');
    const e = S.items.get(inp.dataset.ebud); await save({ ...e, budget: v || null }, `definiu o orçado de "${e.name}": ${brl(v)}`).catch(x => toast(errMsg(x))); viewMain();
  }));
  $$('[data-ename]', root).forEach(inp => inp.addEventListener('change', async () => { const e = S.items.get(inp.dataset.ename); if (inp.value.trim()) await save({ ...e, name: inp.value.trim() }).catch(x => toast(errMsg(x))); }));
  $$('[data-edel]', root).forEach(b => b.addEventListener('click', async () => {
    const e = S.items.get(b.dataset.edel); if (!confirm(`Excluir a etapa "${e.name}"? As compras dela ficam sem etapa.`)) return;
    try { await removeMany([e.id]); const orf = model.obraBuys.filter(x => x.etapa === e.id).map(x => ({ ...x, etapa: null })); if (orf.length) await saveMany(orf); viewMain(); } catch (x) { toast(errMsg(x)); }
  }));
  $('#f-etapa', root)?.addEventListener('submit', async (ev) => { ev.preventDefault(); await save({ type: 'etapa', name: ev.target.n.value.trim(), order: etapas.length, pct: 0, budget: null }, `criou a etapa "${ev.target.n.value.trim()}"`).catch(x => toast(errMsg(x))); viewMain(); });
  bindToggles(root); bindBuyDeletes(root);

  // registrar compras (prévia editável)
  let rows = [], note = '';
  const box = $('#oprev', root);
  const defPay = 'pix';
  const blank = () => ({ date: isoToday(), desc: '', total: 0, n: 1, etapa: doing?.id || null, okind: 'material', pay: defPay, loja: '' });
  const render = () => {
    if (!rows.length) { box.innerHTML = note ? `<p class="quick-msg">${note}</p>` : ''; return; }
    const sum = r2(rows.reduce((s, r) => s + (r.total || 0), 0));
    box.innerHTML = `<div class="prev">${note ? `<p class="quick-msg">${note}</p>` : ''}
      ${rows.map((r, i) => `<div class="orow" data-i="${i}">
        <input data-f="desc" value="${esc(r.desc)}" placeholder="o que foi" maxlength="80" class="o-desc">
        <button type="button" class="icon del o-del" data-rm="${i}" aria-label="Tirar">✕</button>
        <input data-f="total" inputmode="decimal" value="${r.total ? num(r.total) : ''}" placeholder="R$" class="o-val">
        <input type="date" data-f="date" value="${esc(r.date)}" class="o-date">
        <select data-f="pay" class="o-pay" aria-label="Forma de pagamento">${PAY_OPTS().map(([v, l]) => `<option value="${v}" ${v === r.pay ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <label class="pn o-n"><select data-f="n">${[1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24].map(n => `<option value="${n}" ${n === r.n ? 'selected' : ''}>${n === 1 ? 'à vista' : n + 'x'}</option>`).join('')}${[1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24].includes(r.n) ? '' : `<option selected value="${r.n}">${r.n}x</option>`}</select></label>
        <select data-f="etapa" class="o-et" aria-label="Etapa"><option value="">— sem etapa —</option>${etapas.map(e => `<option value="${esc(e.id)}" ${e.id === r.etapa ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>
        <select data-f="okind" class="o-kind" aria-label="Tipo">${OBRA_KINDS.map(k => `<option value="${k.k}" ${k.k === r.okind ? 'selected' : ''}>${k.i} ${k.n}</option>`).join('')}</select>
        <input data-f="loja" value="${esc(r.loja)}" placeholder="loja / profissional (opcional)" maxlength="60" class="o-loja">
        ${r.n > 1 ? `<small class="muted o-info">${rows[i].total ? `${r.n}x de ${brl(r2(r.total / r.n))}` : ''}${r.pay.startsWith('card:') ? ' nas próximas faturas' : ' nos próximos meses'}</small>` : ''}
      </div>`).join('')}
      <div class="row wrap prev-f"><b>Total: ${brl(sum)}</b></div>
      <div class="row wrap"><button type="button" class="btn small" id="osave">Salvar ${rows.length} compra${rows.length > 1 ? 's' : ''}</button>
      <button type="button" class="btn small ghost" id="oadd">+ linha</button><button type="button" class="link small" id="ocancel">cancelar</button></div></div>`;
    $$('.orow', box).forEach(el => {
      const i = Number(el.dataset.i);
      $$('[data-f]', el).forEach(inp => inp.addEventListener('change', () => {
        const f = inp.dataset.f, r = rows[i];
        if (f === 'total') { const v = parseMoney(inp.value); r.total = Number.isNaN(v) ? 0 : v; render(); }
        else if (f === 'n') { r.n = Number(inp.value) || 1; render(); }
        else if (f === 'desc') { r.desc = inp.value; if (!r.touched) { r.okind = guessKind(inp.value); r.etapa = guessEtapa(inp.value, etapas, r.etapa); render(); } }
        else { r[f] = inp.value; if (f === 'etapa' || f === 'okind') r.touched = true; if (f === 'pay') render(); }
      }));
    });
    $$('[data-rm]', box).forEach(b => b.addEventListener('click', () => { rows.splice(Number(b.dataset.rm), 1); render(); }));
    $('#oadd', box).addEventListener('click', () => { rows.push(blank()); render(); });
    $('#ocancel', box).addEventListener('click', () => { rows = []; note = ''; render(); });
    $('#osave', box).addEventListener('click', async (ev) => {
      const ok = rows.filter(r => r.desc.trim() && r.total > 0);
      if (!ok.length) return toast('Preencha o que foi e o valor.');
      busy(ev.target, true, 'Salvando…');
      try {
        const nb = ok.map((r, k) => {
          const card = r.pay.startsWith('card:') ? r.pay.slice(5) : null;
          const dm = (r.date || isoToday()).slice(0, 7);
          const first = card && isPaid(S.items.get(card), dm) ? shiftMonth(dm, 1) : dm; // fatura do mês já paga → próxima
          return { id: crypto.randomUUID(), type: 'buy', obra: true, card, pay: card ? 'cartao' : r.pay, date: r.date || isoToday(), desc: r.desc.trim(), cat: 'obra', okind: r.okind, etapa: r.etapa || null, loja: r.loja.trim(), total: r2(r.total), n: r.n || 1, first, order: Date.now() + k };
        });
        const all = [...model.allBuys(), ...nb];
        await saveMany([...nb, ...affectedLines(nb, all)], `registrou na obra: ${nb.map(b => `${b.desc} ${brl(b.total)} (${payLabelOf(b)})`).join(', ')}`);
        toast(`✔ ${nb.length} compra${nb.length > 1 ? 's' : ''} da obra salva${nb.length > 1 ? 's' : ''}`); viewMain();
      } catch (e) { toast(errMsg(e)); busy(ev.target, false); }
    });
  };
  const understand = (text) => {
    const r = parseObra(text, model.cards);
    if (!r.items.length) { rows = []; note = 'Não consegui separar as compras. Tente: <i>cimento 1150 pix, areia 600</i>.'; return render(); }
    const pay = r.card ? 'card:' + r.card : (r.pay && r.pay !== 'cartao' ? r.pay : defPay);
    rows = r.items.map(it => ({ date: r.date || isoToday(), desc: it.desc, total: it.total, n: it.n, okind: guessKind(it.desc), etapa: guessEtapa(it.desc, etapas, doing?.id), pay, loja: '' }));
    note = `Entendi <b>${rows.length} compra${rows.length > 1 ? 's' : ''}</b>${r.date ? ` no dia ${fmtD(r.date)}` : ''} · pagamento: <b>${esc(PAY_OPTS().find(p => p[0] === pay)?.[1] || '')}</b>${r.pay === 'cartao' && !r.card ? ' (qual cartão? escolha abaixo)' : ''}. Confira etapa e tipo e salve.`;
    render();
  };
  $('#f-obra', root).addEventListener('submit', (ev) => { ev.preventDefault(); const t = ev.target.t.value.trim(); if (t) understand(t); });
  $('#oblank', root).addEventListener('click', () => { rows.push(blank()); note = ''; render(); });
}

function buyRow(b) {
  const k = kindOf(b.okind), et = b.etapa ? S.items.get(b.etapa)?.name : '';
  return `<li data-act-id="${esc(b.id)}">
    <span class="bcat" style="background:${k.c}22">${k.i}</span>
    <div class="b-m"><b>${esc(b.desc)}</b>
      <small class="muted">${fmtD(b.date)} · ${esc(payLabelOf(b))}${et ? ` · ${esc(et)}` : ''}${b.loja ? ` · ${esc(b.loja)}` : ''}</small></div>
    <span class="val">${brl(b.total)}</span>
    <button class="icon del" data-obdel="${esc(b.id)}" aria-label="Excluir compra">✕</button>
  </li>`;
}
function bindBuyDeletes(root) {
  $$('[data-obdel]', root).forEach(btn => btn.addEventListener('click', async () => {
    const b = S.items.get(btn.dataset.obdel);
    if (!confirm(`Excluir "${b.desc}" (${brl(b.total)})${(b.n || 1) > 1 ? ' e todas as parcelas' : ''}?`)) return;
    try { await removeMany([b.id]); await saveMany(affectedLines([b], model.allBuys(), -1), `removeu "${b.desc}" da obra`); viewMain(); } catch (e) { toast(errMsg(e)); }
  }));
}
const brlShortTxt = (v) => brl(v).replace(/,\d\d$/, '');

function viewTerreno(root) {
  const o = model.obra || {}, t = o.terreno || {};
  const tl = model.sysLine('terreno');
  const sched = terrenoParcelas(t);
  const cm = nowMonth();
  const pagas = sched.filter(([m]) => m < cm || isPaid(tl, m));
  const ent = Number(t.entrada) || 0, total = Number(t.valor) || 0;
  const pago = r2(ent + pagas.reduce((s, [, v]) => s + v, 0));
  const devedor = r2(Math.max(0, sched.reduce((s, [, v]) => s + v, 0) + ent - pago));
  const thisM = sched.find(([m]) => m === cm);
  const last = sched[sched.length - 1]?.[0];
  const obraSpent = obraStats(model.etapas, model.obraBuys).spent;
  const entBuy = t.entradaId ? S.items.get(t.entradaId) : null;

  root.innerHTML = `
  ${total ? `<section class="hero terreno">
    <small>${esc(t.nome || 'Nosso terreno')}</small>
    <div class="hero-v">${brl(pago)} pagos</div>
    <div class="hero-sub">de ${brl(total)}${sched.length ? ` · ${pagas.length} de ${sched.length} parcelas` : ''}</div>
    <div class="prog light"><i style="width:${total ? Math.min(100, pago / total * 100).toFixed(1) : 0}%"></i></div>
    <div class="hero-split"><span>Falta <b>${brl(devedor)}</b></span>${last ? `<span>Quita em <b>${mLabel(last).toLowerCase()}</b></span>` : ''}</div>
  </section>
  ${thisM ? `<section class="card row between"><div><b>Parcela de ${mShort(cm)}</b><br><span class="muted small">${brl(thisM[1])}${t.dia ? ` · vence dia ${t.dia}` : ''}</span></div>
    <label class="paid"><input type="checkbox" data-tpaid="1" ${isPaid(tl, cm) ? 'checked' : ''}><span>paga</span></label></section>` : ''}
  <section class="card"><h3>💰 Total investido na casa</h3>
    <div class="kpis two"><div class="kpi"><small>📍 Terreno (pago)</small><b>${brl(pago)}</b></div><div class="kpi"><small>🏗️ Obra (gasto)</small><b>${brl(obraSpent)}</b></div></div>
    <p class="big">${brl(r2(pago + obraSpent))}</p></section>` : ''}
  <section class="card">
    <h3>${total ? 'Dados do terreno' : '📍 Cadastrar o terreno'}</h3>
    <form id="f-ter" class="grid">
      <label class="full">Nome / local<input name="nome" maxlength="60" value="${esc(t.nome || '')}" placeholder="ex.: Lote 12 — Jardim das Flores"></label>
      <label>Valor total (R$)<input name="valor" inputmode="decimal" value="${t.valor ? num(t.valor) : ''}" required></label>
      <label>Entrada (R$)<input name="entrada" inputmode="decimal" value="${t.entrada ? num(t.entrada) : ''}" placeholder="0,00"></label>
      <label>Data da entrada<input name="entData" type="date" value="${esc(t.entData || isoToday())}"></label>
      <label>Entrada paga com<select name="entPay">${PAY_OPTS().map(([v, l]) => `<option value="${v}" ${v === (t.entPay || 'pix') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Nº de parcelas<input name="parcelas" type="number" min="0" max="480" value="${esc(t.parcelas || '')}" placeholder="0 = à vista"></label>
      <label>Valor da parcela (R$)<input name="valorParcela" inputmode="decimal" value="${t.valorParcela ? num(t.valorParcela) : ''}"></label>
      <label>1ª parcela em<input name="inicio" type="month" value="${esc(t.inicio || shiftMonth(cm, 1))}"></label>
      <label>Vence todo dia<input name="dia" type="number" min="1" max="31" value="${esc(t.dia || '')}"></label>
      <label class="full">Observações (correção, contrato…)<input name="obs" maxlength="120" value="${esc(t.obs || '')}"></label>
      <button class="btn small full">Salvar terreno</button>
    </form>
    <p class="muted small">As parcelas entram sozinhas no Orçamento (categoria "Terreno e obra"), e o app avisa quando estiverem para vencer. Escritura, ITBI e taxas podem ser lançadas como compras da obra (tipo "Projeto e taxas").</p>
  </section>`;
  $('[data-tpaid]', root)?.addEventListener('change', async (ev) => { try { await setVal(tl.id, cm, { p: ev.target.checked }); viewMain(); } catch (e) { toast(errMsg(e)); } });
  $('#f-ter', root).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target, b = $('button', f);
    const valor = parseMoney(f.valor.value), entrada = parseMoney(f.entrada.value), vp = parseMoney(f.valorParcela.value), np = Number(f.parcelas.value) || 0;
    if ([valor, entrada, vp].some(Number.isNaN) || !(valor > 0)) return toast('Confira os valores.');
    if (np && !(vp > 0)) return toast('Informe o valor da parcela.');
    busy(b, true, 'Salvando…');
    try {
      const setup = obraSetupItems(); if (setup.length) await saveMany(setup);
      const nt = { nome: f.nome.value.trim(), valor, entrada, entData: f.entData.value, entPay: f.entPay.value, parcelas: np, valorParcela: vp, inicio: f.inicio.value, dia: Number(f.dia.value) || null, obs: f.obs.value.trim(), entradaId: t.entradaId || null };
      const out = [];
      // entrada vira um gasto (entra no orçamento do mês ou na fatura do cartão)
      const oldEnt = nt.entradaId ? S.items.get(nt.entradaId) : null;
      let entB = null;
      if (entrada > 0) {
        const card = nt.entPay.startsWith('card:') ? nt.entPay.slice(5) : null;
        entB = { id: nt.entradaId || crypto.randomUUID(), type: 'buy', obra: true, okind: 'terreno', cat: 'obra', etapa: null, desc: 'Entrada do terreno', loja: nt.nome, card, pay: card ? 'cartao' : nt.entPay, date: nt.entData || isoToday(), total: entrada, n: 1, first: (nt.entData || isoToday()).slice(0, 7) };
        nt.entradaId = entB.id; out.push(entB);
      } else if (oldEnt) { await removeMany([oldEnt.id]); nt.entradaId = null; }
      const allBuys = [...model.allBuys().filter(x => x.id !== oldEnt?.id), ...(entB ? [entB] : [])];
      const touched = [...(oldEnt ? [{ b: oldEnt, sign: -1 }] : []), ...(entB ? [{ b: entB, sign: 1 }] : [])];
      out.push(...affectedLines(touched, allBuys));
      // parcelas → linha "Parcela do terreno"
      const line = model.sysLine('terreno');
      const vals = { ...(line.vals || {}) };
      Object.keys(vals).forEach(m => { if (vals[m].auto) { const { v, auto, ...rest } = vals[m]; if (rest.p) vals[m] = rest; else delete vals[m]; } });
      terrenoParcelas(nt).forEach(([m, v]) => { vals[m] = { ...(vals[m] || {}), v, auto: true }; });
      out.push({ ...line, vals });
      out.push({ ...model.obra, terreno: nt });
      await saveMany(out, `atualizou os dados do terreno (${brl(valor)})`);
      toast('Terreno salvo!'); viewMain();
    } catch (e) { toast(errMsg(e)); busy(b, false); }
  });
}

/* ---------- ENXOVAL (antiga aba Casamento) ---------- */
function tabCasamento(root) {
  const all = WISH_LISTS.flatMap(l => model.wishes(l.key));
  const sum = (a) => r2(a.reduce((s, w) => s + (Number(w.price) || 0), 0));
  const T = sum(all), D = sum(all.filter(w => w.done));
  root.innerHTML = `
  <section class="hero wed">
    <small>Compras da casa</small>
    <div class="hero-v">${brl(T - D)}</div>
    <div class="hero-sub">ainda faltam · ${all.filter(w => w.done).length} de ${all.length} itens resolvidos</div>
    <div class="prog light"><i style="width:${T ? (D / T * 100).toFixed(1) : 0}%"></i></div>
  </section>
  <section class="card">
    <div class="card-h"><h3>Lista pronta de enxoval</h3></div>
    <p class="muted small">Escolha o que falta e o que vocês já têm. O que já está na lista não é repetido.</p>
    <button class="btn small ghost" id="enx-open">🧺 Abrir a lista pronta</button>
    <div id="enx"></div>
  </section>
  ${WISH_LISTS.map(L => {
    const ws = model.wishes(L.key), t = sum(ws), d = sum(ws.filter(w => w.done));
    return `<section class="card">
      <div class="card-h"><h3>${esc(L.name)}</h3><span class="muted small">${t ? `${brl(d)} de ${brl(t)}` : `${ws.filter(w => w.done).length}/${ws.length}`}</span></div>
      <ul class="wl">${ws.map(w => `<li class="${w.done ? 'done' : ''}">
        <label class="chk"><input type="checkbox" data-wdone="${esc(w.id)}" ${w.done ? 'checked' : ''}><span></span></label>
        <div class="wl-m"><span>${esc(w.name)}</span>${w.pri ? `<small class="pri p${w.pri}">${PRI[w.pri]}</small>` : ''}${w.note ? `<small class="muted">${esc(w.note)}</small>` : ''}</div>
        ${/^https?:\/\//i.test(w.link || '') ? `<a href="${esc(w.link)}" target="_blank" rel="noopener noreferrer" class="wl-link" aria-label="Abrir link">🔗</a>` : ''}
        <input class="money sm" inputmode="decimal" data-wprice="${esc(w.id)}" value="${w.price ? num(w.price) : ''}" placeholder="R$">
        <button class="icon del" data-wdel="${esc(w.id)}" aria-label="Excluir">✕</button>
      </li>`).join('')}</ul>
      <form class="addwish" data-list="${L.key}">
        <input name="n" placeholder="+ adicionar item" maxlength="80" required>
        <input name="p" inputmode="decimal" placeholder="R$" class="sm">
        <input name="l" type="url" placeholder="link (opcional)">
        <button class="btn small">Adicionar</button>
      </form>
    </section>`;
  }).join('')}`;
  bindEnxoval(root);
  $$('[data-wdone]', root).forEach(cb => cb.addEventListener('change', async () => { const w = S.items.get(cb.dataset.wdone); await save({ ...w, done: cb.checked }, `marcou "${w.name}" como ${cb.checked ? 'comprado 🛍️' : 'não comprado'}`).catch(e => toast(errMsg(e))); viewMain(); }));
  $$('[data-wprice]', root).forEach(inp => inp.addEventListener('change', async () => {
    const v = parseMoney(inp.value); if (Number.isNaN(v)) return toast('Valor inválido.');
    const w = S.items.get(inp.dataset.wprice); await save({ ...w, price: v || null }, `mudou o preço de "${w.name}" para ${brl(v)}`).catch(e => toast(errMsg(e))); viewMain();
  }));
  $$('[data-wdel]', root).forEach(b => b.addEventListener('click', async () => {
    const w = S.items.get(b.dataset.wdel); if (!confirm(`Excluir "${w.name}"?`)) return;
    await removeMany([w.id]).catch(e => toast(errMsg(e))); viewMain();
  }));
  $$('.addwish', root).forEach(f => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const p = parseMoney(f.p.value), link = f.l.value.trim();
    if (Number.isNaN(p)) return toast('Valor inválido.');
    if (link && !/^https?:\/\//i.test(link)) return toast('O link precisa começar com https://');
    await save({ type: 'wish', list: f.dataset.list, name: f.n.value.trim(), price: p || null, link, note: '', done: false, order: model.wishes(f.dataset.list).length }, `adicionou "${f.n.value.trim()}" à lista da casa`).catch(e => toast(errMsg(e)));
    viewMain();
  }));
}

/* ---------- AJUSTES ---------- */
/* ---------- AVISOS NO CELULAR ---------- */
const AV = self.AVISOS;
const pushOk = () => !!(AV && S.be?.remote && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
const pushSub = async () => (pushOk() ? (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) || null : null);
const avPrefs = () => ({ manha: LS.get('avManha') !== '0', sexta: LS.get('avSexta') !== '0', valores: LS.get('avValores') !== '0' });
const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
// resumo para escrever o aviso com o app fechado: um igual para os dois no servidor e uma cópia aqui, para quando não houver internet
function avSummary() {
  const P = model.plano;
  const o = { at: Date.now(), nome: me(), valores: avPrefs().valores, api: S.be.pushApi, vence: dueList(model, new Date(), 45).map(d => ({ nome: d.c.name, dia: `${d.date.getFullYear()}-${pad(d.date.getMonth() + 1)}-${pad(d.date.getDate())}`, v: d.v })) };
  o.cartoes = Object.fromEntries([0, 1, 2].map(k => shiftMonth(nowMonth(), k)).map(m => [m, model.cards.filter(c => val(c, m)).sort((a, b) => (Number(a.due) || 99) - (Number(b.due) || 99)).map(c => ({ nome: c.name, v: val(c, m), dia: Number(c.due) || null, pago: isPaid(c, m) }))]));
  o.falta = planTotals(model, P?.inicio || nowMonth()).rest; o.guardado = savings(model, P, nowMonth()).now;
  return o;
}
async function avStore() { const o = avSummary(), { nome, valores, api, ...dados } = o; await AV.store(o); await S.be.pushResumo(S.hid, dados); }
let avTimer;
function avSync() { if (LS.get('avOn') !== '1' || !AV) return; clearTimeout(avTimer); avTimer = setTimeout(() => { if (S.dk) avStore().catch(() => {}); }, 1500); }
async function avOff() { LS.set('avOn', '0'); clearTimeout(avTimer); const s = await pushSub().catch(() => null); if (s) { await S.be.pushDel(s.endpoint).catch(() => {}); await s.unsubscribe().catch(() => {}); } await AV?.clear().catch(() => {}); }
async function avOn() {
  let key; try { key = await S.be.pushCall({ op: 'key' }); } catch { throw new Error('O envio de avisos ainda não foi ligado no Supabase.'); }
  if (await Notification.requestPermission() !== 'granted') throw new Error('O celular bloqueou os avisos. Libere em: cadeado do navegador › Permissões › Notificações.');
  const reg = await navigator.serviceWorker.ready;
  const s = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.key) });
  const { manha, sexta } = avPrefs(); await S.be.pushSave({ endpoint: s.endpoint, manha, sexta });
  LS.set('avOn', '1'); await avStore(); return s;
}
async function drawAvisos(box) {
  if (!box) return;
  if (!pushOk()) { box.innerHTML = '<h3>🔔 Avisos no celular</h3><p class="muted">Este navegador não aceita avisos. No Android, use o Chrome. No iPhone, adicione o app à Tela de Início e abra por lá.</p>'; return; }
  const s = await pushSub().catch(() => null), on = !!s && LS.get('avOn') === '1', p = avPrefs(), ex = AV.compose(avSummary(), new Date(new Date().setHours(5)));
  box.innerHTML = `<h3>🔔 Avisos no celular</h3>
    <p class="muted small">Um bom-dia por dia, às 5h30, com uma gracinha ou um vencimento, e a lista dos cartões em aberto. Cada um ativa no próprio celular.</p>
    <div class="av-ex"><b>${esc(ex.title)}</b><span>${esc(ex.body)}</span></div>
    ${[['Manha', p.manha, 'Bom dia, todo dia às 5h30'], ['Sexta', p.sexta, 'Recado de sexta às 18h'], ['Valores', p.valores, 'Mostrar valores no aviso (aparecem na tela bloqueada)']].map(([k, v, t]) => `<label class="paid"><input type="checkbox" data-av="${k}" ${v ? 'checked' : ''}><span class="show">${t}</span></label>`).join('')}
    <div class="row wrap">${on ? '<button class="btn small" id="av-test">Mandar um teste</button><button class="btn small ghost" id="av-off">Desativar aqui</button>' : '<button class="btn small" id="av-on">Ativar neste celular</button>'}</div>
    <p class="muted small">Para montar o aviso, um resumo (cartões, faturas, quanto falta e quanto guardaram) fica no servidor e neste aparelho sem criptografia. O resto continua criptografado.</p>`;
  $$('[data-av]', box).forEach(c => c.addEventListener('change', async () => { LS.set('av' + c.dataset.av, c.checked ? '1' : '0'); try { if (on) { const q = avPrefs(); await S.be.pushSave({ endpoint: s.endpoint, manha: q.manha, sexta: q.sexta }); await avStore(); } } catch (e) { toast(errMsg(e)); } drawAvisos(box); }));
  const run = (id, wait, fn) => { const b = $(id, box); b?.addEventListener('click', async () => { busy(b, true, wait); try { toast(await fn(), 5000); drawAvisos(box); } catch (e) { toast(errMsg(e), 6000); busy(b, false); } }); };
  run('#av-on', 'Ativando…', async () => { await avOn(); return 'Avisos ativados! Toque em "Mandar um teste".'; });
  run('#av-off', 'Desativando…', async () => { await avOff(); return 'Avisos desativados neste celular.'; });
  run('#av-test', 'Enviando…', async () => { await avStore(); await AV.store({ ...avSummary(), teste: Date.now() }); const r = await S.be.pushCall({ op: 'test', endpoint: s.endpoint }); if (!r.enviados) throw new Error('O teste não saiu. Desative, ative de novo e tente outra vez.'); return 'Teste enviado! Deve chegar em alguns segundos.'; });
}

async function tabAjustes(root) {
  const st = model.settings;
  root.innerHTML = `
  <section class="card" id="avisos"></section>
  <section class="card">
    <h3>Aparência</h3>
    <div class="theme-opts">
      <button class="btn small ghost" data-theme-opt="light">☀ Claro</button>
      <button class="btn small ghost" data-theme-opt="dark">☾ Escuro</button>
      <button class="btn small ghost" data-theme-opt="auto">Automático</button>
    </div>
    <p class="muted small">Automático segue o modo do celular. Também dá para trocar pelo botão ☀/☾ no topo.</p>
  </section>
  <section class="card">
    <h3>Nomes do casal</h3>
    <form id="f-names" class="grid">
      <label>Pessoa 1<input name="p1" maxlength="30" value="${esc(st.p1)}" required></label>
      <label>Pessoa 2<input name="p2" maxlength="30" value="${esc(st.p2)}" required></label>
      <button class="btn small full">Salvar nomes</button>
    </form>
  </section>
  <section class="card" id="invite-card"><h3>Convite para o seu par</h3><p class="muted">Carregando…</p></section>
  <section class="card">
    <h3>Importar da planilha</h3>
    <p class="muted small">Envie a planilha "Planejamento e Controle Financeiro" (.xlsx). Ela é lida aqui no aparelho e os dados são criptografados antes de salvar.</p>
    <form id="f-imp" class="grid">
      <label class="full">Arquivo .xlsx<input name="file" type="file" accept=".xlsx" required></label>
      <label>Ano da planilha<input name="year" type="number" min="2000" max="2100" value="${new Date().getFullYear()}" required></label>
      <div class="opts">
        <label class="paid"><input type="checkbox" name="orc" checked><span>Orçamento e cartões</span></label>
        <label class="paid"><input type="checkbox" name="cas" checked><span>Lista de compras (aba Casamento)</span></label>
      </div>
      <button class="btn small full">Importar</button>
    </form>
    <div id="imp-msg"></div>
  </section>
  <section class="card">
    <h3>Dados e segurança</h3>
    <div class="row wrap">
      <button class="btn small ghost" id="csv">Baixar planilha do ano (CSV)</button>
      <button class="btn small ghost" id="lock">🔒 Trancar agora</button>
      <button class="btn small ghost" id="logout">Sair</button>
    </div>
    <p class="muted small">Tranca sozinho após 10 min sem uso. O CSV baixado não é criptografado — guarde com cuidado.</p>
  </section>
  <section class="card">
    <h3>Backup criptografado</h3>
    <p class="muted small">Uma cópia de tudo (orçamento, cartões, gastos, obra, terreno, listas), protegida por uma senha de backup. Guardem o arquivo no Google Drive ou no e-mail, uma vez por mês. Se algo acontecer com o servidor, dá para restaurar tudo.</p>
    <form id="f-bkp" class="grid">
      <label class="full">Senha do backup (mín. 8)<input name="pw" type="password" minlength="8" autocomplete="new-password" required></label>
      <button class="btn small full">Baixar backup</button>
    </form>
    <details class="more"><summary>Restaurar um backup</summary>
      <form id="f-rst" class="grid">
        <label class="full">Arquivo de backup<input name="file" type="file" accept=".json,application/json" required></label>
        <label class="full">Senha do backup<input name="pw" type="password" autocomplete="off" required></label>
        <button class="btn small ghost full">Restaurar</button>
      </form>
    </details>
  </section>
  <section class="card">
    <h3>Trocar minha senha</h3>
    <form id="f-pw" class="grid">
      <label class="full">Senha atual<input name="cur" type="password" autocomplete="current-password" required></label>
      <label>Nova senha<input name="n1" type="password" minlength="8" autocomplete="new-password" required></label>
      <label>Repita a nova<input name="n2" type="password" minlength="8" autocomplete="new-password" required></label>
      <button class="btn small full">Trocar senha</button>
    </form>
    <p class="muted small">Troca só a sua senha. A do seu par continua a mesma.</p>
  </section>`;

  drawAvisos($('#avisos', root));
  $('#f-bkp', root).addEventListener('submit', async (ev) => {
    ev.preventDefault(); const b = $('button', ev.target); busy(b, true, 'Criptografando…');
    try {
      const salt = newSalt(), key = await deriveKEK(ev.target.pw.value, salt);
      const items = [...S.items.values()].map(({ _u, ...x }) => x);
      const box = await encryptJSON(key, { items, at: Date.now() }, 'backup:nossas-financas');
      const blob = new Blob([JSON.stringify({ app: 'nossas-financas', v: 1, salt, ...box })], { type: 'application/json' });
      const d = new Date(), aEl = document.createElement('a');
      aEl.href = URL.createObjectURL(blob); aEl.download = `backup-nossas-financas-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`; aEl.click();
      setTimeout(() => URL.revokeObjectURL(aEl.href), 1000); ev.target.reset(); toast(`Backup gerado com ${items.length} itens.`);
    } catch (e) { toast(errMsg(e)); }
    busy(b, false);
  });
  $('#f-rst', root).addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target, b = $('button', f); busy(b, true, 'Lendo…');
    try {
      const j = JSON.parse(await f.file.files[0].text());
      if (j.app !== 'nossas-financas') throw new Error('Esse arquivo não é um backup do app.');
      let data; try { data = await decryptJSON(await deriveKEK(f.pw.value, j.salt), j, 'backup:nossas-financas'); } catch { throw new Error('Senha do backup incorreta.'); }
      if (!confirm(`Restaurar ${data.items.length} itens do backup de ${new Date(data.at).toLocaleDateString('pt-BR')}? Itens iguais são substituídos pela versão do backup; o que foi criado depois continua.`)) { busy(b, false); return; }
      busy(b, true, 'Restaurando…');
      await saveMany(data.items, 'restaurou um backup'); toast('Backup restaurado!'); viewMain();
    } catch (e) { toast(errMsg(e), 5000); busy(b, false); }
  });
  $('#f-pw', root).addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = ev.target, b = $('button', f);
    if (f.n1.value !== f.n2.value) return toast('As novas senhas não conferem.');
    busy(b, true, 'Trocando…');
    const old = { ...S.mem };
    try {
      // confere a senha atual
      const kek = await deriveKEK(f.cur.value, S.mem.kek_salt);
      await decryptBytes(kek, JSON.parse(S.mem.wrapped_key), aadDK(S.hid, S.user.id));
    } catch { busy(b, false); return toast('Senha atual incorreta.'); }
    try {
      const mine = await wrapForMe(S.hid, S.dkRaw, f.n1.value);
      await S.be.setMyKey(S.hid, mine.kek_salt, mine.wrapped_key);
      try { await S.be.updatePassword(await authPassword(S.user.email, f.n1.value)); }
      catch (e) { await S.be.setMyKey(S.hid, old.kek_salt, old.wrapped_key); throw e; } // desfaz se o login não trocou
      S.mem = { ...S.mem, ...mine }; f.reset(); toast('Senha trocada! Use a nova a partir de agora.', 5000);
    } catch (e) { toast(errMsg(e), 5000); }
    busy(b, false);
  });

  $$('[data-theme-opt]', root).forEach(b => b.addEventListener('click', () => setTheme(b.dataset.themeOpt)));
  paintTheme();
  $('#f-names', root).addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await save({ ...(st.raw || { type: 'settings' }), people: st.people, p1: ev.target.p1.value.trim(), p2: ev.target.p2.value.trim() }, 'atualizou os nomes'); toast('Nomes salvos!'); } catch (e) { toast(errMsg(e)); }
  });
  $('#lock', root).addEventListener('click', lock);
  $('#logout', root).addEventListener('click', logout);
  $('#csv', root).addEventListener('click', exportCSV);
  $('#f-imp', root).addEventListener('submit', (ev) => doImport(ev, root));
  renderInvite($('#invite-card', root));
}

async function renderInvite(box) {
  let info;
  try { info = await S.be.householdInfo(S.hid); } catch (e) { box.innerHTML = `<h3>Convite para o seu par</h3><p class="muted">${esc(errMsg(e))}</p>`; return; }
  if (info.members >= 2) {
    box.innerHTML = `<h3>Convite para o seu par</h3><p>✅ Vocês dois já estão no cofre. Cada um entra com o próprio e-mail e senha.</p>`;
    return;
  }
  box.innerHTML = `<h3>Convite para o seu par</h3>
    <p class="muted">Gere um código e mande para seu par (de preferência pessoalmente ou por mensagem que some). Ele cria a conta dele com a senha dele e cola o código. O código só funciona uma vez.</p>
    ${info.invitePending ? '<p class="small">⏳ Já existe um convite gerado e ainda não usado. Gerar outro cancela o anterior.</p>' : ''}
    <button class="btn small" id="gen">Gerar código de convite</button>
    <div id="code-out"></div>`;
  $('#gen', box).addEventListener('click', async (ev) => {
    busy(ev.target, true, 'Gerando…');
    try {
      const secret = b64url(randomBytes(18));
      const wrap = await encryptBytes(await inviteKey(secret, S.hid), S.dkRaw, 'invite:' + S.hid);
      await S.be.setInvite(S.hid, JSON.stringify(wrap));
      const code = `${S.hid}.${secret}`;
      $('#code-out', box).innerHTML = `<div class="row"><code>${esc(code)}</code><button class="btn small ghost" id="cp">Copiar</button></div>`;
      $('#cp', box).addEventListener('click', async () => { try { await navigator.clipboard.writeText(code); toast('Código copiado!'); } catch { toast('Selecione e copie o código.'); } });
    } catch (e) { toast(errMsg(e)); }
    busy(ev.target, false);
  });
}

async function doImport(ev, root) {
  ev.preventDefault();
  const f = ev.target, b = $('button', f), file = f.file.files[0];
  if (!file) return;
  busy(b, true, 'Lendo planilha…');
  try {
    const res = await parsePlanilha(await file.arrayBuffer(), Number(f.year.value), nowMonth());
    const lines = res.items.filter(i => i.type === 'line'), cards = res.items.filter(i => i.kind === 'cartao');
    const nCards = cards.length ? res.items.filter(i => i.type === 'line' && i.group === cards[0].id).length : 0;
    const parts = [];
    if (f.orc.checked) parts.push(`${res.items.length - lines.length} categorias, ${lines.length} linhas (${nCards} cartões)`);
    if (f.cas.checked) parts.push(`${res.wishes.length} itens da lista de compras`);
    if (!parts.length) { busy(b, false); return toast('Marque o que deseja importar.'); }
    if (!confirm(`Encontrei: ${parts.join(' e ')}.\n\nIsso SUBSTITUI o que está no app hoje nessas partes. Continuar?`)) { busy(b, false); return; }
    busy(b, true, 'Criptografando e salvando…');
    const keepObra = (i) => i.sys || (i.type === 'group' && i.key === 'obra');
    // Cartões que já existem no app continuam os mesmos (mantêm gastos detalhados, limite e vencimento)
    const keep = new Set();
    if (f.orc.checked) {
      const nn = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const ng = res.items.find(i => i.type === 'group' && i.kind === 'cartao');
      const oldCards = model.cards;
      if (ng) {
        const newCards = res.items.filter(i => i.type === 'line' && i.group === ng.id);
        newCards.forEach(l => { const o = oldCards.find(c => nn(c.name) === nn(l.name)); if (o) { l.id = o.id; l.limit = o.limit; l.due = o.due; keep.add(o.id); } });
        oldCards.filter(c => !keep.has(c.id) && model.buysOf(c.id).length).forEach(c => { res.items.push({ ...c, group: ng.id }); keep.add(c.id); });
        res.items.filter(i => i.type === 'line' && i.group === ng.id).forEach(l => { const bs = model.buysOf(l.id); if (bs.length) Object.assign(l, cardWithSums(l, bs.flatMap(monthsOf), bs)); });
      } else if (oldCards.length) { keep.add(model.cardGroup.id); oldCards.forEach(c => keep.add(c.id)); }
    }
    const neu = [...(f.orc.checked ? res.items : []), ...(f.cas.checked ? res.wishes : [])];
    const neuIds = new Set(neu.map(i => i.id));
    const old = [...S.items.values()].filter(i => (f.orc.checked && (i.type === 'group' || i.type === 'line') && !keepObra(i) && !keep.has(i.id)) || (f.cas.checked && i.type === 'wish')).map(i => i.id).filter(id => !neuIds.has(id));
    await saveMany(neu, 'importou a planilha');
    await removeMany(old);
    $('#imp-msg', root).innerHTML = `<p class="ok">✅ Importado! Meses anteriores a ${mLabel(nowMonth())} foram marcados como pagos — ajuste no Orçamento se precisar.</p>
      ${res.warnings.length ? `<details class="warnbox"><summary>⚠️ ${res.warnings.length} aviso(s) sobre os cartões</summary><ul>${res.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}`;
    toast('Planilha importada!');
  } catch (e) { toast(errMsg(e), 5000); }
  busy(b, false);
}

function exportCSV() {
  const year = S.month.slice(0, 4);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const ms = MESES.map((_, i) => `${year}-${pad(i + 1)}`);
  const rows = [['Categoria', 'Item', ...MESES_LONGOS, 'Total']];
  model.groups.forEach(g => model.linesOf(g.id).forEach(l => {
    const vs = ms.map(m => val(l, m));
    rows.push([g.name, l.name, ...vs.map(num), num(vs.reduce((a, b) => a + b, 0))]);
  }));
  const ys = yearStats(model, year);
  rows.push([]); rows.push(['TOTAIS', 'Renda', ...ys.map(s => num(s.renda))]); rows.push(['', 'Despesas', ...ys.map(s => num(s.despesas))]);
  rows.push(['', 'Saldo do mês', ...ys.map(s => num(s.saldo))]); rows.push(['', 'Saldo acumulado', ...ys.map(s => num(s.acumulado))]);
  const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `orcamento-${year}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ================= auto-trancar e sincronizar ================= */
const AUTOLOCK_MS = 10 * 60 * 1000;
let lastActive = Date.now();
['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => (lastActive = Date.now()), { passive: true }));
setInterval(() => { if (S.dk && Date.now() - lastActive > AUTOLOCK_MS) { lock(); toast('Cofre trancado por inatividade.'); } }, 20000);

async function refresh() {
  if (!S.dk || !S.be?.remote || S.live) return;
  const a = document.activeElement;
  if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return; // não atrapalha quem está digitando
  try { await load(); scheduleRender(); } catch {}
}
document.addEventListener('visibilitychange', async () => {
  // ao voltar para o app (ex.: celular estava bloqueado), garante que está tudo atualizado
  if (document.hidden || !S.dk || !S.be?.remote || typing()) return;
  try { await load(); scheduleRender(); } catch {}
});
setInterval(() => { if (!document.hidden) refresh(); }, 30000);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

start();
