// Program invitations and claiming by email at the program's own domain
// (migration 20261128130000_program_invites.sql, docs/PROGRAM_INVITES.md):
// the app's card rules and calls, the portal's invitation and code rules,
// the deny list held equal on both sides, and the migration's paste rules
// and grants.
// Run with: node scripts/program-invite-test.mjs

import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(repoRoot, 'node_modules', '.cache', 'program-invite-test');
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

let checks = 0;
const check = (fn) => { fn(); checks += 1; };

// ─── The app: card rules ────────────────────────────────────────────────────
mkdirSync(path.join(tmpDir, 'lib'), { recursive: true });
writeFileSync(path.join(tmpDir, 'lib', 'supabase.js'), "Object.defineProperty(exports, 'supabase', { get: () => globalThis.__inviteSupabase });");
transpileTo('src/lib/errors.ts', 'lib/errors.js');
const rules = require(transpileTo('src/lib/program-invites.ts', 'lib/program-invites.js'));
const api = require(transpileTo('src/lib/program-invites-api.ts', 'lib/program-invites-api.js'));

const NOW = new Date('2026-11-28T18:00:00Z');
const state = (over = {}) => rules.mapInviteState({
  is_program: true, practice_name: 'Brown Family Interventions', listing: 'unclaimed', listing_name: 'Juniper Ridge Recovery',
  beds_updated_at: null, emailed_at: null, email_delivery: null, link_at: null, email: 'ok', email_message: '', next_email_at: null, ...over,
});

check(() => assert.equal(rules.mapInviteState(null), null));
check(() => assert.equal(rules.mapInviteState({ listing: 'weird' }), null, 'an answer this build does not know is not shown'));
check(() => assert.equal(state({ email: 'something_new' }).email, 'not_live', 'an unknown email answer never reads as ok'));
check(() => assert.equal(state({ practice_name: 'My Practice' }).practiceName, 'A practice that uses ReferralFit'));
check(() => assert.equal(state({ email: 'opted_out' }).email, 'not_live', 'the server no longer says that an address opted out'));
check(() => assert.equal(state({ email_message: '  Some\n words ' }).emailMessage, 'Some words'));
check(() => assert.equal(state({ beds_updated_at: 'nope' }).bedsUpdatedAt, null));

check(() => {
  assert.equal(rules.partnerIsProgram(['Inpatient']), true);
  assert.equal(rules.partnerIsProgram(['Sober Living', 'Therapist']), true, 'a program that also lists a professional type is a program');
  assert.equal(rules.partnerIsProgram(['Interventionist']), false);
  assert.equal(rules.partnerIsProgram(['Therapist', 'Interventionist']), false);
  assert.equal(rules.partnerIsProgram([]), false, 'an untyped partner is not invited');
  assert.equal(rules.partnerIsProgram(undefined), false);
});

check(() => {
  assert.equal(rules.listingStatus(state({ listing: 'none' }), NOW).badge, 'Not in the shared directory');
  assert.match(rules.listingStatus(state({ listing: 'none' }), NOW).detail, /^Submit this partner to the shared directory first/);
  assert.equal(rules.listingStatus(state({ listing: 'pending' }), NOW).badge, 'Listing under review');
  assert.equal(rules.listingStatus(state(), NOW).badge, 'Not claimed yet');
  assert.match(rules.listingStatus(state(), NOW).detail, /it is free for programs/);
  assert.equal(rules.listingStatus(state({ listing: 'archived' }), NOW).badge, 'Not currently listed');
  const claimed = rules.listingStatus(state({ listing: 'claimed', beds_updated_at: '2026-11-25T18:00:00Z' }), NOW);
  assert.equal(claimed.badge, 'Claimed by the program');
  assert.equal(claimed.detail, 'The program keeps this listing current. Beds confirmed 3 days ago.');
  assert.match(rules.listingStatus(state({ listing: 'claimed' }), NOW).detail, /has not confirmed its beds yet/);
});

check(() => {
  assert.equal(rules.daysAgo('2026-11-28T09:00:00Z', NOW), 'today');
  assert.equal(rules.daysAgo('2026-11-27T17:00:00Z', NOW), 'yesterday');
  assert.equal(rules.daysAgo('2026-11-19T18:00:00Z', NOW), '9 days ago');
  assert.equal(rules.daysAgo('nope', NOW), '');
  assert.equal(rules.inviteDate('2026-11-28T18:00:00Z', NOW), 'November 28');
  assert.equal(rules.inviteDate('2025-12-28T18:00:00Z', NOW), 'December 28, 2025');
  assert.equal(rules.inviteDate(null, NOW), '');
});

check(() => {
  assert.equal(rules.canInvite(state()), true);
  assert.equal(rules.canEmailInvite(state()), true);
  assert.equal(rules.canInvite(state({ listing: 'pending', email: 'not_live' })), true, 'a listing under review: the link');
  assert.equal(rules.canEmailInvite(state({ listing: 'pending', email: 'not_live' })), false, 'but no email yet');
  for (const listing of ['none', 'archived', 'claimed']) assert.equal(rules.canInvite(state({ listing })), false, listing);
  assert.equal(rules.canInvite(state({ is_program: false })), false, 'never an interventionist or therapist');
  for (const email of ['no_email', 'not_program_address', 'confirm_your_email', 'practice_new', 'link_only', 'wait', 'daily_cap', 'cannot_email', 'paused', 'not_live']) {
    assert.equal(rules.canEmailInvite(state({ email })), false, email);
    assert.equal(rules.canInvite(state({ email })), true, `${email}: the link is still offered`);
  }
});

check(() => {
  assert.equal(rules.emailBlockedReason(state(), NOW), '');
  assert.match(rules.emailBlockedReason(state({ email: 'no_email' }), NOW), /No email address on file .* Send them the link yourself/);
  assert.match(rules.emailBlockedReason(state({ email: 'not_program_address' }), NOW), /only at the address on its listing or at its own website/);
  // One neutral sentence for every reason that is about the program: an opt-out, a bounce, another practice's invitation, a limit.
  assert.equal(rules.emailBlockedReason(state({ email: 'cannot_email' }), NOW), 'ReferralFit cannot email this address. Send them the link yourself.');
  assert.equal(rules.CANNOT_EMAIL_MESSAGE, 'ReferralFit cannot email this address. Send them the link yourself.');
  assert.doesNotMatch(rules.emailBlockedReason(state({ email: 'cannot_email', email_message: 'x' }), NOW), /opted|bounce|another practice|recent|not long ago/i);
  // When email is not offered because of the practice itself, the card says so.
  assert.match(rules.emailBlockedReason(state({ email: 'practice_new' }), NOW), /at least 7 days and have a case or three partners of their own\. Until then, send them the link yourself\./);
  assert.match(rules.emailBlockedReason(state({ email: 'link_only' }), NOW), /Two of your invitation emails could not be delivered in the last 30 days/);
  assert.equal(rules.emailBlockedReason(state({ email: 'daily_cap', email_message: 'You have emailed 10 invitations today. Try again tomorrow, or copy the link.' }), NOW),
    'You have emailed 10 invitations today. Try again tomorrow, or copy the link.', 'the server\'s own words');
  assert.match(rules.emailBlockedReason(state({ email: 'paused' }), NOW), /Send them the link yourself/, 'never empty when email is not offered');
  assert.match(rules.emailBlockedReason(state({ email: 'confirm_your_email', email_message: 'Confirm your own email address first.' }), NOW), /^Confirm your own email address first/);
  assert.equal(rules.emailBlockedReason(state({ email: 'wait', next_email_at: '2026-12-28T18:00:00Z' }), NOW),
    'You can email them again after December 28. You can send the link any time.');
  assert.equal(rules.emailBlockedReason(state({ listing: 'pending', email: 'not_live' }), NOW), '', 'the status line already says why');
});

check(() => {
  assert.equal(rules.inviteHistory(state(), NOW), '');
  assert.equal(rules.inviteHistory(state({ emailed_at: '2026-11-28T17:00:00Z', email_delivery: 'sent' }), NOW), 'Invited by email on November 28.');
  assert.equal(rules.inviteHistory(state({ emailed_at: '2026-11-28T17:00:00Z', email_delivery: 'waiting' }), NOW), 'The invitation email is on its way.');
  assert.match(rules.inviteHistory(state({ emailed_at: '2026-11-28T17:00:00Z', email_delivery: 'failed' }), NOW), /could not be delivered/);
  assert.equal(rules.inviteHistory(state({ link_at: '2026-11-20T17:00:00Z' }), NOW), 'You made an invitation link on November 20.');
  assert.equal(rules.inviteHistory(state({ emailed_at: '2026-11-28T17:00:00Z', email_delivery: 'sent', link_at: '2026-11-20T17:00:00Z' }), NOW),
    'Invited by email on November 28.', 'an older link is not repeated');
  assert.equal(rules.inviteHistory(state({ listing: 'claimed', emailed_at: '2026-11-28T17:00:00Z', email_delivery: 'sent' }), NOW), 'They claimed it after your invitation.');
  assert.equal(rules.inviteHistory(state({ listing: 'claimed' }), NOW), '');
});

check(() => {
  assert.equal(rules.invitingPracticeName('  Brown   Family Interventions '), 'Brown Family Interventions');
  assert.equal(rules.invitingPracticeName("St. Mary's Family Interventions 24"), "St. Mary's Family Interventions 24");
  for (const name of ['', 'My Practice', 'my practice', 'Deals at www.evil.example', 'x@y.example', 'https://evil.example', 'evil.com', 'a/b',
    'Best.Deals Interventions', 'evil.example', 'Call 541-555-0100 today', 'Hope 5415550100', '1-800-GET-HELP Interventions', 'ReferralFit Support',
    'The Referral Fit Team', 'REFERRAL-FIT official']) {
    assert.equal(rules.invitingPracticeName(name), 'A practice that uses ReferralFit', name);
  }
  assert.equal(rules.UNNAMED_PRACTICE, 'A practice that uses ReferralFit');
});
// The same rule in three places: the database, the email and the app.
check(() => {
  const sql = read('supabase/migrations/20261128130000_program_invites.sql');
  const mail = read('supabase/functions/email-dispatch/email.ts');
  const app = read('src/lib/program-invites.ts');
  assert.ok(sql.includes("o.name !~* '(https?:|www[.]|@|/|[a-z0-9][.][a-z0-9]|referral[^a-z0-9]*fit)'"));
  assert.ok(sql.includes("length(regexp_replace(o.name, '[^0-9]', '', 'g')) < 5"));
  assert.ok(sql.includes("o.name !~* '(^|[^0-9])1?[^a-z0-9]?8(00|33|44|55|66|77|88)[^a-z0-9]'), 'A practice that uses ReferralFit')"));
  for (const source of [mail, app]) {
    assert.ok(source.includes('/https?:|www\\.|@|\\/|[a-z0-9]\\.[a-z0-9]|referral[^a-z0-9]*fit/i'));
    assert.ok(source.includes(".replace(/[^0-9]/g, '').length >= 5"));
    assert.ok(source.includes('/(^|[^0-9])1?[^a-z0-9]?8(00|33|44|55|66|77|88)[^a-z0-9]/i'));
    assert.ok(source.includes("UNNAMED_PRACTICE = 'A practice that uses ReferralFit'"));
  }
});

// The confirmation shows exactly what is sent: every sentence of it is in the email's own template.
const emailSource = read('supabase/functions/email-dispatch/email.ts');
for (const sentence of rules.INVITE_EMAIL_SENTENCES) {
  check(() => assert.ok(emailSource.includes(sentence), `the email says: ${sentence}`));
}
check(() => assert.doesNotMatch(emailSource + rules.INVITE_EMAIL_SENTENCES.join(' '), /works with you/i, 'ReferralFit does not vouch that the practice works with the program'));
check(() => assert.match(emailSource, /If this was not you, do nothing\. Nothing changes without the code\. You can also reply to this email and we will stop the request\./));
check(() => assert.match(emailSource, /if \(isProgramKind\(row\.kind\)\) return \{ from, replyTo: replyTo \|\| DEFAULT_REPLY_TO \};/, 'a reply to a program email always reaches ReferralFit'));
check(() => assert.doesNotMatch(emailSource, /data\.email_matches_website/, 'the email never reads the unconfirmed sign-in email comparison'));
check(() => assert.match(emailSource, /at the website now on the listing, which ReferralFit has not confirmed\./));
check(() => assert.match(emailSource, /if \(row\.kind === 'claim_auto_approved'\) \{/, 'staff are emailed about every automatic approval'));
check(() => {
  const confirm = rules.inviteConfirm('Brown Family Interventions', 'Juniper Ridge Recovery', ' intake@juniperridge.example ');
  assert.equal(confirm.title, 'Email this invitation to Juniper Ridge Recovery?');
  assert.match(confirm.body, /^To: intake@juniperridge\.example\n/);
  assert.match(confirm.body, /Brown Family Interventions invited you to manage your listing/);
  assert.match(confirm.body, /Juniper Ridge Recovery is listed on ReferralFit/);
  assert.match(confirm.body, /It is free\. Programs cannot pay for placement or ranking on ReferralFit\./);
  assert.match(confirm.body, /says nothing about any client or family\.$/);
  assert.doesNotMatch(confirm.body, /\$\{/, 'no placeholder is left in');
});
check(() => {
  const T = 'a'.repeat(64);
  assert.equal(rules.inviteLink(T), `https://portal.referralfit.com/i#${T}`);
  assert.equal(rules.inviteLink('short'), null);
  assert.equal(rules.inviteLink(null), null);
  assert.match(read('src/lib/claim-requests.ts'), /PROGRAM_PORTAL_URL = 'https:\/\/portal\.referralfit\.com'/, 'the same portal as the claim code link');
  const message = rules.inviteLinkMessage('Brown Family Interventions', 'Juniper Ridge Recovery', rules.inviteLink(T));
  assert.match(message, /^Brown Family Interventions uses ReferralFit .* Juniper Ridge Recovery is listed there\./);
  assert.match(message, /It is free, and programs cannot pay for placement\./);
  assert.ok(message.endsWith(`https://portal.referralfit.com/i#${T}`));
  assert.match(rules.inviteLinkMessage('My Practice', 'X', 'L'), /^We use ReferralFit/);
  assert.doesNotMatch(message, /client|family's|case/i, 'nothing about a client');
});

// ─── The app: calls ─────────────────────────────────────────────────────────
const calls = [];
globalThis.__inviteSupabase = {
  rpc: async (name, args) => {
    calls.push([name, args]);
    const mode = globalThis.__inviteMode;
    if (mode === 'missing') return { data: null, error: { code: 'PGRST202', message: 'missing' }, status: 404 };
    if (mode === 'no_partner') return { data: null, error: { code: 'P0002', message: 'Partner not found' }, status: 400 };
    if (mode === 'limit') return { data: null, error: { code: '54000', message: 'You have emailed 10 invitations today. Try again tomorrow, or copy the link.' }, status: 400 };
    if (name === 'program_invite_state') return { data: { is_program: true, listing: 'unclaimed', email: 'ok', listing_name: 'Juniper' }, error: null, status: 200 };
    if (name === 'send_program_invite') {
      return { data: args.p_send_email ? { id: 'i1', token: null, emailed: true, expires_at: 't' } : { id: 'i2', token: mode === 'bad_token' ? 'oops' : 'b'.repeat(64), emailed: false, expires_at: 't' }, error: null, status: 200 };
    }
    return { data: null, error: { message: 'unexpected' }, status: 500 };
  },
};
const loaded = await api.fetchProgramInviteState('p1');
check(() => assert.equal(loaded.listing, 'unclaimed'));
check(() => assert.deepEqual(calls[0], ['program_invite_state', { p_partner_id: 'p1' }]));
const emailed = await api.sendProgramInvite('p1', true);
check(() => assert.deepEqual(emailed, { id: 'i1', emailed: true, link: null, expiresAt: 't' }, 'an emailed invitation returns no link: only the program sees it'));
const linked = await api.sendProgramInvite('p1', false);
check(() => assert.equal(linked.link, `https://portal.referralfit.com/i#${'b'.repeat(64)}`));
check(() => assert.deepEqual(calls[2], ['send_program_invite', { p_partner_id: 'p1', p_send_email: false }]));
globalThis.__inviteMode = 'bad_token';
await assert.rejects(() => api.sendProgramInvite('p1', false), /could not be sent/); checks += 1;
globalThis.__inviteMode = 'missing';
assert.equal(await api.fetchProgramInviteState('p1'), null, 'an older server hides the card'); checks += 1;
await assert.rejects(() => api.sendProgramInvite('p1', true), /not available yet/); checks += 1;
globalThis.__inviteMode = 'no_partner';
assert.equal(await api.fetchProgramInviteState('p1'), null, 'a partner not on the server yet shows nothing'); checks += 1;
globalThis.__inviteMode = 'limit';
await assert.rejects(() => api.sendProgramInvite('p1', true), /You have emailed 10 invitations today/, 'a limit reads in the server\'s own words'); checks += 1;
await assert.rejects(() => api.fetchProgramInviteState('p1')); checks += 1;
globalThis.__inviteMode = '';

// ─── The app: the card ──────────────────────────────────────────────────────
const card = read('src/lib/ProgramInviteCard.tsx');
check(() => assert.match(card, /if \(!isProgram\) return null;/, 'nothing for an interventionist or therapist'));
check(() => assert.match(card, /const confirm = inviteConfirm\(practiceName, programName, partner\.email\);\s*Alert\.alert\(confirm\.title, confirm\.body, \[/),
  'an email goes only after a confirmation that shows what is sent');
check(() => assert.match(card, /\{ text: 'Send invitation', onPress: \(\) => \{ void send\('email'\); \} \}/));
check(() => assert.match(card, /Invite them to keep their listing current/));
check(() => assert.match(card, /Get a link to send yourself/), 'the copy-link fallback');
check(() => assert.match(card, /copyForSure\(linkMessage\)/), 'copy says whether it really copied');
check(() => assert.match(card, /onInvited\?\.\(channel\);/), 'the usage count hook');
check(() => assert.doesNotMatch(card, /from '\.\/(cases|store|matching)'/), 'the card reads no case, client or matching module');
check(() => assert.doesNotMatch(read('src/lib/matching.ts'), /invite|claim/i, 'matching never reads invitations or claims'));
// ─── ReferralFit's queue: what counts as proof, and the staff actions ───────
const claims = require(transpileTo('src/lib/claim-requests.ts', 'lib/claim-requests.js'));
const queue = read('src/lib/ClaimRequestQueue.tsx');
check(() => {
  assert.match(queue, /Why it needs you/);
  const row = claims.mapClaimRequest({
    review_reason: 'free_mail', review_label: 'Their email is at a free or shared email service.', verified_email: '', invited_by: 'Brown Family Interventions',
    email_matches_website: true,
  });
  assert.deepEqual([row.reviewReason, row.reviewLabel, row.verifiedEmail, row.verifiedBy, row.invitedBy, row.websiteUnconfirmed, row.autoClaimsOff],
    ['free_mail', 'Their email is at a free or shared email service.', '', '', 'Brown Family Interventions', false, false]);
  assert.equal('emailMatchesWebsite' in row, false, 'the unconfirmed sign-in email is no longer compared with the website');
  assert.equal(claims.mapClaimRequest({ verified_by: 'magic' }).verifiedBy, '', 'an unknown proof is no proof');
});
check(() => {
  const proved = claims.mapClaimRequest({ listing_name: 'Aspen Sober Living', requester_email: 'c4@example.test', verified_by: 'code', verified_email: 'pat@aspen-new.example', website_unconfirmed: true });
  assert.equal(claims.proofLine(proved), 'Proved by a code sent to pat@aspen-new.example');
  assert.match(claims.proofWhere(proved), /^That address is at the website now on the listing, which ReferralFit has not confirmed\./);
  assert.equal(claims.proofWhere({ ...proved, websiteUnconfirmed: false }), 'That address is at the website on the listing.');
  assert.doesNotMatch(claims.proofWhere(proved) + claims.approveDialog(proved).body, /program's domain/, 'an unconfirmed website is never called the program\'s domain');
  assert.match(claims.approveDialog(proved).body, /which ReferralFit has not confirmed\. .* Approve only if it is\./);
  assert.equal(claims.proofLine({ verifiedBy: 'invite_link', verifiedEmail: '@summitiop.example' }),
    'Proved by opening the invitation ReferralFit emailed to an address at summitiop.example');
  const nothing = claims.mapClaimRequest({ listing_name: 'Willow Detox', requester_email: 'kim@willow.example' });
  assert.equal(claims.proofLine(nothing), '', 'no green line without proof, whatever the sign-in email');
  assert.equal(claims.proofWhere(nothing), '');
  assert.equal(claims.approveDialog(nothing).title, 'Let this account manage Willow Detox?');
  assert.match(claims.approveDialog(nothing).body, /^Nothing was proved\. The sign-in email \(kim@willow\.example\) is not confirmed and proves nothing\. Approve only if you called the main number on the program's website\./);
  assert.equal(claims.QUEUE_HELP, "Oldest first. Approve when you are confident the person works at the program: they proved an address by code, or you called the main number on the program's website.");
  assert.equal(claims.UNCONFIRMED_SIGN_IN_LABEL, 'Sign-in email (not confirmed)');
  const dialog = claims.confirmWebsiteDialog({ listingName: 'Aspen Sober Living', website: ' aspen-new.example ' });
  assert.equal(dialog.title, "Is aspen-new.example really Aspen Sober Living's website?");
  assert.match(dialog.body, /A practice set this website, not ReferralFit\. Open it first\./);
  assert.match(dialog.body, /This does not approve the request/);
});
check(() => {
  const entry = claims.mapClaimActivity({ kind: 'auto_approved', global_partner_id: 'g1', listing_name: 'Juniper Ridge Recovery', city: 'Bend', state: 'OR',
    website: 'juniperridge.example', listing_phone: '541', happened_at: 't', verified_by: 'code', proved_domain: 'juniperridge.example', account_email: 'a@gmail.com', still_managed: true });
  assert.deepEqual(entry, { kind: 'auto_approved', globalPartnerId: 'g1', listingName: 'Juniper Ridge Recovery', place: 'Bend, OR', website: 'juniperridge.example',
    listingPhone: '541', happenedAt: 't', verifiedBy: 'code', provedDomain: 'juniperridge.example', accountEmail: 'a@gmail.com', stillManaged: true });
  assert.equal(claims.howProved(entry), 'a code sent to an address at juniperridge.example');
  assert.equal(claims.howProved({ verifiedBy: 'invite_link', provedDomain: 'summitiop.example' }), 'the invitation ReferralFit emailed to an address at summitiop.example');
  assert.equal(claims.mapClaimActivity({ kind: 'something_new' }), null);
});
// The screen: green only for proof, the sign-in email labelled as unconfirmed, and the three staff actions.
check(() => assert.doesNotMatch(queue, /emailMatchesWebsite|matches the program|does not match the website/, 'no badge or sentence about the sign-in email matching the website'));
check(() => assert.match(queue, /\{proved \? \(\s*<>\s*<View style=\{styles\.matchBadge\}><Text style=\{styles\.matchText\}>\{proved\}<\/Text><\/View>/, 'the green badge shows only what was proved'));
check(() => assert.equal((queue.match(/styles\.matchBadge|styles\.matchText/g) || []).length, 2, 'and green is used nowhere else on a request'));
check(() => assert.match(queue, /<Text style=\{styles\.fieldLabel\}>\{UNCONFIRMED_SIGN_IN_LABEL\}<\/Text><Text style=\{styles\.fieldValue\}>\{item\.requesterEmail\}<\/Text>/));
check(() => assert.match(queue, /<Text style=\{styles\.helpText\}>\{QUEUE_HELP\}<\/Text>/));
check(() => assert.match(queue, /\{item\.websiteUnconfirmed && item\.website \? \(/, 'Website confirmed shows only for a website ReferralFit has not confirmed'));
check(() => assert.match(queue, /confirmListingWebsite\(item\.globalPartnerId, item\.website\)/, 'it confirms the website staff looked at'));
check(() => assert.match(queue, /\{ text: 'Website confirmed', onPress:/));
check(() => assert.match(queue, /\{ text: 'Remove this manager', style: 'destructive', onPress: \(\) => \{ void act\(`remove-\$\{entry\.globalPartnerId\}`, 'Could not remove the manager', \(\) => removeProgramManager\(entry\.globalPartnerId, ''\)\); \} \}/));
check(() => assert.match(queue, /Automatic claims for this listing are turned off, so nobody claims it again without you\./));
check(() => assert.match(queue, /setListingAutoClaims\(entry\.globalPartnerId, true\)/));
check(() => assert.match(queue, /Allow automatic claims again/));
check(() => assert.match(queue, /const dialog = approveDialog\(item\);\s*Alert\.alert\(dialog\.title, dialog\.body, \[/, 'approving asks first, with what was proved'));
{
  const sent = [];
  globalThis.__inviteSupabase = { rpc: async (name, args) => { sent.push([name, args]); return name === 'list_program_claim_activity'
    ? { data: [{ kind: 'auto_off', listing_name: 'Summit IOP', still_managed: false }, { kind: 'nope' }], error: globalThis.__inviteMode === 'missing' ? { code: 'PGRST202' } : null, status: 200 }
    : { data: name === 'remove_program_manager' ? 1 : true, error: null, status: 200 }; } };
  await claims.confirmListingWebsite('g1', 'aspen-new.example');
  assert.equal(await claims.removeProgramManager('g1', ' '), 1);
  await claims.setListingAutoClaims('g1', true);
  const listed = await claims.fetchProgramClaimActivity();
  assert.deepEqual(sent, [['confirm_listing_website', { p_global_id: 'g1', p_website: 'aspen-new.example' }], ['remove_program_manager', { p_global_id: 'g1', p_words: '' }],
    ['set_listing_auto_claims', { p_global_id: 'g1', p_allowed: true }], ['list_program_claim_activity', undefined]]);
  assert.deepEqual(listed.map((entry) => [entry.kind, entry.listingName]), [['auto_off', 'Summit IOP']]);
  globalThis.__inviteMode = 'missing';
  assert.equal(await claims.fetchProgramClaimActivity(), null, 'an older server: the two extra sections are simply not there');
  globalThis.__inviteMode = '';
  checks += 5;
}

// ─── The portal: rules ──────────────────────────────────────────────────────
const portal = require(transpileTo('portal/src/claim-rules.ts', 'portal/claim-rules.js'));
const TOKEN = 'c'.repeat(64);
check(() => {
  assert.equal(portal.inviteTokenFromLocation('/i', `#${TOKEN.toUpperCase()}`), TOKEN);
  assert.equal(portal.inviteTokenFromLocation('/i/', `#${TOKEN}`), TOKEN);
  assert.equal(portal.inviteTokenFromLocation('/', `#${TOKEN}`), null, 'only on /i');
  assert.equal(portal.inviteTokenFromLocation('/claim', `#${TOKEN}`), null);
  assert.equal(portal.inviteTokenFromLocation('/i', '#short'), null);
  assert.equal(portal.claimCodeFromLocation('/i', `#${TOKEN}`), null, 'an invitation is never read as a claim code');
  assert.equal(portal.stopTokenFrom(`#${TOKEN}`), TOKEN);
  assert.equal(portal.stopTokenFrom('#nope'), null);
});
check(() => {
  const invite = portal.toProgramInvite({ listing_id: 'g1', listing_name: 'Juniper Ridge Recovery', city: 'Bend', state: 'OR', website: 'juniperridge.example',
    practice_name: 'Brown Family Interventions', status: 'open', expires_at: 't' });
  assert.deepEqual(invite, { listingId: 'g1', listingName: 'Juniper Ridge Recovery', place: 'Bend, OR', website: 'juniperridge.example',
    practiceName: 'Brown Family Interventions', status: 'open', expiresAt: 't' });
  assert.equal(portal.inviteHeadline(invite), 'Brown Family Interventions invited you to manage the ReferralFit listing for Juniper Ridge Recovery');
  assert.equal(portal.inviteStatusNote(invite), '');
  assert.match(portal.inviteStatusNote({ ...invite, status: 'claimed' }), /already managed by an account at the program/);
  assert.match(portal.inviteStatusNote({ ...invite, status: 'pending' }), /still reviewing .* open this link again/);
  assert.match(portal.inviteStatusNote({ ...invite, status: 'unavailable' }), /not live right now/);
  assert.equal(portal.toProgramInvite({ listing_id: 'g1', listing_name: 'X', status: 'new_word' }).status, 'unavailable');
  assert.equal(portal.toProgramInvite({ listing_id: 'g1', listing_name: 'X', status: 'open' }).practiceName, 'A practice that uses ReferralFit');
  assert.equal(portal.toProgramInvite(null), null);
  assert.equal(portal.toProgramInvite({ listing_name: 'X' }), null);
});

// The deny list: the portal's copy equals the server's, name for name.
const migration = read('supabase/migrations/20261128130000_program_invites.sql');
const deniedSql = /CREATE OR REPLACE FUNCTION public\.program_claim_denied_domains\(\)[\s\S]*?SELECT ARRAY\[([\s\S]*?)\]::text\[\]/.exec(migration);
const serverDenied = [...deniedSql[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
check(() => assert.deepEqual(portal.CLAIM_DENIED_DOMAINS, serverDenied, 'the portal and the database deny the same domains'));
check(() => assert.equal(new Set(serverDenied).size, serverDenied.length, 'no domain twice'));
check(() => {
  for (const domain of ['gmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com', 'wixsite.com', 'squarespace.com',
    'godaddysites.com', 'linktr.ee', 'facebook.com', 'hotmail.com', 'wordpress.com', 'instagram.com']) {
    assert.ok(serverDenied.includes(domain), `${domain} is on the deny list`);
  }
  for (const domain of serverDenied) assert.match(domain, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, `${domain} is a lower-case registrable domain`);
});
check(() => {
  const second = /parts\[n - 1\] = ANY \(ARRAY\[([\s\S]*?)\]\)/.exec(migration);
  const serverSecond = [...second[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const portalSecond = /const SECOND_LEVELS = \[([^\]]+)\]/.exec(read('portal/src/claim-rules.ts'));
  assert.deepEqual([...portalSecond[1].matchAll(/'([^']+)'/g)].map((match) => match[1]), serverSecond, 'the same second-level labels on both sides');
});
// The same cases as supabase/tests/program_invites_test.sql, section A.
check(() => {
  assert.equal(portal.registrableDomain('Mail.JuniperRidge.example'), 'juniperridge.example');
  assert.equal(portal.registrableDomain('www.example.co.uk'), 'example.co.uk');
  for (const host of ['localhost', '10.0.0.1', 'co.uk', 'bad host.example', '']) assert.equal(portal.registrableDomain(host), '', host);
  for (const host of ['juniper.wixsite.com', 'sites.google.com', 'gmail.com', 'behavioral.county.gov', 'nursing.state.edu', 'clinic.bend.or.us', '', 'localhost',
    'state.mn.us', 'k12.or.us', 'portland.or.us', 'newleaf.or.us', 'mn.us', 'clinic.nsn.us']) {
    assert.equal(portal.domainDenied(host), true, host);
  }
  for (const host of ['juniperridge.example', 'www.example.co.uk', 'newleaf.us', 'recovery.newleaf.us']) assert.equal(portal.domainDenied(host), false, host);
  assert.ok(migration.includes("h ~ '^([^.]+[.])*([a-z]{2}|fed|nsn|dni|isa|kids)[.]us$'"), 'the database denies the same United States state and locality names');
  assert.ok(read('portal/src/claim-rules.ts').includes('/^([^.]+\\.)*([a-z]{2}|fed|nsn|dni|isa|kids)\\.us$/.test(value)'));
  for (const site of ['https://bighost.example/pathhouse', 'bighost.example/?id=7', 'HTTP://www.bighost.example:8080/a/b#c', 'bighost.example?p=1']) {
    assert.equal(portal.websiteIsPage(site), true, site);
  }
  for (const site of ['https://www.juniperridge.example/', 'juniperridge.example', 'HTTPS://juniperridge.example/#about', '', 'juniperridge.example:8443//']) {
    assert.equal(portal.websiteIsPage(site), false, site);
  }
  assert.equal(portal.emailDomain('  Ana@JuniperRidge.example '), 'juniperridge.example');
  for (const bad of ['a@b', 'a b@c.example', 'a@b@c.example', '']) assert.equal(portal.emailDomain(bad), '', bad);
  assert.equal(portal.websiteHost('Https://WWW.Example.com:8443/intake?x=1'), 'example.com');
  assert.equal(portal.websiteHost('juniperridge.example/'), 'juniperridge.example');
});
check(() => {
  assert.match(portal.workEmailHint('', 'juniperridge.example'), /reviews your request by hand/);
  assert.equal(portal.workEmailHint('ana@', 'juniperridge.example'), 'Check the email address.');
  assert.match(portal.workEmailHint('ana@gmail.com', 'juniperridge.example'), /personal or shared email address/);
  assert.match(portal.workEmailHint('ana@other.example', 'https://www.juniperridge.example'), /not at juniperridge\.example, the website on the listing/);
  assert.equal(portal.workEmailHint('ana@mail.juniperridge.example', 'https://www.juniperridge.example'), '', 'a subdomain of the program is fine');
  assert.match(portal.workEmailHint('ana@bighospital.example', 'recovery.bighospital.example'), /not at recovery\.bighospital\.example/,
    'a website that is itself a subdomain is matched only at that subdomain');
  assert.equal(portal.emailAtWebsite('juniperridge.example', 'juniperridge.example'), true);
  assert.equal(portal.emailAtWebsite('notjuniperridge.example', 'juniperridge.example'), false);
  assert.equal(portal.emailAtWebsite('juniperridge.example', 'recovery.juniperridge.example'), false);
  assert.equal(portal.emailAtWebsite('', 'juniperridge.example'), false);
  assert.match(migration, /SELECT d <> '' AND h <> '' AND \(d = h OR right\(d, length\(h\) \+ 1\) = '\.' \|\| h\)/, 'the same rule as the database');
  assert.equal(portal.workEmailHint('ana@anything.example', ''), '', 'no website known: the server decides');
  assert.match(portal.workEmailHint('ana@bighost.example', 'https://bighost.example/pathhouse'), /a page on a larger site/, 'an address at a shared host is not promised an instant approval');
  assert.equal(portal.startingWorkEmail('ana@juniperridge.example'), 'ana@juniperridge.example');
  assert.equal(portal.startingWorkEmail('ana@gmail.com'), '', 'a personal sign-in address is not offered as the work address');
});
check(() => {
  const lead = 'We could not verify automatically: ReferralFit will review your request, usually within one business day, and email you.';
  assert.equal(portal.reviewMessage('something_new'), lead);
  for (const reason of ['no_work_email', 'free_mail', 'domain_mismatch', 'no_website', 'shared_website', 'website_page', 'website_unconfirmed', 'website_confirmed',
    'auto_claims_off', 'workspace_claim_waiting', 'other_request_waiting', 'already_claimed', 'already_manages', 'address_opted_out', 'too_many_codes', 'code_bounced', 'listing_unavailable']) {
    assert.ok(portal.reviewMessage(reason).startsWith(`${lead} `) && portal.reviewMessage(reason).length > lead.length + 10, reason);
    assert.match(migration, new RegExp(`WHEN '${reason}' THEN`), `${reason} has a label for ReferralFit's queue too`);
  }
  assert.doesNotMatch(portal.reviewMessage('address_opted_out'), /asked not to/, 'the portal does not say that an address opted out');
  assert.doesNotMatch(portal.reviewMessage('website_changed_recently'), /website/, 'the 30-day hold is gone');
  assert.equal(portal.canRetryWithEmail('free_mail'), true);
  assert.equal(portal.canRetryWithEmail('no_website'), false, 'another address would not help');
  assert.equal(portal.canRetryWithEmail('website_unconfirmed'), false, 'no code goes while ReferralFit has not checked the website');
  assert.equal(portal.canRetryWithEmail('website_confirmed'), true, 'once staff confirm it, the program can ask for a code');
  assert.match(migration, /IF v_reason IS NULL OR \(public\.program_claim_reason_holds\(v_reason\) AND v_reason <> 'website_unconfirmed'\) THEN\s+v_reason := public\.program_claim_code_problem/,
    'the database sends no code to the domain of a website it has not checked');
  assert.match(portal.noCodeMessage('free_mail'), /^No code was sent/);
});
check(() => {
  assert.deepEqual(portal.toClaimOutcome({ outcome: 'approved', request_id: 'r' }), { outcome: 'approved' });
  assert.deepEqual(portal.toClaimOutcome({ outcome: 'code_sent', sent_to: 'a***@x.example', expires_at: 't' }), { outcome: 'code_sent', sentTo: 'a***@x.example', expiresAt: 't' });
  assert.deepEqual(portal.toClaimOutcome({ outcome: 'review', reason: 'free_mail' }), { outcome: 'review', reason: 'free_mail', kept: false });
  assert.deepEqual(portal.toClaimOutcome({ outcome: 'review', reason: 'free_mail', kept: true }), { outcome: 'review', reason: 'free_mail', kept: true });
  assert.equal(portal.toClaimOutcome({ outcome: 'surprise' }), null);
  assert.equal(portal.toClaimOutcome(null), null);
  assert.deepEqual(portal.toCodeOutcome({ outcome: 'wrong', tries_left: 3 }), { outcome: 'wrong', triesLeft: 3 });
  assert.deepEqual(portal.toCodeOutcome({ outcome: 'locked', tries_left: 0 }), { outcome: 'locked' });
  assert.deepEqual(portal.toCodeOutcome({ outcome: 'review', reason: 'website_unconfirmed' }), { outcome: 'review', reason: 'website_unconfirmed' });
  assert.equal(portal.codeMessage({ outcome: 'wrong', triesLeft: 1 }), 'That code is not right. 1 try left.');
  assert.equal(portal.codeMessage({ outcome: 'wrong', triesLeft: 4 }), 'That code is not right. 4 tries left.');
  assert.match(portal.codeMessage({ outcome: 'locked' }), /Send a new code/);
  assert.match(portal.codeMessage({ outcome: 'expired' }), /Send a new code/);
  assert.equal(portal.cleanCode(' 1234 5678 9'), '12345678');
  assert.equal(portal.codeReady('1234 567'), false);
  assert.equal(portal.codeReady('1234-5678'), true);
});
check(() => {
  const progress = portal.toClaimProgress({ id: 'r1', listing_id: 'g1', listing_name: 'J', status: 'pending', decision_note: '', created_at: 't',
    review_reason: 'code_not_confirmed', email_confirmed: false, code: { sent_to: 'a***@j.example', expires_at: 'e', tries_left: 4 } });
  assert.deepEqual(progress.code, { sentTo: 'a***@j.example', expiresAt: 'e', triesLeft: 4 });
  assert.equal(progress.reviewReason, 'code_not_confirmed');
  assert.equal(portal.toClaimProgress({ id: 'r1', status: 'approved', code: null }).code, null);
  assert.equal(portal.toClaimProgress(null), null);
});

// ─── The portal: pages ──────────────────────────────────────────────────────
const portalApp = read('portal/src/App.tsx');
const claimPage = read('portal/src/ClaimRequest.tsx');
const stopPage = read('portal/src/ProgramEmailStop.tsx');
const portalMain = read('portal/src/main.tsx');
check(() => assert.match(portalApp, /inviteTokenFromLocation\(window\.location\.pathname, window\.location\.hash\)/, 'the token is read from the fragment'));
check(() => assert.match(portalApp, /if \(\/\^\\\/\(claim\|i\)\\\/\?\$\/\.test\(window\.location\.pathname\)\) window\.history\.replaceState\(null, '', '\/'\);/),
  'and leaves the address bar');
check(() => assert.match(portalApp, /supabase\.rpc\('public_program_invite_open', \{ p_token: inviteToken \}\)/));
check(() => assert.match(portalApp, /onClaimed=\{\(\) => \{ forgetInvite\(\); setShowBedsFirst\(true\); void loadListing\(\); \}\}/), 'after a claim: the listing, bed counts first');
check(() => assert.match(portalApp, /<form className="card beds" id="beds" onSubmit=\{saveBeds\}>/));
check(() => assert.match(portalApp, /document\.getElementById\('beds'\)\?\.scrollIntoView/));
check(() => assert.match(claimPage, /supabase\.rpc\('start_program_claim', \{/));
check(() => assert.match(claimPage, /p_invite_token: invite && chosen\.id === invite\.listingId && inviteToken \? inviteToken : null/), 'the token goes only with its own listing');
check(() => assert.match(claimPage, /supabase\.rpc\('program_claim_check_code', \{ p_code: cleanCode\(code\) \}\)/));
check(() => assert.match(claimPage, /supabase\.rpc\('program_claim_send_code', \{ p_work_email: workEmail\.trim\(\) \}\)/));
check(() => assert.match(claimPage, /supabase\.rpc\('request_program_claim', request\)/), 'an older server still takes the request');
check(() => assert.match(claimPage, /You now manage this listing\./));
check(() => assert.match(read('portal/src/claim-rules.ts'), /We could not verify automatically: ReferralFit will review/));
check(() => assert.match(claimPage, /autoComplete="one-time-code"/));
check(() => assert.match(portalMain, /const isProgramEmailStop = \/\^\\\/s\\\/\?\$\/\.test\(window\.location\.pathname\);/));
check(() => assert.match(stopPage, /onClick=\{\(\) => void stop\(\)\}/), 'stopping takes a press');
check(() => assert.doesNotMatch(stopPage, /useEffect\([^]*?public_program_email_stop[^]*?\}, \[/), 'never on opening the page');
check(() => assert.match(stopPage, /signedOutSupabase as supabase/), 'the stop page never sends a portal session');
for (const [name, source] of [['portal/src/App.tsx', portalApp], ['portal/src/ClaimRequest.tsx', claimPage], ['portal/src/ProgramEmailStop.tsx', stopPage]]) {
  check(() => assert.doesNotMatch(source, /console\.(log|warn|error|info)\(/, `${name}: nothing is logged (a token or a code could be)`));
}

// ─── The function: stop links and bounces ───────────────────────────────────
const dispatcher = read('supabase/functions/email-dispatch/index.ts');
check(() => assert.match(dispatcher, /rpc\('public_program_email_stop', \{ p_token: stop \}\)/));
check(() => assert.match(dispatcher, /if \(!\(await verifyResendWebhook\(request\.headers, body, secret\)\)\) return jsonResponse\(\{ error: 'unauthorized' \}, 401\);/),
  'a webhook without a good signature changes nothing');
check(() => assert.match(dispatcher, /rpc\('program_email_bounced', \{ p_provider_id: report\.providerId, p_email: address, p_reason: report\.reason \}\)/));
check(() => {
  // What each log line passes besides its fixed words: an error code, never a token, an address or a body.
  const logged = [...dispatcher.matchAll(/console\.[a-z]+\(([^\n]*)\);/g)].map((match) => match[1].replace(/'[^']*'/g, "''"));
  assert.ok(logged.length >= 5, 'the log lines were found');
  for (const args of logged) assert.doesNotMatch(args, /\b(stop|token|body|address|report|oneClick|row|rows|data|email|url)\b/, args);
});
check(() => assert.match(emailSource, /if \(!TOKEN_PATTERN\.test\(token\)\) throw new Error\('program email without a stop token'\);/),
  'a program email never goes out without a way to stop it');

// ─── The migration: paste rules ─────────────────────────────────────────────
function topLevelStatements(sql) {
  const statements = [];
  let start = 0;
  let index = 0;
  let dollar = null;
  const comments = [];
  while (index < sql.length) {
    if (dollar) {
      if (sql.startsWith(dollar, index)) { index += dollar.length; dollar = null; } else index += 1;
      continue;
    }
    const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(index, index + 20));
    if (tag) { dollar = tag[0]; index += tag[0].length; continue; }
    if (sql[index] === '-' && sql[index + 1] === '-') { const end = sql.indexOf('\n', index); comments.push(sql.slice(index, end < 0 ? sql.length : end)); index = end < 0 ? sql.length : end + 1; continue; }
    if (sql[index] === "'") { index += 1; while (index < sql.length) { if (sql[index] === "'" && sql[index + 1] === "'") index += 2; else if (sql[index] === "'") { index += 1; break; } else index += 1; } continue; }
    if (sql[index] === ';') { statements.push(sql.slice(start, index + 1)); start = index + 1; }
    index += 1;
  }
  return { statements, tail: sql.slice(start).trim(), unterminated: dollar, comments };
}
{
  const { statements, tail, unterminated, comments } = topLevelStatements(migration);
  check(() => assert.ok(/^[\x00-\x7F]*$/.test(migration), 'ASCII only'));
  check(() => assert.ok(!migration.includes('\\'), 'no backslash anywhere'));
  check(() => assert.equal(unterminated, null, 'every dollar quote is closed'));
  check(() => assert.equal(tail, '', 'nothing after the last statement'));
  const longest = Math.max(...statements.map((statement) => statement.length));
  check(() => assert.ok(longest < 3700, `every top-level statement is under 3,700 characters (longest ${longest})`));
  check(() => assert.ok(statements[0].trim().endsWith('BEGIN;') && statements[statements.length - 1].trim().endsWith('COMMIT;'), 'one BEGIN/COMMIT'));
  check(() => assert.equal(statements.filter((statement) => /^\s*(BEGIN|COMMIT);$/m.test(statement.replace(/--[^\n]*/g, ''))).length, 2, 'and only one'));
  check(() => assert.deepEqual(comments.filter((comment) => comment.includes(';')), [], 'no semicolon in a top-level comment'));
  // Safe to run twice.
  check(() => assert.doesNotMatch(migration, /CREATE TABLE (?!IF NOT EXISTS)/, 'every table: IF NOT EXISTS'));
  check(() => assert.doesNotMatch(migration, /CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/, 'every index: IF NOT EXISTS'));
  check(() => assert.doesNotMatch(migration, /ADD COLUMN (?!IF NOT EXISTS)/, 'every column: IF NOT EXISTS'));
  check(() => assert.doesNotMatch(migration, /CREATE FUNCTION/, 'every function: CREATE OR REPLACE'));
  for (const trigger of [...migration.matchAll(/CREATE TRIGGER (\w+)[\s\S]*? ON (public\.\w+)/g)]) {
    check(() => assert.ok(migration.includes(`DROP TRIGGER IF EXISTS ${trigger[1]} ON ${trigger[2]};`), `${trigger[1]} is dropped before it is made`));
  }
  check(() => assert.match(migration, /ALTER TABLE public\.email_outbox DROP CONSTRAINT IF EXISTS email_outbox_kind_check;/));
  check(() => assert.match(migration, /ON CONFLICT \(global_partner_id\) DO NOTHING;/, 'the backfill does not repeat'));
  check(() => {
    const backfill = statements.find((statement) => statement.includes('INSERT INTO public.listing_website_changes (global_partner_id, changed_at, by_staff)\nSELECT g.id, g.created_at, false')) || '';
    for (const source of ['g.suggested_by_org_id IS NOT NULL', 'g.owner_org_id IS NOT NULL', 'FROM public.center_members c WHERE c.global_partner_id = g.id',
      'g.created_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.user_id = g.created_by)']) {
      assert.ok(backfill.includes(source), `the backfill marks as not checked a website that may have come from outside ReferralFit: ${source}`);
    }
  });

  // Grants.
  for (const table of ['listing_website_changes', 'program_listing_controls', 'program_email_suppressions', 'program_email_stop_tokens', 'program_invites', 'program_claim_codes']) {
    check(() => assert.ok(migration.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`), `${table}: row security`));
    check(() => assert.ok(migration.includes(`REVOKE ALL ON public.${table} FROM PUBLIC, anon, authenticated, service_role;`), `${table}: no client grant`));
    check(() => assert.doesNotMatch(migration, new RegExp(`GRANT [A-Z, ]+ ON (TABLE )?public\\.${table}`), `${table}: nothing granted back`));
  }
  for (const fn of ['program_invite_state(uuid)', 'send_program_invite(uuid, boolean)', 'start_program_claim(uuid, text, text, text, text, text, text)',
    'program_claim_send_code(text)', 'program_claim_check_code(text)', 'my_program_claim_progress()', 'list_program_claim_requests()']) {
    check(() => assert.ok(migration.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon;`), `${fn}: not anon`));
    check(() => assert.ok(migration.includes(`GRANT EXECUTE ON FUNCTION public.${fn} TO authenticated;`), `${fn}: signed-in`));
  }
  // The staff actions: signed-in only, and each checks for a platform admin itself.
  for (const fn of ['confirm_listing_website(uuid, text)', 'set_listing_auto_claims(uuid, boolean)', 'remove_program_manager(uuid, text)', 'list_program_claim_activity()']) {
    check(() => assert.ok(migration.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, service_role;`), `${fn}: not anon, not the service role`));
    check(() => assert.ok(migration.includes(`GRANT EXECUTE ON FUNCTION public.${fn} TO authenticated;`), `${fn}: signed-in`));
    const body = migration.slice(migration.indexOf(`CREATE OR REPLACE FUNCTION public.${fn.split('(')[0]}(`));
    check(() => assert.match(body.slice(0, body.indexOf('$$;')), /IF (v_admin|auth\.uid\(\)) IS NULL OR NOT public\.is_platform_admin\(\) THEN\s+RAISE EXCEPTION 'Only platform admins/, `${fn}: platform admins only`));
  }
  check(() => assert.ok(migration.includes('GRANT EXECUTE ON FUNCTION public.public_program_invite_open(text) TO anon, authenticated;')));
  check(() => assert.ok(migration.includes('GRANT EXECUTE ON FUNCTION public.public_program_email_stop(text) TO anon, authenticated, service_role;')));
  check(() => assert.ok(migration.includes('GRANT EXECUTE ON FUNCTION public.program_email_bounced(text, text, text) TO service_role;')));
  const functions = statements.filter((statement) => /CREATE OR REPLACE FUNCTION/.test(statement));
  check(() => assert.ok(functions.length >= 40, `the functions were found (${functions.length})`));
  for (const fn of functions) {
    const name = /FUNCTION public\.(\w+)/.exec(fn)[1];
    check(() => assert.match(fn, /SET search_path = (public|pg_catalog)\s/, `${name}: a fixed search_path`));
    check(() => assert.ok(new RegExp(`(REVOKE ALL ON FUNCTION public\\.${name}\\(|GRANT EXECUTE ON FUNCTION public\\.${name}\\()`).test(migration), `${name}: its grants are stated`));
  }
  // The invitation carries the practice's name and the program's listing name, never a client.
  for (const name of ['send_program_invite', 'program_mail_data', 'program_mail_problem', 'public_program_invite_open', 'program_invite_state', 'program_invite_practice_name']) {
    const body = functions.find((fn) => new RegExp(`FUNCTION public\\.${name}\\(`).test(fn));
    check(() => assert.ok(body, `${name} is in the migration`));
    check(() => assert.doesNotMatch(body.replace(/--[^\n]*/g, ''), /public\.(cases|case_\w+|match_profiles|referrals|follow_ups|touches|placement_\w+|family_\w+)\b|client|note/i,
      `${name} reads no case, client, family or note`));
  }
  check(() => assert.match(migration, /'practice_name', public\.program_invite_practice_name\(i\.org_id\),\s+'listing_name', public\.listing_display_name\(i\.global_partner_id\)\);/),
    'the invitation email is made from the two names only');
  // Tokens and codes are stored hashed.
  check(() => assert.match(migration, /token_hash bytea UNIQUE,/));
  check(() => assert.match(migration, /code_hash = extensions\.digest\(x\.id::text \|\| ':' \|\| v_code, 'sha256'\)/));
  check(() => assert.doesNotMatch(migration, /\b(token|code|stop_token) text\b(?! :=)/, 'no column holds a token or a code in the clear'));
  check(() => assert.match(migration, /NEW\.data := NEW\.data - 'link_token' - 'stop_token' - 'code' - 'to';/, 'the outbox forgets them once the email is sent or failed'));

  // The audit of 2026-11-28, held in place.
  check(() => assert.doesNotMatch(migration, /email_matches_website\(/, 'nothing is decided or shown from the unconfirmed sign-in email'));
  check(() => assert.doesNotMatch(migration, /website_hold_days|website_changed_recently|changed_at > now\(\)/, 'no hold on a website that ends by itself'));
  check(() => assert.match(migration, /IF NOT public\.program_listing_website_trusted\(g\.id\) THEN RETURN 'website_unconfirmed'; END IF;/));
  check(() => assert.match(migration, /IF public\.program_listing_auto_claims_off\(g\.id\) THEN RETURN 'auto_claims_off'; END IF;/));
  check(() => assert.match(migration, /IF public\.program_website_is_page\(g\.website\) THEN RETURN 'website_page'; END IF;/));
  check(() => assert.match(migration, /r\.status = 'pending' AND r\.user_id IS DISTINCT FROM p_user\) THEN\s+RETURN 'other_request_waiting';/));
  const bind = functions.find((fn) => /FUNCTION public\.program_claim_bind\(/.test(fn));
  check(() => assert.match(bind, /PERFORM public\.email_enqueue\(v_admin\.user_id, 'claim_auto_approved', jsonb_build_object\('claim_request_id', r\.id\)\);/, 'staff are told of every automatic approval'));
  check(() => assert.doesNotMatch(bind, /status = 'declined'/, 'an automatic approval never declines another account\'s request'));
  check(() => assert.match(bind, /v_reason := public\.program_claim_auto_reason\(r\.global_partner_id, split_part\(r\.verified_email, '@', 2\), r\.user_id\);\s+IF v_reason IS NOT NULL THEN RETURN v_reason; END IF;/,
    'the binding takes the decision itself, for the proved address, with the listing locked'));
  check(() => assert.match(migration, /x\.failed_at IS NULL AND x\.claimed_at IS NULL AND \(x\.proof_used_at IS NULL OR x\.proof_user_id = r\.user_id\)/, 'an emailed link is proof once'));
  check(() => assert.match(migration, /SELECT extensions\.digest\(public\.program_email_normal\(p_email\), 'sha256'\)/, 'limits and the never-again list see through a +tag'));
  check(() => assert.match(migration, /WHEN 'cannot_email' THEN 'ReferralFit cannot email this address\. Send them the link yourself\.'/));
  check(() => assert.doesNotMatch(migration, /does not take email from ReferralFit|emailed this program an invitation not long ago\. Copy/, 'a practice is not told about an opt-out or another practice'));
  check(() => assert.match(migration, /SELECT public\.program_registrable_domain\(public\.program_email_domain\(p_email\)\) <> ''\s+AND \(lower\(btrim\(g\.email\)\) = lower\(btrim\(p_email\)\)\s+OR \(public\.program_listing_website_trusted\(g\.id\)/,
    'mail goes only to a plain host name: the listing\'s own address, or an address at a website ReferralFit stands behind'));
  const approve = functions.find((fn) => /FUNCTION public\.approve_center_claim_request\(/.test(fn));
  check(() => assert.match(approve, /IF EXISTS \(SELECT 1 FROM public\.center_members m WHERE m\.global_partner_id = v_req\.global_partner_id\) THEN\s+RAISE EXCEPTION 'A program account already manages this listing/));
  check(() => assert.ok(migration.includes('REVOKE ALL ON FUNCTION public.approve_center_claim_request(uuid) FROM PUBLIC, anon;')
    && migration.includes('GRANT EXECUTE ON FUNCTION public.approve_center_claim_request(uuid) TO authenticated;'), 'with the grants it had'));
  const later = readdirSync(path.join(repoRoot, 'supabase', 'migrations')).filter((name) => name > '20261128130000_program_invites.sql');
  check(() => assert.ok(later.length >= 1 && later.every((name) => !/FUNCTION public\.approve_center_claim_request\(/.test(read(`supabase/migrations/${name}`))),
    'no later migration puts the old approve_center_claim_request back'));
}

// ─── The app: the card is on the partner page ───────────────────────────────
{
  const page = read('src/app/sheets/PartnerDetailModal.tsx');
  check(() => assert.match(page, /import ProgramInviteCard from '..\/..\/lib\/ProgramInviteCard';/));
  const mount = /\{samplePartner \? null : \(\s*<ProgramInviteCard\s*key=\{`invite-\$\{selectedPartner\.id\}`\}\s*partner=\{selectedPartner\}\s*onInvited=\{\(\) => countUse\('program_invited'\)\}\s*\/>\s*\)\}/;
  check(() => assert.match(page, mount), 'mounted with the partner on the page, keyed by it, and counted once an invitation is made');
  check(() => assert.equal((page.match(/<ProgramInviteCard\b/g) || []).length, 1), 'once');
  check(() => assert.match(page, /const samplePartner = partnerIsSample\(selectedPartner, sampleIdx\);/), 'never for a sample program: nothing shows');
  const at = page.search(mount);
  const beds = page.indexOf('<Text style={styles.infoTitle}>Beds today</Text>');
  const credentials = page.indexOf('<CredentialsCard');
  const directory = page.indexOf('<Text style={styles.infoTitleStandalone}>Shared directory</Text>');
  check(() => assert.ok(beds > 0 && beds < at), 'after the Beds today block');
  check(() => assert.ok(at < credentials), 'before the credentials card');
  check(() => assert.ok(at < directory), 'above the Shared directory section (the card points down to it)');
  check(() => assert.match(page.slice(at, credentials + 80), /\)\}\s*<CredentialsCard\s*key=\{selectedPartner\.id\}/), 'right before the credentials card, nothing between');
  // The page is drawn by a plain function call, so the card is an element of its own (it has state) and the page adds no hook.
  check(() => assert.doesNotMatch(page, /\buse(State|Effect|Ref|Memo|Callback)\(/), 'the page itself holds no hook');
  // The card is on no other screen.
  for (const file of ['App.tsx', 'src/app/screens/DirectoryScreen.tsx', 'src/app/screens/HomeScreen.tsx', 'src/app/sheets/CaseDetailModal.tsx', 'src/lib/GlobalDirectoryScreen.tsx']) {
    check(() => assert.doesNotMatch(read(file), /ProgramInviteCard/), `${file}: no invite card`);
  }
}

// ─── Docs and the test chain ────────────────────────────────────────────────
const docs = read('docs/PROGRAM_INVITES.md');
check(() => assert.match(docs, /## WIRING/));
check(() => assert.match(docs, /PartnerDetailModal/), 'the wiring names the partner profile in App.tsx');
check(() => assert.match(docs, /countUse\('program_invited'\)/), 'and the usage count');
check(() => assert.match(docs, /INSERT INTO supabase_migrations\.schema_migrations \(version, name\)\s+VALUES \('20261128130000', 'program_invites'\)/));
check(() => assert.match(docs, /privacy/i));
check(() => assert.match(read('package.json'), /node scripts\/program-invite-test\.mjs && (node scripts\/[a-z-]+\.mjs && )*node scripts\/offline-sync-test\.mjs"/, 'in npm test, before offline-sync-test'));

console.log(`program-invite-test: ${checks} checks passed`);
