// Napi titkosított biztonsági mentés a Supabase "records" táblából.
// Titkok (GitHub → Settings → Secrets and variables → Actions):
//   BACKUP_EMAIL, BACKUP_PASSWORD – egy csak olvasási (Megtekintő) jogú felhasználó belépési adatai
//   BACKUP_KEY – a mentés titkosító jelszava (ezzel lehet visszatölteni)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { webcrypto as wc } from 'node:crypto';

const cfg = readFileSync('config.js', 'utf8');
const pick = k => (cfg.match(new RegExp(k + '\\s*:\\s*"([^"]+)"')) || [])[1];
const URL = pick('supabaseUrl'), ANON = pick('supabaseAnonKey');
const { BACKUP_EMAIL: EMAIL, BACKUP_PASSWORD: PASS, BACKUP_KEY: KEY } = process.env;
const die = m => { console.log('::error::' + m); process.exit(1); };
if (!URL || !ANON) die('A config.js-ben nincs Supabase cím vagy kulcs.');
if (!EMAIL || !PASS || !KEY) die('Hiányzó GitHub titok: BACKUP_EMAIL, BACKUP_PASSWORD és BACKUP_KEY kell.');

const lr = await fetch(URL + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASS }) });
const lj = await lr.json().catch(() => ({}));
if (!lr.ok || !lj.access_token) die('A mentő felhasználó nem tudott belépni (HTTP ' + lr.status + '). Ellenőrizd a BACKUP_EMAIL / BACKUP_PASSWORD titkot.');

const records = [];
for (let from = 0; ; from += 1000) {
  const r = await fetch(URL + '/rest/v1/records?select=collection,id,data&order=collection.asc,id.asc', { headers: { apikey: ANON, Authorization: 'Bearer ' + lj.access_token, Range: from + '-' + (from + 999), 'Range-Unit': 'items' } });
  if (!r.ok) die('Lekérdezési hiba: HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const rows = await r.json();
  records.push(...rows);
  if (rows.length < 1000) break;
}
if (!records.length) die('A mentés üres lett – lehet, hogy a mentő felhasználónak nincs olvasási joga.');

const cnt = {};
for (const x of records) cnt[x.collection] = (cnt[x.collection] || 0) + 1;
const now = new Date();
const plain = new TextEncoder().encode(JSON.stringify({ format: 'repter-admin-export', version: 1, kind: 'all', exported: now.toISOString(), source: 'github-actions', records }));

const salt = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12)), iter = 250000;
const base = await wc.subtle.importKey('raw', new TextEncoder().encode(KEY), 'PBKDF2', false, ['deriveKey']);
const key = await wc.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = new Uint8Array(await wc.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
const b64 = u => Buffer.from(u).toString('base64');

const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Budapest' }).format(now);
mkdirSync('mentes', { recursive: true });
const name = 'mentes/lhfm-mentes_' + day + '.lhfm';
writeFileSync(name, JSON.stringify({ format: 'lhfm-enc', v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter, salt: b64(salt), iv: b64(iv), created: now.toISOString(), counts: cnt, data: b64(ct) }));
console.log('Mentés kész: ' + records.length + ' tétel ' + JSON.stringify(cnt));
writeFileSync(process.env.GITHUB_OUTPUT || '/dev/null', 'day=' + day + '\n', { flag: 'a' });
