// Vault "last call" push alerts (v3.54).
// POST {mode:'cron'}  -> every 15 min from pg_cron: tell players who still have habits left at 9 PM campaign time.
// POST {mode:'test'}  -> with the player's own login token: send them one test alert.
// GET  ?key           -> the public push key (made on first run and kept in Supabase Vault).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const b64u = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let keys: { vapid_public: string; vapid_private: string } | null = null;
async function getKeys() {
  if (keys) return keys;
  let { data } = await db.rpc('push_keys');
  if (!data || !data.vapid_private) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    await db.rpc('push_keys_set', { p_public: pub, p_private: jwk.d });
    ({ data } = await db.rpc('push_keys'));   // re-read: another run may have won the race
  }
  keys = data;
  webpush.setVapidDetails('https://artemiojarredmartin-ship-it.github.io/vault/', keys!.vapid_public, keys!.vapid_private);
  return keys!;
}

type Sub = { endpoint: string; p256dh: string; auth: string };
async function send(subs: Sub[], msg: Record<string, unknown>) {
  let ok = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3 * 3600, urgency: 'high' });
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint);  // phone unsubscribed
      else console.error('push failed', code, String(e).slice(0, 200));
    }
  }
  return ok;
}

function lastCallText(titles: string[], league: string) {
  const n = titles.length;
  const list = n === 1 ? titles[0] : n === 2 ? `${titles[0]} and ${titles[1]}` : `${titles[0]}, ${titles[1]} and ${n - 2} more`;
  return { title: `Last call · ${league}`, body: `${list} still ${n === 1 ? 'needs' : 'need'} proof. The day closes at midnight.` };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const k = await getKeys();
    if (req.method === 'GET') return json({ key: k.vapid_public });
    const body = await req.json().catch(() => ({}));

    if (body.mode === 'test') {
      const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
      const { data: u } = await db.auth.getUser(jwt);
      if (!u || !u.user) return json({ error: 'sign in first' }, 401);
      const { data: subs } = await db.from('push_subs').select('endpoint,p256dh,auth').eq('user_id', u.user.id);
      const sent = await send(subs || [], { title: 'Vault alerts are on', body: 'You will get a last call at 9 PM when habits are still open.', url: './#/leagues', tag: 'vault-test' });
      return json({ sent });
    }

    if (body.mode === 'cron') {
      const { data: due, error } = await db.rpc('last_call_due');
      if (error) throw error;
      let sent = 0;
      for (const r of due || []) {
        // log first so a slow run or a second trigger never sends twice
        const { error: dup } = await db.from('push_log').insert({ user_id: r.user_id, league_id: r.league_id, day: r.day });
        if (dup) continue;
        sent += await send(r.subs || [], { ...lastCallText(r.left_titles, r.league_name), url: `./#/leagues/${r.league_id}/today`, tag: `last-call-${r.league_id}` });
      }
      return json({ due: (due || []).length, sent });
    }
    return json({ error: 'unknown mode' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
