#!/usr/bin/env node
// Privacy-safe usage counts (docs/USAGE_COUNTS.md): the feature list in its
// three places, the rules in src/lib/usage-core.ts run against stand-ins
// (what is kept, when it is sent, whose it is, what happens when it cannot
// be sent), the app-facing src/lib/usage.ts over a fake Supabase, the staff
// report mapping, and the shape of the migration.
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(repoRoot, 'node_modules', '.cache', 'usage-test');
const require = createRequire(import.meta.url);
const ts = require(path.join(repoRoot, 'node_modules', 'typescript'));
mkdirSync(tmpDir, { recursive: true });

const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
function transpile(rel, out, rewrite = (js) => js) {
  const js = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021, esModuleInterop: true },
  }).outputText;
  writeFileSync(path.join(tmpDir, out), rewrite(js));
}

transpile('src/lib/usage-features.ts', 'usage-features.js');
transpile('src/lib/usage-core.ts', 'usage-core.js');
transpile('src/lib/usage-report.ts', 'usage-report.js');
const features = require(path.join(tmpDir, 'usage-features.js'));
const core = require(path.join(tmpDir, 'usage-core.js'));
const report = require(path.join(tmpDir, 'usage-report.js'));

const migration = read('supabase/migrations/20261128120000_usage_counts.sql');
const pgtap = read('supabase/tests/usage_counts_test.sql');
const doc = read('docs/USAGE_COUNTS.md');
const usageSource = read('src/lib/usage.ts');
const coreSource = read('src/lib/usage-core.ts');
const panelSource = read('src/lib/UsagePanel.tsx');
const reportSource = read('src/lib/usage-report.ts');

// ─── 1. One feature list, in three places ───────────────────────────────────
const APP = [...features.APP_USAGE_FEATURES];
const SERVER = [...features.SERVER_USAGE_FEATURES];
const ALL = [...features.USAGE_FEATURES];
assert.equal(ALL.length, 37, '37 feature keys');
assert.equal(new Set(ALL).size, ALL.length, 'each key once');
for (const key of ALL) assert.match(key, /^[a-z][a-z0-9_]{2,39}$/, `${key}: short lowercase snake_case (the database checks the same pattern)`);
assert.deepEqual(SERVER, ['assessment_received'], 'one key is counted by the server only');
assert.deepEqual(Object.keys(features.USAGE_FEATURE_LABELS).sort(), [...ALL].sort(), 'every key has plain words for the staff panel');
assert.equal(features.usageFeatureLabel('lead_created'), 'Leads taken');
assert.equal(features.usageFeatureLabel('a_newer_key'), 'a newer key', 'a key from a newer build still reads');
assert.equal(features.isUsageFeature('lead_created'), true);
assert.equal(features.isUsageFeature('assessment_received'), false, 'the app may not count a server-only key');
assert.equal(features.isUsageFeature('Sarah called about Jake'), false);
assert.equal(features.isUsageFeature('__proto__'), false);
assert.equal(features.isUsageFeature('toString'), false);

// The database's allow-list (the INSERT in the migration) holds the same keys.
const seedBlock = migration.slice(migration.indexOf('INSERT INTO public.usage_features (feature, source) VALUES'), migration.indexOf('ON CONFLICT (feature) DO UPDATE SET source = EXCLUDED.source'));
const seeded = [...seedBlock.matchAll(/\('([a-z0-9_]+)', '(app|server)'\)/g)].map((match) => [match[1], match[2]]);
assert.deepEqual(seeded.filter(([, source]) => source === 'app').map(([key]) => key), APP, 'the migration seeds the app keys, in the same order');
assert.deepEqual(seeded.filter(([, source]) => source === 'server').map(([key]) => key), SERVER, 'and the server-only key');
assert.equal(seeded.length, ALL.length);
// ...and so does the list the pgTAP test compares the table with.
const tapBlock = pgtap.slice(pgtap.indexOf('FROM unnest(ARRAY['), pgtap.indexOf(']) k),'));
assert.deepEqual([...tapBlock.matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]), APP, 'the pgTAP test checks the table against the same keys');
assert.match(pgtap, /WHERE source = 'server'\),\s*ARRAY\['assessment_received'\]/);
// ...and the docs name each one, in the feature table and in Wiring.
for (const key of ALL) {
  const mentions = doc.split(`\`${key}\``).length - 1;
  assert.ok(mentions >= 2, `docs/USAGE_COUNTS.md lists ${key} in the feature list and in Wiring (found ${mentions})`);
}

// ─── 2. The migration's shape ───────────────────────────────────────────────
assert.doesNotMatch(migration, /[^\x00-\x7F]/, 'ASCII only');
assert.ok(!migration.includes('\\'), 'no backslashes');
assert.match(migration, /^BEGIN;$/m);
assert.match(migration, /^COMMIT;\s*$/m);
assert.equal(migration.match(/^BEGIN;$/gm).length, 1, 'one transaction');
{
  // Statements end at a line-ending semicolon outside a $$ body.
  const statements = [];
  let current = '';
  let inBody = false;
  for (const line of migration.split('\n')) {
    current += `${line}\n`;
    for (const _ of line.matchAll(/\$(?:do)?\$/g)) inBody = !inBody;
    if (!inBody && line.trimEnd().endsWith(';')) { statements.push(current); current = ''; }
    if (line.trim().startsWith('--')) assert.ok(!line.includes(';'), `no semicolon in a comment: ${line}`);
  }
  assert.ok(statements.length > 20);
  for (const statement of statements) assert.ok(statement.length < 3700, `a statement of ${statement.length} characters is too long to paste`);
}
assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.usage_counts \(\s*org_id uuid NOT NULL REFERENCES public\.orgs\(id\) ON DELETE CASCADE,\s*day date NOT NULL,\s*feature text NOT NULL REFERENCES public\.usage_features\(feature\) ON UPDATE CASCADE,\s*count integer NOT NULL CHECK \(count BETWEEN 1 AND 5000\),\s*updated_at timestamptz NOT NULL DEFAULT now\(\),\s*PRIMARY KEY \(org_id, day, feature\)\s*\);/, 'a workspace, a day, a listed feature and a number: nothing else');
for (const table of ['usage_counts', 'usage_features']) {
  assert.ok(migration.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`), `${table}: row level security on`);
  assert.ok(migration.includes(`REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated, service_role;`), `${table}: closed to every client role`);
}
assert.doesNotMatch(migration, /GRANT (?!EXECUTE)/, 'no table is granted to anyone');
assert.doesNotMatch(migration, /CREATE POLICY/, 'and no policy opens one');
assert.deepEqual(
  [...migration.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\(/g)].map((match) => match[1]).sort(),
  ['count_use', 'usage_by_practice', 'usage_totals'],
  'clients may call only these three',
);
for (const name of ['usage_by_practice', 'usage_totals']) {
  const body = migration.slice(migration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`), migration.indexOf(`GRANT EXECUTE ON FUNCTION public.${name}(`));
  assert.match(body, /IF auth\.uid\(\) IS NULL OR NOT public\.is_platform_admin\(\) THEN\s*RAISE EXCEPTION 'Only platform admins can read usage counts' USING ERRCODE = '42501';/, `${name} is for platform admins, as the other staff queues`);
}
{
  const body = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.count_use('), migration.indexOf('GRANT EXECUTE ON FUNCTION public.count_use('));
  assert.match(body, /v_user uuid := auth\.uid\(\);/);
  assert.match(body, /IF p_user IS DISTINCT FROM v_user THEN\s*RAISE EXCEPTION 'These counts are for another account' USING ERRCODE = '42501';/, 'counts kept for another account are refused');
  assert.match(body, /SELECT m\.org_id INTO v_org FROM public\.org_members m WHERE m\.user_id = v_user;/, 'the workspace is the caller\'s own, read on the server');
  assert.doesNotMatch(body, /p_org|p_day|p_date/, 'the app names neither a workspace nor a day');
  assert.match(body, /JOIN public\.usage_features f ON f\.feature = e\.key AND f\.source = 'app'/, 'only listed app keys');
  assert.match(body, /least\(s\.n, 500\)::integer/, 'at most 500 per feature per call');
  assert.match(body, /SET count = least\(u\.count \+ EXCLUDED\.count, 5000\)/, 'at most 5,000 per feature per day');
  assert.match(body, /public\.usage_today\(\)/, 'for the server\'s day');
}
assert.match(migration, /SELECT \(now\(\) AT TIME ZONE 'UTC'\)::date/, 'the day is the server\'s date in UTC');
assert.match(migration, /DELETE FROM public\.usage_counts WHERE day < public\.usage_today\(\) - 400;/, 'kept 400 days');
assert.match(migration, /IF EXISTS \(SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'\) THEN\s*IF EXISTS \(SELECT 1 FROM cron\.job WHERE jobname = 'referralfit-usage-counts-prune-daily'\) THEN\s*PERFORM cron\.unschedule\('referralfit-usage-counts-prune-daily'\);\s*END IF;\s*PERFORM cron\.schedule\('referralfit-usage-counts-prune-daily', '55 3 \* \* \*', 'SELECT public\.usage_counts_prune\(\)'\);/, 'the repo\'s cron pattern: skipped without pg_cron, unschedule then schedule');
assert.match(migration, /EXCEPTION WHEN OTHERS THEN\s*NULL;/, 'the server-side count never stops a family\'s submit');

// ─── 3. The rules (src/lib/usage-core.ts) over stand-ins ────────────────────
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const DAY_MS = 86_400_000;
const NETWORK = { message: 'TypeError: Network request failed', code: '' };

function world({ storage = new Map(), start = Date.parse('2026-11-28T15:00:00Z') } = {}) {
  const w = {
    storage,
    now: start,
    timers: [],
    session: null,
    sends: [],
    sendError: null,
    sendGate: null,
    storageFails: false,
    seq: 0,
  };
  w.deps = {
    now: () => w.now,
    storage: {
      async getItem(key) { if (w.storageFails) throw new Error('disk'); return storage.has(key) ? storage.get(key) : null; },
      async setItem(key, value) { if (w.storageFails) throw new Error('disk'); storage.set(key, String(value)); },
      async removeItem(key) { if (w.storageFails) throw new Error('disk'); storage.delete(key); },
    },
    signedInUserId: async () => w.session,
    send: async (userId, counts) => {
      w.sends.push({ userId, counts: { ...counts }, stored: storage.get(core.usageKey(userId)) ?? null });
      if (w.sendGate) await w.sendGate;
      if (w.sendError instanceof Error) throw w.sendError;
      return w.sendError;
    },
    setTimer: (fn, ms) => { const timer = { fn, at: w.now + ms, id: ++w.seq }; w.timers.push(timer); return timer; },
    clearTimer: (timer) => { w.timers = w.timers.filter((item) => item !== timer); },
  };
  w.counter = core.createUsageCounter(w.deps);
  // Move the clock, running each timer when it comes due.
  w.advance = async (ms) => {
    const end = w.now + ms;
    await w.counter.idle();
    for (;;) {
      const due = w.timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      w.timers = w.timers.filter((timer) => timer !== due);
      w.now = Math.max(w.now, due.at);
      due.fn();
      await w.counter.idle();
    }
    w.now = end;
    await w.counter.idle();
  };
  w.stored = (userId) => core.parseStoredUsage(storage.get(core.usageKey(userId)) ?? null, userId);
  return w;
}

assert.equal(core.usageKey(U1.toUpperCase()), `referralfit-usage-v1:${U1}`, 'one key per account, lowercased');
assert.equal(core.FLUSH_INTERVAL_MS, 30_000);
assert.equal(core.MAX_UNSENT_PER_FEATURE, 500, 'the most kept per feature is the most the server takes per call');
assert.equal(core.utcDay(Date.parse('2026-11-28T23:59:59-08:00')), '2026-11-29', 'days are the server\'s (UTC)');

// Nobody signed in: nothing is counted, kept or sent.
{
  const w = world();
  w.counter.countUse('lead_created');
  w.counter.noteAppOpened();
  await w.counter.flush();
  await w.advance(120_000);
  assert.deepEqual(w.counter.pending(), {});
  assert.equal(w.sends.length, 0);
  assert.equal(w.storage.size, 0, 'nothing written for nobody');
}

// The everyday path: batched, sent after 30 seconds, as the account signed in.
{
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1.toUpperCase());
  await w.counter.idle();
  assert.deepEqual(w.counter.pending(), { app_opened: 1 }, 'the day\'s first open is counted');
  w.counter.countUse('lead_created');
  w.counter.countUse('lead_created', 2);
  w.counter.countUse('match_saved', 1.9);
  // None of these counts, and none throws.
  for (const bad of ['Sarah called about Jake', 'assessment_received', '', null, undefined, 7, {}, '__proto__', 'LEAD_CREATED']) {
    assert.doesNotThrow(() => w.counter.countUse(bad));
  }
  for (const n of [0, -3, NaN, Infinity, '4', null, {}, 0.5]) assert.doesNotThrow(() => w.counter.countUse('case_created', n));
  assert.deepEqual(w.counter.pending(), { app_opened: 1, lead_created: 3, match_saved: 1 }, 'only listed keys and whole numbers of 1 or more');
  assert.equal(w.sends.length, 0, 'counting sends nothing by itself');
  await w.advance(core.PERSIST_DELAY_MS);
  assert.deepEqual(w.stored(U1), { counts: { app_opened: 1, lead_created: 3, match_saved: 1 }, openedDay: '2026-11-28' }, 'kept on the device meanwhile');
  assert.deepEqual(Object.keys(JSON.parse(w.storage.get(core.usageKey(U1)))).sort(), ['counts', 'openedDay', 'userId', 'version'], 'the device copy is counts, a day and the account id: nothing else');
  await w.advance(core.FLUSH_INTERVAL_MS - core.PERSIST_DELAY_MS - 1);
  assert.equal(w.sends.length, 0, 'not before 30 seconds');
  await w.advance(1);
  assert.equal(w.sends.length, 1, 'one call for the batch');
  assert.deepEqual(w.sends[0], {
    userId: U1,
    counts: { app_opened: 1, lead_created: 3, match_saved: 1 },
    stored: core.serializeStoredUsage(U1, { counts: {}, openedDay: '2026-11-28' }),
  }, 'sent as the account it was counted for; off the device copy before the request goes (at most once)');
  assert.deepEqual(w.counter.pending(), {});
  assert.deepEqual(w.stored(U1), { counts: {}, openedDay: '2026-11-28' });
  await w.advance(10 * 60_000);
  assert.equal(w.sends.length, 1, 'nothing to send, nothing sent: no polling');
  assert.equal(w.timers.length, 0, 'and no timer left running');
  // Opened again the same day: not counted again. The next day: once more.
  w.counter.noteAppOpened();
  await w.counter.idle();
  assert.deepEqual(w.counter.pending(), {}, 'once per device per day');
  await w.advance(DAY_MS);
  w.counter.noteAppOpened();
  w.counter.noteAppOpened();
  await w.counter.idle();
  assert.deepEqual(w.counter.pending(), { app_opened: 1 });
}

// A count can never grow without limit on the device.
{
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1);
  for (let i = 0; i < 2000; i += 1) w.counter.countUse('explain_opened');
  w.counter.countUse('directory_viewed', 1e12);
  assert.deepEqual([w.counter.pending().explain_opened, w.counter.pending().directory_viewed], [500, 500]);
  await w.advance(core.PERSIST_DELAY_MS);
  assert.ok(w.storage.get(core.usageKey(U1)).length < 2000, 'the device copy stays tiny');
  assert.equal(w.storage.size, 1, 'one key per account');
}

// No connection: kept, on the device too, and sent later with what was counted meanwhile.
{
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1);
  w.counter.countUse('packet_shared');
  w.sendError = NETWORK;
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.equal(w.sends.length, 1);
  assert.deepEqual(w.counter.pending(), { app_opened: 1, packet_shared: 1 }, 'not taken: still waiting');
  assert.deepEqual(w.stored(U1).counts, { app_opened: 1, packet_shared: 1 }, 'and back on the device');
  w.counter.countUse('packet_shared');
  await w.advance(core.FLUSH_INTERVAL_MS - 1);
  assert.equal(w.sends.length, 1, 'not retried before 30 seconds');
  // The app is closed and opened again while still offline.
  const again = world({ storage: w.storage, start: w.now + 60_000 });
  again.session = U1;
  again.sendError = null;
  again.counter.setAccount(U1);
  again.counter.countUse('referral_logged');
  await again.advance(core.FLUSH_INTERVAL_MS);
  assert.deepEqual(again.sends.map((send) => send.counts), [{ app_opened: 1, packet_shared: 2, referral_logged: 1 }], 'what a previous run left unsent goes with the next batch, once');
  // A send that throws instead of answering is the same as no connection.
  const thrower = world();
  thrower.session = U1;
  thrower.counter.setAccount(U1);
  thrower.sendError = new Error('boom');
  await assert.doesNotReject(thrower.advance(core.FLUSH_INTERVAL_MS));
  assert.deepEqual(thrower.counter.pending(), { app_opened: 1 });
}

// Counted while a send is in the air: not lost, not sent twice.
{
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1);
  w.counter.countUse('vob_requested');
  let release;
  w.sendGate = new Promise((resolve) => { release = resolve; });
  const flushing = w.counter.flush();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(w.sends.length, 1);
  w.counter.countUse('vob_requested');
  assert.equal(w.counter.flush(), w.counter.flush(), 'one send at a time');
  release();
  await flushing;
  assert.deepEqual(w.counter.pending(), { vob_requested: 1 }, 'the one counted meanwhile waits for the next batch');
  w.sendGate = null;
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.deepEqual(w.sends.map((send) => send.counts), [{ app_opened: 1, vob_requested: 1 }, { vob_requested: 1 }]);
}

// The server has no count_use yet: dropped, nothing kept, asked again after ten minutes.
for (const code of ['PGRST202', '42883']) {
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1);
  w.counter.countUse('lead_created');
  w.sendError = { code, message: 'Could not find the function public.count_use' };
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.equal(w.sends.length, 1);
  assert.deepEqual(w.counter.pending(), {}, `${code}: dropped`);
  assert.equal(w.storage.size, 0, 'nothing kept on the device for a server that cannot take it');
  w.counter.countUse('lead_created');
  w.counter.noteAppOpened();
  await w.advance(core.MISSING_RECHECK_MS - 1);
  w.counter.countUse('lead_created');
  assert.deepEqual(w.counter.pending(), {}, 'and nothing is counted while it is known to be missing');
  assert.equal(w.sends.length, 1, 'nor sent');
  assert.equal(w.storage.size, 0);
  // Ten minutes on the migration has been applied.
  await w.advance(1);
  w.sendError = null;
  w.counter.countUse('lead_created');
  w.counter.noteAppOpened();
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.deepEqual(w.sends[1].counts, { app_opened: 1, lead_created: 1 }, 'counting starts once the function is there (and the day\'s open is counted then)');
}

// The server refuses (another account, a signed-out token): kept, and not hammered.
{
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1);
  w.counter.countUse('handoff_sent');
  w.sendError = { code: '42501', message: 'These counts are for another account' };
  await w.advance(core.FLUSH_INTERVAL_MS);
  await w.advance(core.REFUSED_WAIT_MS - 1);
  assert.equal(w.sends.length, 1, 'no retry for ten minutes after a refusal');
  assert.deepEqual(w.stored(U1).counts, { app_opened: 1, handoff_sent: 1 });
  w.sendError = null;
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.equal(w.sends.length, 2);
  assert.equal(core.isServerRefusal({ code: '42501' }), true);
  assert.equal(core.isServerRefusal({ code: 'PGRST202' }), false);
  assert.equal(core.isServerRefusal(NETWORK), false);
}

// One account's counts are never sent under another.
{
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1);
  w.counter.countUse('lead_created', 4);
  w.sendError = NETWORK; // U1 goes offline, then signs out with counts unsent
  await w.counter.flush();
  w.counter.setAccount(null);
  await w.counter.idle();
  w.counter.countUse('lead_created', 50); // signed out: dropped
  assert.deepEqual(w.counter.pending(), {});
  assert.deepEqual(w.stored(U1).counts, { app_opened: 1, lead_created: 4 }, 'U1\'s unsent counts wait under U1\'s key');
  // U2 signs in on the same device.
  w.sendError = null;
  w.session = U2;
  w.counter.setAccount(U2);
  w.counter.countUse('case_created');
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.deepEqual(w.sends.slice(1), [{ userId: U2, counts: { app_opened: 1, case_created: 1 }, stored: core.serializeStoredUsage(U2, { counts: {}, openedDay: '2026-11-28' }) }], 'U2 sends only what U2 did');
  assert.deepEqual(w.stored(U1).counts, { app_opened: 1, lead_created: 4 }, 'U1\'s are untouched');
  // The app still thinks U2 while the session on the device is already U1's
  // (a link switched accounts): nothing goes until the app catches up.
  w.counter.countUse('case_created');
  w.session = U1;
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.equal(w.sends.length, 2, 'not sent while another account is the one signed in');
  assert.deepEqual(w.counter.pending(), { case_created: 1 });
  // ...and no session at all (signed out elsewhere): the same.
  w.session = null;
  await w.advance(core.FLUSH_INTERVAL_MS);
  assert.equal(w.sends.length, 2);
  // The app catches up: U1 is back, and U1's old counts go as U1.
  w.session = U1;
  w.counter.setAccount(U1);
  await w.counter.flush();
  await w.counter.idle();
  assert.deepEqual(w.sends[2].userId, U1);
  assert.deepEqual(w.sends[2].counts, { app_opened: 1, lead_created: 4 }, 'exactly U1\'s, with none of U2\'s');
  assert.deepEqual(w.stored(U2).counts, { case_created: 1 }, 'U2\'s wait under U2\'s key');
  for (const send of w.sends) assert.deepEqual(Object.keys(send).sort(), ['counts', 'stored', 'userId']);
}

// A copy stored for another account under this key, or damaged, reads as nothing.
{
  const storage = new Map([[core.usageKey(U1), core.serializeStoredUsage(U2, { counts: { lead_created: 9 }, openedDay: '2026-11-28' })]]);
  assert.deepEqual(core.parseStoredUsage(storage.get(core.usageKey(U1)), U1), { counts: {}, openedDay: '' });
  assert.deepEqual(core.parseStoredUsage('not json', U1), { counts: {}, openedDay: '' });
  assert.deepEqual(core.parseStoredUsage('[]', U1), { counts: {}, openedDay: '' });
  assert.deepEqual(core.parseStoredUsage(JSON.stringify({ version: 2, userId: U1, counts: { lead_created: 1 } }), U1), { counts: {}, openedDay: '' });
  assert.deepEqual(
    core.parseStoredUsage(JSON.stringify({ version: 1, userId: U1.toUpperCase(), openedDay: 'yesterday', counts: { lead_created: 2, 'Jake R.': 3, match_saved: -1, case_created: 1e9, assessment_received: 4, note: 'called mom' } }), U1),
    { counts: { lead_created: 2, case_created: 500 }, openedDay: '' },
    'only listed keys and capped whole numbers are read back',
  );
  assert.deepEqual(core.cleanCounts([1, 2]), {});
  assert.deepEqual(core.addCounts({ lead_created: 400 }, { lead_created: 400, case_created: 1 }), { lead_created: 500, case_created: 1 });
}

// To the background: written to the device, then sent at once.
{
  const w = world();
  w.session = U1;
  w.counter.setAccount(U1);
  w.counter.countUse('day_review_run');
  await w.counter.toBackground();
  assert.deepEqual(w.sends.map((send) => send.counts), [{ app_opened: 1, day_review_run: 1 }]);
  assert.deepEqual(w.counter.pending(), {});
  await w.advance(core.FLUSH_INTERVAL_MS * 4);
  assert.equal(w.sends.length, 1, 'and not again');
}

// A device that cannot store: counting and sending still work, nothing throws.
{
  const w = world();
  w.storageFails = true;
  w.session = U1;
  assert.doesNotThrow(() => w.counter.setAccount(U1));
  assert.doesNotThrow(() => w.counter.countUse('outcome_logged'));
  await assert.doesNotReject(w.advance(core.FLUSH_INTERVAL_MS));
  assert.deepEqual(w.sends.map((send) => send.counts), [{ app_opened: 1, outcome_logged: 1 }]);
  await assert.doesNotReject(w.counter.toBackground());
}

// ─── 4. src/lib/usage.ts over a fake Supabase, AsyncStorage and AppState ────
const fake = { rpc: [], rpcResult: { error: null }, rpcHang: false, session: null, offline: false, identityOptions: [], listeners: [], storage: new Map() };
globalThis.__usageTestFake = fake;
writeFileSync(path.join(tmpDir, 'react-native.js'), `
const f = globalThis.__usageTestFake;
module.exports = { AppState: { addEventListener(type, fn) { f.listeners.push({ type, fn }); return { remove() {} }; } } };
`);
writeFileSync(path.join(tmpDir, 'async-storage.js'), `
const f = globalThis.__usageTestFake;
const api = {
  async getItem(k) { return f.storage.has(k) ? f.storage.get(k) : null; },
  async setItem(k, v) { f.storage.set(k, String(v)); },
  async removeItem(k) { f.storage.delete(k); },
};
module.exports = api; module.exports.default = api; module.exports.__esModule = true;
`);
writeFileSync(path.join(tmpDir, 'supabase.js'), `
const f = globalThis.__usageTestFake;
exports.supabase = {
  rpc(name, args) { f.rpc.push({ name, args }); if (f.rpcThrows) throw new Error('boom'); return f.rpcHang ? new Promise(() => {}) : Promise.resolve(f.rpcResult); },
};
`);
writeFileSync(path.join(tmpDir, 'auth-session.js'), `
const f = globalThis.__usageTestFake;
exports.currentAuthSessionIdentity = async (options) => {
  f.identityOptions.push(options);
  return f.session ? { userId: f.session, sessionId: 's1', offline: f.offline } : null;
};
`);
transpile('src/lib/usage.ts', 'usage.js', (js) => js
  .replace('require("./auth-session")', 'require("./auth-session.js")')
  .replace('require("@react-native-async-storage/async-storage")', 'require("./async-storage.js")')
  .replace('require("react-native")', 'require("./react-native.js")')
  .replace('require("./supabase")', 'require("./supabase.js")')
  .replace('require("./usage-core")', 'require("./usage-core.js")'));
const usage = require(path.join(tmpDir, 'usage.js'));
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

assert.equal(fake.listeners.length, 0, 'importing the module starts nothing');
assert.doesNotThrow(() => usage.countUse('lead_created'));
await usage.flushUsage();
assert.equal(fake.rpc.length, 0, 'before the app says who is signed in, nothing is counted or sent');
fake.session = U1;
usage.setUsageAccount(U1);
usage.setUsageAccount(U1);
assert.deepEqual(fake.listeners.map((item) => item.type), ['change'], 'one app-state listener, however often the account is set');
usage.countUse('lead_created');
usage.countUse('match_saved', 2);
await settle();
assert.deepEqual(usage.pendingUsage(), { app_opened: 1, lead_created: 1, match_saved: 2 });
assert.equal(fake.rpc.length, 0, 'batched, not sent per count');
fake.listeners[0].fn('inactive');
await settle();
assert.equal(fake.rpc.length, 0, 'a share sheet or Face ID (inactive) is not the background');
// No connection (the login cannot be refreshed): nothing is sent, nothing is lost.
fake.offline = true;
fake.listeners[0].fn('background');
await settle();
assert.equal(fake.rpc.length, 0, 'offline: no request is made');
assert.deepEqual(usage.pendingUsage(), { app_opened: 1, lead_created: 1, match_saved: 2 }, 'and the counts wait');
assert.deepEqual(fake.identityOptions.at(-1), { allowOffline: true }, 'the sign-in is read without waiting out a refresh that cannot happen');
fake.offline = false;
fake.listeners[0].fn('background');
await settle();
assert.deepEqual(fake.rpc, [{ name: 'count_use', args: { p_user: U1, p_counts: { app_opened: 1, lead_created: 1, match_saved: 2 } } }], 'to the background: one count_use call with the account and the counts, nothing else');
fake.listeners[0].fn('active');
await settle();
assert.deepEqual(usage.pendingUsage(), {}, 'back in front the same day: the open is not counted twice');
// Before sign-out: sends, and never holds sign-out up or throws.
usage.countUse('handoff_sent');
await usage.flushUsage(3000);
assert.deepEqual(fake.rpc[1].args.p_counts, { handoff_sent: 1 });
usage.countUse('handoff_sent');
fake.rpcHang = true;
const before = Date.now();
await usage.flushUsage(60);
assert.ok(Date.now() - before < 1500, 'a server that does not answer does not hold sign-out up');
usage.setUsageAccount(null);
usage.countUse('handoff_sent');
assert.deepEqual(usage.pendingUsage(), {}, 'signed out: dropped');

assert.equal(usageSource.match(/supabase\.rpc\(/g).length, 1, 'usage.ts makes one kind of server call');
assert.match(usageSource, /supabase\.rpc\('count_use', \{ p_user: userId, p_counts: counts \}\)/, 'the account and the counts, nothing else');
assert.doesNotMatch(usageSource + coreSource, /\.from\(|functions\.invoke|fetch\(/, 'and reads or writes no table itself');
assert.doesNotMatch(coreSource, /from 'react|from '@react-native|from '\.\/supabase'/, 'the rules are dependency-free');
assert.match(usageSource, /export function countUse\(feature: UsageFeature, n = 1\): void/);

// ─── 5. The staff report ────────────────────────────────────────────────────
const NOW = new Date('2026-11-28T18:00:00Z');
assert.equal(report.usageRangeStart(7, NOW), '2026-11-22', '7 days is today and the six before');
assert.equal(report.usageRangeStart(30, NOW), '2026-10-30');
assert.equal(report.usageDayLabel('2026-11-28', NOW), 'Nov 28');
assert.equal(report.usageDayLabel('2025-12-31', NOW), 'Dec 31, 2025');
assert.equal(report.usageDayLabel('soon', NOW), '');
assert.deepEqual(['2026-11-28', '2026-11-27', '2026-11-20', '2026-10-01', '', 'x'].map((day) => report.lastActiveLabel(day, NOW)), ['Today', 'Yesterday', '8 days ago', 'Oct 1', 'Never', 'Never']);
assert.deepEqual([report.usesLabel(1), report.usesLabel(1204)], ['1 use', '1,204 uses']);
const practice = report.mapPracticeUsage({
  practice_id: 'aaaaaaaa-0000-4000-8000-000000000001', practice_name: ' Summit Interventions ', last_active_day: '2026-11-27',
  active_days: 5, total_uses: '41', feature_counts: { lead_created: 12, app_opened: 20, match_saved: 9, a_newer_key: 3, broken: 'x', zero: 0 },
});
assert.deepEqual(practice, {
  practiceId: 'aaaaaaaa-0000-4000-8000-000000000001', practiceName: 'Summit Interventions', lastActiveDay: '2026-11-27', activeDays: 5, totalUses: 41,
  features: [
    { feature: 'app_opened', label: 'App opened', uses: 20 },
    { feature: 'lead_created', label: 'Leads taken', uses: 12 },
    { feature: 'match_saved', label: 'Matches saved', uses: 9 },
    { feature: 'a_newer_key', label: 'a newer key', uses: 3 },
  ],
}, 'most used first; a key this build does not know still shows');
assert.deepEqual(report.mapPracticeUsage({}), { practiceId: '', practiceName: 'A practice', lastActiveDay: '', activeDays: 0, totalUses: 0, features: [] });
const totals = report.mapUsageTotals({
  from: '2026-11-22', to: '2026-11-28', active_practices: 3,
  by_day: [{ day: '2026-11-27', practices: 2 }, { day: '2026-11-28', practices: 3 }, { day: 'bad' }],
  by_week: [{ week: '2026-11-16', practices: 2 }, { week: '2026-11-23', practices: 3 }],
  by_feature: { lead_created: { uses: 30, practices: 3 }, explain_shared: { uses: 4, practices: 1 }, nothing: { uses: 0, practices: 0 } },
});
assert.deepEqual(totals, {
  from: '2026-11-22', to: '2026-11-28', activePractices: 3,
  byDay: [{ day: '2026-11-27', practices: 2 }, { day: '2026-11-28', practices: 3 }],
  byWeek: [{ week: '2026-11-16', practices: 2 }, { week: '2026-11-23', practices: 3 }],
  byFeature: [
    { feature: 'lead_created', label: 'Leads taken', uses: 30, practices: 3 },
    { feature: 'explain_shared', label: 'Family explanations shared', uses: 4, practices: 1 },
  ],
});
assert.deepEqual(report.mapUsageTotals(null), { from: '', to: '', activePractices: 0, byDay: [], byWeek: [], byFeature: [] });
{
  const calls = [];
  const answer = (result) => async (name, args) => { calls.push({ name, args }); return result; };
  assert.deepEqual(await report.fetchUsageByPractice(answer({ data: [{ practice_id: 'p', practice_name: 'P' }], error: null }), 7, NOW), [report.mapPracticeUsage({ practice_id: 'p', practice_name: 'P' })]);
  assert.deepEqual(await report.fetchUsageTotals(answer({ data: { active_practices: 2 }, error: null }), 30, NOW), report.mapUsageTotals({ active_practices: 2 }));
  assert.deepEqual(calls, [
    { name: 'usage_by_practice', args: { p_from: '2026-11-22', p_to: null } },
    { name: 'usage_totals', args: { p_from: '2026-10-30', p_to: null } },
  ], 'read-only calls for a range that ends today');
  for (const code of ['PGRST202', '42883']) {
    assert.equal(await report.fetchUsageByPractice(answer({ data: null, error: { code } }), 7, NOW), null, 'a server without the migration: null, not an error');
    assert.equal(await report.fetchUsageTotals(answer({ data: null, error: { code } }), 7, NOW), null);
  }
  await assert.rejects(report.fetchUsageTotals(answer({ data: null, error: { code: '42501', message: 'Only platform admins can read usage counts' } }), 7, NOW), (error) => error.name === 'UsageReportError' && error.code === '42501' && error.message === 'Only ReferralFit staff can see usage.');
  await assert.rejects(report.fetchUsageByPractice(answer({ data: null, error: { code: 'XX000', message: 'kaput' } }), 7, NOW), /kaput/);
}

// The panel: read-only, with its states and labels.
assert.deepEqual([...panelSource.matchAll(/fetchUsage(?:Totals|ByPractice)\(rpc, /g)].length, 3, 'the panel only reads the two reports');
assert.doesNotMatch(panelSource + reportSource, /\.from\(|\.insert\(|\.update\(|\.delete\(|\.upsert\(|count_use/, 'it writes nothing');
for (const expected of [
  'accessibilityLabel="Back to workspace"',
  'accessibilityRole="radiogroup"',
  'accessibilityLabel={`Last ${range} days`}',
  'accessibilityLabel="Loading usage"',
  'accessibilityRole="alert"',
  'accessibilityLabel="Try loading usage again"',
  'Not set up yet',
  'No usage yet',
  "Usage loads when you're online.",
  'Only ReferralFit staff see this.',
]) assert.ok(panelSource.includes(expected), `UsagePanel: ${expected}`);
assert.match(panelSource, /export default function UsagePanel\(\{ onBack \}: Props\)/);
assert.match(panelSource, /export async function usageAvailable\(\): Promise<boolean>/);

// ─── 6. Wired into the app ──────────────────────────────────────────────────
// Every count is one call in a handler, taken when the thing has happened
// (docs/USAGE_COUNTS.md, "Wiring"). The table below is the whole list: a call
// added anywhere else, a second call for the same action, or a call moved out
// of its success path fails here.

// Code only: comments may name a key without counting it.
const codeOf = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
// A function's text, from `function name(` to the closing brace at its own indentation.
function fn(source, name) {
  const at = source.search(new RegExp(`(?:^|\\n)[ \\t]*(?:export )?(?:async )?function ${name}\\(`));
  assert.ok(at >= 0, `function ${name} is there`);
  const start = source.indexOf(`function ${name}(`, at);
  const lineStart = source.lastIndexOf('\n', start) + 1;
  const indent = source.slice(lineStart, start).match(/^[ \t]*/)[0];
  const end = source.indexOf(`\n${indent}}\n`, start);
  assert.ok(end > start, `function ${name} ends`);
  return source.slice(start, end + indent.length + 2);
}
function walk(dir) {
  const out = [];
  for (const name of readdirSync(path.join(repoRoot, dir)).sort()) {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(repoRoot, rel)).isDirectory()) out.push(...walk(rel));
    else if (/\.tsx?$/.test(name)) out.push(rel);
  }
  return out;
}

const MODEL = 'src/app/model';
// [key, file, function (null: anywhere in the file), what the call must look like there]
const WIRING = [
  ['lead_created', `${MODEL}/leads.ts`, 'saveNewLead', /\.then\(\(saved\) => \{[\s\S]{0,700}if \(saved\) countUse\('lead_created'\);\s*\}\);/],
  ['lead_created', `${MODEL}/leads.ts`, 'retryPendingLeadsQuietly', /await createLead\(pendingLeadInput\(lead, localDateStamp\(\)\), userId\);\s*if \(!stillCurrent\(\)\) break;\s*savedAny = true;\s*countUse\('lead_created'\);/],
  ['case_created', `${MODEL}/cases.ts`, 'saveNewCase', /\)\.then\(\(saved\) => \{\s*if \(!saved\) return;\s*countUse\('case_created'\);/],
  ['case_closed', `${MODEL}/cases.ts`, 'changeCaseStatus', /\)\.then\(\(saved\) => \{\s*if \(saved && inactive\(status\) && !inactive\(record\.status\)\) countUse\('case_closed'\);/],
  ['case_closed', `${MODEL}/today.ts`, 'closeLoopWithStatus', /\)\.then\(\(saved\) => \{\s*if \(!saved\) return;\s*if \(reopening\) readBackReopenedCase\(\);\s*if \(status !== 'keep' && inactive\(updatedCase\.status\) && !inactive\(record\.status\)\) countUse\('case_closed'\);/],
  ['partner_added', `${MODEL}/directory.ts`, 'savePartner', /\)\.then\(\(saved\) => \{\s*(\/\/[^\n]*\n\s*)*if \(saved && !existing\) \{\s*countUse\('partner_added'\);/],
  ['partner_added', 'App.tsx', null, /onImported=\{\(importedPartner, _globalId, initiatingUserId\) => \{\s*if \(activeUserIdRef\.current !== initiatingUserId\) return;\s*(\/\/[^\n]*\n\s*)*countUse\('partner_added'\);/],
  ['partners_imported', 'App.tsx', null, /onImported=\{\(result\) => \{\s*(\/\/[^\n]*\n\s*)*if \(result\.added \|\| result\.linked\) countUse\('partners_imported'\);/],
  // After the question about changes not saved (keepOrDropEdits): a start that was cancelled there is not counted, and one that goes ahead is counted once.
  // In startMatchForCase only a NEW match is a start: opening the case's saved match again (or a new one still being typed) returns before the count.
  ['match_started', `${MODEL}/match.ts`, 'startMatchForCase', /if \(existing \|\| unsavedForCase\) \{[\s\S]{0,260}?return;\s*\}[\s\S]{0,1400}?countUse\('match_started'\);\s*applyMatchToForm\(null\); \/\/ nothing carried over from the previous family/],
  // Quick match counts a fresh form only (one cleared there, or a blank one not counted yet), never each reopening of the same quick match.
  ['match_started', `${MODEL}/match.ts`, 'openQuickMatch', /^function openQuickMatch\(\) \{\s*if \(keepOrDropEdits\([^\n]*\)\) return;\s*if \(selectedMatchId \|\| pendingCaseMatchId\) applyMatchToForm\(null\);\s*if \(countedStartLoadRef\.current !== matchFormLoadsRef\.current\) \{\s*countedStartLoadRef\.current = matchFormLoadsRef\.current;\s*countUse\('match_started'\);\s*\}\s*setTab\('match'\);/],
  ['match_started', `${MODEL}/match.ts`, 'startNewReferralMatch', /^function startNewReferralMatch\(\) \{\s*countUse\('match_started'\);/],
  ['match_saved', `${MODEL}/match.ts`, 'saveCurrentReferralMatch', /const saved = await settleOptimisticWrite\([\s\S]*?'The match',\s*\);\s*if \(saved\) countUse\('match_saved'\);\s*return saved \? referralMatch : null;/],
  ['match_from_assessment', `${MODEL}/match.ts`, 'startMatchFromAssessment', /const fill = \(\) => \{\s*countUse\('match_from_assessment'\);/],
  ['explain_opened', 'src/lib/MatchExplanationSheet.tsx', null, /if \(!visible\) \{ countedOpenRef\.current = false; return; \}\s*(\/\/[^\n]*\n\s*)*if \(!countedOpenRef\.current\) \{ countedOpenRef\.current = true; countUse\('explain_opened'\); \}/],
  // A share is counted when it went (not when the sheet was closed without sending); a copy when it was made.
  ['explain_shared', 'src/lib/MatchExplanationSheet.tsx', 'share', /const shared = await Share\.share\(\{ message: body \}\);\s*if \(shareHappened\(shared\)\) countUse\('explain_shared'\);/],
  ['explain_shared', 'src/lib/MatchExplanationSheet.tsx', 'copy', /if \(!\(await copyForSure\(body\)\)\) throw new Error\('not copied'\);\s*countUse\('explain_shared'\);/],
  ['placement_request_sent', 'src/lib/PlacementRequestSheet.tsx', 'send', /keepSendKey\(match\.id, NEW_SEND_KEY\);\s*setSent\(view\);\s*setStage\('sent'\);\s*(\/\/[^\n]*\n\s*)*countUse\('placement_request_sent'\);\s*\} catch/],
  ['placement_answer_logged', 'src/lib/PlacementCompare.tsx', 'saveLog', /const saved = await logManualAnswer\(log\.recipient\.id, checked\.fields\);\s*countUse\('placement_answer_logged'\);/],
  ['packet_shared', `${MODEL}/packets.ts`, 'finalizePacketSend', /'The packet log',\s*\)\.then\(\(saved\) => \{\s*if \(!saved\) return;\s*countUse\('packet_shared'\);/],
  ['referral_logged', `${MODEL}/packets.ts`, 'finalizePacketSend', /countUse\('packet_shared'\);\s*(\/\/[^\n]*\n\s*)*if \(assignOnSend\) countUse\('referral_logged'\);/],
  ['referral_logged', `${MODEL}/referrals.ts`, 'addReferral', /'The referral',\s*\)\.then\(\(saved\) => \{\s*if \(saved\) countUse\('referral_logged'\);\s*\}\);/],
  ['outcome_logged', `${MODEL}/referrals.ts`, 'saveOutcome', /'The outcome',\s*\)\.then\(\(saved\) => \{\s*if \(saved\) countUse\('outcome_logged'\);/],
  ['follow_up_sent', `${MODEL}/outreach.ts`, 'recordOutreach', /'The follow-up',\s*\);\s*if \(saved\) countUse\('follow_up_sent'\);\s*return saved \? next : null;/],
  ['ai_draft', 'src/lib/OutreachSheet.tsx', 'draftWithAi', /await requestOutreachDraft\(buildDraftRequest\(\{[\s\S]*?\}\), apiKey\);\s*countUse\('ai_draft'\);/],
  ['ai_draft', 'src/lib/MatchExplanationSheet.tsx', 'rewriteWarmer', /const result = await requestExplanationRewrite\(facts, key\);\s*countUse\('ai_draft'\);/],
  ['ai_draft', 'src/lib/FamilyAssessmentSheet.tsx', 'runSuggestion', /const suggestion = await requestLevelSuggestion\(levelOfCareFacts\(assessment\.answers\), key\);\s*(\/\/[^\n]*\n\s*)*countUse\('ai_draft'\);/],
  ['day_review_run', 'src/lib/DayReviewSheet.tsx', 'find', /if \(!narrowed\) throw failure;\s*answer = narrowed;\s*\}\s*(\/\/[^\n]*\n\s*)*countUse\('day_review_run'\);/],
  ['day_review_approved', 'src/lib/DayReviewSheet.tsx', 'approve', /if \(any\) onSaved\(\);\s*if \(any\) countUse\('day_review_approved'\);/],
  ['recorder_connected', 'src/lib/DayReviewSheet.tsx', 'connect', /const status = await connectRecorder\(recorder, userId, options\);\s*countUse\('recorder_connected'\);/],
  ['recorder_connected', `${MODEL}/session.ts`, null, /void finishWebConnect\(userId\)\.then\(\(done\) => \{\s*if \(!done \|\| generation !== authGenerationRef\.current\) return;\s*countUse\('recorder_connected'\);/],
  ['share_received', `${MODEL}/live.ts`, null, /void readSharedNote\(payload\)\.then\(\(note\) => \{\s*if \(!note\) \{[\s\S]{0,120}return;\s*\}\s*countUse\('share_received'\);/],
  ['conversation_file', 'src/lib/DayReviewSheet.tsx', 'importFile', /const \{ parts, left \} = splitTranscript\(text\);\s*countUse\('conversation_file'\);/],
  ['voice_note', 'src/lib/voice-note.ts', null, /const text = joinSpoken\(session\.committed, session\.interim\);\s*if \(text\) countUse\('voice_note'\);\s*sessionRef\.current = null;/],
  ['assessment_sent', 'src/lib/FamilyAssessmentSheet.tsx', 'send', /const sent = await sendFamilyAssessment\(caseId, who, address, how === 'email'\);\s*countUse\('assessment_sent'\);/],
  ['case_brief_shared', 'src/lib/FamilyAssessmentSheet.tsx', 'shareBrief', /const shared = await Share\.share\(\{ message: body \}\);\s*if \(shareHappened\(shared\)\) countUse\('case_brief_shared'\);/],
  ['case_brief_shared', 'src/lib/FamilyAssessmentSheet.tsx', 'copyBrief', /if \(!\(await copyForSure\(body\)\)\) throw new Error\('not copied'\);\s*countUse\('case_brief_shared'\);/],
  ['case_brief_shared', `${MODEL}/packets.ts`, 'addCaseBriefToPacket', /setPacketText\(\(current\) => \(current\.includes\(BRIEF_HEADER\) \? current : [^\n]*\);\s*countUse\('case_brief_shared'\);/],
  ['card_read', 'src/lib/FamilyAssessmentSheet.tsx', 'runCardReading', /const reading = await requestCardReading\(assessment\.id, cardSides\(assessment\), carriers, key\);\s*countUse\('card_read'\);/],
  ['level_of_care_rated', 'src/lib/LevelOfCareSheet.tsx', 'save', /const result = await saveCaseAssessment\(id, caseId, prepared\.input\);\s*countUse\('level_of_care_rated'\);/],
  ['benefits_saved', `${MODEL}/benefits.ts`, 'saveBenefits', /\)\.then\(\(ok\) => \{\s*if \(!ok \|\| !saved\) return;\s*countUse\('benefits_saved'\);/],
  ['vob_requested', `${MODEL}/benefits.ts`, 'submitVobRequest', /\)\.then\(\(ok\) => \{\s*if \(!ok \|\| !saved\) return;\s*countUse\('vob_requested'\);/],
  ['handoff_sent', 'src/lib/HandoffsSheet.tsx', 'create', /const created = await createHandoff\(\{[\s\S]*?\}\);\s*countUse\('handoff_sent'\);/],
  ['intake_link_shared', 'src/lib/WorkspaceScreen.tsx', 'copyIntakeLink', /if \(!\(await copyForSure\(intakeUrl\)\)\) throw new Error\('[^']+'\);\s*countUse\('intake_link_shared'\);/],
  ['intake_link_shared', 'src/lib/WorkspaceScreen.tsx', 'shareIntakeLink', /const shared = await Share\.share\(\{[^\n]*\}\)\.catch\(\(\) => null\);\s*if \(shareHappened\(shared\)\) countUse\('intake_link_shared'\);/],
  ['directory_viewed', 'src/lib/GlobalDirectoryScreen.tsx', null, /if \(!visible \|\| !entitled\) \{ if \(!visible\) countedOpenRef\.current = false; return; \}\s*(\/\/[^\n]*\n\s*)*if \(!countedOpenRef\.current\) \{ countedOpenRef\.current = true; countUse\('directory_viewed'\); \}/],
  ['directory_submitted', `${MODEL}/directory.ts`, 'submitPartnerForDirectory', /if \(!result\.linked\) \{[\s\S]{0,260}return;\s*\}\s*countUse\('directory_submitted'\);/],
  ['directory_submitted', `${MODEL}/directory.ts`, 'saveOrgProfile', /if \(activeUserIdRef\.current !== userId\) return;\s*countUse\('directory_submitted'\);\s*closeOrgProfileForm\(\);/],
  ['sample_removed', `${MODEL}/samples.ts`, 'afterSamplesRemoved', /if \(!initiatingUserId \|\| activeUserIdRef\.current !== initiatingUserId\) return;\s*countUse\('sample_removed'\);/],
  ['program_invited', 'src/app/sheets/PartnerDetailModal.tsx', null, /<ProgramInviteCard\s*key=\{`invite-\$\{selectedPartner\.id\}`\}\s*partner=\{selectedPartner\}\s*onInvited=\{\(\) => countUse\('program_invited'\)\}\s*\/>/],
];
for (const [key, file, name, shape] of WIRING) {
  assert.ok(APP.includes(key), `${key} is a key the app may count`);
  const source = read(file);
  assert.match(name ? fn(source, name) : source, shape, `${key}: counted in ${file}${name ? `, ${name}` : ''}, where the doc says`);
}
// Every key the app counts is wired (app_opened is counted by usage.ts itself).
assert.deepEqual([...new Set(WIRING.map(([key]) => key))].sort(), APP.filter((key) => key !== 'app_opened').sort(), 'every app key has its call');
assert.match(codeOf(coreSource), /add\(bucket, 'app_opened', 1\);/, 'app_opened is counted inside the counter, once per day');

// ...and nowhere else: each file holds exactly the calls in the table, each with a key from the list.
const expectedCalls = {};
for (const [key, file] of WIRING) expectedCalls[`${file} ${key}`] = (expectedCalls[`${file} ${key}`] || 0) + 1;
const foundCalls = {};
for (const file of ['App.tsx', ...walk('src')]) {
  if (file === 'src/lib/usage.ts' || file === 'src/lib/usage-core.ts') continue;
  for (const call of codeOf(read(file)).matchAll(/\bcountUse\(([^)]*)\)/g)) {
    const literal = call[1].match(/^'([a-z0-9_]+)'$/);
    assert.ok(literal, `${file}: countUse takes one key written out, nothing else (found countUse(${call[1]}))`);
    foundCalls[`${file} ${literal[1]}`] = (foundCalls[`${file} ${literal[1]}`] || 0) + 1;
  }
}
assert.deepEqual(foundCalls, expectedCalls, 'the count calls in the app are exactly the ones in the table, once each');

// Never on a render: no screen counts anything, and the one call in a sheet is a callback.
for (const file of walk('src/app/screens')) assert.doesNotMatch(codeOf(read(file)), /countUse\(/, `${file} counts nothing while it draws`);
for (const file of walk('src/app/sheets')) {
  const calls = codeOf(read(file)).match(/[^\n]*countUse\([^\n]*/g) || [];
  for (const line of calls) assert.match(line, /=\{\(\) => countUse\('[a-z_]+'\)\}|^import /, `${file}: a count in a sheet is inside a handler`);
}
// The two counts that sit in an effect are taken once per open, not once per run of the effect.
for (const file of ['src/lib/MatchExplanationSheet.tsx', 'src/lib/GlobalDirectoryScreen.tsx']) {
  assert.equal((read(file).match(/const countedOpenRef = useRef\(false\);/g) || []).length, 1, `${file}: one once-per-open mark`);
}
// Match starts: from a case, Quick match, and "Start over" (which is startNewReferralMatch and nothing else).
{
  const start = fn(read(`${MODEL}/match.ts`), 'startMatchForCase');
  const reopened = start.slice(start.indexOf('if (existing || unsavedForCase) {'), start.indexOf("countUse('match_started');"));
  assert.match(reopened, /setTab\('match'\);\s*closeCase\(\);\s*return;\s*\}/, 'a saved match opened again leaves before the count');
  assert.doesNotMatch(start.slice(0, start.indexOf('if (existing || unsavedForCase) {')), /countUse\(/, 'nothing is counted before it is known to be a new match');
}
const matchModel = read(`${MODEL}/match.ts`);
// "Start over" marks its fresh form as counted, so Quick match coming back to it does not count it again (audit 2026-11-30).
assert.match(fn(matchModel, 'startNewReferralMatch'), /countUse\('match_started'\);\s*applyMatchToForm\(null\);\s*countedStartLoadRef\.current = matchFormLoadsRef\.current;/);
assert.equal((matchModel.match(/countedStartLoadRef\.current = /g) || []).length, 2, 'the counted load is set only where a start is counted');
assert.match(fn(matchModel, 'clearQuickMatch'), /^function clearQuickMatch\(\) \{\s*startNewReferralMatch\(\);\s*\}/);
assert.equal((codeOf(read('App.tsx') + walk('src/app').map(read).join('\n')).match(/\bstartNewReferralMatch\(\)/g) || []).length, 2, 'startNewReferralMatch is declared once and called once, by Start over');
assert.match(read('src/app/screens/MatchScreen.tsx'), /accessibilityLabel="Start over: clear this quick match"[^\n]*onPress=\{clearQuickMatch\}/);

// Who is signed in: told once, in the account effect, after the reset; null on sign-out.
const sessionModel = read(`${MODEL}/session.ts`);
assert.match(sessionModel, /import \{ countUse, setUsageAccount \} from '..\/..\/lib\/usage';/);
const accountEffect = sessionModel.slice(sessionModel.indexOf('const generation = ++authGenerationRef.current;'), sessionModel.indexOf('}, [authResolved, session?.user?.id, workspaceEpoch, applySnapshot, resetAccountState]);'));
assert.ok(accountEffect.length > 1000, 'the account effect is found');
assert.match(accountEffect, /const userId = session\?\.user\?\.id;\s*resetAccountState\(\);[\s\S]*?setUsageAccount\(userId \?\? null\);\s*if \(!userId\) \{/, 'after the reset, before the signed-out return (so sign-out passes null)');
assert.equal((codeOf(read('App.tsx') + walk('src/app').map(read).join('\n')).match(/\bsetUsageAccount\(/g) || []).length, 1, 'and nowhere else');

// Sent before sign-out, while the session is still good: first thing in the try.
const signOut = fn(read(`${MODEL}/workspace.ts`), 'confirmSignOut');
assert.match(signOut, /onPress: async \(\) => \{\s*try \{\s*(\/\/[^\n]*\n\s*)*await flushUsage\(3000\);/);
assert.ok(signOut.indexOf('await flushUsage(3000);') < signOut.indexOf('supabase.auth.signOut'), 'before the session ends');
assert.ok(signOut.indexOf('await flushUsage(3000);') < signOut.indexOf('forceLocalSignOut'), 'on the offline path too');

// The staff screen: beside the other three queues in Workspace, behind the same check.
const workspaceScreen = read('src/lib/WorkspaceScreen.tsx');
assert.match(workspaceScreen, /import UsagePanel, \{ usageAvailable \} from '.\/UsagePanel';/);
const loadBody = workspaceScreen.slice(workspaceScreen.indexOf('const load = useCallback(async () => {'), workspaceScreen.indexOf('}, [userId]);'));
assert.match(loadBody, /admin = await fetchIsPlatformAdmin\(\);[\s\S]*?const claims = admin \? await fetchProgramClaimRequests\(\) : null;[\s\S]*?setUsageShown\(admin \? await usageAvailable\(\) : false\);\s*$/, 'shown only to a platform admin, on a server that has the counts');
assert.match(workspaceScreen, /else \{ setReviewOpen\(false\); setCredentialReviewOpen\(false\); setClaimReviewOpen\(false\); setUsageOpen\(false\); \}/, 'closed with the other queues when the sheet hides');
assert.match(workspaceScreen, /useEffect\(\(\) => \{\s*setUsageShown\(false\);\s*setUsageOpen\(false\);\s*\}, \[userId\]\);/, 'never carried over to another account');
assert.match(workspaceScreen, /<ClaimRequestQueue onBack=\{\(\) => setClaimReviewOpen\(false\)\} onCountChange=\{setPendingClaims\} \/>\s*\) : usageOpen && usageShown \? \(\s*<UsagePanel onBack=\{\(\) => setUsageOpen\(false\)\} \/>\s*\) : \(/);
assert.match(workspaceScreen, /\{usageShown \? \(\s*<View style=\{styles\.card\}>\s*<Text style=\{styles\.cardLabel\}>Usage<\/Text>[\s\S]{0,400}onPress=\{\(\) => setUsageOpen\(true\)\}[\s\S]{0,200}See usage[\s\S]{0,200}Only ReferralFit platform admins see this card\./);
assert.ok(workspaceScreen.indexOf('<Text style={styles.cardLabel}>Program credentials</Text>') < workspaceScreen.indexOf('<Text style={styles.cardLabel}>Usage</Text>'), 'after the Program credentials card');

// ─── 7. In the test chain ───────────────────────────────────────────────────
const pkg = JSON.parse(read('package.json'));
assert.ok(pkg.scripts.test.indexOf('node scripts/usage-test.mjs') > 0 && pkg.scripts.test.indexOf('node scripts/usage-test.mjs') < pkg.scripts.test.indexOf('node scripts/offline-sync-test.mjs') && pkg.scripts.test.endsWith('node scripts/offline-sync-test.mjs'), 'npm test runs this, before the offline sync test (which stays last)');

console.log('Usage count tests passed.');
// The module under test holds a 30-second send timer: do not wait for it.
process.exit(0);
