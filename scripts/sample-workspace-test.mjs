// Sample workspace (docs/SAMPLE_WORKSPACE.md): the client side, in plain node.
//   - src/lib/sample-data.ts: what counts as sample, the guards, the remove
//     call and its offline handling (store and Supabase stubbed);
//   - the exclusions the app applies itself: matching, the Business
//     dashboard, local reminders, Day review;
//   - source shapes: the app never writes is_sample, the migration is
//     transit-safe and its content is fictional.
// The database side is supabase/tests/sample_workspace_test.sql.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
for (const name of ['errors', 'sample-data', 'matching', 'beds', 'business', 'outcomes', 'insurance', 'paging', 'notifications']) {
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

// ─── Wiring: the doc says where each piece goes ─────────────────────────────
ok('docs/SAMPLE_WORKSPACE.md exists', existsSync(path.join(repoRoot, 'docs/SAMPLE_WORKSPACE.md')));
const doc = read('docs/SAMPLE_WORKSPACE.md');
ok('the doc has the WIRING section and the usage count', /## WIRING/.test(doc) && doc.includes("countUse('sample_removed')"));
ok('the doc has the schema_migrations line', doc.includes("VALUES ('20261128140000', 'sample_workspace')"));
const chain = JSON.parse(read('package.json')).scripts.test;
ok('npm test runs this file before the offline sync test',
  chain.indexOf('node scripts/sample-workspace-test.mjs') > 0 && chain.indexOf('node scripts/sample-workspace-test.mjs') < chain.indexOf('node scripts/offline-sync-test.mjs'));

console.log(`sample-workspace-test: ${checks} checks passed`);
