#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAppSource } from './lib/app-source.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(repoRoot, 'node_modules', '.cache', 'notifications-test');
const require = createRequire(import.meta.url);
const ts = require(path.join(repoRoot, 'node_modules', 'typescript'));
mkdirSync(tmpDir, { recursive: true });

const source = readFileSync(path.join(repoRoot, 'src/lib/notifications.ts'), 'utf8');
const appSource = readAppSource();
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
writeFileSync(path.join(tmpDir, 'notifications.js'), js);
// Leads waiting on the phone to be saved (their first-call alarms still ring).
writeFileSync(path.join(tmpDir, 'pending-leads.js'), ts.transpileModule(readFileSync(path.join(repoRoot, 'src/lib/pending-leads.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText);
global.__notificationTestStorage = new Map();
writeFileSync(path.join(tmpDir, 'async-storage.js'), `
const store = global.__notificationTestStorage;
const api = {
  getItem: async (key) => (store.has(key) ? store.get(key) : null),
  setItem: async (key, value) => { store.set(key, String(value)); },
  removeItem: async (key) => { store.delete(key); },
};
module.exports = api; module.exports.default = api; module.exports.__esModule = true;
`);

const nativeState = {
  permission: { granted: false, canAskAgain: true, ios: { status: 0 } },
  requestCount: 0,
  cancelCount: 0,
  dismissCount: 0,
  scheduled: [],
  responseListener: null,
  lastResponse: null,
};
const notificationsStub = `
const state = global.__notificationTestState;
exports.IosAuthorizationStatus = { AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 };
exports.AndroidImportance = { DEFAULT: 3 };
exports.SchedulableTriggerInputTypes = { DAILY: 'daily', DATE: 'date' };
exports.setNotificationHandler = () => undefined;
exports.setNotificationChannelAsync = async () => undefined;
exports.getPermissionsAsync = async () => state.permission;
exports.requestPermissionsAsync = async () => { state.requestCount += 1; return state.permission; };
exports.cancelAllScheduledNotificationsAsync = async () => { state.cancelCount += 1; state.scheduled = []; };
exports.dismissAllNotificationsAsync = async () => { state.dismissCount += 1; };
exports.scheduleNotificationAsync = async (request) => { state.scheduled.push(request); return String(state.scheduled.length); };
exports.addNotificationResponseReceivedListener = (listener) => { state.responseListener = listener; return { remove() {} }; };
exports.getLastNotificationResponseAsync = async () => state.lastResponse;
exports.clearLastNotificationResponseAsync = async () => { state.lastResponse = null; };
`;
writeFileSync(path.join(tmpDir, 'expo-notifications.js'), notificationsStub);
writeFileSync(path.join(tmpDir, 'react-native.js'), 'exports.Platform = { OS: "ios" };');

global.__notificationTestState = nativeState;
const Module = require('node:module');
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  if (request === 'expo-notifications') return path.join(tmpDir, 'expo-notifications.js');
  if (request === 'react-native') return path.join(tmpDir, 'react-native.js');
  if (request === '@react-native-async-storage/async-storage') return path.join(tmpDir, 'async-storage.js');
  return originalResolve.call(this, request, ...args);
};

const notifications = require(path.join(tmpDir, 'notifications.js'));
const ios = require(path.join(tmpDir, 'expo-notifications.js')).IosAuthorizationStatus;

assert.equal(notifications.permissionAllowsNotifications({ granted: true, canAskAgain: false }), true);
for (const status of [ios.AUTHORIZED, ios.PROVISIONAL, ios.EPHEMERAL]) {
  assert.equal(notifications.permissionAllowsNotifications({ granted: false, canAskAgain: false, ios: { status } }), true);
}
assert.equal(notifications.permissionAllowsNotifications({ granted: false, canAskAgain: true, ios: { status: 0 } }), false);
assert.match(appSource, /notificationPromptKey/);
assert.match(appSource, /notificationScheduleKey/);
assert.match(appSource, /await activateReferralFitNotificationOwner\(userId\);[\s\S]{0,1500}?await readLaunchCopy\(userId\)[\s\S]{0,2500}?await hydrate\(userId\)/, 'account transition must invalidate and cancel old schedules before the saved copy shows and before hydration');
assert.match(appSource, /notificationPermissionState === 'blocked'/, 'blocked users need an in-app Settings route');

nativeState.permission = { granted: false, canAskAgain: false, ios: { status: 0 } };
assert.equal(await notifications.getNotificationPermissionState(), 'blocked');
assert.equal(await notifications.requestNotificationPermission(), false);
assert.equal(nativeState.requestCount, 0, 'blocked permission must not be requested again');

nativeState.permission = { granted: false, canAskAgain: true, ios: { status: 0 } };
assert.equal(await notifications.getNotificationPermissionState(), 'askable');
await notifications.requestNotificationPermission();
assert.equal(nativeState.requestCount, 1, 'askable permission is requested only through the explicit request API');

const now = new Date(2026, 6, 24, 10, 0, 0);
const followUps = [
  { id: 'overdue', title: 'Overdue', dueOn: '2026-07-22', status: 'open', note: '' },
  { id: 'snoozed', title: 'Snoozed', dueOn: '2026-07-20', snoozedUntil: '2026-07-30', status: 'open', note: '' },
  { id: 'done', title: 'Done', dueOn: '2026-07-20', status: 'done', note: '' },
];
assert.deepEqual(notifications.followUpsDue(followUps, now).map((item) => item.id), ['overdue']);

const partner = (id, name) => ({
  id, name, organization: name, type: 'Other', city: '', state: '', regions: [], phone: '', email: '',
  cashMin: 0, cashMax: 0, insurance: [], therapies: [], populations: [], levels: [], note: '',
  inbound: 0, outbound: 0, lastContact: '2020-01-01', touchCadenceDays: 30,
});
nativeState.permission = { granted: true, canAskAgain: false, ios: { status: ios.AUTHORIZED } };
nativeState.scheduled = [];
await notifications.activateReferralFitNotificationOwner('user-a');
const first = notifications.rescheduleNotifications({ partners: [partner('a', 'Account A')], referrals: [], referralMatches: [], followUps: [] }, 'user-a');
await notifications.activateReferralFitNotificationOwner('user-b');
const second = notifications.rescheduleNotifications({ partners: [partner('b', 'Account B')], referrals: [], referralMatches: [], followUps: [] }, 'user-b');
await Promise.all([first, second]);
const scheduledPartners = nativeState.scheduled.map((item) => item.content.data.partnerId).filter(Boolean);
assert.equal(scheduledPartners.includes('a'), false, 'superseded schedule must not survive replacement');
assert.equal(scheduledPartners.includes('b'), true, 'latest schedule must be installed');
assert.equal(nativeState.scheduled.some((item) => /Account [AB]/.test(`${item.content.title} ${item.content.body}`)), false, 'a partner name never reaches the lock screen');

// A save that leaves the reminders as they were does not cancel and re-add
// them; one that changes them does.
{
  const input = { partners: [partner('b', 'Account B')], referrals: [], referralMatches: [], followUps: [] };
  const cancelsBefore = nativeState.cancelCount;
  const scheduledBefore = nativeState.scheduled.length;
  await notifications.rescheduleNotifications(input, 'user-b');
  assert.equal(nativeState.cancelCount, cancelsBefore, 'an unchanged plan is not re-applied');
  assert.equal(nativeState.scheduled.length, scheduledBefore, 'and its reminders stay as scheduled');
  await notifications.rescheduleNotifications({ ...input, partners: [...input.partners, partner('c', 'Account C')] }, 'user-b');
  assert.equal(nativeState.cancelCount, cancelsBefore + 1, 'a changed plan replaces the schedule');
  assert.ok(nativeState.scheduled.some((item) => item.content.data.partnerId === 'c'), 'with the new reminder in it');
}

await notifications.cancelReferralFitNotifications();
assert.equal(nativeState.scheduled.length, 0, 'sign-out cancellation removes app schedules');
assert.ok(nativeState.dismissCount > 0, 'account transitions dismiss delivered account notifications');

const targets = [];
await notifications.activateReferralFitNotificationOwner('user-b');
const unsubscribe = notifications.subscribeToNotificationResponses((target, partnerId) => targets.push([target, partnerId]));
nativeState.responseListener({ notification: { request: { identifier: 'tap-stale', content: { data: { target: 'directory', partnerId: 'a', ownerId: 'user-a' } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'tap-1', content: { data: { target: 'directory', partnerId: 'b', ownerId: 'user-b' } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'tap-1', content: { data: { target: 'directory', partnerId: 'b', ownerId: 'user-b' } } } } });
assert.deepEqual(targets, [['directory', 'b']], 'notification partner deep-link is delivered once');
unsubscribe();

// Server-sent pushes carry { kind, user_id, ...ids } and nothing else; a tap
// is honored only for the account it was addressed to.
const remote = [];
const unsubscribeRemote = notifications.subscribeToNotificationResponses((target, partnerId, caseId) => remote.push([target, partnerId, caseId]));
nativeState.responseListener({ notification: { request: { identifier: 'push-stale', content: { data: { kind: 'new_lead', user_id: 'user-a', case_id: 'c1' } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'push-1', content: { data: { kind: 'assigned_to_me', user_id: 'USER-B', case_id: 'c1', follow_up_id: 'f1' } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'push-1', content: { data: { kind: 'assigned_to_me', user_id: 'user-b', case_id: 'c1' } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'push-2', content: { data: { kind: 'directory_decision', user_id: 'user-b', global_partner_id: 'g1' } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'push-3', content: { data: { kind: 'overdue_mine', user_id: 'user-b' } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'push-4', content: { data: { kind: 'something_else', user_id: 'user-b' } } } } });
assert.deepEqual(remote, [['case', undefined, 'c1'], ['workspace', undefined, undefined], ['home', undefined, undefined]], 'server-sent pushes deep-link once, only for the addressed account');
assert.deepEqual(notifications.remotePushTarget({ kind: 'new_lead' }), { target: 'home' }, 'a lead push without a case id lands on Today');
unsubscribeRemote();

// A program answered a placement request: the tap opens that request's answers.
const PLACEMENT_ID = '91000000-0000-4000-8000-0000000000B8';
const answered = [];
const unsubscribeAnswered = notifications.subscribeToNotificationResponses((target, partnerId, caseId, placementRequestId) => answered.push([target, placementRequestId]));
nativeState.responseListener({ notification: { request: { identifier: 'push-5', content: { data: { kind: 'placement_response', user_id: 'user-b', placement_request_id: PLACEMENT_ID } } } } });
nativeState.responseListener({ notification: { request: { identifier: 'push-6', content: { data: { kind: 'placement_response', user_id: 'user-a', placement_request_id: PLACEMENT_ID } } } } });
assert.deepEqual(answered, [['placement', PLACEMENT_ID.toLowerCase()]], 'a placement answer push opens its request, only for the addressed account');
assert.deepEqual(notifications.remotePushTarget({ kind: 'placement_response', placement_request_id: 'not-an-id' }), { target: 'home' }, 'a placement push without a valid id lands on Today');
unsubscribeAnswered();
assert.ok(/if \(target === 'placement'\) \{[\s\S]{0,200}openPlacementCompare\(placementRequestId\)/.test(appSource), 'App routes a placement tap to the answers screen');

// The push preference and its migration.
const pushSource = readFileSync(path.join(repoRoot, 'src/lib/push.ts'), 'utf8');
assert.ok(pushSource.includes("{ key: 'placement_response', label: 'A program answers my placement request'"), 'the Notify me card lists the new kind');
assert.ok(pushSource.includes("placement_response: 'placementResponse'") && pushSource.includes('placementResponse: true,'), 'placement_response maps to its preference, on by default like the database');
assert.ok(pushSource.includes("const OPTIONAL_PREFERENCE_COLUMNS = ['placement_response', 'bed_opened'] as const;"), 'an older server without the column still loads and saves the other switches');
assert.ok(pushSource.includes("return error?.code === '42703' || error?.code === 'PGRST204';")
  && (pushSource.match(/while \(isMissingColumn\(error\) && /g) || []).length === 2,
  'a read (42703) and a save (PostgREST PGRST204) both drop a column the server lacks');
const pushMigration = readFileSync(path.join(repoRoot, 'supabase/migrations/20261106120000_placement_response_push.sql'), 'utf8');
assert.ok(/^[\x00-\x7F]*$/.test(pushMigration) && !pushMigration.includes('\\'), 'push migration: ASCII only, no backslashes');
{
  const statements = [];
  let start = 0;
  let dollar = null;
  for (let index = 0; index < pushMigration.length; index += 1) {
    if (dollar) { if (pushMigration.startsWith(dollar, index)) { index += dollar.length - 1; dollar = null; } continue; }
    const tag = /^\$[A-Za-z_]*\$/.exec(pushMigration.slice(index, index + 20));
    if (tag) { dollar = tag[0]; index += tag[0].length - 1; continue; }
    if (pushMigration[index] === '-' && pushMigration[index + 1] === '-') { const end = pushMigration.indexOf('\n', index); index = end < 0 ? pushMigration.length : end; continue; }
    if (pushMigration[index] === ';') { statements.push(pushMigration.slice(start, index + 1)); start = index + 1; }
  }
  assert.equal(dollar, null, 'push migration: every dollar quote is closed');
  assert.equal(pushMigration.slice(start).trim(), '', 'push migration: nothing after the last statement');
  assert.ok(Math.max(...statements.map((statement) => statement.length)) < 3700, 'push migration: every statement is under 3,700 characters');
  assert.ok(statements[0].trim().endsWith('BEGIN;') && statements[statements.length - 1].trim().endsWith('COMMIT;'), 'push migration: one BEGIN/COMMIT');
}
for (const text of [
  "WHEN 'placement_response' THEN v_pref.placement_response",
  "WHEN 'placement_response' THEN 'A program answered'",
  'AFTER UPDATE ON public.placement_request_recipients',
  'IF NEW.entered_by_practice OR',
  "public.push_dispatch_setting('referralfit_push_dispatch_secret')",
  'REVOKE ALL ON FUNCTION public.push_dispatch_setting(text) FROM PUBLIC, anon, authenticated, service_role;',
]) assert.ok(pushMigration.includes(text), `push migration missing: ${text}`);

// ─── Reminders follow Today's Mine rule ─────────────────────────────────────
// Assigned to me, or to nobody (and its case assigned to me or to nobody).
const ME = 'aaaaaaaa-1111-4111-8111-111111111111';
const MATE = 'bbbbbbbb-2222-4222-8222-222222222222';
const stamp = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
const mineFollowUps = [
  { id: 'f-mine', title: 'Mine', dueOn: stamp(tomorrow), status: 'open', note: '', assignedTo: ME },
  { id: 'f-mate', title: 'Teammate', dueOn: stamp(tomorrow), status: 'open', note: '', assignedTo: MATE },
  { id: 'f-nobody', title: 'Nobody', dueOn: stamp(tomorrow), status: 'open', note: '' },
  { id: 'f-mate-case', title: 'Teammate case', dueOn: stamp(tomorrow), status: 'open', note: '', caseId: 'c-mate' },
  { id: 'f-my-case', title: 'My case', dueOn: stamp(tomorrow), status: 'open', note: '', caseId: 'c-me' },
  { id: 'f-mate-consult', title: 'Teammate consult', kind: 'consult', dueTime: '15:00', dueOn: stamp(tomorrow), status: 'open', note: '', assignedTo: MATE },
  { id: 'f-my-consult', title: 'My consult', kind: 'consult', dueTime: '15:00', dueOn: stamp(tomorrow), status: 'open', note: '', assignedTo: ME.toUpperCase() },
];
const mineCases = [{ id: 'c-mate', assignedTo: MATE }, { id: 'c-me', assignedTo: ME }];
assert.equal(notifications.followUpIsMine(mineFollowUps[0], ME, () => undefined), true);
assert.equal(notifications.followUpIsMine(mineFollowUps[1], ME, () => undefined), false);
assert.equal(notifications.followUpIsMine(mineFollowUps[3], ME, (id) => (id === 'c-mate' ? MATE : undefined)), false);
assert.deepEqual(
  notifications.reminderFollowUps({ partners: [], referrals: [], referralMatches: [], followUps: mineFollowUps, cases: mineCases }, ME).map((item) => item.id),
  ['f-mine', 'f-nobody', 'f-my-case', 'f-my-consult'],
  'a teammate’s follow-ups and consults never remind this user',
);
assert.equal(
  notifications.reminderFollowUps({ partners: [], referrals: [], referralMatches: [], followUps: mineFollowUps, cases: mineCases, scope: 'everyone' }, ME).length,
  mineFollowUps.length,
  "scope 'everyone' keeps every open follow-up",
);

// The user's own reminders are scheduled before partner cadence nags, so a
// long list of partners past cadence cannot use up every slot.
nativeState.scheduled = [];
await notifications.activateReferralFitNotificationOwner(ME);
const coldPartners = Array.from({ length: 20 }, (_, index) => partner(`cold-${index}`, `Cold ${index}`));
await notifications.rescheduleNotifications({ partners: coldPartners, referrals: [], referralMatches: [], followUps: mineFollowUps, cases: mineCases }, ME);
const titles = nativeState.scheduled.map((item) => item.content.title);
const reminderBodies = nativeState.scheduled.filter((item) => item.content.title === 'Follow-up due').map((item) => item.content.body);
assert.deepEqual(reminderBodies, [notifications.GENERIC_FOLLOW_UP_BODY, notifications.GENERIC_FOLLOW_UP_BODY, notifications.GENERIC_FOLLOW_UP_BODY], 'every one of my follow-ups is scheduled despite 20 overdue partners');
assert.deepEqual(nativeState.scheduled.filter((item) => item.content.title === 'Consult in 30 minutes').map((item) => item.content.body), ['Consult at 3:00 PM'], 'a consult says only when');
assert.equal(nativeState.scheduled.length, 50, 'the cap still holds');
assert.ok(titles.lastIndexOf('Follow-up due') < titles.indexOf('ReferralFit'), 'cadence nags only fill what is left');
assert.equal(nativeState.scheduled.some((item) => /Teammate/.test(item.content.body)), false);

// Lock-screen privacy: no follow-up title (they carry family names), partner
// name, or organization in any title or body. Counts and times only.
{
  const named = [
    ...mineFollowUps.map((item) => item.title),
    ...coldPartners.map((item) => item.name),
    'Henderson', 'Riverstone',
  ];
  nativeState.scheduled = [];
  const henderson = { id: 'f-henderson', title: 'Call back — Henderson family', dueOn: stamp(tomorrow), status: 'open', note: '', partnerId: 'riverstone', assignedTo: ME };
  const riverstone = { ...partner('riverstone', 'Riverstone Recovery'), organization: 'Riverstone Recovery', touchCadenceDays: 30 };
  await notifications.rescheduleNotifications({ partners: [...coldPartners.slice(0, 3), riverstone], referrals: [], referralMatches: [], followUps: [...mineFollowUps, henderson], cases: mineCases }, ME);
  assert.ok(nativeState.scheduled.length > 5);
  for (const item of nativeState.scheduled) {
    const text = `${item.content.title} ${item.content.body}`;
    for (const name of named) assert.equal(text.includes(name), false, `"${text}" must not name "${name}"`);
  }
  assert.ok(nativeState.scheduled.some((item) => item.content.body.startsWith('Time to reach out to a referral partner')), 'cadence nags are generic');
  const source = readFileSync(path.join(repoRoot, 'src/lib/notifications.ts'), 'utf8');
  assert.doesNotMatch(source, /body: `\$\{followUp\.title\}|\$\{partner\.(name|organization)\}|followUpBody/, 'no notification body is built from a title or a partner name');
}

// Closing a case (or losing a lead) skips the steps open on it then, so they
// stop reminding; a placement check-in on it still reminds. A step scheduled
// on the case after it closed is open and reminds like any other: the case's
// status is not a filter. todayLoad (the header count) agrees.
{
  nativeState.scheduled = [];
  const closedCases = [{ id: 'c-closed', status: 'closed' }, { id: 'c-lost', status: 'lost' }, { id: 'c-open', status: 'engaged' }];
  const closedFollowUps = [
    { id: 'f-closed', title: 'Closed', dueOn: stamp(tomorrow), status: 'skipped', note: '', caseId: 'c-closed', assignedTo: ME },
    { id: 'f-lost-consult', title: 'Lost consult', kind: 'consult', dueTime: '15:00', dueOn: stamp(tomorrow), status: 'skipped', note: '', caseId: 'c-lost', assignedTo: ME },
    { id: 'f-check-in', title: 'Check-in', kind: 'check_in', dueOn: stamp(tomorrow), status: 'open', note: '', caseId: 'c-closed', referralId: 'r1', assignedTo: ME },
    { id: 'f-call-back', title: 'Call back — lost lead', kind: 'promised_call', dueOn: stamp(tomorrow), status: 'open', note: '', caseId: 'c-lost', assignedTo: ME },
    { id: 'f-open', title: 'Open case', dueOn: stamp(tomorrow), status: 'open', note: '', caseId: 'c-open', assignedTo: ME },
  ];
  const input = { partners: [], referrals: [], referralMatches: [], followUps: closedFollowUps, cases: closedCases };
  assert.deepEqual(notifications.reminderFollowUps(input, ME).map((item) => item.id), ['f-check-in', 'f-call-back', 'f-open'], 'skipped steps drop out; check-ins and steps scheduled after the close stay');
  assert.deepEqual(notifications.reminderFollowUps({ ...input, scope: 'everyone' }, ME).map((item) => item.id), ['f-check-in', 'f-call-back', 'f-open'], 'in every scope');
  await notifications.rescheduleNotifications(input, ME);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === 'Follow-up due').length, 3);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === 'Consult in 30 minutes').length, 0, 'no consult alert for a skipped consult');
  const dueNow = closedFollowUps.map((item) => ({ ...item, dueOn: stamp(new Date()) }));
  assert.equal(notifications.todayLoad(dueNow, [], new Date()).actions, 3, 'the header count skips skipped steps, not a case by its status');
}

// Overdue follow-ups collapse into ONE summary at 9:00 instead of each firing
// at once; future ones keep their own reminder; cadence nags still come last.
{
  nativeState.scheduled = [];
  await notifications.activateReferralFitNotificationOwner(ME);
  const longAgo = new Date();
  longAgo.setDate(longAgo.getDate() - 5);
  const overdue = Array.from({ length: 30 }, (_, index) => ({ id: `od-${index}`, title: `Overdue ${index}`, dueOn: stamp(longAgo), status: 'open', note: '', assignedTo: ME }));
  const future = { id: 'later', title: 'Later', dueOn: stamp(tomorrow), status: 'open', note: '', assignedTo: ME };
  await notifications.rescheduleNotifications({ partners: coldPartners.slice(0, 2), referrals: [], referralMatches: [], followUps: [...overdue, future], cases: [] }, ME);
  const summaries = nativeState.scheduled.filter((item) => item.content.title === 'Follow-ups due');
  assert.equal(summaries.length, 1, 'one summary for every overdue follow-up');
  assert.equal(summaries[0].content.body, '30 overdue follow-ups');
  const nine = summaries[0].trigger.date;
  assert.equal(nine.getHours(), 9);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === 'Follow-up due').map((item) => item.content.body).join(), notifications.GENERIC_FOLLOW_UP_BODY, 'a future follow-up keeps its own reminder');
  const order = nativeState.scheduled.map((item) => item.content.title);
  assert.ok(order.indexOf('ReferralFit') > order.indexOf('Follow-up due'), 'cadence nags after the user’s own items');
  assert.equal(nativeState.scheduled.length, 1 + 1 + 1 + 2 * 3, 'briefing + summary + future + nags');

  nativeState.scheduled = [];
  await notifications.rescheduleNotifications({ partners: [], referrals: [], referralMatches: [], followUps: [overdue[0]], cases: [] }, ME);
  assert.deepEqual(nativeState.scheduled.filter((item) => /^Follow-up/.test(item.content.title)).map((item) => [item.content.title, item.content.body]), [['Follow-up due', notifications.GENERIC_FOLLOW_UP_BODY]], 'a single overdue item reads as one generic reminder');
}

// A tap that launches the app (cold start) arrives before any account is
// active. It is held and delivered once that same account becomes active.
{
  await notifications.cancelReferralFitNotifications(); // no owner, as at launch
  const coldTargets = [];
  nativeState.lastResponse = { notification: { request: { identifier: 'cold-1', content: { data: { kind: 'assigned_to_me', user_id: ME, case_id: 'case-cold' } } } } };
  const unsubscribeCold = notifications.subscribeToNotificationResponses((target, partnerId, caseId) => coldTargets.push([target, partnerId, caseId]));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(coldTargets, [], 'nothing is opened before the account is known');
  assert.equal(nativeState.lastResponse, null, 'the OS copy is cleared once it is held in memory');
  // A local reminder tapped for another account is never delivered.
  nativeState.responseListener({ notification: { request: { identifier: 'cold-other', content: { data: { target: 'directory', partnerId: 'p-other', ownerId: MATE } } } } });
  await notifications.activateReferralFitNotificationOwner(ME);
  assert.deepEqual(coldTargets, [['case', undefined, 'case-cold']], 'delivered once the same account is active, and only for it');
  await notifications.activateReferralFitNotificationOwner(ME);
  assert.equal(coldTargets.length, 1, 'never delivered twice');
  unsubscribeCold();

  // A held tap for one account is not delivered to a different account.
  await notifications.cancelReferralFitNotifications();
  const wrongTargets = [];
  const unsubscribeWrong = notifications.subscribeToNotificationResponses((target, partnerId, caseId) => wrongTargets.push([target, partnerId, caseId]));
  nativeState.responseListener({ notification: { request: { identifier: 'cold-2', content: { data: { target: 'directory', partnerId: 'p-1', ownerId: MATE } } } } });
  await notifications.activateReferralFitNotificationOwner(ME);
  assert.deepEqual(wrongTargets, []);
  unsubscribeWrong();
}

// ─── The day review reminder (6 PM unless the user picks another time) ────
{
  const morning = new Date(2026, 10, 9, 9, 0, 0);
  const at = (date) => date && [date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()].join(' ');
  assert.equal(notifications.dayReviewReminderAt(0, morning), null, 'nothing waits: no reminder');
  assert.equal(at(notifications.dayReviewReminderAt(3, morning)), '11 9 18 0', 'recordings wait: one at 6 PM today');
  assert.equal(at(notifications.dayReviewReminderAt(3, new Date(2026, 10, 9, 18, 30, 0))), '11 10 18 0', 'past 6 PM: tomorrow at 6 PM, never a time already past');
  assert.equal(at(notifications.dayReviewReminderAt(3, new Date(2026, 10, 9, 17, 59, 30))), '11 10 18 0', 'less than a minute away counts as past');
  assert.equal(at(notifications.dayReviewReminderAt(3, morning, '20:30')), '11 9 20 30', 'the time the user picked');
  assert.equal(at(notifications.dayReviewReminderAt(3, morning, '08:00')), '11 10 8 0', 'a morning time already past waits for tomorrow morning');
  assert.equal(at(notifications.dayReviewReminderAt(3, new Date(2026, 10, 30, 21, 0, 0), '08:00')), '12 1 8 0', 'tomorrow across a month end');
  assert.equal(notifications.dayReviewReminderAt(3, morning, 'off'), null, 'turned off: no reminder');
  assert.equal(at(notifications.dayReviewReminderAt(3, morning, 'nonsense')), '11 9 18 0', 'an unreadable time is 6 PM');
  // Stored values are made safe.
  assert.equal(notifications.dayReviewReminderTime('off'), 'off');
  assert.equal(notifications.dayReviewReminderTime('07:30'), '07:30');
  for (const bad of [null, undefined, '', '7:30', '25:00', '12:60', '12:15', '18:00:00', 18, 'OFF']) {
    assert.equal(notifications.dayReviewReminderTime(bad), '18:00', `unsafe stored time ${String(bad)} is 6 PM`);
  }
  // Earlier and later, half an hour at a time, around the clock.
  assert.equal(notifications.stepDayReviewReminderTime('18:00', 1), '18:30');
  assert.equal(notifications.stepDayReviewReminderTime('18:00', -1), '17:30');
  assert.equal(notifications.stepDayReviewReminderTime('23:30', 1), '00:00');
  assert.equal(notifications.stepDayReviewReminderTime('00:00', -1), '23:30');
  assert.equal(notifications.stepDayReviewReminderTime('off', 1), '18:30', 'a step from off starts at 6 PM');
  assert.equal(notifications.dayReviewReminderLabel('18:00'), '6:00 PM');
  assert.equal(notifications.dayReviewReminderLabel('00:30'), '12:30 AM');
  assert.equal(notifications.dayReviewReminderLabel('12:00'), '12:00 PM');
  assert.equal(notifications.dayReviewReminderLabel('off'), '');
  const empty = { partners: [], referrals: [], referralMatches: [], followUps: [] };
  const reviewReminders = () => nativeState.scheduled.filter((item) => item.content.data.target === 'day_review');
  // A count that arrives before the account's schedule is active is kept for it.
  await notifications.cancelReferralFitNotifications();
  await notifications.setDayReviewWaiting(2, 'user-r');
  await notifications.activateReferralFitNotificationOwner('user-r');
  await notifications.rescheduleNotifications(empty, 'user-r');
  assert.equal(reviewReminders().length, 1, 'a count set before activation still schedules the reminder');
  assert.equal(reviewReminders()[0].content.body, 'Your recorded conversations are ready to review.', 'no name or detail on the lock screen');
  assert.equal(reviewReminders()[0].content.data.ownerId, 'user-r');
  assert.equal(new Date(reviewReminders()[0].trigger.date).getHours(), 18, '6 PM until the user picks a time');
  assert.ok(new Date(reviewReminders()[0].trigger.date).getTime() > Date.now(), 'always in the future');
  // The user picks a time: the reminder moves at once, with no other save needed.
  await notifications.setDayReviewReminderTime('20:30', 'user-r');
  assert.equal(reviewReminders().length, 1);
  assert.deepEqual([new Date(reviewReminders()[0].trigger.date).getHours(), new Date(reviewReminders()[0].trigger.date).getMinutes()], [20, 30], 'the reminder moves to the picked time');
  // Turned off: none, though recordings wait; turned back on: it returns.
  await notifications.setDayReviewReminderTime('off', 'user-r');
  assert.equal(reviewReminders().length, 0, 'turned off: no reminder');
  await notifications.rescheduleNotifications(empty, 'user-r');
  assert.equal(reviewReminders().length, 0, 'still none after another save');
  await notifications.setDayReviewReminderTime('07:00', 'user-r');
  assert.equal(new Date(reviewReminders()[0].trigger.date).getHours(), 7, 'turned back on at the new time');
  // Another account's count and time never reach this account's reminder.
  await notifications.setDayReviewWaiting(5, 'user-s');
  await notifications.setDayReviewReminderTime('09:00', 'user-s');
  await notifications.rescheduleNotifications(empty, 'user-r');
  assert.equal(reviewReminders().length, 1);
  assert.equal(new Date(reviewReminders()[0].trigger.date).getHours(), 7, "another account's time changes nothing here");
  await notifications.activateReferralFitNotificationOwner('user-q');
  await notifications.rescheduleNotifications(empty, 'user-q');
  assert.equal(reviewReminders().length, 0, 'an account with nothing waiting has no reminder');
  // A time picked before the account's schedule is active is kept for it.
  await notifications.activateReferralFitNotificationOwner('user-s');
  await notifications.rescheduleNotifications(empty, 'user-s');
  assert.equal(new Date(reviewReminders()[0].trigger.date).getHours(), 9, 'a time set before activation is used');
  await notifications.setDayReviewWaiting(0, 'user-r');
  await notifications.cancelReferralFitNotifications();
}

// ─── Cadence counts calendar days in the device's time zone ────────────────
{
  const previousTz = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  try {
    const at = new Date(2026, 9, 23, 10, 0, 0); // Oct 23, 10:00 local
    const contacted = { ...partner('tz', 'TZ'), lastContact: '2026-10-20', touchCadenceDays: 3 };
    // 3 days since Oct 20: cadence reached today, not yet past it.
    assert.deepEqual(notifications.partnersGoingCold([contacted], at), [], 'a YYYY-MM-DD stamp is a local day, not UTC midnight');
    assert.equal(notifications.todayLoad([], [contacted], at).actions, 1, 'cadence reached today counts, like Today');
    assert.equal(notifications.todayLoad([], [{ ...contacted, touchCadenceDays: 4 }], at).actions, 0, 'one day before cadence is not due');
    assert.deepEqual(notifications.partnersGoingCold([{ ...contacted, touchCadenceDays: 2 }], at).map((entry) => [entry.daysSince, entry.overdueBy]), [[3, 1]]);
  } finally {
    if (previousTz === undefined) delete process.env.TZ; else process.env.TZ = previousTz;
  }
}

// ─── A new lead's first call rings at its due time, not the next 9 AM ──────
{
  const hhmm = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const now = new Date();
  const due = new Date(now.getTime() + 15 * 60000);
  due.setSeconds(0, 0);
  const firstCall = { id: 'fc-1', caseId: 'c-lead', kind: 'first_call', title: 'First call — Maria Lopez', dueOn: stamp(due), dueTime: hhmm(due), status: 'open', note: '' };

  // The pure rule.
  const times = notifications.firstCallAlarmTimes(firstCall, now, false);
  assert.deepEqual(times.map((when) => when.getTime()), [due.getTime(), due.getTime() + notifications.FIRST_CALL_RENAG_MINUTES * 60000], 'an alarm at the due time and one re-nag');
  assert.deepEqual(notifications.firstCallAlarmTimes(firstCall, now, true), [], 'no alarm once the lead has been called or texted');
  assert.deepEqual(notifications.firstCallAlarmTimes({ ...firstCall, status: 'done' }, now, false), [], 'no alarm once the step is done');
  assert.deepEqual(notifications.firstCallAlarmTimes({ ...firstCall, snoozedUntil: stamp(tomorrow) }, now, false), [], 'a snoozed first call does not ring');
  assert.deepEqual(notifications.firstCallAlarmTimes({ ...firstCall, dueTime: undefined }, now, false), [], 'an untimed step (an intake lead) waits for the daily reminder');
  assert.deepEqual(notifications.firstCallAlarmTimes({ ...firstCall, kind: 'follow_up' }, now, false), [], 'only first calls');
  const late = new Date(due.getTime() + 5 * 60000);
  assert.deepEqual(notifications.firstCallAlarmTimes(firstCall, late, false).map((when) => when.getTime()), [due.getTime() + notifications.FIRST_CALL_RENAG_MINUTES * 60000], 'past the target: only the re-nag is still ahead');

  // Scheduled, with lock-screen-safe words, ahead of partner nags.
  nativeState.scheduled = [];
  await notifications.activateReferralFitNotificationOwner(ME);
  const manyCold = Array.from({ length: 60 }, (_, index) => partner(`cold-fc-${index}`, `Cold ${index}`));
  await notifications.rescheduleNotifications({ partners: manyCold, referrals: [], referralMatches: [], followUps: [firstCall], cases: [{ id: 'c-lead' }] }, ME);
  const alarms = nativeState.scheduled.filter((item) => item.content.title === notifications.FIRST_CALL_ALARM_TITLE);
  assert.equal(alarms.length, 2, 'the first call is scheduled even with 60 partners past cadence');
  assert.equal(alarms[0].trigger.date.getTime(), due.getTime(), 'at the due time (now + target), not 9 AM');
  assert.ok(alarms.every((item) => item.content.body === notifications.FIRST_CALL_ALARM_BODY && !/Maria|Lopez/.test(item.content.body + item.content.title)), 'no name on the lock screen');

  // Done (or called): the rebuilt schedule has no alarm.
  await notifications.rescheduleNotifications({ partners: [], referrals: [], referralMatches: [], followUps: [{ ...firstCall, status: 'done' }], cases: [{ id: 'c-lead' }] }, ME);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === notifications.FIRST_CALL_ALARM_TITLE).length, 0, 'completing the step cancels its alarm');
  await notifications.rescheduleNotifications({ partners: [], referrals: [], referralMatches: [], followUps: [firstCall], cases: [{ id: 'c-lead', firstTouchAt: now.toISOString() }] }, ME);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === notifications.FIRST_CALL_ALARM_TITLE).length, 0, 'logging a call or text cancels it');

  // A teammate's lead does not ring this phone; an unassigned one does.
  await notifications.rescheduleNotifications({ partners: [], referrals: [], referralMatches: [], followUps: [{ ...firstCall, assignedTo: 'someone-else' }], cases: [{ id: 'c-lead' }] }, ME);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === notifications.FIRST_CALL_ALARM_TITLE).length, 0, 'a teammate’s lead does not ring');

  // A lead whose save failed is off the list on screen but kept on the phone: its alarm still rings.
  const pendingLeads = require(path.join(tmpDir, 'pending-leads.js'));
  const WAIT_CASE = 'dddddddd-0000-4000-8000-000000000001';
  const WAIT_STEP = 'dddddddd-0000-4000-8000-000000000003';
  global.__notificationTestStorage.set(pendingLeads.pendingLeadsKey(ME), JSON.stringify({ version: 1, entries: [{
    ids: { caseId: WAIT_CASE, contactId: 'dddddddd-0000-4000-8000-000000000002', followUpId: WAIT_STEP }, orgId: 'bbbbbbbb-2222-4222-8222-222222222222', capturedAt: now.toISOString(),
    draft: { callerName: 'Caller', phone: '5550102000', email: '', aboutRelationship: 'son', aboutFirstName: 'Jake', leadSource: 'Inbound call', urgency: 'none' },
    dueOn: firstCall.dueOn, dueTime: firstCall.dueTime, message: 'no connection', retryable: true,
  }] }));
  assert.equal(pendingLeads.parsePendingLeads(global.__notificationTestStorage.get(pendingLeads.pendingLeadsKey(ME))).length, 1, 'the stored test lead is well formed');
  await notifications.rescheduleNotifications({ partners: [], referrals: [], referralMatches: [], followUps: [], cases: [] }, ME);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === notifications.FIRST_CALL_ALARM_TITLE).length, 2, 'a lead waiting to save keeps its first-call alarm');
  await notifications.rescheduleNotifications({ partners: [], referrals: [], referralMatches: [], followUps: [{ ...firstCall, id: WAIT_STEP, caseId: WAIT_CASE }], cases: [{ id: WAIT_CASE }] }, ME);
  assert.equal(nativeState.scheduled.filter((item) => item.content.title === notifications.FIRST_CALL_ALARM_TITLE).length, 2, 'once saved it rings once, not twice');
  global.__notificationTestStorage.clear();

  // App.tsx rebuilds the schedule when a lead is called (a timeline write alone does not).
  assert.match(appSource, /const firstCallAlarmKey = useMemo\(\(\) => followUps[\s\S]{0,400}firstTouchAt \? 'touched' : ''/, 'the alarm key follows first touches');
  assert.match(appSource, /if \(previous === null \|\| previous === firstCallAlarmKey \|\| !activeUserId\) return;\s*void rescheduleNotifications\(/, 'a change in what should ring rebuilds the schedule');
}

console.log('notification permission/scheduling/deep-link regression checks: ok');
