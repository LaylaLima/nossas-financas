// Casa: enxoval com quantidade, orçamento por cômodo e lista da mudança. Só cálculos e listas genéricas.
import { r2 } from './data.js';
import { ENXOVAL, ROOMS, NOS, roomOf, norm } from './plano.js';

const n0 = (v) => Math.max(0, Number(v) || 0);
// "Toalhas de banho (4)" da lista antiga também vale como quantidade 4
export const baseName = (w) => String(w.name || '').replace(/\s*\(\d{1,2}\)$/, '');
export const qtyOf = (w) => Math.max(1, Math.round(n0(w.qty) || Number(/\((\d{1,2})\)$/.exec(w.name || '')?.[1]) || 1));
export const haveOf = (w) => (w.done ? qtyOf(w) : Math.min(n0(w.have), qtyOf(w) - 1));
// price = previsto para todas as unidades; spent = o que já foi pago (nos itens antigos, o preço do que foi comprado)
export const spentOf = (w) => (w.spent != null ? n0(w.spent) : w.done ? n0(w.price) : 0);
export const leftOf = (w) => (w.done ? 0 : r2(n0(w.price) * (qtyOf(w) - haveOf(w)) / qtyOf(w)));
export const totals = (ws) => ({ spent: r2(ws.reduce((s, w) => s + spentOf(w), 0)), left: r2(ws.reduce((s, w) => s + leftOf(w), 0)), done: ws.filter(w => w.done).length, n: ws.length, noPrice: ws.filter(w => !w.done && !n0(w.price)).length });
export function buy(w, k, paid) {
  const q = qtyOf(w), have = Math.min(q, haveOf(w) + Math.max(1, k)), done = have >= q;
  return { ...w, name: baseName(w), qty: q, have, done, spent: r2(spentOf(w) + n0(paid)) };
}
export const unbuy = (w) => ({ ...w, name: baseName(w), qty: qtyOf(w), have: 0, done: false, price: n0(w.price) || spentOf(w) || null, spent: 0 });

export function budget(wishes, tetos = {}) {
  const rows = [...ROOMS, ...NOS].map(([room, icon]) => { const t = totals(wishes.filter(w => roomOf(w) === room)), teto = n0(tetos[room]); return { room, icon, ...t, teto, over: teto ? r2(t.spent - teto) : 0, overPlan: teto ? r2(t.spent + t.left - teto) : 0 }; });
  const sum = (k) => r2(rows.reduce((s, x) => s + x[k], 0)), teto = sum('teto');
  // gastos de cômodo sem limite não entram na conta do limite
  const lim = rows.filter(x => x.teto), inLim = r2(lim.reduce((s, x) => s + x.spent, 0));
  return { rows, spent: sum('spent'), left: sum('left'), noPrice: sum('noPrice'), teto, inLim, free: r2(teto - inLim) };
}
// o que existe na lista pronta e ainda não está na de vocês
// (só compara o cômodo quando o mesmo nome aparece em dois, como a lixeira)
export const missing = (wishes) => {
  const k = (n) => norm(baseName({ name: n })), dup = (n) => ENXOVAL.filter(e => k(e.name) === n).length > 1;
  return ENXOVAL.filter(e => { const n = k(e.name); return !wishes.some(w => k(w.name) === n && (!dup(n) || roomOf(w) === e.room)); });
};
export const toWish = (e) => ({ type: 'wish', novo: true, list: 'itens', room: e.room, name: e.name, pri: e.pri, note: e.note, mini: e.mini, qty: e.qty, have: e.tem ? e.qty : 0, price: null, spent: 0, link: '', done: e.tem, order: e.order });

export const MUDANCA = {
  'Antes de alugar': ['Somar aluguel, condomínio, IPTU, água e luz e ver se cabe na renda', 'Visitar de dia e de noite', 'Testar torneiras, descarga, chuveiro e tomadas', 'Procurar infiltração, mofo e rachadura', 'Ler no contrato: prazo, reajuste, multa e garantia', 'Medir as portas, o quarto e o lugar da geladeira', 'Ver se a tomada é 110 ou 220 V antes de comprar aparelhos'],
  'Quando pegar as chaves': ['Fazer a vistoria com fotos e vídeos, com a casa vazia', 'Guardar uma cópia assinada do contrato e da vistoria', 'Anotar os números dos medidores de água e luz', 'Passar luz e água para o nome de vocês', 'Agendar a internet', 'Fazer cópia das chaves'],
  'Semana da mudança': ['Pedir 3 orçamentos de frete', 'Juntar caixas, jornal e fita', 'Escrever o cômodo em cada caixa', 'Limpar a casa antes de levar as coisas', 'Descongelar a geladeira, se for usada', 'Comprar o botijão e marcar a entrega'],
  'Caixa do primeiro dia': ['Documentos, chaves e carregadores', 'Papel higiênico, sabonete e toalhas', 'Lençol e travesseiros', 'Lâmpada, extensão e tesoura', 'Água, lanche e copos', 'Remédios de uso diário', 'Produtos de limpeza e saco de lixo'],
  'Depois de mudar': ['Testar o gás com água e sabão, nunca com fogo', 'Combinar com o dono a troca do segredo da fechadura', 'Avisar o endereço novo ao banco e ao trabalho', 'Mandar por escrito ao dono qualquer defeito que aparecer', 'Conferir a primeira conta de água e de luz']
};

// Consumo e conserto: fora do enxoval, para lembrar no mercado
export const MERCADO = {
  'Limpeza': ['Detergente e esponja', 'Sabão para roupa', 'Amaciante', 'Multiuso', 'Água sanitária', 'Desinfetante', 'Sacos de lixo'],
  'Banheiro': ['Papel higiênico', 'Sabonete', 'Pasta de dente', 'Xampu'],
  'Cozinha': ['Papel-toalha', 'Papel-alumínio e plástico filme', 'Fósforo'],
  'Ter em casa': ['Lâmpadas', 'Pilhas', 'Vela ou lanterna', 'Linha e agulha', 'Fita adesiva e cola', 'Curativos e termômetro', 'Ferramentas básicas', 'Adaptador de tomada']
};
