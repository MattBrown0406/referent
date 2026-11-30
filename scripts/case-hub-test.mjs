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
//   (h) the 2026-11-28 audit: a match changed elsewhere, changes not saved on
//       every way out, a case made for a match, rollbacks, the case search,
//       the scroll view per screen
//   (i) the signed-in browser test of 2026-11-28: the case file's typed
//       fields, the label a match starts with, a scroll view per form, plans
//       by state, two referrals for one family, where an assignment lands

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
for (const name of ['beds', 'matching', 'integrity', 'errors', 'identifying-text', 'placement-requests', 'case-hub', 'share-result', 'case-fields', 'today', 'platform-copy']) transpileTo(`src/lib/${name}.ts`, `lib/${name}.js`);
const hub = require(path.join(tmpDir, 'lib', 'case-hub.js'));
const shareResult = require(path.join(tmpDir, 'lib', 'share-result.js'));
const caseFields = require(path.join(tmpDir, 'lib', 'case-fields.js'));
const todayLib = require(path.join(tmpDir, 'lib', 'today.js'));
const platformCopy = require(path.join(tmpDir, 'lib', 'platform-copy.js'));
const identifying = require(path.join(tmpDir, 'lib', 'identifying-text.js'));
const data = require(path.join(tmpDir, 'data.js'));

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
  // The label starts as initials from the title, never the title itself (it is printed in the packet): see the hands-on checks below.
  assert.match(start, /applyMatchToForm\(null\); \/\/ nothing carried over from the previous family\s*setPendingCaseMatchId\(record\.id\);\s*(\/\/[^\n]*\n\s*)*setMatchClientLabel\(matchLabelFromCaseTitle\(record\.title\)\);/);
  // The level-of-care level and "See matches from these answers" still land there.
  assert.match(app, /onFindPlacement=\{\(level\) => startMatchForCase\(record, level\)\}/);
  assert.match(body('startMatchFromAssessment'), /startMatchForCase\(record, \(result\.levelOfCare as PlacementLevel \| null\) \?\? undefined\);/);
});

check('Quick match on Home opens the same screen with no case', () => {
  const home = read('src/app/screens/HomeScreen.tsx');
  assert.match(home, /accessibilityLabel="Quick match: look up programs with no case"[\s\S]{0,200}onPress=\{openQuickMatch\}/);
  assert.match(body('openQuickMatch'), /if \(selectedMatchId \|\| pendingCaseMatchId\) applyMatchToForm\(null\);\s*if \(countedStartLoadRef\.current !== matchFormLoadsRef\.current\) \{[^}]*\}\s*setTab\('match'\);/, 'a case’s match never carries into a quick match');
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
  assert.match(save, /const linkedCaseId = \(existing \? caseIdForMatch\(existing, cases\) : null\) \|\| pendingCaseMatchId \|\| attachCaseId;\s*if \(!linkedCaseId\) \{\s*openAttachCase\(\{ kind: 'form' \}, 'save'\);\s*return null;\s*\}/);
  assert.ok(save.indexOf('if (!linkedCaseId)') < save.indexOf('settleOptimisticWrite('), 'the case is asked for before anything is written');
  assert.match(save, /caseId: linkedCaseId,\s*\};/);
  assert.match(save, /\(\) => saveMatchWithCase\(referralMatch, linkedCaseId, activeUserId\),/);
  assert.doesNotMatch(app, /createMatchProfile|updateMatchProfile/, 'the two writes that save a match with no case are not used');
  // The case a match already has always wins: attaching never moves it, and
  // neither does a case link left over from an earlier Find programs.
  const own = save.indexOf('(existing ? caseIdForMatch(existing, cases) : null) ||');
  assert.ok(own > 0 && own < save.indexOf('|| pendingCaseMatchId') && save.indexOf('|| pendingCaseMatchId') < save.indexOf('|| attachCaseId'), 'its own case, then the case it was started from, then the case picked');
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
  // (It opens blank, or with the draft made for this very match: see the audit checks below.)
  const forAttach = body('openNewCaseForAttach');
  assert.match(forAttach, /setShowNewCase\(true\);\s*attachAfterNewCaseRef\.current = request\.target;/);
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
  // The form's side is in the model; the saved match's side is savedMatchFields (case-hub.ts), run here.
  assert.match(app, /const formFields: MatchFields = \{[\s\S]{0,400}maxBudget: matchInsurance === 'Cash pay' \? parseWholeDollars\(matchBudget\) \|\| undefined : undefined,/);
  assert.match(app, /const savedFields = selectedSavedMatch \? savedMatchFields\(selectedSavedMatch\) : null;/);
  assert.equal(hub.savedMatchFields(match('s', { insurance: 'Aetna', maxBudget: 20000 })).maxBudget, undefined, 'a budget beside a plan is not held by the form');
  assert.equal(hub.savedMatchFields(match('s', { insurance: 'Cash pay', maxBudget: 20000 })).maxBudget, 20000);
  assert.equal(hub.savedMatchFields(match('s', { insurance: 'Cash pay', maxBudget: 0 })).maxBudget, undefined);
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
  assert.deepEqual([...state.matchAll(/const (?:\[(\w+), \w+\]|(\w+)) = use(?:State|Ref)/g)].map((found) => found[1] || found[2]), ['attachCase', 'attachAfterNewCaseRef', 'attachMatchRef', 'compareReturnCaseRef', 'matchBaseline']);
  // The baseline is part of the form: it is cleared with it (applySnapshot above clears the form through applyMatchToForm).
  assert.match(app, /const applyMatchToForm = useCallback\(\(match: ReferralMatch \| null\) => \{[\s\S]{0,260}setMatchBaseline\(match \? savedMatchFields\(match\) : null\);/);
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

// ─── (h) The 2026-11-28 audit ───────────────────────────────────────────────

const fields = (extra = {}) => ({
  clientLabel: 'Tran family', levelOfCare: 'Inpatient', state: 'OR', insurance: 'Aetna', networkPreferences: ['In-network'], maxBudget: undefined,
  therapies: ['MAT', 'Trauma'], mustHaveTherapies: ['MAT'], population: 'Any', locationPreference: 'No preference', ...extra,
});

check('a match changed elsewhere never makes an untouched form read as edited: it loads the newer one', () => {
  const opened = fields();
  const teammate = fields({ state: 'WA', insurance: 'Cigna' });
  assert.equal(hub.matchFormStanding(opened, opened, opened), 'clean');
  assert.equal(hub.matchFormStanding(fields({ state: 'CA' }), opened, opened), 'edited', 'typed here, nothing changed elsewhere');
  // The bug: the form was compared with the live saved match, so this read as "Changes not saved yet"
  // and Send packet / Assign & refer / Ask programs (which save first) wrote the old criteria back.
  assert.equal(hub.matchFormStanding(opened, opened, teammate), 'follow', 'untouched form, saved match changed: load the newer one');
  assert.equal(hub.matchFormStanding(fields({ state: 'CA' }), opened, teammate), 'conflict', 'both changed: keep what was typed, ask before saving');
  assert.equal(hub.matchFormStanding(fields({ state: 'WA', insurance: 'Cigna' }), opened, teammate), 'follow', 'the same change typed here: nothing to choose');
  // A change the form does not hold (status, the program assigned, the time) is not a change to the criteria.
  const saved = match('m1', { therapies: ['MAT'], networkPreferences: ['In-network'] });
  assert.equal(hub.matchFormStanding(hub.savedMatchFields(saved), hub.savedMatchFields(saved), hub.savedMatchFields({ ...saved, status: 'Referred', assignedPartnerId: 'p1', referralId: 'r1', updatedAt: '2026-11-28T00:00:00Z' })), 'clean');
  // A match saved before must-haves existed reads with the defaults, as the form loads it.
  assert.deepEqual(hub.savedMatchFields(match('old', { therapies: ['MAT', 'Trauma'] })).mustHaveTherapies, ['MAT']);
  assert.deepEqual(hub.savedMatchFields(match('bare', { networkPreferences: [] })).networkPreferences, ['In-network']);

  // The model: the baseline is what the form was loaded from or saved as, never the live saved match.
  assert.match(app, /const \[matchBaseline, setMatchBaseline\] = useState<MatchFields \| null>\(null\);/);
  assert.match(app, /const formStanding = savedFields \? matchFormStanding\(formFields, matchBaseline \?\? savedFields, savedFields\) : 'clean';/);
  assert.match(app, /const matchFormEdited = formStanding === 'edited' \|\| formStanding === 'conflict';/);
  assert.match(app, /const matchChangedElsewhere = formStanding === 'conflict';/);
  assert.doesNotMatch(app, /matchFieldsDiffer\(\s*\{\s*clientLabel: matchClientLabel,/, 'the form is no longer compared with the live saved match');
  // Untouched and changed elsewhere: the form follows, whatever brought the newer copy (a refresh, Find programs again).
  assert.match(app, /useEffect\(\(\) => \{\s*if \(formStanding === 'follow' && selectedSavedMatch\) applyMatchToForm\(selectedSavedMatch\);\s*(\/\/[^\n]*\n\s*)*\}, \[formStanding, selectedSavedMatch\]\);/);
  // A refresh still never blanks or overwrites a form that was typed in.
  assert.match(app, /if \(!resetMatchForm && \(!onScreen \|\| snapshot\.referralMatches\.some\(\(item\) => item\.id === onScreen\)\)\) return;/);
});

check('both changed: a save says so and asks before it writes over the newer one', () => {
  const save = body('saveCurrentReferralMatch');
  assert.match(save, /if \(existing && matchChangedElsewhere && !overNewer\) \{\s*const choice = await askWhichMatchVersion\(\);\s*if \(choice === 'mine'\) return latestRef\.current\.saveCurrentReferralMatch\(attachCaseId, true\);\s*if \(choice === 'newer'\) latestRef\.current\.undoMatchEdits\(\);\s*return null;\s*\}/);
  const asks = save.indexOf('if (existing && matchChangedElsewhere && !overNewer)');
  assert.ok(asks > 0 && asks < save.indexOf("mutationSlotAvailable('The match')") && asks < save.indexOf('setReferralMatches(nextMatches)') && asks < save.indexOf('settleOptimisticWrite('), 'asked before anything is changed or written');
  const ask = body('askWhichMatchVersion');
  assert.match(ask, /'This match was changed elsewhere since you opened it\. Save your version over it\?'/);
  assert.deepEqual([...ask.matchAll(/\{ text: '([^']+)'/g)].map((found) => found[1]), ['Cancel', 'Use the newer one', 'Save mine']);
  assert.match(ask, /\{ text: 'Cancel', style: 'cancel', onPress: answer\('cancel'\) \}/);
  assert.match(ask, /\{ onDismiss: answer\('cancel'\) \}/, 'dismissed is Cancel: nothing is saved');
  // Every step that saves first goes through that one save, so each of them asks.
  assert.match(body('openMatchedReferral'), /const referralMatch = await saveCurrentReferralMatch\(\);\s*if \(!referralMatch\) return;/);
  assert.match(body('openPlacementSheet'), /const saved = await currentOrSavedMatch\(\);\s*if \(!saved\) return;/);
  assert.match(body('currentOrSavedMatch'), /return saveCurrentReferralMatch\(\);/);
  assert.match(body('openPacketComposer'), /await currentOrSavedMatch\(\)/);
  // "Use the newer one" loads the saved match as it is now.
  assert.match(body('undoMatchEdits'), /if \(selectedSavedMatch\) applyMatchToForm\(selectedSavedMatch\);/);
  // A save makes the form its own baseline; a refused save makes what was typed read as not saved again
  // (never as the saved match, which the form would then be reloaded from and the typing lost).
  assert.match(save, /const previousBaseline = matchBaseline;/);
  assert.match(save, /setMatchBaseline\(savedMatchFields\(referralMatch\)\);\s*const saved = await settleOptimisticWrite\(/);
  assert.match(save, /setMatchBaseline\(previousBaseline\);/);
  const screen = read('src/app/screens/MatchScreen.tsx');
  assert.match(screen, /\{matchChangedElsewhere \? <Text style=\{styles\.matchEditedNote\}>This match was changed elsewhere since you opened it\. Saving asks which one to keep\.<\/Text> : null\}/);
  // Assign & refer saves the label with the match: that is not a change made elsewhere.
  assert.match(body('addReferral'), /setMatchClientLabel\(referral\.clientLabel\);\s*setMatchBaseline\(\(current\) => \(current \? \{ \.\.\.current, clientLabel: referral\.clientLabel \} : current\)\);/);
});

check('changes not saved are asked about on every way to another match, not only Back', () => {
  const guard = body('keepOrDropEdits');
  assert.match(guard, /const onForm = selectedMatchIdRef\.current;\s*if \(!onForm && newEditsRef\.current\) return askDropNewMatch\(targetMatchId, targetCaseId, go\);\s*if \(!unsavedEditsRef\.current \|\| !onForm \|\| onForm === targetMatchId\) return false;/, 'nothing to lose, or the same match stays: no question');
  assert.deepEqual([...guard.matchAll(/text: '([^']+)'/g)].map((found) => found[1]), ['Cancel', 'Don’t save', 'Save'], 'the same three as Back');
  assert.match(guard, /Alert\.alert\('Save your changes\?',/);
  assert.match(guard, /\{ text: 'Cancel', style: 'cancel' \},/, 'Cancel does nothing: the form and the screen stay');
  assert.match(guard, /onPress: \(\) => \{ latestRef\.current\.undoMatchEdits\(\); unsavedEditsRef\.current = false; go\(\); \}/);
  assert.match(guard, /void latestRef\.current\.saveCurrentReferralMatch\(\)\.then\(\(saved\) => \{\s*if \(!saved\) return;\s*unsavedEditsRef\.current = false;\s*go\(\);/, 'a save that did not happen goes nowhere');
  assert.match(app, /const unsavedEditsRef = useRef\(false\);\s*unsavedEditsRef\.current = matchFormEdited;/);
  // Quick match, Find programs on another case, the answers of another case's request, a finished assessment of another case.
  assert.match(body('openQuickMatch'), /^function openQuickMatch\(\) \{\s*if \(keepOrDropEdits\(null, \(\) => latestRef\.current\.openQuickMatch\(\)\)\) return;/);
  assert.match(body('startMatchForCase'), /const existing = matchForCase\(record, referralMatches\);\s*if \(keepOrDropEdits\(existing\?\.id \?\? null, \(\) => latestRef\.current\.startMatchForCase\(record, level\), record\.id\)\) return;/);
  assert.match(body('startMatchFromAssessment'), /const existing = matchForCase\(record, referralMatches\);\s*(\/\/[^\n]*\n\s*)*if \(keepOrDropEdits\(existing\?\.id \?\? null, \(\) => latestRef\.current\.startMatchFromAssessment\(record, answers\), record\.id\)\) return;/);
  const choose = body('choosePlacementProgram');
  assert.match(choose, /if \(keepOrDropEdits\(match\.id, \(\) => latestRef\.current\.choosePlacementProgram\(view, partner, choice\)\)\) return;/);
  assert.ok(choose.indexOf('keepOrDropEdits(') < choose.indexOf('setPlacementCompareId(null);\n    //'), 'asked while the answers are still up: Cancel leaves them there');
  // Every load of another match into the form is behind the question (or is the answer to it).
  for (const name of ['openQuickMatch', 'startMatchForCase', 'choosePlacementProgram']) {
    const text = body(name);
    const load = Math.min(...['applyMatchToForm(', 'loadReferralMatch('].map((call) => text.indexOf(call)).filter((index) => index >= 0));
    assert.ok(text.indexOf('keepOrDropEdits(') >= 0 && text.indexOf('keepOrDropEdits(') < load, `${name}: asks before it loads`);
  }
  // A program chosen for the match already on the form: the form is not reloaded, so nothing typed is dropped.
  assert.match(choose, /if \(selectedMatchIdRef\.current !== match\.id\) loadReferralMatch\(match\);\s*setTab\('match'\);/);
  assert.doesNotMatch(choose, /setPlacementCompareId\(null\);\s*loadReferralMatch\(match\);/);
  // The comment and the doc say what the code does.
  assert.match(app, /Don't save, Cancel\)\. So does every other way of putting a different\s*\/\/ match on the form \(keepOrDropEdits below\)/);
  const doc = read('docs/CASE_HUB.md');
  assert.doesNotMatch(doc, /As before, opening a\s+different case's match replaces what is on the form\./, 'the doc no longer says another case’s match replaces the form unasked');
  assert.match(doc, /Quick\s+match, Find programs on another case/);
});

check('a case made for a match: a blank form, and only the match it was made for', () => {
  const forAttach = body('openNewCaseForAttach');
  // "New case" for a match never opens another family's waiting draft (and saves this match to it).
  assert.doesNotMatch(forAttach, /openNewCaseForm\(\)|caseRetries\[0\]/);
  assert.match(forAttach, /const waiting = caseRetriesRef\.current\.find\(\(item\) => sameAttachTarget\(item\.attachTarget, request\.target\)\) \?\? null;\s*setCaseFormRetry\(waiting\);\s*setCaseForm\(waiting \? waiting\.form : \{ \.\.\.makeEmptyCaseForm\(\), title: title\.trim\(\) \}\);/);
  // Only the draft made for this very match comes back; anything else stays waiting.
  assert.equal(hub.sameAttachTarget({ kind: 'form', formLoad: 4 }, { kind: 'form', formLoad: 4 }), true);
  assert.equal(hub.sameAttachTarget({ kind: 'form', formLoad: 4 }, { kind: 'form', formLoad: 5 }), false, 'another load of the form is another match');
  assert.equal(hub.sameAttachTarget({ kind: 'form' }, { kind: 'form' }), false, 'a form target with no load recorded matches nothing');
  assert.equal(hub.sameAttachTarget({ kind: 'saved', matchId: 'm1' }, { kind: 'saved', matchId: 'm1' }), true);
  assert.equal(hub.sameAttachTarget({ kind: 'saved', matchId: 'm1' }, { kind: 'saved', matchId: 'm2' }), false);
  assert.equal(hub.sameAttachTarget({ kind: 'saved', matchId: 'm1' }, { kind: 'form', formLoad: 4 }), false);
  assert.equal(hub.sameAttachTarget(null, { kind: 'form', formLoad: 4 }), false, 'a draft made on its own (no match) is never the one');
  assert.equal(hub.sameAttachTarget(undefined, undefined), false);
  // A plain New case still opens the oldest waiting draft, as before.
  assert.match(body('openNewCaseForm'), /const waiting = caseRetries\[0\] \?\? null;\s*setCaseFormRetry\(waiting\);/);
  // The match on the form is tied to the load of the form it was asked for...
  assert.match(body('openAttachCase'), /const asked: AttachCaseTarget = target\.kind === 'form' \? \{ kind: 'form', formLoad: matchFormLoadsRef\.current \} : target;\s*const request: AttachCaseRequest = \{ target: asked, reason, caseId: null \};/);
  assert.match(app, /matchFormLoadsRef\.current \+= 1;/, 'every load into the form counts');
  // ...and a case saved after the form has changed attaches nothing (it says so; the case is saved).
  assert.equal(hub.formTargetCurrent({ kind: 'form', formLoad: 4 }, 4), true);
  assert.equal(hub.formTargetCurrent({ kind: 'form', formLoad: 4 }, 5), false);
  assert.equal(hub.formTargetCurrent({ kind: 'saved', matchId: 'm1' }, 9), true, 'a saved match is named by its id, whatever is on the form');
  const attach = body('attachMatchToCase');
  assert.match(attach, /if \(!formTargetCurrent\(target, matchFormLoadsRef\.current\)\) \{\s*Alert\.alert\('Case saved',[^\n]*\);\s*return;\s*\}/);
  assert.ok(attach.indexOf('formTargetCurrent(') < attach.indexOf('saveCurrentReferralMatch(caseId)'), 'checked before the form is saved to the case');
  // The retry of such a case still carries its target, stamp and all.
  assert.match(body('saveNewCase'), /const retry: CaseRetry = \{\s*ids,\s*retryable,\s*form: submittedForm,\s*attachTarget,/);
});

check('a rollback puts the form back only while it is still on that match, and keeps the Back target', () => {
  // The save.
  assert.match(body('saveCurrentReferralMatch'), /setReferralMatches\(previousMatches\);\s*setCases\(previousCases\);\s*(\/\/[^\n]*\n\s*)*if \(selectedMatchIdRef\.current !== referralMatch\.id\) return;\s*setSelectedMatchId\(previousSelectedMatchId\);\s*selectedMatchIdRef\.current = previousSelectedMatchId;\s*setPendingCaseMatchId\(previousPendingCaseMatchId\);\s*setMatchClientLabel\(previousClientLabel\);/);
  // The check is right even before the next render: the match on the form is known the moment it changes.
  assert.match(body('saveCurrentReferralMatch'), /setSelectedMatchId\(referralMatch\.id\);\s*selectedMatchIdRef\.current = referralMatch\.id;/);
  assert.match(app, /const applyMatchToForm = useCallback\(\(match: ReferralMatch \| null\) => \{[\s\S]{0,500}selectedMatchIdRef\.current = match\?\.id \|\| null;/);
  // A packet and an assignment: the lists always go back; the form only if it is still on the same match.
  for (const [name, ui] of [['finalizePacketSend', 'previousMatchUi'], ['addReferral', 'previousReferralUi']]) {
    const text = body(name);
    const guard = text.indexOf(`if (selectedMatchIdRef.current === ${ui}.selectedMatchId) {`);
    assert.ok(guard > 0, `${name}: the form is restored behind a check`);
    const guarded = text.slice(guard, text.indexOf('\n        }', guard));
    for (const setter of ['setMatchClientLabel', 'setMatchType', 'setMatchInsurance', 'setMatchNetworkPreferences', 'setMatchState', 'setMatchBudget', 'setMatchTherapies', 'setMatchMustHave', 'setMatchPopulation', 'setMatchLocationPreference']) {
      assert.equal((text.match(new RegExp(`${setter}\\(${ui}\\.`, 'g')) || []).length, 1, `${name}: ${setter} restored once`);
      assert.ok(guarded.includes(`${setter}(${ui}.`), `${name}: ${setter} is inside the check`);
    }
    assert.doesNotMatch(text, new RegExp(`setSelectedMatchId\\(${ui}\\.selectedMatchId\\)`), `${name}: another match on the form is never given this one's id`);
    // The Back target: setTab alone would record the tab the user is on now (Referrals, after an assignment).
    assert.match(text, new RegExp(`setTab\\(${ui}\\.tab\\);\\s*if \\(${ui}\\.tab === 'match'\\) setMatchOrigin\\(${ui}\\.matchOrigin\\);`), `${name}: the tab Match was opened over is put back with the screen`);
    assert.match(text, new RegExp(`const ${ui} = \\{[\\s\\S]{0,400}\\bmatchOrigin,`), `${name}: the Back target is noted when the write starts`);
  }
  // Where an assignment lands is checked with the hands-on findings below (back on the case file).
  // Removing a match: it goes back on the form only if the removal cleared it and nothing was loaded since.
  const remove = body('removeReferralMatch');
  assert.match(remove, /clearedFormLoad = matchFormLoadsRef\.current;/);
  assert.match(remove, /if \(clearedFormLoad !== null && matchFormLoadsRef\.current === clearedFormLoad\) loadReferralMatch\(item\);/);
  assert.doesNotMatch(remove, /setSelectedMatchId\(/, 'never an id set over whatever the form holds now');
});

check('"Which case is this for?" searches every open case without a match', () => {
  const options = Array.from({ length: 60 }, (_, index) => kase(`c${index}`, { title: index === 57 ? 'Okafor family (Ada)' : `Family ${index}` }));
  const first = hub.searchCasesToAttach(options, '', 40);
  assert.equal(first.rows.length, 40);
  assert.equal(first.total, 60);
  assert.equal(first.searching, false);
  assert.deepEqual(first.rows.map((row) => row.id), options.slice(0, 40).map((row) => row.id), 'the newest 40 as given, in order');
  assert.ok(!first.rows.some((row) => row.id === 'c57'), 'the older case is not in the default list');
  const found = hub.searchCasesToAttach(options, '  okafor ', 40);
  assert.deepEqual(found.rows.map((row) => row.id), ['c57'], 'found by title, whatever its place in the list');
  assert.equal(found.searching, true);
  assert.deepEqual(hub.searchCasesToAttach(options, 'ada okafor', 40).rows.map((row) => row.id), ['c57'], 'the words in any order');
  assert.equal(hub.searchCasesToAttach(options, 'nobody', 40).total, 0);
  const many = hub.searchCasesToAttach(options, 'family', 40);
  assert.equal(many.rows.length, 40);
  assert.equal(many.total, 60);
  assert.equal(hub.searchCasesToAttach(options, '   ', 40).searching, false, 'spaces are not a search');

  const sheet = read('src/app/sheets/AttachCaseSheet.tsx');
  assert.match(sheet, /const shown = searchCasesToAttach\(options, search, ATTACH_CASES_SHOWN\);/);
  assert.match(sheet, /const ATTACH_CASES_SHOWN = 40;/);
  assert.match(sheet, /accessibilityLabel="Search open cases by name"\s*value=\{search\}\s*onChangeText=\{changeSearch\}/);
  assert.match(sheet, /\{shown\.rows\.map\(\(record\) => \{/);
  // Only a case on the list can be picked: a search that hides the picked case unpicks it.
  assert.match(sheet, /const picked = shown\.rows\.find\(\(record\) => record\.id === attachCase\.caseId\) \?\? null;/);
  assert.match(sheet, /setAttachCase\(\{ \.\.\.attachCase, search: text, caseId: next\.some\(\(record\) => record\.id === attachCase\.caseId\) \? attachCase\.caseId : null \}\);/);
  // The old line sent people to Cases → Find programs, which starts a NEW match there.
  assert.doesNotMatch(sheet, /For an older one, open it in Cases and tap Find programs/);
  assert.match(sheet, /Search by name to find an older one\./);
  assert.match(sheet, /No open case without a match has that name\./);
  // The search is part of the request, so it goes when the sheet does (and on an account switch).
  assert.match(app, /export type AttachCaseRequest = \{ target: AttachCaseTarget; reason: AttachReason; caseId: string \| null; search\?: string \};/);
});

check('ticking a box off and on again is not a change', () => {
  const base = fields({ networkPreferences: ['In-network', 'Out-of-network'], therapies: ['MAT', 'Trauma', 'Detox'], mustHaveTherapies: ['MAT', 'Detox'] });
  assert.equal(hub.matchFieldsDiffer({ ...base, networkPreferences: ['Out-of-network', 'In-network'] }, base), false, 'In-network off and on again');
  assert.equal(hub.matchFieldsDiffer({ ...base, therapies: ['Detox', 'MAT', 'Trauma'] }, base), false);
  assert.equal(hub.matchFieldsDiffer({ ...base, mustHaveTherapies: ['Detox', 'MAT'] }, base), false);
  assert.equal(hub.matchFormStanding({ ...base, networkPreferences: ['Out-of-network', 'In-network'] }, base, base), 'clean');
  // A real difference is still one, and the lists are not changed by being compared.
  assert.equal(hub.matchFieldsDiffer({ ...base, networkPreferences: ['In-network'] }, base), true);
  assert.equal(hub.matchFieldsDiffer({ ...base, therapies: ['MAT', 'Trauma'] }, base), true);
  assert.equal(hub.matchFieldsDiffer({ ...base, mustHaveTherapies: ['MAT'] }, base), true);
  assert.deepEqual(base.networkPreferences, ['In-network', 'Out-of-network']);
  assert.deepEqual(base.therapies, ['MAT', 'Trauma', 'Detox']);
});

check('each screen has its own scroll view, so its position never carries to the next', () => {
  const shell = read('App.tsx');
  assert.match(shell, /<View key=\{tab\} style=\{wideWeb \? styles\.desktopScreen : styles\.screen\}>\{tab === 'home' \? HomeScreen\(\{ app \}\) : tab === 'match' \? MatchScreen\(\{ app \}\) : tab === 'cases' \? CasesScreen\(\{ app \}\) : tab === 'directory' \? DirectoryScreen\(\{ app \}\) : ReferralsScreen\(\{ app \}\)\}<\/View>/);
  // What a screen shows is held by the model, so a remount loses nothing typed: no screen keeps state of its own.
  for (const name of ['Home', 'Match', 'Cases', 'Directory', 'Referrals']) {
    assert.doesNotMatch(read(`src/app/screens/${name}Screen.tsx`), /\buse(State|Reducer|Ref)\(/, `${name}Screen holds no state`);
  }
  // The match form in particular lives in the model.
  assert.match(app, /const \[matchClientLabel, setMatchClientLabel\] = useState\(''\);/);
});

check('a share is counted when it happened, not when the sheet was opened', () => {
  assert.equal(shareResult.shareHappened({ action: 'sharedAction' }), true);
  assert.equal(shareResult.shareHappened({ action: 'dismissedAction' }), false, 'the share sheet closed without sending');
  assert.equal(shareResult.shareHappened(null), false, 'the share sheet could not open');
  assert.equal(shareResult.shareHappened(undefined), false);
  assert.equal(shareResult.shareHappened({}), false);
  assert.match(read('node_modules/react-native/Libraries/Share/Share.js'), /static sharedAction: 'sharedAction' = 'sharedAction';[\s\S]*static dismissedAction: 'dismissedAction' = 'dismissedAction';/, 'the two strings are React Native’s own');
  // In a browser: the browser's sheet cancelled, or no sheet and the copy refused, is not a share.
  const webShare = read('src/lib/web-share.ts');
  assert.match(webShare, /if \(\(error as \{ name\?: string \} \| null\)\?\.name === 'AbortError'\) return \{ action: Share\.dismissedAction \};/);
  assert.match(webShare, /if \(await copyForSure\(text\)\) \{\s*Alert\.alert\('Copied',[^\n]*\);\s*return \{ action: Share\.sharedAction \};\s*\}[\s\S]{0,400}Alert\.alert\('Copy this', text\);\s*return \{ action: Share\.dismissedAction \};/);
  // The packet composer asks whether it went whichever of the two comes back.
  assert.match(app, /if \(result\.action === Share\.sharedAction \|\| result\.action === Share\.dismissedAction\) \{\s*setPacketSendConfirm\(true\);/);
  // No count follows a share whose result was not looked at, or a copy that may not have happened.
  for (const file of ['src/lib/WorkspaceScreen.tsx', 'src/lib/MatchExplanationSheet.tsx', 'src/lib/FamilyAssessmentSheet.tsx']) {
    const text = read(file);
    assert.doesNotMatch(text, /await Share\.share\([^\n]*\);\s*countUse\(/, `${file}: a share is counted only through shareHappened`);
    assert.doesNotMatch(text, /await Clipboard\.setStringAsync\([^\n]*\);\s*countUse\(/, `${file}: a copy is counted only when it was made`);
    assert.doesNotMatch(text, /\.catch\(\(\) => undefined\);\s*countUse\(/, `${file}: an error is not a share`);
  }
});

// ─── (i) The signed-in browser test, 2026-11-28 ─────────────────────────────

// Whole dollars as business.ts reads them, enough for these checks: blank is null, digits a number, anything else unreadable.
const dollars = (text) => (text.trim() === '' ? null : /^\$?[\d,]+$/.test(text.trim()) ? Number(text.replace(/[$,]/g, '')) : undefined);

check('the case file saves EVERY field still being typed, not only the first', () => {
  const record = { summary: 'Old summary', quotedAmount: null, paidAmount: 0, paymentStatus: 'none' };
  // The repro: 12000 typed in Quoted, 3000 in Paid, then the file closed. Paid used to be discarded.
  assert.deepEqual(caseFields.pendingCaseEdits(record, { quoted: '12000', paid: '3000' }, dollars).edits, [
    { field: 'quoted', quotedAmount: 12000 },
    { field: 'paid', paidAmount: 3000 },
  ]);
  // All three, in order: summary, quoted, paid.
  assert.deepEqual(caseFields.pendingCaseEdits(record, { paid: '3000', quoted: '$12,000', summary: '  New summary ' }, dollars).edits.map((edit) => edit.field), ['summary', 'quoted', 'paid']);
  assert.deepEqual([...caseFields.CASE_FIELD_ORDER], ['summary', 'quoted', 'paid']);
  // A field typed back to what it was is not a change; a blank quote clears it; a blank paid amount is 0.
  assert.deepEqual(caseFields.pendingCaseEdits(record, { summary: 'Old summary ', quoted: '', paid: '' }, dollars).edits, []);
  assert.deepEqual(caseFields.pendingCaseEdits({ ...record, quotedAmount: 9000, paidAmount: 500 }, { quoted: '', paid: '' }, dollars).edits, [{ field: 'quoted', quotedAmount: null }, { field: 'paid', paidAmount: 0 }]);
  // An amount that cannot be read is not saved, and does not stop the others.
  const mixed = caseFields.pendingCaseEdits(record, { summary: 'New', quoted: 'twelve grand', paid: '3000' }, dollars);
  assert.deepEqual(mixed.problems, ['quoted']);
  assert.deepEqual(mixed.edits.map((edit) => edit.field), ['summary', 'paid']);
  // The status each amount leaves the case in, as a single save works it out.
  assert.equal(caseFields.paymentStatusAfter({ quotedAmount: null, paidAmount: 0 }, { quotedAmount: 12000 }), 'quoted');
  assert.equal(caseFields.paymentStatusAfter({ quotedAmount: 12000, paidAmount: 0 }, { paidAmount: 3000 }), 'partial');
  assert.equal(caseFields.paymentStatusAfter({ quotedAmount: 12000, paidAmount: 0 }, { paidAmount: 12000 }), 'paid');
  assert.equal(caseFields.paymentStatusAfter({ quotedAmount: null, paidAmount: 500 }, { paidAmount: 0 }), 'none');

  const flush = body('flushPendingCaseFields');
  assert.match(flush, /const \{ edits, problems \} = pendingCaseEdits\(record, waiting, parseWholeDollars\);[\s\S]{0,700}saveCaseFieldEdits\(record, edits\);/);
  // A waiting save takes only what was left when it was asked (a snapshot per
  // case), never a field typed since, and typing in another case never throws
  // away a case's waiting text (confirming audit, 2026-11-29).
  const casesModel = read('src/app/model/cases.ts');
  assert.match(casesModel, /if \(takeTyped && pendingCaseFieldsRef\.current\) \{\s*deferCaseFields\(pendingCaseFieldsRef\.current\);\s*pendingCaseFieldsRef\.current = null;/);
  assert.match(casesModel, /flushRef\.current\(tries \+ 1, false\)/, 'the retry never takes what is being typed now');
  assert.match(casesModel, /if \(current && current\.caseId !== caseId\) deferCaseFields\(current\);/);
  assert.match(read('src/app/model/session.ts'), /pendingCaseFieldsRef\.current = null;\s*deferredCaseFieldsRef\.current\.clear\(\);/, 'nothing waiting is saved under the next account');
  assert.match(read('src/app/sheets/CaseDetailModal.tsx'), /<RememberedScrollView key=\{`case-file:\$\{record\.id\}`\}/, 'each case file has its own scroll view');
  assert.doesNotMatch(flush, /else if \(pending\./, 'no chain that commits one field and drops the rest');
  // While another save runs the text waits for it: it is never dropped with "Save in progress".
  assert.match(flush, /if \(mutationActiveRef\.current\) \{\s*if \(flushRetryRef\.current \|\| tries >= FLUSH_RETRY_TRIES\) return;\s*flushRetryRef\.current = setTimeout\(\(\) => \{\s*flushRetryRef\.current = null;\s*flushRef\.current\(tries \+ 1, false\);\s*\}, FLUSH_RETRY_MS\);\s*return;\s*\}/);
  // What is typed moves to the waiting queue at once; nothing leaves the queue while it cannot be saved.
  assert.ok(flush.indexOf('if (mutationActiveRef.current)') < flush.indexOf('queue.delete(caseId);'), 'nothing is taken off the waiting queue while it cannot be saved');
  // Several fields: one save, the writes in order, one timeline entry per changed amount (as when saved one by one).
  const save = body('saveCaseFieldEdits');
  assert.match(save, /if \(edits\.length === 1\) \{[\s\S]{0,400}saveCaseSummary\(record, only\.summary\);[\s\S]{0,200}saveCasePayment\(record, \{ quotedAmount: only\.quotedAmount \}\);[\s\S]{0,120}saveCasePayment\(record, \{ paidAmount: only\.paidAmount \}\);/, 'one changed field saves as it always has');
  assert.match(save, /if \(!mutationSlotAvailable\('The case update'\)\) return;/);
  assert.match(save, /for \(const edit of edits\) \{[\s\S]*const event: CaseEvent = \{ id: makeId\('e'\), caseId: record\.id, kind: 'payment', body, occurredAt: stamp \};\s*steps\.push\(\{ after, event, write: \(\) => updateCasePaymentWithEvent\(record\.id, event\.id, patch\) \}\);/, 'each amount has its own timeline entry');
  assert.match(save, /const patch = edit\.field === 'quoted' \? \{ quotedAmount: edit\.quotedAmount \} : \{ paidAmount: edit\.paidAmount \};/, 'one amount per write');
  assert.equal((save.match(/settleOptimisticWrite\(/g) || []).length, 1, 'one save for them all: the app allows one at a time');
  assert.match(save, /for \(const step of steps\) \{\s*confirmed\.push\(await step\.write\(\)\);\s*done \+= 1;\s*\}/, 'in order, each after the one before');
  assert.match(save, /const kept = done > 0 \? steps\[done - 1\]\.after : record;/, 'a refused write keeps what was saved before it');

  // Where it is called: leaving a field (blur AND end-editing: a browser never sends the second), closing, another case, the background, the tab closing.
  const file = read('src/app/sheets/CaseDetailModal.tsx');
  for (const field of ['quoted', 'paid', 'summary']) {
    assert.match(file, new RegExp(`onChangeText=\\{\\(text\\) => notePendingCaseField\\(record\\.id, '${field}', text\\)\\}\\s*onBlur=\\{\\(\\) => flushPendingCaseFields\\(\\)\\}\\s*onEndEditing=\\{\\(\\) => flushPendingCaseFields\\(\\)\\}`), `${field}: saved when the field is left`);
  }
  assert.equal((file.match(/onBlur=\{\(\) => flushPendingCaseFields\(\)\}/g) || []).length, 3);
  assert.doesNotMatch(file, /onEndEditing=\{\(\) => \{\s*const text = takePendingCaseField/, 'no handler that saves only in onEndEditing');
  assert.match(body('closeCase'), /^function closeCase\(\) \{\s*flushPendingCaseFields\(\);/);
  assert.match(body('openCase'), /if \(pendingCaseFieldsRef\.current && pendingCaseFieldsRef\.current\.caseId !== caseId\) flushPendingCaseFields\(\);/);
  assert.match(app, /const subscription = AppState\.addEventListener\('change', \(state\) => \{ if \(state === 'background'\) flushRef\.current\(\); \}\);/);
  assert.match(app, /const onPageHide = \(\) => flushRef\.current\(\);[\s\S]{0,900}window\.addEventListener\('pagehide', onPageHide\);\s*window\.addEventListener\('beforeunload', onBeforeUnload\);/);
  // A reload or a closed tab never loses typed text silently: the browser asks first (confirming re-test, 2026-11-29).
  assert.match(read('src/app/model/cases.ts'), /const onBeforeUnload = \(event: BeforeUnloadEvent\) => \{\s*if \(!pendingCaseFieldsRef\.current && !deferredCaseFieldsRef\.current\.size\) return;\s*flushRef\.current\(\);\s*event\.preventDefault\(\);/);
  // A label that names the family is caught before the match is saved with it.
  assert.match(read('src/app/model/packets.ts'), /if \(!labelChecked && labelCarriesCaseName\(matchClientLabel, handoffCaseNames\(formCaseId \?\? undefined\)\)\) \{[\s\S]{0,600}\}\s*const openings = screenOpenings\(\);\s*const matchProfile = await currentOrSavedMatch\(\);/);
  assert.match(app, /const flushRef = useRef\(flushPendingCaseFields\);\s*flushRef\.current = flushPendingCaseFields;/, 'the listeners and the timer run the newest render’s flush');
  // Text typed for the previous account is never saved under the next.
  const reset = app.slice(app.indexOf('const resetAccountState = useCallback('), app.indexOf('}, [applySnapshot]);', app.indexOf('const resetAccountState = useCallback(')));
  assert.match(reset, /pendingCaseFieldsRef\.current = null;/);
});

check('a match started from a case is labelled with initials, never the case’s title', () => {
  assert.equal(hub.matchLabelFromCaseTitle('Marlow family — daughter Quinn, 27'), 'M.F.');
  assert.equal(hub.matchLabelFromCaseTitle('Henderson family'), 'H.F.');
  assert.equal(hub.matchLabelFromCaseTitle('Ana Rivera - son Luis'), 'A.R.');
  assert.equal(hub.matchLabelFromCaseTitle('The Okafor family (Ada)'), 'O.F.');
  assert.equal(hub.matchLabelFromCaseTitle('Smith-Jones family: alcohol'), 'S.J.F.');
  assert.equal(hub.matchLabelFromCaseTitle('Álvarez'), 'Á.');
  assert.equal(hub.matchLabelFromCaseTitle('  '), '');
  assert.equal(hub.matchLabelFromCaseTitle('2026-11 #4'), '', 'nothing to make initials of: the practitioner names it');
  for (const title of ['Marlow family — daughter Quinn, 27', 'Henderson family', 'Ana Rivera - son Luis', 'Okafor intervention (Ada, 34)']) {
    const label = hub.matchLabelFromCaseTitle(title);
    assert.ok(/^(\p{Lu}\.){1,3}$/u.test(label), `${title}: initials only (${label})`);
    assert.equal(identifying.labelCarriesCaseName(label, [title]), false, `${title}: the label names nobody`);
  }
  // The check behind the composer's reminder: a name word of the case title or of a contact.
  assert.equal(identifying.labelCarriesCaseName('Marlow family', ['Marlow family — daughter Quinn, 27']), true);
  assert.equal(identifying.labelCarriesCaseName('M.F. (Quinn)', ['Marlow family — daughter Quinn, 27']), true);
  assert.equal(identifying.labelCarriesCaseName('MF daughter', ['Marlow family — daughter Quinn, 27', 'Dana Marlow']), false, 'relationship words are not names');
  assert.equal(identifying.labelCarriesCaseName('Dana’s family', ['Marlow family', 'Dana Marlow']), true, 'a contact’s name counts');
  assert.equal(identifying.labelCarriesCaseName('M.F.', []), false);
  assert.equal(identifying.labelCarriesCaseName('', ['Marlow family']), false);

  // The label is printed in both copies of the packet, which is why it matters.
  const packet = read('src/lib/packet.ts');
  assert.match(packet, /const header = `Placement recommendation — \$\{matchProfile\.clientLabel\}`;/);
  assert.match(packet, /`Looking for placement for \$\{matchProfile\.clientLabel\.replace\(\/\\\.\+\$\/, ''\)\}\./);
  // A new match from a case, and a quick match attached with no label typed, start from the initials.
  assert.match(body('startMatchForCase'), /setMatchClientLabel\(matchLabelFromCaseTitle\(record\.title\)\);/);
  assert.doesNotMatch(app, /setMatchClientLabel\(record\.title\)/, 'the title itself is never the label');
  assert.match(body('saveCurrentReferralMatch'), /const clientLabel = matchClientLabel\.trim\(\) \|\| \(attachCaseId === linkedCaseId \? matchLabelFromCaseTitle\(caseById\.get\(linkedCaseId\)\?\.title \|\| ''\) : ''\);/);
  // What a saved match already holds is not touched: a saved match loads as it is.
  assert.match(body('startMatchForCase'), /if \(existing && !\(selectedMatchId === existing\.id && matchFormEdited\)\) loadReferralMatch\(existing\);/);
  // The hint stays on the form, and the composer says so prominently when the label still has a name from the case.
  assert.match(read('src/app/screens/MatchScreen.tsx'), /Keep this de-identified; avoid protected health information\./);
  const composer = read('src/app/sheets/PacketComposeModal.tsx');
  assert.match(composer, /const labelNamesCase = labelCarriesCaseName\(packetLabel, handoffCaseNames\(packetTarget\.match\.caseId\)\);/);
  assert.match(composer, /\{labelNamesCase \? \(\s*<View style=\{styles\.packetLabelNotice\} accessibilityRole="alert">\s*<Text style=\{styles\.packetLabelNoticeTitle\}>[^\n]*Reminder: keep labels de-identified<\/Text>/);
  assert.match(composer, /\) : labelWarning \? \(\s*<Text style=\{styles\.packetReminder\}>/, 'a label that only looks like a full name keeps the small reminder');
  assert.match(app, /const handoffCaseNames = useCallback\(\(caseId: string \| undefined\): string\[\] => \{[\s\S]{0,300}allCaseContacts\.filter\(\(contact\) => contact\.caseId === caseId\)\.map\(\(contact\) => contact\.name\)/, 'the case’s title and its contacts’ names');
  for (const file of ['docs/CASE_HUB.md', 'docs/MATCHING.md']) assert.match(read(file), /initials/, `${file} says the label starts as initials`);
});

check('each form opened from the case file has its own scroll view, and the case file keeps its place', () => {
  const keys = {
    EditCaseModal: 'case-edit', CaseBusinessDetailsModal: 'case-business', AddCasePaymentModal: 'case-payment', CaseNextStepModal: 'case-next-step',
    CaseContactModal: 'case-contact', CaseBenefitsModal: 'case-benefits', VobRequestModal: 'case-vob-request', VobAnswerModal: 'case-vob-answer',
  };
  for (const [name, key] of Object.entries(keys)) {
    const sheet = read(`src/app/sheets/${name}.tsx`);
    assert.match(sheet, new RegExp(`<ScrollView key="${key}" contentContainerStyle=\\{styles\\.formContent\\} keyboardShouldPersistTaps="handled">`), `${name}: its own scroll view`);
    assert.equal((sheet.match(/<ScrollView /g) || []).length, 1, `${name}: the one scroll view is the keyed one`);
    // The native sheet itself is still the one the case file is in (iOS cannot present a second one over it).
    assert.doesNotMatch(sheet, /<Modal key=/, `${name}: the sheet is not remounted`);
  }
  assert.equal(new Set(Object.values(keys)).size, Object.keys(keys).length, 'a different key each');
  const file = read('src/app/sheets/CaseDetailModal.tsx');
  assert.match(file, /<RememberedScrollView key=\{`case-file:\$\{record\.id\}`\} memory=\{caseFileScrollRef\} memoryKey=\{record\.id\} contentContainerStyle=\{styles\.modalContent\} keyboardShouldPersistTaps="handled">/);
  assert.doesNotMatch(file, /<ScrollView /, 'the case file has no scroll view that a form could inherit');
  // Still one native sheet, its contents swapped: every form is returned in place of the file.
  assert.match(file, /if \(benefitsForm\) return CaseBenefitsModal\(app, activeCase\);\s*if \(vobForm\) return VobRequestModal\(app, activeCase\);\s*if \(vobAnswerForm\) return VobAnswerModal\(app, activeCase\);/);
  const remembered = read('src/app/components/RememberedScrollView.tsx');
  assert.match(remembered, /const startY = useRef\(memory\.current\.key === memoryKey \? memory\.current\.y : 0\)\.current;/, 'only a place saved for this case is restored');
  assert.match(remembered, /if \(restored\.current\) memory\.current = \{ key: memoryKey, y: event\.nativeEvent\.contentOffset\.y \};/);
  assert.match(remembered, /if \(!restored\.current && height > 0\) \{\s*restored\.current = true;\s*view\.current\?\.scrollTo\(\{ y: startY, animated: false \}\);/);
  // A case file opens at the top; the place is kept only while that file is open.
  assert.match(body('openCase'), /caseFileScrollRef\.current = \{ key: caseId, y: 0 \};/);
  assert.match(body('closeCase'), /caseFileScrollRef\.current = \{ key: '', y: 0 \};/);
  // The forms' fields live in the model, so a new scroll view loses nothing typed.
  for (const form of ['benefitsForm', 'vobForm', 'vobAnswerForm', 'caseContactForm', 'caseEditForm', 'caseBusinessForm', 'casePaymentForm']) {
    assert.match(app, new RegExp(`const \\[${form}, set\\w+\\] = useState`), `${form} is model state`);
  }
});

check('two inputs side by side fit a phone-width screen', () => {
  const lead = read('src/lib/NewLeadSheet.tsx');
  assert.match(lead, /rowInput: \{ flex: 1, minWidth: 0 \},/);
  assert.equal((lead.match(/style=\{\[styles\.input, styles\.rowInput\]\}/g) || []).length, 2, 'both inputs of "Calling about"');
  assert.doesNotMatch(lead, /<TextInput\s+style=\{\[styles\.input, styles\.flex\]\}/, 'no input in a row that cannot shrink');
  // The search boxes (an icon and an input in a row), the new one on "Which case is this for?" included.
  assert.match(app, /searchInput: \{ flex: 1, minWidth: 0,/);
  assert.match(read('src/app/sheets/AttachCaseSheet.tsx'), /style=\{styles\.searchInput\}/);
  assert.match(app, /timeInputField: \{ flex: 1, minWidth: 0 \},/);
});

check('regional plans can be entered on a new case, and filtered by in the Directory', () => {
  assert.equal(data.stateCodeInText('Lindqvist family, OR'), 'OR');
  assert.equal(data.stateCodeInText('Lindqvist family in Oregon'), 'OR');
  assert.equal(data.stateCodeInText('Lindqvist family, or a cousin'), 'ANY', 'a state code is capitals, as "Find programs" reads it');
  assert.equal(data.stateCodeInText('Lindqvist family'), 'ANY');
  // A family's or a person's name is not a state.
  assert.equal(data.stateCodeInText('Washington family — son, 22'), 'ANY');
  assert.equal(data.stateCodeInText('Virginia Lopez (mother)'), 'ANY');
  assert.equal(data.stateCodeInText('West Virginia Smith'), 'ANY');
  assert.equal(data.stateCodeInText('Smith family in West Virginia'), 'WV', 'the longer name wins');
  assert.equal(data.stateCodeInText('Moved from Washington to Idaho'), 'WA', 'the first place named');
  assert.equal(data.stateCodeInText('Portland, Oregon'), 'OR');
  assert.equal(data.stateCodeInText('Lopez family, Texas'), 'TX');
  const oregon = data.insuranceProvidersForState('OR');
  assert.ok(oregon.includes('Regence BlueCross BlueShield of Oregon'));
  assert.ok(!data.insuranceProvidersForState('ANY').some((plan) => /Regence/.test(plan)), 'with no state only the national plans are listed');
  const benefits = read('src/app/sheets/CaseBenefitsModal.tsx');
  assert.match(benefits, /const hintedState = linked\?\.state && linked\.state !== 'ANY' \? linked\.state : stateCodeInText\(`\$\{record\.title\} \$\{record\.summary\}`\);\s*const planState = benefitsForm\.planState \?\? hintedState;\s*const carriers = insuranceProvidersForState\(planState\)\.filter\(\(plan\) => plan !== 'Cash pay'\);/);
  assert.match(benefits, /onChange=\{\(next\) => setBenefitsForm\(\(current\) => \(current \? \{ \.\.\.current, planState: next \} : current\)\)\}\s*options=\{\[\{ label: 'Not set: national plans only', value: 'ANY' \}, \.\.\.stateOptions\.map\(\(state\) => \(\{ label: state\.name, value: state\.code \}\)\)\]\}/, 'the state can be picked in the form');
  assert.match(benefits, /\.\.\.\(benefitsForm\.carrier && !carriers\.includes\(benefitsForm\.carrier\) \? \[\{ label: benefitsForm\.carrier, value: benefitsForm\.carrier \}\] : \[\]\),/, 'a carrier already chosen stays in the list when the state changes');
  // The Directory's "Takes plan": the national plans, then whatever else a partner lists.
  const national = data.nationalInsuranceProviders.filter((plan) => plan !== 'Cash pay');
  const partners = [
    { insurance: ['Cash pay', 'Aetna', 'Regence BlueCross BlueShield of Oregon'], insuranceNetworks: {} },
    { insurance: ['Moda Health'], insuranceNetworks: { 'PacificSource Health Plans': ['In-network'] } },
    { insurance: [] },
  ];
  assert.deepEqual(data.plansPartnersTake(partners), [...national, 'Moda Health', 'PacificSource Health Plans', 'Regence BlueCross BlueShield of Oregon']);
  assert.deepEqual(data.plansPartnersTake([]), national, 'no partner lists one: the national plans only');
  assert.ok(!data.plansPartnersTake(partners).includes('Cash pay'));
  assert.match(read('src/app/screens/DirectoryScreen.tsx'), /options=\{\[\{ label: 'Any plan', value: '' \}, \.\.\.plansPartnersTake\(partners\)\.map\(\(plan\) => \(\{ label: plan, value: plan \}\)\)\]\}/);
});

check('two referrals for one family are told apart, and an admit ends the placement', () => {
  // The admit check names its program wherever it is shown; the saved title is unchanged.
  assert.equal(todayLib.ADMIT_CHECK_TITLE, 'Check in — did they admit?');
  assert.equal(todayLib.admitCheckTitle('Check in — did they admit?', 'Cedar House'), 'Check in — did they admit at Cedar House?');
  assert.equal(todayLib.admitCheckTitle('Check in — did they admit?', ''), 'Check in — did they admit?');
  assert.equal(todayLib.admitCheckTitle('Call the family back', 'Cedar House'), 'Call the family back', 'any other step keeps its title');
  assert.match(app, /title: 'Check in — did they admit\?',/, 'the title that is saved is the one the helper knows');
  const followUp = (id, partnerId) => ({ id, title: 'Check in — did they admit?', dueOn: '2026-11-30', status: 'open', note: '', kind: 'follow_up', partnerId, referralId: `r-${id}`, caseId: 'c1' });
  const rows = [followUp('a', 'p1'), followUp('b', 'p2')].map((item) => todayLib.followUpToCard(item, NOW, { caseTitle: 'Marlow family', partnerName: item.partnerId === 'p1' ? 'Cedar House' : 'Juniper Ridge' }).title);
  assert.deepEqual(rows, ['Check in — did they admit at Cedar House?', 'Check in — did they admit at Juniper Ridge?'], 'two rows on Today, two different titles');
  assert.match(read('src/app/sheets/CaseDetailModal.tsx'), /\{admitCheckTitle\(followUp\.title, followUp\.referralId && followUp\.partnerId \? partnerById\.get\(followUp\.partnerId\)\?\.organization : undefined\)\}/);
  const outcome = read('src/app/sheets/OutcomeCaptureModal.tsx');
  assert.match(outcome, /\{admitCheckTitle\(outcomeFollowUp\.title, admitProgram\)\}/);
  assert.match(outcome, /\{admitProgram \? `DID THEY ADMIT AT \$\{admitProgram\.toUpperCase\(\)\}\?` : 'DID THEY ADMIT\?'\}/);

  // One family, referred to Cedar House (p1) and then to Juniper Ridge (p2, the match's own referral).
  const cases = [kase('c1', { matchProfileId: 'm1' })];
  const matches = [match('m1', { status: 'Referred', assignedPartnerId: 'p2', referralId: 'r2' })];
  const referral = (id, partnerId, extra = {}) => ({ id, partnerId, direction: 'Outbound', date: '2026-11-10', clientLabel: 'M.F.', outcome: 'Introduced', note: '', caseId: 'c1', matchProfileId: 'm1', ...extra });
  const programName = (id) => ({ p1: 'Cedar House', p2: 'Juniper Ridge' })[id];
  const placementOf = (referrals) => hub.buildCasePlacements({ cases, matches, referrals, requests: [], programName }).get('c1');
  const progress = (referrals) => hub.placementsInProgress({ cases, placements: hub.buildCasePlacements({ cases, matches, referrals, requests: [], programName }), now: NOW }).map((row) => row.status);
  const both = [referral('r1', 'p1'), referral('r2', 'p2', { date: '2026-11-20' })];
  assert.equal(placementOf(both).status, 'Referred to Juniper Ridge');
  assert.deepEqual(progress(both), ['Referred to Juniper Ridge']);
  // Cedar House says they admitted: the line no longer names the other program, and the case leaves "Placements in progress".
  const admitted = [referral('r1', 'p1', { admitted: true }), referral('r2', 'p2', { date: '2026-11-20' })];
  assert.equal(placementOf(admitted).status, 'Admitted at Cedar House');
  assert.equal(placementOf(admitted).admitted, true);
  assert.equal(placementOf(admitted).referral.id, 'r1');
  assert.deepEqual(progress(admitted), []);
  // The match's own referral was answered "no": the line follows the one still open.
  const oneLeft = [referral('r1', 'p1'), referral('r2', 'p2', { date: '2026-11-20', admitted: false })];
  assert.equal(placementOf(oneLeft).status, 'Referred to Cedar House');
  assert.deepEqual(progress(oneLeft), ['Referred to Cedar House']);
  // Both answered "no": still being placed, under the match's own program.
  const none = [referral('r1', 'p1', { admitted: false }), referral('r2', 'p2', { date: '2026-11-20', admitted: false })];
  assert.equal(placementOf(none).status, 'Referred to Juniper Ridge');
  assert.deepEqual(progress(none), ['Referred to Juniper Ridge']);
  // An inbound referral, or another family's, never decides it.
  assert.equal(placementOf([referral('r2', 'p2'), referral('in', 'p1', { direction: 'Inbound', admitted: true }), referral('other', 'p1', { caseId: 'c9', matchProfileId: 'm9', admitted: true })]).admitted, false);
});

check('Assign & refer from a case’s match lands back on the case file', () => {
  const add = body('addReferral');
  assert.match(add, /const backToCase = activeReferralMatchId && tab === 'match' && matchForReferral \? caseIdForMatch\(matchForReferral, cases\) : null;\s*let refused = false;\s*if \(backToCase\) \{\s*setTab\(matchOrigin\);\s*afterSheetCloses\(\(\) => \{ if \(!refused\) openCase\(backToCase\); \}\);\s*\} else if \(activeReferralMatchId\) \{\s*setTab\('referrals'\);\s*\}/);
  // A refused assignment: the case file closes again (or never opens) and the form comes back over the Match screen.
  assert.match(add, /refused = true;\s*if \(backToCase && activeCaseIdRef\.current === backToCase\) closeCase\(\);/);
  assert.match(add, /if \(previousReferralUi\.showAddReferral\) afterSheetCloses\(\(\) => setShowAddReferral\(true\)\);/);
  // The form stays on that case's match either way (never the next family's).
  assert.doesNotMatch(add, /loadReferralMatch|startNewReferralMatch|applyMatchToForm/);
  assert.match(read('docs/CASE_HUB.md'), /After Assign &\s+refer the app is back on the case file/);
});

check('what was only how the last account left its screens does not carry to the next', () => {
  const reset = app.slice(app.indexOf('const resetAccountState = useCallback('), app.indexOf('}, [applySnapshot]);', app.indexOf('const resetAccountState = useCallback(')));
  for (const call of ["setShowHomeMore(false);", "setShowClosedCases(false);", "setSearch('');", "setDirectoryType('All');", "setDirectoryPlan('');", "setBedFilterOn(false);", "setBedFor('any');", "setTimelineDraft('');", "setCaseNextStepCaseId(null);", "setCaseSearch('');", "setReferralSearch('');", "setReferralDirectionFilter('All');"]) {
    assert.ok(reset.includes(call), `the reset runs ${call}`);
  }
});

check('words fit the platform, counts fit their number, and nothing is said twice', () => {
  // A browser is never told about iOS, Messages, Mail or a native share sheet.
  const webLines = [
    platformCopy.packetShareHint('web'), platformCopy.packetConfirmLine('web'),
    platformCopy.outreachSendLabel('text', 'web'), platformCopy.outreachSendLabel('email', 'web'),
    platformCopy.outreachSendLine('text', 'web'), platformCopy.outreachSendLine('email', 'web'),
    platformCopy.outreachUnknownLine('text', 'web'), platformCopy.outreachUnknownLine('email', 'web'),
  ];
  for (const line of webLines) assert.doesNotMatch(line, /\biOS\b|Messages|\bMail\b|native share sheet|share sheet/, line);
  assert.equal(platformCopy.outreachSendLabel('text', 'ios'), 'Open in Messages');
  assert.equal(platformCopy.outreachSendLabel('email', 'ios'), 'Open in Mail');
  assert.equal(platformCopy.outreachSendLabel('text', 'web'), 'Copy the text', 'a browser copies the text; it cannot send one');
  assert.match(platformCopy.packetConfirmLine('ios'), /^iOS can’t always tell us whether the packet actually went out\./);
  assert.match(platformCopy.packetConfirmLine('web'), /^A browser can’t tell us whether the packet actually went out\./);
  assert.match(read('src/app/sheets/PacketComposeModal.tsx'), /\{packetShareHint\(Platform\.OS\)\}/);
  assert.match(read('src/app/sheets/PacketSendConfirmModal.tsx'), /\{packetConfirmLine\(Platform\.OS\)\}/);
  const outreach = read('src/lib/OutreachSheet.tsx');
  assert.doesNotMatch(outreach, /'Open in Messages'|You send it from \$\{|'Messages' : 'Your mail app'/, 'the sheet asks platform-copy for its words');
  assert.match(outreach, /outreachSendLabel\('text', Platform\.OS\)/);

  // Counts.
  assert.equal(data.countOf(1, 'case'), '1 case');
  assert.equal(data.countOf(0, 'case'), '0 cases');
  assert.equal(data.countOf(2, 'RESULT', 'RESULTS'), '2 RESULTS');
  assert.equal(data.countOf(1, 'RESULT', 'RESULTS'), '1 RESULT');
  assert.equal(data.countOf(1, 'person or program', 'people and programs'), '1 person or program');
  assert.equal(data.countOf(3, 'person or program', 'people and programs'), '3 people and programs');
  const directory = read('src/app/screens/DirectoryScreen.tsx');
  assert.match(directory, /\{countOf\(directoryPartners\.length, 'RESULT', 'RESULTS'\)\}/);
  assert.doesNotMatch(directory, /\.length\} (RESULTS|people and programs)/);
  assert.match(read('src/app/screens/ReferralsScreen.tsx'), /\{countOf\(filteredReferrals\.length, 'record'\)\}/);
  const dashboard = read('src/lib/BusinessDashboard.tsx');
  assert.doesNotMatch(dashboard, /\} (new |active )?cases\b/, 'no bare "N cases" on the dashboard');
  assert.match(dashboard, /\{countOf\(step\.value, 'case'\)\}/);

  // Said once.
  assert.match(read('src/lib/FamilyCostPanel.tsx'), /<Text style=\{styles\.footnote\}>\{ESTIMATE_FOOTNOTE\}<\/Text>/);
  assert.doesNotMatch(read('src/lib/FamilyCostPanel.tsx'), /\{ESTIMATE_LABEL\}\. \{ESTIMATE_FOOTNOTE\}/, 'not "Estimate, not a quote. Estimates, not quotes: ..."');
  assert.match(read('src/lib/PlacementCompare.tsx'), /\{cost \? <Text style=\{styles\.familyCost\}>\{cost\}<\/Text> : null\}/);
  assert.doesNotMatch(read('src/lib/PlacementCompare.tsx'), /Family's estimate: \{cost\}/, 'not "Family’s estimate: Est. family cost ..."');
  assert.equal(todayLib.doneCardLine('Henderson family', 'Henderson family'), 'Henderson family', 'a card titled by its case is not followed by the case again');
  assert.equal(todayLib.doneCardLine('Call the family back', 'Henderson family'), 'Call the family back — Henderson family');
  assert.equal(todayLib.doneCardLine('Cedar House', undefined), 'Cedar House');
  assert.match(read('src/app/sheets/DoneSheet.tsx'), /\{doneCardLine\(doneCard\.title, doneCard\.context\.caseTitle \|\| doneCard\.context\.partnerName\)\}/);

  // The shared Directory never offers the practice its own listing to add.
  const shared = read('src/lib/GlobalDirectoryScreen.tsx');
  assert.match(shared, /fetchOrgDirectoryProfile\(\)\s*\.then\(\(next\) => \{ if \(active\) setOwnListingId\(next\.profile\?\.id \?\? null\); \}\)/);
  assert.match(shared, /\{listing\.id === ownListingId \? \(\s*<View style=\{styles\.importedBadge\}><Text style=\{styles\.importedText\}>Your practice’s listing<\/Text><\/View>\s*\) : imported \? \(/);

  // Buttons say they are buttons, and the "+" on Home never sits over the end of the last row.
  assert.match(directory, /<TouchableOpacity accessibilityRole="button" accessibilityLabel="Add a person or program to your network" style=\{styles\.addButton\} onPress=\{openNewPartner\}>/);
  assert.match(read('src/app/screens/CasesScreen.tsx'), /<TouchableOpacity accessibilityRole="button" accessibilityLabel="New case" style=\{styles\.addButton\} onPress=\{openNewCaseForm\}>/);
  const home = read('src/app/screens/HomeScreen.tsx');
  assert.match(home, /<TouchableOpacity accessibilityRole="button" accessibilityLabel="Quick add — I need to" onPress=\{\(\) => setShowQuickAdd\(true\)\} style=\{styles\.fab\}>/);
  assert.match(home, /contentContainerStyle=\{\[styles\.scrollContent, styles\.scrollContentUnderFab\]\}/);
  const fab = app.match(/fab: \{ position: 'absolute', right: 18, bottom: (\d+), width: 54, height: (\d+),/);
  const under = app.match(/scrollContentUnderFab: \{ paddingBottom: (\d+) \},/);
  assert.ok(fab && under && Number(under[1]) >= Number(fab[1]) + Number(fab[2]) + 12, 'the list can scroll its last row clear of the button');
});

check('client audit 2026-11-30: a new match, Ask programs on a sample, the label prompt, the case file amounts, double taps', () => {
  // A new match not saved yet (a case's, or a quick match) with criteria typed is asked about before another replaces it.
  const model = read('src/app/model/match.ts');
  assert.match(model, /useEffect\(\(\) => \{\s*if \(newFormBaselineRef\.current\?\.load === matchFormLoadsRef\.current\) return;\s*newFormBaselineRef\.current = \{ load: matchFormLoadsRef\.current, fields: formFields \};\s*\}\);/, 'the baseline is the form as first shown after a load');
  assert.match(model, /const newFormEdited = !selectedMatchId && Boolean\(\s*newFormBaseline && newFormBaseline\.load === matchFormLoadsRef\.current && matchFieldsDiffer\(formFields, newFormBaseline\.fields\),\s*\);/, 'only a new form, only once its baseline is taken');
  assert.match(model, /const newEditsRef = useRef\(false\);\s*newEditsRef\.current = newFormEdited;/);
  const ask = body('askDropNewMatch');
  assert.match(ask, /if \(targetMatchId === null && targetCaseId === pendingCaseMatchId\) return false;/, 'the same new match (its case, or Quick match on a quick match) stays as typed');
  assert.match(ask, /Alert\.alert\('Discard the new match\?',/);
  assert.deepEqual([...ask.matchAll(/text: '([^']+)'/g)].map((found) => found[1]), ['Cancel', 'Don’t save'], 'no Save: a quick match has no case');
  assert.match(ask, /onPress: \(\) => \{ newEditsRef\.current = false; applyMatchToForm\(null\); go\(\); \}/, 'Don’t save clears it, so nothing asks again on the way');
  // Ask programs on a sample: blocked before the match is saved (a write and a count).
  const sheet = body('openPlacementSheet');
  assert.ok(sheet.indexOf("blockedForSample('ask_programs', { ...formSampleTarget") >= 0
    && sheet.indexOf("blockedForSample('ask_programs', { ...formSampleTarget") < sheet.indexOf('await currentOrSavedMatch()'), 'the sample guard comes before the save');
  // "Use it anyway" on the family-name label: the composer presents once the Alert has gone (as the license path does).
  assert.match(read('src/app/model/packets.ts'), /\{ text: 'Use it anyway', onPress: \(\) => afterSheetCloses\(\(\) => \{ void openPacketComposer\(partner, score, licenseChecked, licenseOverride, true\); \}\) \},/);
  // A waiting save never takes a field of the same case being typed again now, and an unreadable amount is not left in the input.
  const flush = body('flushPendingCaseFields');
  assert.match(flush, /const typing = pendingCaseFieldsRef\.current\?\.caseId === caseId \? pendingCaseFieldsRef\.current : null;\s*const waiting: PendingCaseFields = \{ \.\.\.fields \};\s*if \(typing\) for \(const field of \['summary', 'quoted', 'paid'\] as const\) if \(typing\[field\] !== undefined\) delete waiting\[field\];/);
  assert.match(flush, /if \(problems\.length\) \{\s*setCaseFieldResets\(/);
  const modal = read('src/app/sheets/CaseDetailModal.tsx');
  assert.match(modal, /key=\{`quoted-\$\{record\.quotedAmount \?\? 'none'\}-\$\{caseFieldResets\[`\$\{record\.id\}:quoted`\] \?\? 0\}`\}/);
  assert.match(modal, /key=\{`paid-\$\{record\.paidAmount\}-\$\{caseFieldResets\[`\$\{record\.id\}:paid`\] \?\? 0\}`\}/);
  // Double taps: an invitation in flight is known at once; a sample removal in flight survives Home remounting.
  const card = read('src/lib/ProgramInviteCard.tsx');
  assert.match(card, /async function send\(channel: 'email' \| 'link'\) \{\s*if \(sending\.current\) return;\s*sending\.current = true;/);
  assert.match(card, /\} finally \{\s*sending\.current = false;/);
  const banner = read('src/lib/SampleBanner.tsx');
  assert.match(banner, /^let removalInFlight: \{ userId: string; run: Promise<string \| null> \} \| null = null;/m, 'kept outside the component');
  assert.match(banner, /async function remove\(\) \{\s*if \(runningRemoval\(userId\)\) return;/);
  assert.match(banner, /const running = runningRemoval\(userId\);\s*if \(running\) return running;/, 'a second start joins the one running');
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
