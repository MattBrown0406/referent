// Sample workspace (docs/SAMPLE_WORKSPACE.md): the client side, in plain node.
//   - src/lib/sample-data.ts: what counts as sample, the guards, the remove
//     call and its offline handling (store and Supabase stubbed);
//   - the exclusions the app applies itself: matching, the Business
//     dashboard, local reminders, Day review;
//   - source shapes: the app never writes is_sample, the migration is
//     transit-safe and its content is fictional.
// The database side is supabase/tests/sample_workspace_test.sql.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(repoRoot, 'node_modules', '.cache', 'sample-workspace-test');
const require = createRequire(import.meta.url);
const ts = require(path.join(repoRoot, 'node_modules', 'typescript'));
const read = (file) => readFileSync(path.join(repoRoot, file), 'utf8');

function transpile(file, out) {
  const target = path.join(tmpDir, out);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021, esModuleInterop: true },
  }).outputText);
}
const stub = (out, body) => {
  const target = path.join(tmpDir, out);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, body);
};

// Real code: data, errors, sample-data, matching (+ beds), business
// (+ outcomes, insurance, paging), notifications. Stubs: the store's queue,
// Supabase, the session, and the two native modules notifications.ts names.
transpile('src/data.ts', 'data.js');
for (const name of ['errors', 'sample-data', 'matching', 'beds', 'business', 'outcomes', 'insurance', 'paging', 'notifications', 'pending-leads']) {
  transpile(`src/lib/${name}.ts`, `lib/${name}.js`);
}
const fake = { pending: [0], flushed: 0, flush: async () => 0, rpc: async () => ({ data: null, error: null, status: 200 }), rpcCalls: [] };
globalThis.__sampleFake = fake;
stub('lib/store.js', `
exports.pendingWriteCount = async () => (globalThis.__sampleFake.pending.length > 1 ? globalThis.__sampleFake.pending.shift() : globalThis.__sampleFake.pending[0]);
exports.flushWriteQueue = async (userId) => { globalThis.__sampleFake.flushed += 1; return globalThis.__sampleFake.flush(userId); };
`);
stub('lib/supabase.js', `
exports.supabase = { rpc: (name, args) => { globalThis.__sampleFake.rpcCalls.push({ name, args }); return globalThis.__sampleFake.rpc(name, args); } };
`);
stub('lib/auth-session.js', 'exports.currentAuthSessionIdentity = async () => null;');
stub('node_modules/expo-notifications/index.js', 'module.exports = {};');
stub('node_modules/react-native/index.js', 'module.exports = { Platform: { OS: "ios" } };');
stub('node_modules/@react-native-async-storage/async-storage/index.js', 'const api = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined }; module.exports = api; module.exports.default = api;');

const sample = require(path.join(tmpDir, 'lib', 'sample-data.js'));
const errors = require(path.join(tmpDir, 'lib', 'errors.js'));
const matching = require(path.join(tmpDir, 'lib', 'matching.js'));
const business = require(path.join(tmpDir, 'lib', 'business.js'));
const notifications = require(path.join(tmpDir, 'lib', 'notifications.js'));

let checks = 0;
const check = (label, actual, expected) => { assert.deepEqual(actual, expected, label); checks += 1; };
const ok = (label, value) => { assert.ok(value, label); checks += 1; };

// ─── Fixtures: a new workspace with its samples and a little real work ──────
const partner = (id, extra = {}) => ({
  id, name: `Contact ${id}`, organization: `Program ${id}`, type: 'Inpatient', types: ['Inpatient'], city: 'Bend', state: 'OR',
  regions: ['OR'], phone: '', email: '', monthlyCost: 20000, insuranceNetworks: {}, cashMin: 0, cashMax: 0, insurance: ['Cash pay'],
  therapies: [], populations: ['Adults'], levels: ['Inpatient'], note: '', inbound: 0, outbound: 0, lastContact: '2026-11-20', ...extra,
});
const caseRecord = (id, extra = {}) => ({
  id, title: id, status: 'inquiry', summary: '', leadSource: 'Website', leadSourceDetail: '', lostReason: '', stageChangedAt: '2026-11-20T12:00:00Z',
  paymentStatus: 'none', quotedAmount: null, paidAmount: 0, createdAt: '2026-11-20T12:00:00Z', updatedAt: '2026-11-20T12:00:00Z', ...extra,
});
const referral = (id, partnerId, extra = {}) => ({
  id, partnerId, direction: 'Outbound', date: '2026-11-21', clientLabel: id, outcome: 'Pending', note: '', ...extra,
});
const followUp = (id, extra = {}) => ({ id, title: id, dueOn: '2026-11-28', status: 'open', note: '', kind: 'follow_up', ...extra });
const match = (id, extra = {}) => ({
  id, clientLabel: id, levelOfCare: 'Inpatient', state: 'OR', insurance: 'Cash pay', networkPreferences: [], therapies: [],
  status: 'Matching', createdAt: '2026-11-20T12:00:00Z', updatedAt: '2026-11-20T12:00:00Z', ...extra,
});

const partners = [partner('sp1', { isSample: true }), partner('sp2', { isSample: true }), partner('rp1'), partner('rp2')];
const cases = [caseRecord('sc1', { isSample: true }), caseRecord('sc2', { isSample: true, status: 'placed' }), caseRecord('rc1')];
const referrals = [
  referral('sr1', 'sp1', { isSample: true, caseId: 'sc2', outcome: 'Placed', admitted: true, admittedOn: '2026-11-22', familyExperience: 5 }),
  referral('sr2', 'sp2', { caseId: 'sc1' }), // made on sample rows; the server has not marked it yet
  referral('rr1', 'rp1', { caseId: 'rc1' }),
];
const referralMatches = [match('sm1', { isSample: true, caseId: 'sc1' }), match('sm2', { caseId: 'sc1' }), match('rm1', { caseId: 'rc1' })];
const followUps = [
  followUp('sf1', { isSample: true, caseId: 'sc1' }),
  followUp('sf2', { caseId: 'sc1' }), // added to a sample case, not yet marked
  followUp('sf3', { partnerId: 'sp2' }),
  followUp('sf4', { referralId: 'sr2' }), // on a referral that is sample only through its program
  followUp('rf1', { caseId: 'rc1' }),
  followUp('rf2', {}),
];
const all = { partners, cases, referrals, referralMatches, followUps };

// ─── What counts as sample ──────────────────────────────────────────────────
const index = sample.sampleIndex(all);
check('sample programs and cases are the ones the server marked', [[...index.partners], [...index.cases]], [['sp1', 'sp2'], ['sc1', 'sc2']]);
check('a referral on a sample program or case is sample', [...index.referrals], ['sr1', 'sr2']);
check('a match on a sample case is sample', [...index.matches], ['sm1', 'sm2']);
check('a follow-up on a sample case, program or referral is sample', [...index.followUps], ['sf1', 'sf2', 'sf3', 'sf4']);
check('counts', sample.sampleCounts(all), { cases: 2, partners: 2, followUps: 4, referrals: 2, matches: 2, total: 12 });
check('the banner shows while anything is sample, and not for a workspace of real rows', [
  sample.hasSampleData(all),
  sample.hasSampleData({ partners: [partner('x')], cases: [caseRecord('y')], followUps: [followUp('z')] }),
  sample.hasSampleData({}),
], [true, false, false]);
check('ids compare without case', sample.caseIsSample({ id: 'SC1' }, index), true);
check('a contact and a contact-log entry follow their case and program', [
  sample.contactIsSample({ caseId: 'sc1' }, index), sample.contactIsSample({ caseId: 'rc1' }, index),
  sample.touchIsSample({ partnerId: 'sp1' }, index), sample.touchIsSample({ partnerId: 'rp1' }, index),
], [true, false, true, false]);

check('a Today card is sample through its follow-up, its program or its case', [
  sample.todayCardIsSample({ id: 'sf2', followUp: followUps[1], caseId: 'sc1' }, index),
  sample.todayCardIsSample({ id: 'cadence-sp1', partnerId: 'sp1' }, index),
  sample.todayCardIsSample({ id: 'next-step-sc2', caseId: 'sc2' }, index),
  sample.todayCardIsSample({ id: 'rf1', followUp: followUps[4], caseId: 'rc1' }, index),
  sample.todayCardIsSample({ id: 'cadence-rp1', partnerId: 'rp1' }, index),
], [true, true, true, false, false]);

const real = sample.withoutSamples({ ...all, contacts: [{ id: 'k1', caseId: 'sc1' }, { id: 'k2', caseId: 'rc1' }], touches: [{ id: 't1', partnerId: 'sp1' }, { id: 't2', partnerId: 'rp2' }] });
check('withoutSamples keeps exactly the real rows', {
  partners: real.partners.map((item) => item.id), cases: real.cases.map((item) => item.id), referrals: real.referrals.map((item) => item.id),
  matches: real.referralMatches.map((item) => item.id), followUps: real.followUps.map((item) => item.id),
  contacts: real.contacts.map((item) => item.id), touches: real.touches.map((item) => item.id),
}, { partners: ['rp1', 'rp2'], cases: ['rc1'], referrals: ['rr1'], matches: ['rm1'], followUps: ['rf1', 'rf2'], contacts: ['k2'], touches: ['t2'] });
const realOnly = { partners: [partner('a')], followUps: [followUp('b')] };
const same = sample.withoutSamples(realOnly);
ok('a list with no sample row comes back as the same array', same.partners === realOnly.partners && same.followUps === realOnly.followUps);

// ─── Nothing is sent for a sample row ───────────────────────────────────────
check('Ask programs, Send packet, Family assessment and Handoff share one sentence', [
  sample.sampleSendBlock('ask_programs', { match: referralMatches[0] }),
  sample.sampleSendBlock('send_packet', { partner: partners[0] }),
  sample.sampleSendBlock('family_assessment', { case: cases[0] }),
  sample.sampleSendBlock('handoff', { referral: referrals[0] }),
], Array(4).fill('This is sample data: add a real case to send this'));
check('a sample program among those asked blocks the request', sample.sampleSendBlock('ask_programs', { match: referralMatches[2], partners: [partners[2], partners[1]] }),
  'This is sample data: add a real case to send this');
check('a row that is sample only through its parent is blocked when the index is passed', [
  sample.sampleSendBlock('handoff', { referral: referrals[1] }, index),
  sample.sampleSendBlock('ask_programs', { match: referralMatches[1] }, index),
], Array(2).fill('This is sample data: add a real case to send this'));
check('real rows are never blocked', [
  sample.sampleSendBlock('ask_programs', { match: referralMatches[2], case: cases[2], partners: [partners[2], partners[3]] }, index),
  sample.sampleSendBlock('handoff', { referral: referrals[2], partner: partners[2], case: cases[2] }, index),
  sample.sampleSendBlock('family_assessment', { case: cases[2] }, index),
  sample.sampleSendBlock('send_packet', {}, index),
], [null, null, null, null]);
check('the Directory, files and contracts have their own words', [
  sample.sampleSendBlock('directory', { partner: partners[0] }),
  sample.sampleSendBlock('document', { case: cases[0] }),
  sample.sampleSendBlock('contract', { case: cases[0] }),
], [
  'This is sample data: add a real program to share it with the Directory',
  'This is sample data: add a real case to keep files',
  'This is sample data: add a real case to link a contract or payment',
]);
check('a benefits check that pairs a sample row with a real one has its own words', [
  sample.sampleSendBlock('benefits_check', { case: cases[2], partner: partners[0] }),
  sample.sampleSendBlock('benefits_check', { case: cases[0], partner: partners[2] }),
  sample.sampleSendBlock('benefits_check', { case: cases[2], partner: partners[2] }),
], [
  'This is sample data: use a real case and a real program for a benefits check',
  'This is sample data: use a real case and a real program for a benefits check',
  null,
]);
check('the copy Matt approved', [sample.SAMPLE_BADGE_LABEL, sample.SAMPLE_BANNER_TEXT, sample.SAMPLE_REMOVE_LABEL],
  ['Sample', 'These are sample cases so you can look around.', 'Remove sample data']);

// ─── Matching: a real family never sees a sample program ────────────────────
const cards = {
  sp1: { admits: 9, nonAdmits: 0, avgFamilyExperience: 5, ratedCases: 9, decidedPlacements: 9, completionRate: 1, isSample: true },
  rp1: { admits: 2, nonAdmits: 2, avgFamilyExperience: 3, ratedCases: 2, decidedPlacements: 2, completionRate: 0.5 },
};
const realProfile = match('rm1');
const rankedReal = matching.rankPrograms(realProfile, partners, cards);
check('a real match ranks only real programs', rankedReal.map((score) => score.partner.id).sort(), ['rp1', 'rp2']);
const rankedSample = matching.rankPrograms(match('sm1', { isSample: true }), partners, cards);
check('a sample match ranks only sample programs', rankedSample.map((score) => score.partner.id).sort(), ['sp1', 'sp2']);
check('partnersForMatch gives the same split', [
  sample.partnersForMatch(partners, false).map((item) => item.id), sample.partnersForMatch(partners, true).map((item) => item.id),
], [['rp1', 'rp2'], ['sp1', 'sp2']]);
check('a sample program\'s outcomes are not in a real program\'s prior', matching.trackRecordPrior(cards), matching.trackRecordPrior({ rp1: cards.rp1 }));
check('...and a real program\'s are not in a sample program\'s', matching.trackRecordPrior(cards, true), matching.trackRecordPrior({ sp1: cards.sp1 }, true));
check('real scores are what they are with no sample rows at all',
  rankedReal.map((score) => [score.partner.id, score.total]),
  matching.rankPrograms(realProfile, [partners[2], partners[3]], { rp1: cards.rp1 }).map((score) => [score.partner.id, score.total]));

// ─── Business dashboard: sample rows count nowhere ──────────────────────────
const now = new Date('2026-11-28T18:00:00Z');
const data = {
  stages: [
    { id: 'h1', caseId: 'sc2', status: 'placed', enteredAt: '2026-11-21T12:00:00Z' },
    { id: 'h2', caseId: 'rc1', status: 'inquiry', enteredAt: '2026-11-20T12:00:00Z' },
  ],
  integrations: [],
  vobs: [
    { requestedAt: '2026-11-21T12:00:00Z', answeredAt: '2026-11-22T12:00:00Z', caseId: 'sc1' },
    { requestedAt: '2026-11-21T12:00:00Z', answeredAt: '2026-11-25T12:00:00Z', caseId: 'rc1' },
  ],
};
const withSamples = business.computeBusinessDashboard(
  [...cases, caseRecord('sc3', { isSample: true, leadCapturedAt: '2026-11-27T12:00:00Z', quotedAmount: 7500, paidAmount: 7500, paymentStatus: 'paid' })],
  referrals, data, '30', now);
const realData = { ...data, stages: [data.stages[1]], vobs: [data.vobs[1]] };
const withoutThem = business.computeBusinessDashboard([cases[2]], [referrals[2]], realData, '30', now);
check('the dashboard with sample rows equals the dashboard without them', withSamples, withoutThem);
check('...one real case, one real referral, no revenue or lead from a sample', [
  withSamples.casesCreated, withSamples.placedCases, withSamples.outboundReferrals, withSamples.outcomes.placements,
  withSamples.quotedRevenue, withSamples.collectedRevenue, withSamples.speedToLead.leads, withSamples.vob.requested,
], [1, 0, 1, 0, 0, 0, 0, 1]);

// ─── Local reminders: none for a sample step or program ─────────────────────
const input = { partners, referrals, referralMatches, followUps, cases, scope: 'everyone' };
check('only real follow-ups remind', notifications.reminderFollowUps(input, 'u1').map((item) => item.id), ['rf1', 'rf2']);
check('...in the Mine view too', notifications.reminderFollowUps({ ...input, scope: 'mine', userId: 'u1' }, 'u1').map((item) => item.id), ['rf1', 'rf2']);
ok('the schedule drops sample programs before the stay-in-touch reminders',
  /const partners = input\.partners\.filter\(\(partner\) => partner\.isSample !== true\);/.test(read('src/lib/notifications.ts')));

// ─── Day review never offers a sample row ───────────────────────────────────
const dayReview = read('src/lib/DayReviewSheet.tsx');
ok('Day review builds its workspace from the lists without samples',
  /withoutSamples\(\{ cases: allCases, contacts: allContacts, partners: allPartners, followUps: allFollowUps, referrals: allReferrals \}\)/.test(dayReview)
  && !/\bworkspace: Workspace = useMemo\(\(\) => \(\{\s*cases: allCases/.test(dayReview));

// ─── Remove sample data ─────────────────────────────────────────────────────
const U = '11111111-1111-4111-8111-111111111111';
const reset = () => { fake.pending = [0]; fake.flushed = 0; fake.flush = async () => 0; fake.rpcCalls.length = 0; fake.rpc = async () => ({ data: null, error: null, status: 200 }); };

reset();
fake.rpc = async () => ({ data: { cases: 5, partners: 8, follow_ups: 7, referrals: 4, matches: 1 }, error: null, status: 200 });
check('removed: the server\'s counts', await sample.removeSampleData(U), { cases: 5, partners: 8, followUps: 7, referrals: 4, matches: 1 });
check('one call, no arguments, nothing to flush', [fake.rpcCalls.map((call) => call.name), fake.rpcCalls[0].args, fake.flushed], [['remove_sample_data'], undefined, 0]);

reset();
fake.pending = [3, 0]; // three changes waiting, all sent by the flush
fake.rpc = async () => ({ data: { cases: 1 }, error: null, status: 200 });
check('waiting changes are sent first, then the samples go', [await sample.removeSampleData(U), fake.flushed, fake.rpcCalls.length],
  [{ cases: 1, partners: 0, followUps: 0, referrals: 0, matches: 0 }, 1, 1]);

reset();
fake.pending = [2, 2]; // offline: the flush sends nothing
await assert.rejects(() => sample.removeSampleData(U), (error) => error instanceof errors.OfflineError && error.message === sample.SAMPLE_REMOVE_UNSENT); checks += 1;
check('changes still waiting: nothing is removed', fake.rpcCalls.length, 0);

reset();
fake.rpc = async () => ({ data: null, error: { message: 'TypeError: Network request failed' }, status: 0 });
await assert.rejects(() => sample.removeSampleData(U), (error) => error instanceof errors.OfflineError && error.message === sample.SAMPLE_REMOVE_OFFLINE); checks += 1;
reset();
fake.rpc = async () => { throw Object.assign(new Error('Network request failed'), { name: 'TypeError' }); };
await assert.rejects(() => sample.removeSampleData(U), (error) => error instanceof errors.OfflineError && error.message === sample.SAMPLE_REMOVE_OFFLINE); checks += 1;
reset();
fake.rpc = async () => ({ data: null, error: { message: '<html><body>502 Bad Gateway</body></html>' }, status: 502 });
await assert.rejects(() => sample.removeSampleData(U), (error) => error instanceof errors.OfflineError && !/html/i.test(error.message)); checks += 1;
reset();
// A refusal is shown in the server's own words, never as "offline".
fake.rpc = async () => ({ data: null, error: { message: 'permission denied for function remove_sample_data', code: '42501' }, status: 403 });
await assert.rejects(() => sample.removeSampleData(U), (error) => error instanceof errors.StoreError && !(error instanceof errors.OfflineError) && /permission denied/.test(error.message)); checks += 1;
reset();
fake.flush = async () => { throw new errors.RejectedWritesError('1 change could not be saved.', 1); };
fake.pending = [1, 0];
await assert.rejects(() => sample.removeSampleData(U), (error) => error instanceof errors.RejectedWritesError); checks += 1;
check('a refused queued change stops the removal and is shown as it is', fake.rpcCalls.length, 0);

// ─── The app reads is_sample and never writes it ────────────────────────────
const store = read('src/lib/store.ts');
const casesSource = read('src/lib/cases.ts');
ok('store.ts and cases.ts never put is_sample in a row they send', !/\bis_sample\s*:/.test(store.replace(/is_sample\?:/g, '')) && !/\bis_sample\s*:/.test(casesSource.replace(/is_sample\?:/g, '')));
ok('nothing in src writes isSample into a row', !/isSample\s*:\s*(true|false)\s*,?\s*\/\/ send/.test(store) && !/is_sample: (item|partner|referral|match|followUp|record)\./.test(store + casesSource));
for (const mapper of ['mapPartnerRow', 'mapReferralRow', 'mapMatchRow', 'mapFollowUpRow']) {
  const body = store.slice(store.indexOf(`function ${mapper}(`), store.indexOf('\n}\n', store.indexOf(`function ${mapper}(`)));
  ok(`${mapper} reads the marker`, body.includes('...sampleFlag(row)'));
}
ok('mapCaseRow reads the marker', /\.\.\.\(row\.is_sample === true \? \{ isSample: true \} : \{\}\)/.test(casesSource));
ok('the lists load every column, so the marker arrives with them', /from\('partners'\)\.select\('\*'\)/.test(store) && /from\('follow_ups'\)\.select\('\*'\)/.test(store)
  && /from\('referrals'\)\.select\('\*'\)/.test(store) && /from\('match_profiles'\)\.select\('\*'\)/.test(store) && /from\('cases'\)\.select\('\*'\)/.test(casesSource));

// ─── The migration ──────────────────────────────────────────────────────────
const migration = read('supabase/migrations/20261128140000_sample_workspace.sql');
ok('ASCII only', [...migration].every((char) => char.charCodeAt(0) < 128));
ok('no backslashes', !migration.includes('\\'));
check('one transaction', [(migration.match(/^BEGIN;$/gm) || []).length, (migration.match(/^COMMIT;$/gm) || []).length], [1, 1]);
const statements = [];
let current = '';
let inBody = false;
for (const line of migration.split('\n')) {
  if (!inBody && line.trim().startsWith('--')) {
    ok(`no semicolon in a comment: ${line.slice(0, 40)}`, !line.includes(';'));
    checks -= 1;
    continue;
  }
  current += `${line}\n`;
  if ((line.match(/\$\$/g) || []).length % 2 === 1) inBody = !inBody;
  if (!inBody && line.trimEnd().endsWith(';')) { statements.push(current); current = ''; }
}
checks += 1;
ok('every statement is under 3,700 characters', statements.length > 60 && statements.every((statement) => statement.length < 3700));
const phones = migration.match(/\(\d{3}\) \d{3}-\d{4}/g) || [];
ok('every phone number is a 555-01xx number', phones.length >= 14 && phones.every((phone) => /^\(\d{3}\) 555-01\d{2}$/.test(phone)));
const emails = migration.match(/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+/g) || [];
ok('every address is at example.com', emails.length >= 14 && emails.every((email) => /(^|[.@])example\.com$/.test(email)));
const sites = migration.match(/https?:\/\/[^\s']+/g) || [];
ok('every website is at example.com', sites.length >= 6 && sites.every((site) => /^https:\/\/[a-z]+\.example\.com$/.test(site)));
const programs = migration.match(/'[^']*(Recovery|Center|IOP|Sober Living|Counseling|Services|Program)[^']*\(sample\)'/g) || [];
ok('every sample program says (sample) in its name', programs.length >= 8);
ok('no sample case is a captured lead, so none can start a new-lead push', !/INSERT INTO public\.cases \([^)]*lead_captured_at/.test(migration));
ok('only a sign-up that sends the marker and names its practice is seeded',
  /v_wants_samples boolean := coalesce\(v_meta->>'sample_workspace', ''\) = '1';/.test(migration)
  && /IF v_practice IS NOT NULL AND v_wants_samples THEN\s+BEGIN\s+PERFORM public\.seed_sample_workspace\(v_org, NEW\.id\);\s+EXCEPTION WHEN OTHERS THEN/.test(migration));
check('seed_sample_workspace is called from the sign-up trigger and nowhere else', (migration.match(/PERFORM public\.seed_sample_workspace\(/g) || []).length, 1);

// ─── Only a client that can show sample rows is given them ──────────────────
// The builds already in the App Store load every row and have no badge and
// no Remove button, so the database hides sample rows from a request that
// does not carry the header, and this client sends it on every database
// request (finding A of the 2026-11-28 audit).
const ROOT_TABLES = ['partners', 'cases', 'referrals', 'match_profiles', 'follow_ups'];
const CHILD_TABLES = { case_contacts: ['case_id', 'cases'], case_stage_history: ['case_id', 'cases'], vob_requests: ['case_id', 'cases'],
  touches: ['partner_id', 'partners'], program_credentials: ['partner_id', 'partners'], user_favorites: ['target_id', 'partners'] };
const policyOf = (table) => (statements.find((statement) => statement.includes(`CREATE POLICY "${table}: sample rows on request" ON public.${table} AS RESTRICTIVE FOR ALL`)) || '').replace(/\s+/g, ' ').trim();
for (const table of ROOT_TABLES) {
  ok(`${table}: a sample row is hidden unless the request says it can show them, for reads and writes`,
    policyOf(table).includes('USING (NOT is_sample OR (SELECT public.sample_rows_visible())) WITH CHECK (NOT is_sample OR (SELECT public.sample_rows_visible()));'));
}
for (const [table, [column, parent]] of Object.entries(CHILD_TABLES)) {
  ok(`${table}: a child of a hidden ${parent === 'cases' ? 'case' : 'program'} is hidden`,
    policyOf(table).includes('USING ((SELECT public.sample_rows_visible()) OR ')
    && policyOf(table).endsWith(`${column} <> ALL ((SELECT public.sample_parent_ids('${parent}'))::uuid[]));`));
}
check('eleven tables carry the rule, and each can be made again (a second run)', [
  (migration.match(/^CREATE POLICY "[a-z_]+: sample rows on request"/gm) || []).length,
  (migration.match(/^DROP POLICY IF EXISTS "[a-z_]+: sample rows on request"/gm) || []).length,
], [11, 11]);
ok('every rule reads the header through a sub-select, so it is worked out once a statement and not once a row',
  (migration.match(/public\.sample_rows_visible\(\)/g) || []).length >= 16
  && (migration.match(/CREATE POLICY[\s\S]*?;/g) || []).every((policy) => !/[^(]\s*public\.sample_rows_visible\(\)/.test(policy.replace(/\(SELECT public\.sample_rows_visible\(\)\)/g, ''))));
ok('a missing or broken headers setting means "not shown", never an error',
  /RETURN coalesce\(\(nullif\(current_setting\('request\.headers', true\), ''\)::jsonb ->> 'x-referralfit-samples'\) = '1', false\);\s+EXCEPTION WHEN OTHERS THEN\s+RETURN false;/.test(migration));
ok('remove_sample_data never asks whether the header came', !/sample_rows_visible/.test(statements.find((statement) => statement.includes('FUNCTION public.remove_sample_data()')))
  && !/sample_rows_visible/.test(statements.find((statement) => statement.includes('FUNCTION public.sample_delete_rows(p_org uuid)'))));

// The real src/lib/supabase.ts, with supabase-js and the two native modules
// stubbed: what createClient is given, and what its fetch lets through.
transpile('src/lib/supabase.ts', 'real/supabase.js');
stub('node_modules/expo-secure-store/index.js', 'module.exports = {};');
stub('node_modules/@supabase/supabase-js/index.js', 'exports.createClient = (url, key, options) => { globalThis.__sampleFake.client = { url, key, options }; return {}; };');
const realSupabase = require(path.join(tmpDir, 'real', 'supabase.js'));
check('the header and its value, as the database reads them', [realSupabase.SAMPLE_ROWS_HEADER, realSupabase.SAMPLE_ROWS_HEADER_VALUE], ['x-referralfit-samples', '1']);
ok('the migration compares the same header with the same value',
  migration.includes(`::jsonb ->> '${realSupabase.SAMPLE_ROWS_HEADER}') = '${realSupabase.SAMPLE_ROWS_HEADER_VALUE}'`));
ok('lower case, as PostgREST names a header when it hands it to the database', realSupabase.SAMPLE_ROWS_HEADER === realSupabase.SAMPLE_ROWS_HEADER.toLowerCase());
check('the one Supabase client sends it with every request (global.headers), phone and web', fake.client.options.global.headers, { 'x-referralfit-samples': '1' });
const supabaseSource = read('src/lib/supabase.ts');
check('one client, and nothing else in the app makes another', [(supabaseSource.match(/createClient\(/g) || []).length,
  ['App.tsx', 'index.ts'].filter((file) => /createClient\(/.test(read(file))).length], [1, 0]);
ok('the header is set where the client is made, by name', /global: \{ fetch: supabaseFetch, headers: \{ \[SAMPLE_ROWS_HEADER\]: SAMPLE_ROWS_HEADER_VALUE \} \},/.test(supabaseSource));
// supabase-js adds its global headers to sign-in, storage and Edge Function
// requests too. Our Edge Functions answer a browser's "may I send this
// header" with a fixed list, so the header must not ride on those.
const sent = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => { sent.push({ url: String(input), header: new Headers(init?.headers).get('x-referralfit-samples'), auth: new Headers(init?.headers).get('authorization') }); return 'response'; };
try {
  const clientFetch = fake.client.options.global.fetch;
  const withHeader = () => new Headers({ apikey: 'k', authorization: 'Bearer t', 'x-client-info': 'supabase-js', 'x-referralfit-samples': '1' });
  for (const url of ['https://x.supabase.co/rest/v1/partners?select=*', 'https://x.supabase.co/rest/v1/rpc/remove_sample_data',
    'https://x.supabase.co/functions/v1/ai-assist', 'https://x.supabase.co/functions/v1/draft-follow-up', 'https://x.supabase.co/functions/v1/day-review',
    'https://x.supabase.co/auth/v1/token?grant_type=refresh_token', 'https://x.supabase.co/storage/v1/object/case-documents/u/c/d.pdf']) {
    await clientFetch(url, { method: 'POST', headers: withHeader() });
  }
  await clientFetch('https://x.supabase.co/auth/v1/user', { headers: { apikey: 'k', 'x-referralfit-samples': '1' } }); // a plain object, as auth-js sends
  await clientFetch('https://x.supabase.co/functions/v1/ai-assist'); // no init at all
  check('database requests carry the header, and nothing else does', sent.map((request) => `${request.url.replace('https://x.supabase.co', '').split('?')[0]} ${request.header ?? '-'}`), [
    '/rest/v1/partners 1', '/rest/v1/rpc/remove_sample_data 1', '/functions/v1/ai-assist -', '/functions/v1/draft-follow-up -', '/functions/v1/day-review -',
    '/auth/v1/token -', '/storage/v1/object/case-documents/u/c/d.pdf -', '/auth/v1/user -', '/functions/v1/ai-assist -',
  ]);
  ok('taking it off a request leaves the rest of that request\'s headers alone', sent.slice(0, 7).every((request) => request.auth === 'Bearer t'));
} finally {
  globalThis.fetch = realFetch;
}
for (const name of ['ai-assist', 'day-review', 'draft-follow-up']) {
  ok(`${name} tells a browser which headers it takes, and this one is not among them (so it must never be sent there)`,
    /'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type'/.test(read(`supabase/functions/${name}/index.ts`)));
}

// ─── Joining a practice, and placement decisions ────────────────────────────
// Findings B and C of the same audit.
const moveRows = statements.find((statement) => statement.includes('FUNCTION public.org_move_workspace_rows(p_from uuid, p_to uuid)')) || '';
ok('joining a practice moves the invitations sent to programs and the first-call record',
  /UPDATE public\.program_invites\s+SET org_id = p_to WHERE org_id = p_from;/.test(moveRows) && /UPDATE public\.lead_first_call_nudges SET org_id = p_to WHERE org_id = p_from;/.test(moveRows));
ok('...and adds the usage counts to the practice\'s, to the same ceiling usage_add keeps',
  /INSERT INTO public\.usage_counts AS u \(org_id, day, feature, count\)\s+SELECT p_to, s\.day, s\.feature, s\.count FROM public\.usage_counts s WHERE s\.org_id = p_from\s+ON CONFLICT \(org_id, day, feature\) DO UPDATE\s+SET count = least\(u\.count \+ EXCLUDED\.count, 5000\), updated_at = now\(\);/.test(moveRows)
  && /least\(u\.count \+ EXCLUDED\.count, 5000\)/.test(read('supabase/migrations/20261128120000_usage_counts.sql')));
ok('a placement decision is checked: its match, case, referral, chosen program and listed programs are one kind',
  /CREATE TRIGGER placement_decisions_sample_kind\s+BEFORE INSERT OR UPDATE OF match_profile_id, case_id, referral_id, chosen_partner_id, candidates ON public\.placement_decisions\s+FOR EACH ROW EXECUTE FUNCTION public\.sample_same_kind_guard\(\s*'match_profile_id:match_profiles', 'case_id:cases', 'referral_id:referrals', 'chosen_partner_id:partners',\s*'candidates\.partnerId:partners'\);/.test(migration));
ok('...and the list is read under the key the app writes it with', /candidates: decision\.candidates\.map\(\(candidate\) => \(\{ \.\.\.candidate, partnerId: safeId\(candidate\.partnerId\) \}\)\),/.test(store));

// ─── The sign-up asks for it ────────────────────────────────────────────────
// Sign-ups from a build without the Sample badge and "Remove sample data"
// must open empty, so the server seeds only a sign-up that carries the
// marker, and the marker is sent from the same bundle as that UI.
transpile('src/lib/auth-flows.ts', 'lib/auth-flows.js');
const flows = require(path.join(tmpDir, 'lib', 'auth-flows.js'));
check('Create account sends the two names and sample_workspace: 1', flows.signUpMetadata('Bend Family Interventions', 'Matt'),
  { practice_name: 'Bend Family Interventions', display_name: 'Matt', sample_workspace: 1 });
check('the marker is the value the server compares with', [flows.SAMPLE_WORKSPACE_MARKER, String(flows.SAMPLE_WORKSPACE_MARKER)], [1, '1']);
const login = read('src/lib/LoginScreen.tsx');
ok('the one sign-up call (phone and web share LoginScreen) sends signUpMetadata',
  (login.match(/supabase\.auth\.signUp\(/g) || []).length === 1 && /data: signUpMetadata\(practice, name\),/.test(login));
ok('no other sign-up in src sends its own metadata', !/practice_name\s*:/.test(read('App.tsx')) && !/sample_workspace/.test(read('App.tsx')));
ok('the Center Portal sign-up (programs) sends no marker', !/sample_workspace/.test(read('portal/src/App.tsx')));
ok('joining another practice removes the samples first', /org_move_workspace_rows[\s\S]{0,200}BEGIN\s+PERFORM public\.sample_delete_rows\(p_from\);/.test(migration));
ok('the App Review seed script is untouched by sample rows: it never sets is_sample', !/is_sample/.test(read('supabase/preflight/app_review_demo_account.sql')));

// ─── Wiring: on the screens ─────────────────────────────────────────────────
// The Create account form already sends the marker, so every screen that
// lists a case, a program, a follow-up, a referral or a match shows the
// badge, the banner is on Home, and each send the server refuses for a
// sample row is stopped in the app first (docs/SAMPLE_WORKSPACE.md, WIRING).
const MODEL = 'src/app/model';
// A function's text, from `function name(` to the closing brace at its own indentation.
function fn(file, name) {
  const source = read(file);
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${file}: function ${name} is there`);
  const lineStart = source.lastIndexOf('\n', start) + 1;
  const indent = source.slice(lineStart, start).match(/^[ \t]*/)[0];
  const end = source.indexOf(`\n${indent}}\n`, start);
  return source.slice(start, end + indent.length + 2);
}
const count = (source, pattern) => (source.match(pattern) || []).length;

// One index for every screen, worked out from the five lists.
const samplesModel = read(`${MODEL}/samples.ts`);
ok('one sample index, from the lists as loaded', /const sampleIdx = useMemo\(\s*\(\) => sampleIndex\(\{ partners, cases, referrals, referralMatches, followUps \}\),\s*\[partners, cases, referrals, referralMatches, followUps\],\s*\);/.test(samplesModel));
ok('the banner shows while anything is sample', /const showSampleBanner = sampleIdx\.cases\.size \+ sampleIdx\.partners\.size \+ sampleIdx\.followUps\.size\s*\+ sampleIdx\.referrals\.size \+ sampleIdx\.matches\.size > 0;/.test(samplesModel));
const appModel = read('src/app/useAppModel.ts');
ok('the app model holds it and every screen gets it', /const sampleState = useSampleState\(networkState, caseState\);/.test(appModel) && /\.\.\.sampleState,/.test(appModel) && /\.\.\.sampleActions,/.test(appModel));
ok('no sample state is kept apart from the lists (an account switch empties it with them)', !/useState/.test(samplesModel));

// The Home banner and "Remove sample data".
const home = read('src/app/screens/HomeScreen.tsx');
ok('the banner is on Home, under the refresh notice, above Today',
  /\{renderRefreshNotice\(\{ app \}\)\}\s*(\{\/\*[^\n]*\*\/\}\s*)?<SampleBanner key=\{activeUserId\} visible=\{showSampleBanner\} userId=\{activeUserId\} onRemoved=\{\(\) => afterSamplesRemoved\(activeUserId\)\} style=\{styles\.sampleBanner\} \/>\s*<View style=\{styles\.welcomeRow\}>/.test(home));
check('...and nowhere else', ['App.tsx', ...['screens', 'sheets', 'components'].flatMap((dir) => readdirSync(path.join(repoRoot, 'src/app', dir)).map((name) => `src/app/${dir}/${name}`))]
  .filter((file) => /<SampleBanner\b/.test(read(file))), ['src/app/screens/HomeScreen.tsx']);
const banner = read('src/lib/SampleBanner.tsx');
ok('Remove asks first, and tells the app only after the server has removed them',
  /Alert\.alert\(SAMPLE_REMOVE_CONFIRM_TITLE, SAMPLE_REMOVE_CONFIRM_BODY, \[\s*\{ text: 'Cancel', style: 'cancel' \},\s*\{ text: 'Remove', style: 'destructive', onPress: \(\) => \{ void remove\(\); \} \},/.test(banner)
  && /const removed = await removeSampleData\(userId\);\s*await onRemoved\(removed\);/.test(banner));
const removed = fn(`${MODEL}/samples.ts`, 'afterSamplesRemoved');
ok('after the removal: only for the account that asked, counted once', /^function afterSamplesRemoved\(initiatingUserId: string\) \{\s*if \(!initiatingUserId \|\| activeUserIdRef\.current !== initiatingUserId\) return;\s*countUse\('sample_removed'\);/.test(removed) && count(removed, /countUse\(/g) === 1);
for (const [setter, test] of [
  ['setPartners', 'partnerIsSample'], ['setCases', 'caseIsSample'], ['setReferrals', 'referralIsSample'], ['setReferralMatches', 'matchIsSample'],
  ['setFollowUps', 'followUpIsSample'], ['setTouches', 'touchIsSample'], ['setAllCaseContacts', 'contactIsSample'],
]) ok(`the samples leave the screen at once: ${setter}`, removed.includes(`${setter}(drop((item) => ${test}(item, idx)));`));
ok('a refresh that read before the removal cannot paint them back, and the server copy is read again',
  removed.indexOf('localChangeSerialRef.current += 1;') > 0 && removed.indexOf('localChangeSerialRef.current += 1;') < removed.indexOf('setPartners(')
  && /refreshAfterServerChange\(\);\s*\}\s*$/.test(removed));
ok('a sample case, program or match that is open closes with them',
  /if \(now\.activeCaseId && idx\.cases\.has\(now\.activeCaseId\.toLowerCase\(\)\)\) \{[\s\S]{0,300}now\.closeCase\(\);/.test(removed)
  && /if \(now\.selectedPartner && partnerIsSample\(now\.selectedPartner, idx\)\) setSelectedPartner\(null\);/.test(removed)
  && /if \(formOnSample\) \{[\s\S]{0,300}applyMatchToForm\(null\);/.test(removed));
ok('clearing the match form there is not a new match started (no count)', !/startNewReferralMatch|clearQuickMatch|openQuickMatch/.test(removed));

// The badge: every list and every header.
const BADGES = [
  ['src/app/screens/HomeScreen.tsx', /<SampleBadge sample=\{todayCardIsSample\(card, sampleIdx\)\}/g, 2, 'Today cards (a step, a stay-in-touch card, a case with no next step)'],
  ['src/app/screens/HomeScreen.tsx', /<SampleBadge sample=\{caseIsSample\(\{ id: row\.caseId \}, sampleIdx\)\}/g, 1, 'Placements in progress'],
  ['src/app/screens/HomeScreen.tsx', /<SampleBadge sample=\{matchIsSample\(item, sampleIdx\)\}/g, 1, 'Matches without a case'],
  ['src/app/screens/HomeScreen.tsx', /<SampleBadge sample=\{partnerIsSample\(\{ id: item\.partnerId \}, sampleIdx\)\}/g, 1, 'Credentials to check'],
  ['src/app/screens/HomeScreen.tsx', /<SampleBadge sample=\{caseIsSample\(record, sampleIdx\)\}/g, 1, 'Home, Active cases'],
  ['src/app/screens/HomeScreen.tsx', /<SampleBadge sample=\{partnerIsSample\(partner, sampleIdx\)\}/g, 1, 'Home, Partner activity'],
  ['src/app/screens/HomeScreen.tsx', /<SampleBadge sample=\{referralIsSample\(referral, sampleIdx\)\}/g, 1, 'Home, Recent activity'],
  ['src/app/screens/CasesScreen.tsx', /<SampleBadge sample=\{caseIsSample\(record, sampleIdx\)\}/g, 2, 'a case row, and a case in the search results'],
  ['src/app/screens/DirectoryScreen.tsx', /<PartnerCard partner=\{partner\}[^\n]*sample=\{partnerIsSample\(partner, sampleIdx\)\}/g, 1, 'a program card in Directory'],
  ['src/app/components/PartnerCard.tsx', /<SampleBadge sample=\{sample\}/g, 1, 'the program card draws it'],
  ['src/app/screens/ReferralsScreen.tsx', /<SampleBadge sample=\{referralIsSample\(referral, sampleIdx\)\}/g, 1, 'a referral row'],
  ['src/app/screens/ReferralsScreen.tsx', /<SampleBadge sample=\{partnerIsSample\(partner, sampleIdx\)\}/g, 1, 'Referrals, Partner activity'],
  ['src/app/screens/MatchScreen.tsx', /<SampleBadge sample=\{matchFormIsSample\}/g, 1, 'the open match'],
  ['src/app/screens/MatchScreen.tsx', /<SampleBadge sample=\{partnerIsSample\(match\.partner, sampleIdx\)\}/g, 1, 'a ranked program'],
  ['src/app/sheets/CaseDetailModal.tsx', /<Text style=\{styles\.profileOrg\}>\{record\.title\}<\/Text>\s*<SampleBadge sample=\{sampleCase\}/g, 1, 'the case file header'],
  ['src/app/sheets/CasePlacementSection.tsx', /<SampleBadge sample=\{matchIsSample\(placement\.match, sampleIdx\)\}/g, 1, 'the case\'s saved match'],
  ['src/app/sheets/CasePlacementSection.tsx', /<SampleBadge sample=\{referralIsSample\(referral, sampleIdx\)\}/g, 1, 'the case\'s referrals'],
  ['src/app/sheets/PartnerDetailModal.tsx', /<Text style=\{styles\.profileName\}>\{selectedPartner\.name\}<\/Text>\s*<SampleBadge sample=\{samplePartner\}/g, 1, 'the partner page header'],
  ['src/app/sheets/QuickAddSheet.tsx', /<SampleBadge sample=\{quickAddForm\.targetType === 'case' \? caseIsSample\(option as CaseRecord, sampleIdx\) : partnerIsSample\(option as Partner, sampleIdx\)\}/g, 1, 'a case or program picked for a new step'],
  ['src/app/sheets/AddReferralModal.tsx', /<SampleBadge sample=\{partnerIsSample\(partner, sampleIdx\)\}/g, 1, 'a program picked for a referral'],
  ['src/app/sheets/VobRequestModal.tsx', /<SampleBadge sample=\{partnerIsSample\(partner, sampleIdx\)\}/g, 1, 'a program picked for a benefits check'],
];
for (const [file, pattern, times, what] of BADGES) check(`the Sample badge: ${what}`, count(read(file), pattern), times);
ok('the case file and the partner page ask the index, not only the row', /const sampleCase = caseIsSample\(record, sampleIdx\);/.test(read('src/app/sheets/CaseDetailModal.tsx'))
  && /const samplePartner = partnerIsSample\(selectedPartner, sampleIdx\);/.test(read('src/app/sheets/PartnerDetailModal.tsx')));
ok('an edited sample program keeps its mark on screen', /\.\.\.\(existing\?\.isSample \? \{ isSample: true as const \} : \{\}\),/.test(fn(`${MODEL}/directory.ts`, 'savePartner')));

// Matching: the match on the form knows its kind, and every direct prior does too.
const live = read(`${MODEL}/live.ts`);
ok('the match on the form is a sample one when it is saved as one or is for a sample case',
  /const matchFormIsSample = Boolean\(selectedMatchId && sampleIdx\.matches\.has\(selectedMatchId\.toLowerCase\(\)\)\)\s*\|\| Boolean\(matchCaseId && sampleIdx\.cases\.has\(matchCaseId\.toLowerCase\(\)\)\);/.test(live)
  && /\.\.\.\(matchFormIsSample \? \{ isSample: true \} : \{\}\),\s*\}\), \[[^\]]*matchFormIsSample\]\);/.test(live));
ok('the ranking is still matching.ts alone (it leaves sample programs out of a real match by itself)',
  /const matches = useMemo\(\s*\(\) => rankPrograms\(draftMatchProfile, partners, scorecards, bedOptions\),/.test(read(`${MODEL}/lookups.ts`))
  && !/partnersForMatch/.test(read(`${MODEL}/lookups.ts`)) && !/partnersForMatch/.test(read('src/app/screens/MatchScreen.tsx')));
const appCode = ['App.tsx', ...readdirSync(path.join(repoRoot, MODEL)).map((name) => `${MODEL}/${name}`)].map(read).join('\n');
check('no direct trackRecordPrior call is left without the match\'s kind', [count(appCode, /trackRecordPrior\(scorecards\)/g), count(appCode, /trackRecordPrior\(scorecards, matchIsSample\((match|matchProfile), sampleIdx\)\)/g)], [0, 3]);
ok('a real match with only sample programs on file says why the list is empty', /const onlySamplePrograms = !matchFormIsSample && partners\.length > 0 && partners\.every\(\(partner\) => partnerIsSample\(partner, sampleIdx\)\);/.test(read('src/app/screens/MatchScreen.tsx'))
  && /Sample programs are not shown for a real family\./.test(read('src/app/screens/MatchScreen.tsx')));

// The guards: the reason is shown in place of the sheet, before anything is sent.
const GUARDS = [
  [`${MODEL}/match.ts`, 'openPlacementSheet', /const saved = await currentOrSavedMatch\(\);\s*if \(!saved\) return;\s*if \(anySheetOpenRef\.current[^\n]*\) return;\s*(\/\/[^\n]*\n\s*)*if \(blockedForSample\('ask_programs', \{ match: saved, case: saved\.caseId \? caseById\.get\(saved\.caseId\) : null, partners: matches\.map\(\(score\) => score\.partner\) \}, sampleIdx\)\) return;\s*setPlacementSheet\(/, 'Ask programs'],
  [`${MODEL}/match.ts`, 'openMatchedReferral', /if \(!requireMatchCase\('refer'\)\) return;\s*(\/\/[^\n]*\n\s*)*if \(blockedForSample\('send_packet', \{ \.\.\.formSampleTarget, partner: partnerById\.get\(partnerId\) \}, sampleIdx\)\) return;\s*const openings = screenOpenings\(\);\s*const referralMatch = await saveCurrentReferralMatch\(\);/, 'Assign & refer, before the match is saved'],
  [`${MODEL}/referrals.ts`, 'addReferral', /const chosenPartner = partners\.find\(\(item\) => item\.id === referralForm\.partnerId\);\s*(\/\/[^\n]*\n\s*)*if \(activeReferralMatchId && chosenPartner && blockedForSample\('send_packet', \{\s*partner: chosenPartner,\s*match: referralMatches\.find\(\(item\) => item\.id === activeReferralMatchId\) \?\? null,\s*\}, sampleIdx\)\) return;/, 'Assign & refer, when the program is changed on the form'],
  [`${MODEL}/packets.ts`, 'openPacketComposer', /if \(!requireMatchCase\('packet'\)\) return;\s*(\/\/[^\n]*\n\s*)*if \(blockedForSample\('send_packet', \{ \.\.\.formSampleTarget, partner \}, sampleIdx\)\) return;\s*if \(!licenseChecked/, 'Send packet, before the match is saved'],
  [`${MODEL}/packets.ts`, 'openPacketForAssigned', /if \(!partner\) return;\s*if \(blockedForSample\('send_packet', \{ partner, match: matchProfile, case: matchProfile\.caseId \? caseById\.get\(matchProfile\.caseId\) : null \}, sampleIdx\)\) return;/, 'Send packet for a match already referred'],
  [`${MODEL}/directory.ts`, 'submitPartnerForDirectory', /^function submitPartnerForDirectory\(partner: Partner\) \{\s*(\/\/[^\n]*\n\s*)*if \(blockedForSample\('directory', \{ partner \}, sampleIdx\)\) return;/, 'Submit to directory'],
  [`${MODEL}/cases.ts`, 'pickCaseDocument', /^function pickCaseDocument\(\) \{\s*if \(!activeCase \|\| !session\?\.user\?\.id\) return;\s*(\/\/[^\n]*\n\s*)*if \(blockedForSample\('document', \{ case: activeCase \}, sampleIdx\)\) return;\s*let result/, 'Add a document, before the photo picker opens'],
  [`${MODEL}/benefits.ts`, 'vobBlockedForSample', /if \(!partner \|\| caseIsSample\(record, sampleIdx\) === partnerIsSample\(partner, sampleIdx\)\) return false;\s*return blockedForSample\('benefits_check', \{ case: record, partner \}, sampleIdx\);/, 'a benefits check only when the case and the program are not the same kind'],
  [`${MODEL}/benefits.ts`, 'submitVobRequest', /const partner = form\.partnerId \? partners\.find\(\(item\) => item\.id === form\.partnerId\) : undefined;\s*if \(vobBlockedForSample\(record, partner\)\) return;/, 'Request VOB from the case file'],
  [`${MODEL}/benefits.ts`, 'quickRequestVob', /if \(!record\) return;\s*if \(vobBlockedForSample\(record, partner\)\) return;[\s\S]*?const candidates = cases\.filter\(isOpenCase\)\.filter\(\(record\) => caseIsSample\(record, sampleIdx\) === samplePartner\)/, 'Request VOB from a program, and the families offered are its own kind'],
  [`${MODEL}/match.ts`, 'attachMatchToCase', /if \(caseIsSample\(record, sampleIdx\) !== Boolean\(match && matchIsSample\(match, sampleIdx\)\)\) \{\s*Alert\.alert\('Sample data',[^\n]*\);\s*return;\s*\}\s*if \(target\.kind === 'form'\) \{/, 'a match is never joined to a case of the other kind'],
];
for (const [file, name, shape, what] of GUARDS) ok(`guard: ${what}`, shape.test(fn(file, name)));
const caseFile = read('src/app/sheets/CaseDetailModal.tsx');
ok('guard: the Family assessment row, before the sheet opens', /onPress=\{\(\) => \{\s*(\/\/[^\n]*\n\s*)*if \(blockedForSample\('family_assessment', \{ case: record \}, sampleIdx\)\) return;\s*flushPendingCaseFields\(\);\s*setFamilyAssessmentCaseId\(record\.id\);\s*\}\}/.test(caseFile));
check('...and it is the only way that sheet opens', count(['App.tsx', ...['screens', 'sheets'].flatMap((dir) => readdirSync(path.join(repoRoot, 'src/app', dir)).map((name) => `src/app/${dir}/${name}`))].map(read).join('\n'), /setFamilyAssessmentCaseId\(record\.id\)/g), 1);
ok('guard: contract and payment links, the reason in place of the panel', /\{sampleCase\s*\? <SampleGuardNotice message=\{sampleSendBlock\('contract', \{ case: record \}, sampleIdx\)\} style=\{styles\.sampleNotice\} \/>\s*: <CaseIntegrationPanel record=\{record\} integrations=\{businessData\.integrations\} onChanged=\{refreshBusiness\} \/>\}/.test(caseFile));
ok('guard: documents say why before the add button', /<SampleGuardNotice message=\{sampleSendBlock\('document', \{ case: record \}, sampleIdx\)\} style=\{styles\.sampleNotice\} \/>\s*<View style=\{styles\.caseDocAddRow\}>/.test(caseFile));
ok('a real family\'s cost panel never lists a sample program', /partners=\{partnersForMatch\(partners, sampleCase\)\}/.test(caseFile));
const partnerPage = read('src/app/sheets/PartnerDetailModal.tsx');
ok('guard: the Shared directory section shows the reason in place of Submit', /if \(samplePartner\) return <SampleGuardNotice message=\{sampleSendBlock\('directory', \{ partner: selectedPartner \}, sampleIdx\)\} style=\{styles\.sampleNotice\} \/>;/.test(partnerPage));
ok('guard: handoffs are offered real referrals only', /const real = referrals\.filter\(\(item\) => !referralIsSample\(item, sampleIdx\)\);\s*return real\.length === referrals\.length \? referrals : real;/.test(samplesModel)
  && /<HandoffsSheet\s*visible=\{showHandoffs\}\s*referrals=\{handoffReferrals\}/.test(read('App.tsx')));
ok('the benefits-check picker offers programs of the case\'s own kind', /const partners = partnersForMatch\(allPartners, caseIsSample\(record, sampleIdx\)\);/.test(read('src/app/sheets/VobRequestModal.tsx')));
ok('assigning a match offers programs of the match\'s own kind; a referral logged by hand may name any', /const partners = matchedReferral \? partnersForMatch\(allPartners, matchIsSample\(matchedReferral, sampleIdx\)\) : allPartners;/.test(read('src/app/sheets/AddReferralModal.tsx')));
// No guard reads anything but the sample index: a real row is never stopped (the rule itself is tested above).
for (const file of [`${MODEL}/match.ts`, `${MODEL}/packets.ts`, `${MODEL}/referrals.ts`, `${MODEL}/directory.ts`, `${MODEL}/cases.ts`, `${MODEL}/benefits.ts`, 'src/app/sheets/CaseDetailModal.tsx']) {
  for (const call of read(file).match(/blockedForSample\([^\n]*/g) || []) ok(`${file}: every guard passes the index`, /, sampleIdx\)\)? ?(return|;)|, sampleIdx\);/.test(call) || /^blockedForSample\('send_packet', \{$/.test(call) || /import/.test(call));
}

// ─── Totals on screen count the practice's own rows (audit 2026-11-28) ───────
// The sample rows stay listed with their badge; they are never added up.
{
  const paidCases = [caseRecord('sc-paid', { isSample: true, status: 'engaged', paidAmount: 4500, quotedAmount: 9000 }), caseRecord('rc-paid', { status: 'engaged', paidAmount: 1200, quotedAmount: 2000 }), caseRecord('rc-closed', { status: 'closed', paidAmount: 300, quotedAmount: 900 })];
  const busyPartners = [partner('sp-busy', { isSample: true, inbound: 3, outbound: 4 }), partner('rp-busy', { inbound: 1, outbound: 2 }), partner('rp-quiet')];
  const realRows = sample.withoutSamples({ partners: busyPartners, cases: paidCases });
  // The same sums the screens run (CasesScreen, live.ts totals), over what withoutSamples leaves.
  const open = (record) => record.status !== 'closed' && record.status !== 'lost';
  check('revenue and open balance leave the sample case out', [
    realRows.cases.reduce((sum, record) => sum + record.paidAmount, 0),
    realRows.cases.filter(open).reduce((sum, record) => sum + Math.max((record.quotedAmount ?? record.paidAmount) - record.paidAmount, 0), 0),
  ], [1500, 800]);
  check('the referral ledger and the partner count leave the sample program out', [
    realRows.partners.reduce((sum, item) => sum + item.inbound, 0),
    realRows.partners.reduce((sum, item) => sum + item.outbound, 0),
    realRows.partners.filter((item) => item.inbound + item.outbound > 0).length,
    realRows.partners.length,
  ], [1, 2, 1, 2]);
  ok('one place works out the real rows, from withoutSamples', /const realRows = useMemo\(\(\) => withoutSamples\(\{ partners, cases \}\), \[partners, cases\]\);\s*const realPartners = realRows\.partners \?\? partners;\s*const realCases = realRows\.cases \?\? cases;/.test(samplesModel)
    && /return \{ sampleIdx, showSampleBanner, handoffReferrals, realPartners, realCases \};/.test(samplesModel));
  const casesScreen = read('src/app/screens/CasesScreen.tsx');
  ok('Cases: total paid revenue and the open quoted balance are summed over real cases', /const totalRevenue = realCases\.reduce\(\(sum, record\) => sum \+ record\.paidAmount, 0\);\s*const openBalance = realCases\.filter\(isOpenCase\)\.reduce\(/.test(casesScreen)
    && !/= cases\.reduce\(|= openCases\.reduce\(/.test(casesScreen));
  ok('Cases: the sample case is still listed, with its badge', /const openCases = cases\.filter\(isOpenCase\)/.test(casesScreen) && /<SampleBadge sample=\{caseIsSample\(record, sampleIdx\)\}/.test(casesScreen));
  const liveModel = read(`${MODEL}/live.ts`);
  ok('Referrals and Home: inbound, outbound and active partners are summed over real partners', /const totals = useMemo\(\(\) => \(\{\s*inbound: realPartners\.reduce\(\(sum, partner\) => sum \+ partner\.inbound, 0\),\s*outbound: realPartners\.reduce\(\(sum, partner\) => sum \+ partner\.outbound, 0\),\s*active: realPartners\.filter\(\(partner\) => partner\.inbound \+ partner\.outbound > 0\)\.length,\s*\}\), \[realPartners\]\);/.test(liveModel));
  const referralsScreen = read('src/app/screens/ReferralsScreen.tsx');
  ok('Referrals: the ledger shows those totals and nothing counted on the screen itself', /\{totals\.inbound\}/.test(referralsScreen) && /\{totals\.outbound\}/.test(referralsScreen) && /\{totals\.active\}/.test(referralsScreen) && !/\.reduce\(/.test(referralsScreen));
  const homeScreen = read('src/app/screens/HomeScreen.tsx');
  ok('Home: "Network partners" counts real partners', /<Text style=\{styles\.statNumber\}>\{realPartners\.length\}<\/Text>\s*<Text style=\{styles\.statLabel\}>Network partners<\/Text>/.test(homeScreen) && !/\{partners\.length\}/.test(homeScreen));
  const directoryScreen = read('src/app/screens/DirectoryScreen.tsx');
  ok('Directory: the count is of real partners, and says so while samples are listed', /\{countOf\(realPartners\.length, 'person or program', 'people and programs'\)\}\{realPartners\.length < partners\.length \? ', not counting samples' : ''\}/.test(directoryScreen) && !/\{partners\.length\} people/.test(directoryScreen));
}

// ─── Decided 2026-11-28: Assign & refer stays blocked between two sample rows ─
check('a sample case and a sample program: Assign & refer and Send packet are still stopped', [
  sample.sampleSendBlock('send_packet', { match: referralMatches[0], case: cases[0], partner: partners[0] }, index),
  sample.sampleSendBlock('send_packet', { match: referralMatches[1], case: cases[0], partner: partners[1] }, index),
], Array(2).fill('This is sample data: add a real case to send this'));
ok('the decision is written down', /Decided 2026-11-28 \(audit\): it\s+stays blocked/.test(read('docs/SAMPLE_WORKSPACE.md')));

// ─── Wiring: the doc says where each piece is ───────────────────────────────
ok('docs/SAMPLE_WORKSPACE.md exists', existsSync(path.join(repoRoot, 'docs/SAMPLE_WORKSPACE.md')));
const doc = read('docs/SAMPLE_WORKSPACE.md');
ok('the doc has the WIRING section and the usage count', /## WIRING/.test(doc) && doc.includes("countUse('sample_removed')"));
ok('the doc has the schema_migrations line', doc.includes("VALUES ('20261128140000', 'sample_workspace')"));
const chain = JSON.parse(read('package.json')).scripts.test;
ok('npm test runs this file before the offline sync test',
  chain.indexOf('node scripts/sample-workspace-test.mjs') > 0 && chain.indexOf('node scripts/sample-workspace-test.mjs') < chain.indexOf('node scripts/offline-sync-test.mjs'));

// ─── The marker and the banner travel together ──────────────────────────────
// Kept last, so everything above is checked first. While Create account
// sends the sample marker, some screen under src/app must mount the Home
// banner (the only place "Remove sample data" lives). A build that seeds new
// practices and has no banner must not go out.
{
  const { appSourceParts } = await import('./lib/app-source.mjs');
  const sendsMarker = 'sample_workspace' in flows.signUpMetadata('Practice', 'Name');
  const mounts = appSourceParts().filter((part) => part.file.startsWith('src/app/') && /<SampleBanner\b|\bSampleBanner\(/.test(part.text)).map((part) => part.file);
  ok(`the sign-up sends the sample marker, so a screen under src/app mounts SampleBanner (found in: ${mounts.join(', ') || 'none'})`, !sendsMarker || mounts.length > 0);
}

console.log(`sample-workspace-test: ${checks} checks passed`);
