// AVISOS NO CELULAR, passo 2: Supabase > Edge Functions > nova função pelo editor, com o nome  avisos
// Apague o exemplo, cole tudo e publique (Deploy). Manda um "toque" e, quando o celular pergunta, devolve o resumo do casal.
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const txt = (o: unknown) => b64(new TextEncoder().encode(JSON.stringify(o)));
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
// só entrega em serviços de notificação conhecidos
const HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

async function config() {
  const get = async () => { const { data, error } = await db.from('push_config').select('cron_secret,vapid').eq('id', 1).single(); if (error) throw error; return data; };
  let c = await get();
  if (!c.vapid) { // primeira vez: cria as chaves
    const k = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']) as CryptoKeyPair;
    const vapid = { pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
    await db.from('push_config').update({ vapid }).eq('id', 1).is('vapid', null);
    c = await get();
  }
  return c;
}

async function send(rows: { endpoint: string }[], vapid: { pub: string; jwk: JsonWebKey }) {
  const key = await crypto.subtle.importKey('jwk', vapid.jwk, EC, false, ['sign']);
  let ok = 0;
  await Promise.all(rows.map(async ({ endpoint }) => {
    try {
      const u = new URL(endpoint);
      if (u.protocol !== 'https:' || !HOSTS.some(h => h.test(u.hostname))) return;
      const head = `${txt({ typ: 'JWT', alg: 'ES256' })}.${txt({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://laylalima.github.io/nossas-financas/' })}`;
      const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head));
      const r = await fetch(endpoint, { method: 'POST', headers: { Authorization: `vapid t=${head}.${b64(sig)}, k=${vapid.pub}`, TTL: '14400', Urgency: 'high' } });
      if (r.ok) ok++;
      else if (r.status === 404 || r.status === 410) await db.from('push_subs').delete().eq('endpoint', endpoint); // aparelho saiu
      else console.error('envio', r.status, await r.text());
    } catch (e) { console.error('envio', String(e)); }
  }));
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({})), c = await config();
    if (body.op === 'cron') {
      if (req.headers.get('x-cron') !== c.cron_secret) return json({ error: 'não autorizado' }, 401);
      const { data, error } = await db.from('push_subs').select('endpoint').eq(body.slot === 'sexta' ? 'sexta' : 'manha', true);
      if (error) throw error;
      return json({ enviados: await send(data, c.vapid) });
    }
    if (body.op === 'resumo') { // o endereço do aparelho é secreto e serve de senha
      const { data: s } = await db.from('push_subs').select('user_id').eq('endpoint', String(body.endpoint)).maybeSingle();
      if (!s) return json({ error: 'aparelho desconhecido' }, 401);
      const { data: m } = await db.from('members').select('household_id').eq('user_id', s.user_id).limit(1).maybeSingle();
      const { data: r } = m ? await db.from('push_resumo').select('dados').eq('household_id', m.household_id).maybeSingle() : { data: null };
      return json({ dados: r?.dados || null });
    }
    const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') || '').replace(/^Bearer /i, ''));
    if (!user) return json({ error: 'entre no app' }, 401);
    if (body.op === 'key') return json({ key: c.vapid.pub });
    if (body.op === 'test') {
      const { data, error } = await db.from('push_subs').select('endpoint').eq('user_id', user.id).eq('endpoint', String(body.endpoint));
      if (error) throw error;
      return json({ enviados: await send(data, c.vapid) });
    }
    return json({ error: 'pedido desconhecido' }, 400);
  } catch (e) { console.error(e); return json({ error: 'erro no envio' }, 500); }
});
