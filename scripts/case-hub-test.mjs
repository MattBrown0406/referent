// Case hub: "start everything from the case" (docs/CASE_HUB.md).
//
// The tabs are Home, Cases, Directory, Referrals. Match is a screen with no
// tab: it opens from a case file or from Quick match on Home, and a match is
// saved to a case. src/lib/case-hub.ts runs here in plain node (the same
// transpile approach as placement-request-test); the screens are read as text.
//
//   (a) four tabs, on the phone and in the wide-web sidebar
//   (b) Match is reachable only through a case or Quick match
//   (c) a match cannot be saved, sent, assigned or asked about without a case
//   (d) Back goes to the case file (or the tab Match was opened over)
//   (e) the case shows its placement work in one place; Cases and Home show it at a glance
//   (f) matches without a case: listed on Home, attached or removed by hand only
//   (g) account switches reset what this added; nothing typed is lost by Back

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAppSource } from './lib/app-source.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(repoRoot, 'node_modules', '.cache', 'case-hub-test');
const require = createRequire(import.meta.url);
const ts = require(path.join(repoRoot, 'node_modules', 'typescript'));
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');

function transpileTo(relSrc, outName) {
  const js = ts.transpileModule(read(relSrc), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const outPath = path.join(tmpDir, outName);
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, js);
  return outPath;
}

transpileTo('src/data.ts', 'data.js');
for (const name of ['beds', 'matching', 'integrity', 'errors', 'identifying-text', 'placement-requests', 'case-hub']) transpileTo(`src/lib/${name}.ts`, `lib/${name}.js`);
const hub = require(path.join(tmpDir, 'lib', 'case-hub.js'));

let checks = 0;
function check(name, run) {
  try {
    run();
    checks += 1;
  } catch (error) {
    console.error(`case-hub: FAILED: ${name}`);
    throw error;
  }
}

const app = readAppSource();
// The body of a function in the app's code, from its declaration to the next one at the same depth.
function body(name) {
  const start = app.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} is in the app`);
  const next = app.slice(start + 1).search(/\n {2}(async )?function \w+\(/);
  return app.slice(start, next < 0 ? undefined : start + 1 + next);
}

// ─── Fixtures ───────────────────────────────────────────────────────────────

const match = (id, extra = {}) => ({
  id, clientLabel: `Family ${id}`, levelOfCare: 'Inpatient', state: 'OR', insurance: 'Aetna', therapies: [],
  status: 'Matching', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', ...extra,
});
const kase = (id, extra = {}) => ({ id, title: `Case ${id}`, status: 'engaged', updatedAt: '2026-11-01T00:00:00Z', ...extra });
const request = (id, matchProfileId, answered, total, createdAt = '2026-11-20T00:00:00Z') => ({
  request: { id, orgId: 'o', createdBy: null, matchProfileId, caseId: null, payload: {}, respondBy: '2026-12-31T00:00:00Z', status: 'open', closedAt: null, createdAt },
  recipients: Array.from({ length: total }, (_, index) => ({ id: `${id}-${index}`, requestId: id, status: index < answered ? 'responded' : 'sent' })),
});
const NOW = new Date('2026-11-28T12:00:00Z');

// ─── (a) Four tabs ──────────────────────────────────────────────────────────

check('the tabs are Home, Cases, Directory, Referrals, in that order', () => {
  assert.deepEqual([...hub.TAB_KEYS], ['home', 'cases', 'directory', 'referrals']);
  const list = app.match(/const NAV_ITEMS: \{ key: Tab; label: string; icon: IconName; activeIcon: IconName \}\[\] = \[([\s\S]*?)\n {2}\];/);
  assert.ok(list, 'NAV_ITEMS is typed by Tab');
  const items = [...list[1].matchAll(/\{ key: '(\w+)', label: '(\w+)'/g)].map((item) => [item[1], item[2]]);
  assert.deepEqual(items, [['home', 'Home'], ['cases', 'Cases'], ['directory', 'Directory'], ['referrals', 'Referrals']]);
  assert.match(app, /export type Tab = 'home' \| 'cases' \| 'directory' \| 'referrals';/);
  assert.match(app, /export type Route = Tab \| 'match';/);
});

check('the phone tab bar and the wide-web sidebar both draw those four and nothing else', () => {
  const nav = read('src/app/screens/Navigation.tsx');
  assert.equal((nav.match(/NAV_ITEMS\.map\(|items\.map\(/g) || []).length, 2, 'each bar maps NAV_ITEMS');
  assert.match(nav, /const items = NAV_ITEMS;/);
  assert.equal((nav.match(/onPress=\{\(\) => setTab\(item\.key\)\}/g) || []).length, 2, 'a tab press goes to its own tab only');
  assert.doesNotMatch(nav, /'match'|label: 'Match'|Match tab/, 'no Match entry in either bar');
  // While Match is up, the tab it was opened over stays lit.
  assert.equal((nav.match(/const active = navTab === item\.key;/g) || []).length, 2);
  assert.match(app, /const navTab: Tab = tab === 'match' \? matchOrigin : tab;/);
  assert.doesNotMatch(read('src/lib/web-layout.ts'), /Match/);
});

// ─── (b) Match only through a case or Quick match ───────────────────────────

check('every way into the Match screen is a case, Quick match, or a program chosen for a case', () => {
  const entries = [...app.matchAll(/setTab\('match'\)/g)].map((found) => found.index);
  assert.equal(entries.length, 4, 'the Match screen is opened in four places');
  const within = (name) => { const text = body(name); const start = app.indexOf(text); return entries.filter((index) => index >= start && index < start + text.length).length; };
  assert.equal(within('startMatchForCase'), 2, 'Find programs: the case’s saved match, or a new one from the case');
  assert.equal(within('openQuickMatch'), 1, 'Quick match on Home');
  assert.equal(within('choosePlacementProgram'), 1, 'a program chosen on the answers screen');
  // The only other writes of the screen are a tab press, a named tab, or a rollback putting back what was up.
  const others = [...app.matchAll(/setTab\(([^)]*)\)/g)].map((found) => found[1]).filter((arg) => arg !== "'match'");
  for (const arg of others) assert.ok(/^(item\.key|'home'|'cases'|'directory'|'referrals'|target|matchOrigin|previousMatchUi\.tab|previousReferralUi\.tab)$/.test(arg), `setTab(${arg})`);
  // No screen or sheet opens Match on its own.
  for (const file of ['src/app/screens/HomeScreen.tsx', 'src/app/screens/CasesScreen.tsx', 'src/app/screens/DirectoryScreen.tsx', 'src/app/screens/ReferralsScreen.tsx', 'src/app/sheets/CaseDetailModal.tsx', 'src/app/sheets/CasePlacementSection.tsx', 'App.tsx']) {
    assert.doesNotMatch(read(file), /setTab\('match'\)/, `${file} goes through the model`);
  }
  // A notification can never name Match.
  assert.match(read('src/lib/notifications.ts'), /export type NotificationTarget = 'home' \| 'directory' \| 'case' \| 'workspace' \| 'placement' \| 'day_review';/);
});

check('the case file has a clear Find programs entry that opens Match for that case', () => {
  const section = read('src/app/sheets/CasePlacementSection.tsx');
  assert.match(section, /accessibilityLabel=\{match \? `Find programs: open the saved match for \$\{record\.title\}` : `Find programs for \$\{record\.title\}`\}\s*onPress=\{\(\) => startMatchForCase\(record\)\}/);
  assert.match(section, /<Text style=\{styles\.findProgramsTitle\}>Find programs<\/Text>/);
  const start = body('startMatchForCase');
  // Its saved match if it has one (either side of the link), else a new one started from the case.
  assert.match(start, /const existing = matchForCase\(record, referralMatches\);/);
  assert.match(start, /applyMatchToForm\(null\); \/\/ nothing carried over from the previous family\s*setPendingCaseMatchId\(record\.id\);\s*setMatchClientLabel\(record\.title\);/);
  // The level-of-care level and "See matches from these answers" still land there.
  assert.match(app, /onFindPlacement=\{\(level\) => startMatchForCase\(record, level\)\}/);
  assert.match(body('startMatchFromAssessment'), /startMatchForCase\(record, \(result\.levelOfCare as PlacementLevel \| null\) \?\? undefined\);/);
});

check('Quick match on Home opens the same screen with no case', () => {
  const home = read('src/app/screens/HomeScreen.tsx');
  assert.match(home, /accessibilityLabel="Quick match: look up programs with no case"[\s\S]{0,200}onPress=\{openQuickMatch\}/);
  assert.match(body('openQuickMatch'), /if \(selectedMatchId \|\| pendingCaseMatchId\) applyMatchToForm\(null\);\s*setTab\('match'\);/, 'a case’s match never carries into a quick match');
  const screen = read('src/app/screens/MatchScreen.tsx');
  assert.match(screen, /const quickMatch = !matchCaseId;/);
  assert.match(screen, /\{matchCase \? `Programs for \$\{matchCase\.title\}` : quickMatch \? 'Quick match' : 'Programs for this case'\}/, 'the screen says which case it is for');
  assert.doesNotMatch(screen, /Active referral matches/, 'the strip of saved matches left the Match screen');
});

check('a program chosen on the answers screen needs the match’s case first', () => {
  const choose = body('choosePlacementProgram');
  const guard = choose.indexOf('if (!caseIdForMatch(match, cases)) {');
  assert.ok(guard > 0 && guard < choose.indexOf("setTab('match')"), 'the case check comes before the Match screen opens');
  assert.match(choose, /setAttachCase\(\{ target: \{ kind: 'saved', matchId: match\.id \}, reason: 'choose', caseId: null \}\)/);
});

// ─── (c) No match without a case ────────────────────────────────────────────

check('a match is saved to a case or not at all', () => {
  const save = body('saveCurrentReferralMatch');
  assert.match(save, /const linkedCaseId = pendingCaseMatchId \|\| \(existing \? caseIdForMatch\(existing, cases\) : null\) \|\| attachCaseId;\s*if \(!linkedCaseId\) \{\s*openAttachCase\(\{ kind: 'form' \}, 'save'\);\s*return null;\s*\}/);
  assert.ok(save.indexOf('if (!linkedCaseId)') < save.indexOf('settleOptimisticWrite('), 'the case is asked for before anything is written');
  assert.match(save, /caseId: linkedCaseId,\s*\};/);
  assert.match(save, /\(\) => saveMatchWithCase\(referralMatch, linkedCaseId, activeUserId\),/);
  assert.doesNotMatch(app, /createMatchProfile|updateMatchProfile/, 'the two writes that save a match with no case are not used');
  // The case a match already has always wins: attaching never moves it.
  assert.ok(save.indexOf('pendingCaseMatchId || (existing ? caseIdForMatch(existing, cases) : null)') < save.indexOf('|| attachCaseId'));
});

check('a packet, an assignment and a request to programs each need the case first, and say why', () => {
  assert.match(body('requireMatchCase'), /if \(formCaseId\) return true;\s*openAttachCase\(\{ kind: 'form' \}, reason\);\s*return false;/);
  assert.match(body('openMatchedReferral'), /^function openMatchedReferral\(partnerId: string\) \{\s*if \(!requireMatchCase\('refer'\)\) return;/);
  assert.match(body('openPlacementSheet'), /^function openPlacementSheet\(\) \{\s*if \(!requireMatchCase\('ask'\)\) return;/);
  assert.match(body('openPacketComposer'), /^function openPacketComposer\([^)]*\) \{\s*\/\/[^\n]*\n\s*if \(!requireMatchCase\('packet'\)\) return;/);
  for (const reason of ['save', 'packet', 'refer', 'ask', 'choose', 'orphan']) {
    const line = hub.attachReasonLine(reason);
    assert.match(line, /case/, `${reason}: the line names the case`);
    assert.ok(line.length > 40 && !/\b(entity|attach target|profile id|null)\b/i.test(line), `${reason}: plain words`);
  }
  assert.match(hub.attachReasonLine('packet'), /packet goes out for a case/);
  assert.match(hub.attachReasonLine('refer'), /referral is logged on a case/);
  assert.match(hub.attachReasonLine('ask'), /asked on behalf of a case/);
  const sheet = read('src/app/sheets/AttachCaseSheet.tsx');
  assert.match(sheet, /<Text style=\{styles\.prePromptText\}>\{attachReasonLine\(attachCase\.reason\)\}<\/Text>/, 'the sheet shows the reason');
});

check('"Which case is this for?" offers an open case or a new one, made the usual way', () => {
  const sheet = read('src/app/sheets/AttachCaseSheet.tsx');
  assert.match(sheet, /Which case is this for\?/);
  assert.match(sheet, /const options = casesToAttach\(cases, referralMatches\);/);
  assert.match(sheet, /accessibilityRole="radio"\s*accessibilityState=\{\{ selected \}\}/);
  assert.match(sheet, /disabled=\{!picked\}\s*onPress=\{confirmAttachCase\}/, 'Attach needs a case picked');
  assert.match(sheet, /accessibilityLabel="New case: create a case for this match"\s*onPress=\{\(\) => openNewCaseForAttach\(matchLabel\)\}/);
  for (const control of sheet.match(/<TouchableOpacity[\s\S]*?>/g) || []) assert.match(control, /accessibilityLabel=/, 'every control on the sheet has a label');
  // New case: the same form and the same save as any new case; the match is attached once it has saved.
  const forAttach = body('openNewCaseForAttach');
  assert.match(forAttach, /openNewCaseForm\(\);\s*attachAfterNewCaseRef\.current = request\.target;/);
  const saveCase = body('saveNewCase');
  assert.match(saveCase, /const attachTarget = attachAfterNewCaseRef\.current \?\? retrying\?\.attachTarget \?\? null;\s*attachAfterNewCaseRef\.current = null;/);
  assert.match(saveCase, /if \(attachTarget\) attachMatchRef\.current\(attachTarget, record\.id\);\s*else afterSheetCloses\(\(\) => openCase\(record\.id\)\);/);
  assert.match(saveCase, /createCaseBundle\(record, primaryContact, firstCall, activeUserId\)/, 'the case is created as every new case is');
  assert.match(body('closeNewCaseForm'), /attachAfterNewCaseRef\.current = null;/, 'cancelling the form drops the waiting match');
  // One sheet at a time: it counts as a sheet, and waits for one that is closing.
  assert.match(app, /\|\| placementSheet \|\| placementCompareId \|\| showHandoffs \|\| attachCase,/);
  assert.match(body('openAttachCase'), /if \(anySheetOpenRef\.current \|\| overlayOpen\(\)\) \{\s*afterSheetCloses\(\(\) => setAttachCase\(request\)\);\s*return;/);
});

check('casesToAttach lists open cases that have no match yet, newest first', () => {
  const cases = [
    kase('a', { updatedAt: '2026-11-02T00:00:00Z' }),
    kase('b', { updatedAt: '2026-11-05T00:00:00Z' }),
    kase('closed', { status: 'closed' }),
    kase('lost', { status: 'lost' }),
    kase('has', { matchProfileId: 'm1' }),
    kase('pointed'),
  ];
  const matches = [match('m1'), match('m2', { caseId: 'pointed' })];
  assert.deepEqual(hub.casesToAttach(cases, matches).map((item) => item.id), ['b', 'a']);
  // Sample workspace: a sample case is never offered (a real family's match
  // must not land on a case that "Remove sample data" takes away).
  const withSample = [...cases, kase('s', { isSample: true, updatedAt: '2026-11-27T00:00:00Z' }), kase('r', { isSample: false, updatedAt: '2026-11-26T00:00:00Z' })];
  assert.deepEqual(hub.casesToAttach(withSample, matches).map((item) => item.id), ['r', 'b', 'a'], 'the newest case is a sample one and is left out');
  assert.deepEqual(hub.casesToAttach([kase('s', { isSample: true })], []), [], 'only sample cases: nothing to pick, so "New case" is the way');
  // A budget saved beside an insurance plan (the sample match has one) is not
  // an unsaved change: the form holds a budget only for cash pay, so opening
  // that match must not say "Changes not saved yet" or ask to save on Back.
  assert.match(app, /maxBudget: matchInsurance === 'Cash pay' \? parseWholeDollars\(matchBudget\) \|\| undefined : undefined,[\s\S]{0,900}maxBudget: \(selectedSavedMatch\?\.insurance \|\| 'Cash pay'\) === 'Cash pay' \? selectedSavedMatch\?\.maxBudget \|\| undefined : undefined,/);
  // ...and the write refuses the same pair, however the case was picked.
  assert.match(body('attachMatchToCase'), /if \(caseIsSample\(record, sampleIdx\) !== Boolean\(match && matchIsSample\(match, sampleIdx\)\)\) \{\s*Alert\.alert\('Sample data',/);
  assert.match(read('src/lib/cases.ts'), /export const CLOSED_CASE_STATUSES: CaseStatus\[\] = \['closed', 'lost'\];/, 'the same two statuses end a case everywhere');
});

check('attaching never gives a match a second case or a case a second match', () => {
  const attach = body('attachMatchToCase');
  assert.match(attach, /if \(target\.kind === 'saved' \? !match \|\| Boolean\(caseIdForMatch\(match, cases\)\) : Boolean\(formCaseId\)\) return;/);
  assert.match(attach, /const caseMatch = matchForCase\(record, referralMatches\);\s*if \(caseMatch && caseMatch\.id !== match\?\.id\) \{/);
  assert.match(attach, /\(\) => saveMatchWithCase\(attached, caseId, activeUserId\),/, 'the write a match started from a case file uses; no new server code');
});

// ─── (d) Back ───────────────────────────────────────────────────────────────

check('Back returns to the case file, reopened, or to the tab Match was opened over', () => {
  assert.match(body('leaveMatchScreen'), /const backToCase = matchCase\?\.id \?\? null;\s*setTab\(matchOrigin\);\s*if \(!backToCase\) return;\s*if \(afterAlert\) afterSheetCloses\(\(\) => openCase\(backToCase\)\);\s*else openCase\(backToCase\);/);
  assert.doesNotMatch(body('leaveMatchScreen'), /applyMatchToForm|setMatch\w+\(/, 'going back leaves the form as typed');
  // Changes to a saved match are never dropped by Back without asking: Save, Don't save, or stay.
  assert.match(body('closeMatchScreen'), /if \(matchFormEdited\) \{\s*Alert\.alert\('Save your changes\?', [^\n]*, \[\s*\{ text: 'Cancel', style: 'cancel' \},\s*\{ text: 'Don’t save', style: 'destructive', onPress: \(\) => \{ undoMatchEdits\(\); leaveMatchScreen\(true\); \} \},\s*\{ text: 'Save', onPress: \(\) => \{ void saveCurrentReferralMatch\(\)\.then\(\(saved\) => \{ if \(saved\) leaveMatchScreen\(true\); \}\); \} \},\s*\]\);\s*return;\s*\}\s*leaveMatchScreen\(false\);/);
  // The origin is recorded on the way in, whichever path opened Match.
  assert.match(app, /const setTab = useCallback\(\(next: Route\) => \{\s*const from = tabRef\.current;\s*if \(next === 'match' && from !== 'match'\) setMatchOrigin\(from\);\s*tabRef\.current = next;\s*setTabState\(next\);\s*\}, \[\]\);/);
  assert.match(app, /const formCaseId = \(selectedSavedMatch \? caseIdForMatch\(selectedSavedMatch, cases\) : null\) \|\| pendingCaseMatchId \|\| null;\s*const matchCase = formCaseId \? caseById\.get\(formCaseId\) \?\? null : null;/);
  assert.match(app, /return \(saved \? caseIdForMatch\(saved, cases\) : null\) \|\| pendingCaseMatchId \|\| null;/, 'the screen and the model agree on the match’s case');
  const screen = read('src/app/screens/MatchScreen.tsx');
  assert.match(screen, /renderHeader\(app, undefined, matchCase\s*\? \{ text: 'Back to case', label: `Back to the case file for \$\{matchCase\.title\}`, onPress: closeMatchScreen \}\s*: \{ text: `Back to \$\{originLabel\}`, label: `Back to \$\{originLabel\}`, onPress: closeMatchScreen \}\)/);
  assert.match(read('src/app/screens/chrome.tsx'), /<TouchableOpacity accessibilityRole="button" accessibilityLabel=\{back\.label\} onPress=\{back\.onPress\} style=\{styles\.headerBackButton\}>/);
});

check('the hardware back button and Escape are Back too, never over a sheet', () => {
  assert.match(app, /if \(tab !== 'match'\) return undefined;\s*const goBack = \(\) => \{\s*if \(anySheetOpenRef\.current \|\| overlayOpen\(\)\) return false;\s*closeMatchScreenRef\.current\(\);\s*return true;\s*\};/);
  assert.match(app, /if \(!IS_WEB\) \{\s*const hardwareBack = BackHandler\.addEventListener\('hardwareBackPress', goBack\);\s*return \(\) => hardwareBack\.remove\(\);\s*\}/, 'never on the web, where BackHandler only logs an error');
  assert.match(app, /if \(event\.key !== 'Escape' \|\| event\.defaultPrevented\) return;\s*if \(document\.querySelector\('\[aria-modal="true"\]'\)\) return;\s*goBack\(\);/);
  assert.match(app, /document\.addEventListener\('keyup', onEscape\);/, 'key up, as the browser’s own sheets close, so one press never closes two things');
});

check('coming in again from the same case keeps criteria not saved yet', () => {
  const start = body('startMatchForCase');
  assert.match(start, /const unsavedForCase = !existing && !selectedMatchId && pendingCaseMatchId === record\.id;\s*if \(existing \|\| unsavedForCase\) \{\s*if \(existing && !\(selectedMatchId === existing\.id && matchFormEdited\)\) loadReferralMatch\(existing\);/);
  const base = { clientLabel: 'A', levelOfCare: 'Inpatient', state: 'OR', insurance: 'Cash pay', networkPreferences: ['In-network'], maxBudget: 20000, therapies: ['MAT'], mustHaveTherapies: ['MAT'], population: 'Any', locationPreference: 'No preference' };
  assert.equal(hub.matchFieldsDiffer(base, { ...base }), false);
  assert.equal(hub.matchFieldsDiffer({ ...base, clientLabel: ' A ' }, base), false, 'spaces around the label are not a change');
  for (const change of [{ levelOfCare: 'IOP / PHP' }, { state: 'WA' }, { insurance: 'Aetna' }, { maxBudget: undefined }, { therapies: [] }, { mustHaveTherapies: [] }, { population: 'Women' }, { locationPreference: 'Away from home' }, { networkPreferences: ['In-network', 'Out-of-network'] }, { clientLabel: 'B' }]) {
    assert.equal(hub.matchFieldsDiffer({ ...base, ...change }, base), true, JSON.stringify(change));
  }
  const screen = read('src/app/screens/MatchScreen.tsx');
  assert.match(screen, /\{matchFormEdited \? \([\s\S]{0,300}Changes not saved yet\./);
  assert.match(screen, /accessibilityLabel="Undo changes: put the saved match back" onPress=\{undoMatchEdits\}/);
});

// ─── (e) The case's placement work in one place ─────────────────────────────

check('matchForCase finds a case’s match from either side of the link', () => {
  const matches = [match('m1'), match('m2', { caseId: 'c2' }), match('m3', { caseId: 'c3' })];
  assert.equal(hub.matchForCase({ id: 'c1', matchProfileId: 'm1' }, matches).id, 'm1');
  assert.equal(hub.matchForCase({ id: 'c2' }, matches).id, 'm2', 'the match points at the case');
  assert.equal(hub.matchForCase({ id: 'c3', matchProfileId: 'm1' }, matches).id, 'm1', 'the case’s own pointer wins');
  assert.equal(hub.matchForCase({ id: 'c4' }, matches), null);
  assert.equal(hub.matchForCase({ id: 'c5', matchProfileId: 'gone' }, matches), null);
});

check('each case’s placement: status, criteria, referral, newest request', () => {
  const cases = [kase('c1', { matchProfileId: 'm1' }), kase('c2', { matchProfileId: 'm2' }), kase('c3')];
  const matches = [match('m1'), match('m2', { status: 'Referred', assignedPartnerId: 'p1', referralId: 'r1', levelOfCare: 'Any type', state: 'ANY', insurance: 'Cash pay' })];
  const referrals = [{ id: 'r1', partnerId: 'p1', direction: 'Outbound', date: '2026-11-10', clientLabel: 'x', outcome: 'Introduced', note: '' }];
  const requests = [request('q-old', 'm1', 1, 5, '2026-11-10T00:00:00Z'), request('q-new', 'm1', 2, 5, '2026-11-20T00:00:00Z')];
  const placements = hub.buildCasePlacements({ cases, matches, referrals, requests, programName: (id) => (id === 'p1' ? 'Cedar House' : undefined) });
  assert.deepEqual([...placements.keys()], ['c1', 'c2']);
  assert.equal(placements.get('c1').status, 'Matching');
  assert.equal(placements.get('c1').criteria, 'Inpatient · Aetna · OR');
  assert.equal(placements.get('c1').request.request.id, 'q-new');
  assert.equal(hub.answersLine(placements.get('c1').request, NOW), 'Answers 2 of 5');
  assert.equal(placements.get('c2').status, 'Referred to Cedar House');
  assert.equal(placements.get('c2').criteria, 'Any level · Cash pay · Any location');
  assert.equal(placements.get('c2').referral.id, 'r1');
  assert.equal(hub.matchStatusLine({ status: 'Referred' }), 'Referred', 'a program no longer in the network');
  assert.equal(hub.buildCasePlacements({ cases, matches: [], referrals, requests, programName: () => undefined }).size, 0);
});

check('the referral line says where the packet and the admit answer stand', () => {
  const day = (iso) => iso.slice(5, 10);
  assert.equal(hub.referralStateLine({ direction: 'Outbound' }, day), 'No packet sent · Waiting on the admit answer');
  assert.equal(hub.referralStateLine({ direction: 'Outbound', packetSentAt: '2026-11-05T10:00:00Z' }, day), 'Packet sent 11-05 · Waiting on the admit answer');
  assert.equal(hub.referralStateLine({ direction: 'Outbound', packetSentAt: '2026-11-05T10:00:00Z', admitted: true }, day), 'Packet sent 11-05 · Admitted');
  assert.equal(hub.referralStateLine({ direction: 'Outbound', admitted: false }, day), 'No packet sent · Did not admit');
  assert.equal(hub.referralStateLine({ direction: 'Inbound' }, day), 'No packet sent');
});

check('the case file shows placement once: Find programs, the saved match, answers, referrals', () => {
  const file = read('src/app/sheets/CaseDetailModal.tsx');
  assert.equal((file.match(/CasePlacementSection\(app, record\)/g) || []).length, 1);
  assert.doesNotMatch(file, /Open in Match|Match profile:|Placement & referrals/, 'the old rows are gone, not shown twice');
  const section = read('src/app/sheets/CasePlacementSection.tsx');
  assert.match(section, /const placement = casePlacements\.get\(record\.id\) \?\? null;/);
  assert.match(section, /<Text style=\{styles\.placementRowTitle\}>\{placement\.status\}<\/Text>\s*<Text style=\{styles\.placementRowNote\}>Saved match: \{placement\.criteria\}<\/Text>/);
  assert.match(section, /accessibilityLabel=\{`Program answers: \$\{requestProgress\(request, now\)\.label\}\. Open the comparison\.`\}\s*onPress=\{\(\) => openCaseAnswers\(record\.id, request\.request\.id\)\}/);
  assert.match(section, /Programs asked · \{answersLine\(request, now\)\}/);
  assert.match(section, /referralStateLine\(referral, /);
  assert.match(section, /const request = placementAvailable \? placement\?\.request \?\? null : null;/, 'hidden on a server without placement requests');
  // The answers open after the case file has closed, and closing them brings the file back.
  assert.match(body('openCaseAnswers'), /closeCase\(\);\s*afterSheetCloses\(\(\) => \{\s*compareReturnCaseRef\.current = caseId;\s*setPlacementCompareId\(requestId\);/);
  assert.match(body('closePlacementCompare'), /compareReturnCaseRef\.current = null;\s*setPlacementCompareId\(null\);\s*if \(backToCase\) afterSheetCloses\(\(\) => openCase\(backToCase\)\);/);
  assert.match(read('App.tsx'), /onClose=\{closePlacementCompare\}\s*onSwitch=\{setPlacementCompareId\}\s*onChoose=\{choosePlacementProgram\}/);
});

check('Cases rows and Home show placements at a glance', () => {
  const casesScreen = read('src/app/screens/CasesScreen.tsx');
  assert.match(casesScreen, /const placement = casePlacements\.get\(record\.id\);/);
  assert.match(casesScreen, /\{placement \? <Text numberOfLines=\{1\} style=\{styles\.caseRowPlacement\} accessibilityLabel=\{`Placement: \$\{placement\.status\}`\}>\{placement\.status\}<\/Text> : null\}/);
  const home = read('src/app/screens/HomeScreen.tsx');
  assert.match(home, /PLACEMENTS IN PROGRESS/);
  assert.match(home, /accessibilityLabel=\{`\$\{row\.title\}\. \$\{row\.status\}\$\{row\.answers \? `\. \$\{row\.answers\}` : ''\}\. Open the case\.`\}\s*onPress=\{\(\) => openCaseById\(row\.caseId\)\}/);
  assert.match(home, /\{PlacementsInProgressSection\(\{ app \}\)\}/);

  const cases = [
    kase('matching', { matchProfileId: 'm1' }),
    kase('referred', { matchProfileId: 'm2' }),
    kase('admitted', { matchProfileId: 'm3' }),
    kase('closed', { matchProfileId: 'm4', status: 'closed' }),
    kase('none'),
    kase('theirs', { matchProfileId: 'm5', assignedTo: 'U-OTHER' }),
  ];
  const matches = [
    match('m1', { updatedAt: '2026-11-03T00:00:00Z' }),
    match('m2', { status: 'Referred', assignedPartnerId: 'p1', referralId: 'r2', updatedAt: '2026-11-09T00:00:00Z' }),
    match('m3', { status: 'Referred', assignedPartnerId: 'p1', referralId: 'r3' }),
    match('m4'),
    match('m5', { updatedAt: '2026-11-01T00:00:00Z' }),
  ];
  const referrals = [
    { id: 'r2', partnerId: 'p1', direction: 'Outbound', date: '2026-11-10', clientLabel: 'x', outcome: 'Introduced', note: '', admitted: null },
    { id: 'r3', partnerId: 'p1', direction: 'Outbound', date: '2026-11-10', clientLabel: 'x', outcome: 'Placed', note: '', admitted: true },
  ];
  const placements = hub.buildCasePlacements({ cases, matches, referrals, requests: [request('q1', 'm1', 2, 5)], programName: () => 'Cedar House' });
  const rows = hub.placementsInProgress({ cases, placements, now: NOW });
  assert.deepEqual(rows, [
    { caseId: 'referred', title: 'Case referred', status: 'Referred to Cedar House', answers: null },
    { caseId: 'matching', title: 'Case matching', status: 'Matching', answers: 'Answers 2 of 5' },
    { caseId: 'theirs', title: 'Case theirs', status: 'Matching', answers: null },
  ], 'open cases still being placed, most recently worked first; admitted and closed ones are done');
  assert.deepEqual(hub.placementsInProgress({ cases, placements, now: NOW, mine: 'u-me' }).map((row) => row.caseId), ['referred', 'matching'], 'Mine leaves out a teammate’s case');
});

// ─── (f) Matches without a case ─────────────────────────────────────────────

check('caseIdForMatch reads the link from either side', () => {
  const cases = [kase('c1', { matchProfileId: 'm1' })];
  assert.equal(hub.caseIdForMatch(match('m1'), cases), 'c1', 'only the case points at the match');
  assert.equal(hub.caseIdForMatch(match('m2', { caseId: 'c9' }), cases), 'c9', 'the match’s own case wins');
  assert.equal(hub.caseIdForMatch(match('m3'), cases), null);
  // The two readings agree: a match is "without a case" exactly when it has no case id.
  const matches = [match('m1'), match('m2', { caseId: 'c9' }), match('m3')];
  assert.deepEqual(hub.matchesWithoutCase(matches, cases).map((item) => item.id), matches.filter((item) => !hub.caseIdForMatch(item, cases)).map((item) => item.id));
});

check('matchesWithoutCase: no case on either side, and nothing else', () => {
  const cases = [kase('c1', { matchProfileId: 'm1' })];
  const matches = [
    match('m1'),
    match('m2', { caseId: 'c2' }),
    match('old', { updatedAt: '2026-10-01T00:00:00Z' }),
    match('older', { status: 'Referred', updatedAt: '2026-09-01T00:00:00Z' }),
  ];
  assert.deepEqual(hub.matchesWithoutCase(matches, cases).map((item) => item.id), ['old', 'older']);
  assert.deepEqual(hub.matchesWithoutCase(matches, cases).map((item) => item.status), ['Matching', 'Referred'], 'whatever their status');
});

check('Home lists them once, with Attach to a case and Remove, and never before the cases are on screen', () => {
  const home = read('src/app/screens/HomeScreen.tsx');
  assert.equal((home.match(/\{MatchesWithoutCaseSection\(\{ app \}\)\}/g) || []).length, 1);
  assert.match(home, /MATCHES WITHOUT A CASE/);
  assert.match(home, /if \(!orphanMatches\.length\) return null;/);
  assert.match(home, /accessibilityLabel=\{`Attach \$\{item\.clientLabel\} to a case`\} accessibilityRole="button" style=\{styles\.savedMatchAnswersButton\} onPress=\{\(\) => openAttachCase\(\{ kind: 'saved', matchId: item\.id \}, 'orphan'\)\}/);
  assert.match(home, /accessibilityLabel=\{`Remove \$\{item\.clientLabel\} from matches without a case`\}/);
  assert.match(app, /const caseListShown = Boolean\(caseListSource && caseListSource\.source !== 'unavailable'\);\s*const orphanMatches = useMemo\(\s*\(\) => \(caseListShown \? matchesWithoutCase\(referralMatches, cases\) : \[\]\),/);
});

check('nothing removes or changes an old match on its own, and no migration touches them', () => {
  assert.equal((app.match(/deleteMatchProfile\(/g) || []).length, 1, 'one delete, behind the Remove confirmation');
  assert.match(body('removeReferralMatch'), /Alert\.alert\(\s*'Remove from active matches\?',[\s\S]*?text: 'Remove',\s*style: 'destructive',\s*onPress: \(\) => \{[\s\S]*?deleteMatchProfile\(item\.id, activeUserId\)/);
  assert.doesNotMatch(read('src/lib/case-hub.ts'), /supabase|store|delete/i, 'the hub logic only reads');
  // No schema change came with this: the newest migration is the one the branch started from.
  const migrations = require('node:fs').readdirSync(path.join(repoRoot, 'supabase', 'migrations')).filter((name) => /case[-_]hub|match_without_case|orphan/i.test(name));
  assert.deepEqual(migrations, []);
  // Removing the match on screen clears the form and leaves the Match screen: never another family's match.
  const remove = body('removeReferralMatch');
  assert.match(remove, /applyMatchToForm\(null\);\s*if \(leaveTo !== undefined\) \{\s*setTab\(matchOrigin\);/);
  assert.doesNotMatch(app, /const nextActive(Match)? = /, 'the form never jumps to the next family’s match');
});

// ─── (g) Account switches, and the rest ─────────────────────────────────────

check('everything this added is reset with the other match state on an account switch', () => {
  const reset = app.slice(app.indexOf('const resetAccountState = useCallback('), app.indexOf('}, [applySnapshot]);', app.indexOf('const resetAccountState = useCallback(')));
  assert.match(reset, /setPlacementCompareId\(null\);\s*setPendingPlacementChoice\(null\);[\s\S]{0,300}setAttachCase\(null\);\s*attachAfterNewCaseRef\.current = null;\s*compareReturnCaseRef\.current = null;/);
  assert.match(reset, /setTab\('home'\);\s*setMatchOrigin\('home'\);/);
  assert.match(reset, /applySnapshot\(\{ partners: \[\], referrals: \[\], referralMatches: \[\], touches: \[\], followUps: \[\], scorecards: \{\} \}\);/, 'the match form itself is cleared as before');
  // Every piece of state the hub added, so a new one cannot be added without its reset.
  const state = app.slice(app.indexOf('// Case hub (src/lib/case-hub.ts): a saved match belongs to a case.'), app.indexOf('export type MatchFormStateModel'));
  assert.deepEqual([...state.matchAll(/const (?:\[(\w+), \w+\]|(\w+)) = use(?:State|Ref)/g)].map((found) => found[1] || found[2]), ['attachCase', 'attachAfterNewCaseRef', 'attachMatchRef', 'compareReturnCaseRef']);
  assert.deepEqual([...read('src/app/model/shell.ts').matchAll(/const (?:\[(\w+), \w+\]|(\w+)) = use(?:State|Ref)/g)].map((found) => found[1] || found[2]), ['tab', 'tabRef', 'matchOrigin', 'anySheetOpenRef', 'sheetOpenedCountRef', 'shareSheetRef', 'pendingNav']);
});

check('what had to keep working still does', () => {
  // A refresh never overwrites the match form; the link to the case is kept through a failed save.
  // A fresh load, or the match on screen removed elsewhere, clears the form: never another family's match.
  assert.match(app, /if \(!resetMatchForm && \(!onScreen \|\| snapshot\.referralMatches\.some\(\(item\) => item\.id === onScreen\)\)\) return;\s*(\/\/[^\n]*\n\s*)*applyMatchToForm\(null\);/);
  assert.match(body('saveCurrentReferralMatch'), /setPendingCaseMatchId\(null\);[\s\S]*setPendingCaseMatchId\(previousPendingCaseMatchId\);/);
  // Disclosures and license prompts on both ways of referring.
  assert.match(body('openPacketComposer'), /if \(!licenseChecked && licenseConcernFor\(partner\)\) \{/);
  assert.match(app, /confirmDisclosedRelationship\(packetTarget\.partner, \(\) => finalizePacketSend\(true\)\);/);
  assert.match(app, /confirmDisclosedRelationship\(chosenPartner, \(\) => addReferral\(true\)\);/);
  // The answers screen still opens from Today and from a notification tap.
  assert.match(app, /if \(target === 'placement'\) \{[\s\S]{0,200}if \(placementRequestId\) openPlacementCompare\(placementRequestId\);/);
  assert.match(read('src/app/screens/HomeScreen.tsx'), /onPress=\{\(\) => openPlacementCompare\(item\.requestId\)\}/);
  // After a packet or an assignment the form stays on that case's match.
  assert.doesNotMatch(body('finalizePacketSend'), /loadReferralMatch|startNewReferralMatch/);
  assert.doesNotMatch(body('addReferral'), /loadReferralMatch|startNewReferralMatch/);
});

check('the test runs with the others, and the change is written down', () => {
  const chain = JSON.parse(read('package.json')).scripts.test;
  const order = chain.split('&&').map((step) => step.trim());
  assert.equal(order.filter((step) => step === 'node scripts/case-hub-test.mjs').length, 1, 'npm test runs this once');
  // Before the offline sync test, which stays last (the usage test sits right before it and says so itself).
  assert.ok(order.indexOf('node scripts/case-hub-test.mjs') < order.indexOf('node scripts/offline-sync-test.mjs'));
  assert.equal(order[order.length - 1], 'node scripts/offline-sync-test.mjs');
  const doc = read('docs/CASE_HUB.md');
  for (const heading of ['What changed', 'Where each old entry point goes', 'App Store screenshots']) assert.ok(doc.includes(heading), `docs/CASE_HUB.md: ${heading}`);
  for (const file of ['docs/MATCHING.md', 'docs/WEB_APP.md', 'docs/FAMILY_ASSESSMENT.md', 'docs/PLACEMENT_REQUESTS.md', 'README.md', 'APP_REVIEW.md']) {
    assert.match(read(file), /CASE_HUB\.md/, `${file} points at the case hub`);
  }
});

console.log(`case hub: ${checks} checks passed`);
