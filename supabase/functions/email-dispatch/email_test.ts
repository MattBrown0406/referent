import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';

import {
  bounceFrom,
  daysAgo,
  DEFAULT_REPLY_TO,
  invitingPractice,
  programStopFrom,
  verifyResendWebhook,
  escapeHtml,
  isAuthorized,
  isTransientStatus,
  type Links,
  oneClickFrom,
  type OutboxRow,
  logoUrl,
  renderEmail,
  resendBody,
  senderFor,
  UNNAMED_PRACTICE,
} from './email.ts';

const LINKS: Links = {
  appUrl: 'https://app.referralfit.com',
  portalUrl: 'https://portal.referralfit.com',
  functionUrl: 'https://ref.supabase.co/functions/v1/email-dispatch',
};
const TOKEN = 'a'.repeat(64);
const LINK = 'b'.repeat(64);
const NOW = new Date('2026-11-08T16:00:00Z');

function row(kind: OutboxRow['kind'], data: Record<string, unknown>): OutboxRow {
  return { id: '11111111-1111-1111-1111-111111111111', kind, email: 'p@example.test', data, unsubscribe_token: TOKEN };
}

Deno.test('authorization: the secret header or the service-role bearer, nothing else', () => {
  assert(isAuthorized(new Headers({ 'x-email-dispatch-secret': 's3cret' }), 's3cret', 'svc'));
  assert(isAuthorized(new Headers({ authorization: 'Bearer svc' }), 's3cret', 'svc'));
  assertFalse(isAuthorized(new Headers({ 'x-email-dispatch-secret': 'nope' }), 's3cret', 'svc'));
  assertFalse(isAuthorized(new Headers(), '', ''));
  assertFalse(isAuthorized(new Headers({ 'x-email-dispatch-secret': '' }), '', 'svc'));
});

Deno.test('one-click unsubscribe needs a 64-hex token and a known kind', () => {
  assertEquals(oneClickFrom(new URL(`https://x/?unsubscribe=${TOKEN}&kind=daily_summary`)), { token: TOKEN, kind: 'daily_summary' });
  assertEquals(oneClickFrom(new URL(`https://x/?unsubscribe=${TOKEN}&kind=everything`)), null);
  assertEquals(oneClickFrom(new URL('https://x/?unsubscribe=short&kind=daily_summary')), null);
  assertEquals(oneClickFrom(new URL('https://x/')), null);
});

Deno.test('answer email: counts and a link, no names', () => {
  const email = renderEmail(row('placement_response', { placement_request_id: 'r1', asked: 4, answered: 1 }), LINKS, NOW);
  assertEquals(email.subject, 'A program answered your placement request');
  assertStringIncludes(email.text, '1 of 4 programs have answered so far.');
  assertStringIncludes(email.html, 'href="https://app.referralfit.com"');
  assertStringIncludes(email.text, `Turn off answer emails: https://portal.referralfit.com/u#${TOKEN}:placement_response`);
  assertEquals(email.headers['List-Unsubscribe'], `<https://ref.supabase.co/functions/v1/email-dispatch?unsubscribe=${TOKEN}&kind=placement_response>`);
  assertEquals(email.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assertFalse(email.html.includes('<script'));
});

Deno.test('answer email without counts still reads well', () => {
  const email = renderEmail(row('placement_response', {}), LINKS, NOW);
  assertFalse(email.text.includes('of 0'));
  assertStringIncludes(email.text, 'Open ReferralFit to compare the answers side by side');
});

Deno.test('morning summary: only the lines that have something, singular and plural', () => {
  const email = renderEmail(row('daily_summary', { new_leads: 1, due_today: 2, overdue: 0, answers: 3, day: '2026-11-08' }), LINKS, NOW);
  assertEquals(email.subject, 'Today in ReferralFit: 6 things to look at');
  assertStringIncludes(email.text, '- 1 new lead waiting for a call');
  assertStringIncludes(email.text, '- 2 follow-ups due today');
  assertStringIncludes(email.text, '- 3 program answers to compare');
  assertFalse(email.text.includes('past due'));
  assertStringIncludes(email.text, 'Turn off the morning summary');
  const one = renderEmail(row('daily_summary', { overdue: 1 }), LINKS, NOW);
  assertEquals(one.subject, 'Today in ReferralFit: 1 thing to look at');
  assertStringIncludes(one.text, '- 1 follow-up past due');
});

Deno.test('bed check-in: the listing, its counts, the private link', () => {
  const email = renderEmail(row('bed_reminder', {
    listing_name: 'Juniper Ridge Recovery', beds_male: 3, beds_female: null, beds_updated_at: '2026-10-30T16:00:00Z', link_token: LINK,
  }), LINKS, NOW);
  assertEquals(email.subject, 'Are the open beds at Juniper Ridge Recovery still current?');
  assertStringIncludes(email.text, 'Juniper Ridge Recovery: Men: 3. Women: not set. Last confirmed 9 days ago.');
  assertStringIncludes(email.html, `href="https://portal.referralfit.com/b#${LINK}"`);
  assertStringIncludes(email.text, 'It works for 14 days.');
  const never = renderEmail(row('bed_reminder', { listing_name: 'Oaks', link_token: LINK }), LINKS, NOW);
  assertStringIncludes(never.text, 'Not confirmed yet.');
});

Deno.test('listing names are escaped in HTML and cleaned in the subject', () => {
  const email = renderEmail(row('bed_reminder', { listing_name: 'A <b>&</b> B\r\nBcc: x@y', link_token: LINK }), LINKS, NOW);
  assertFalse(email.subject.includes('\n'));
  assertFalse(email.html.includes('<b>&</b>'));
  assertStringIncludes(email.html, 'A &lt;b&gt;&amp;&lt;/b&gt; B Bcc: x@y');
});

Deno.test('escapeHtml covers quotes', () => {
  assertEquals(escapeHtml(`"'<>&`), '&quot;&#39;&lt;&gt;&amp;');
});

Deno.test('daysAgo', () => {
  assertEquals(daysAgo('2026-11-08T10:00:00Z', NOW), 'today');
  assertEquals(daysAgo('2026-11-07T10:00:00Z', NOW), 'yesterday');
  assertEquals(daysAgo('2026-10-29T10:00:00Z', NOW), '10 days ago');
  assertEquals(daysAgo(null, NOW), '');
  assertEquals(daysAgo('not a date', NOW), '');
});

Deno.test('Resend body: one recipient, both parts, unsubscribe headers, a kind tag', () => {
  const r = row('daily_summary', { due_today: 1 });
  const body = resendBody(r, renderEmail(r, LINKS, NOW), 'ReferralFit <notifications@referralfit.com>', 'help@referralfit.com');
  assertEquals(body.to, ['p@example.test']);
  assertEquals(body.reply_to, 'help@referralfit.com');
  assert(typeof body.html === 'string' && typeof body.text === 'string');
  assertEquals((body.headers as Record<string, string>)['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assertEquals(body.tags, [{ name: 'kind', value: 'daily_summary' }]);
  assertFalse('reply_to' in resendBody(r, renderEmail(r, LINKS, NOW), 'x'));
});

Deno.test('transient statuses', () => {
  for (const status of [429, 408, 500, 502, 503]) assert(isTransientStatus(status), String(status));
  for (const status of [400, 401, 403, 404, 422]) assertFalse(isTransientStatus(status), String(status));
});

Deno.test('replies go to Matt unless EMAIL_REPLY_TO says otherwise', () => {
  assertEquals(DEFAULT_REPLY_TO, 'matt@freedominterventions.com');
});

Deno.test('claim request email to ReferralFit: the listing, what was proved, no unsubscribe', () => {
  const email = renderEmail(row('claim_request', { listing_name: 'Juniper Ridge Recovery', city: 'Bend', state: 'OR', email_matches_website: false, waiting: 2 }), LINKS, NOW);
  assertEquals(email.subject, 'Claim request: Juniper Ridge Recovery');
  assertStringIncludes(email.text, 'Juniper Ridge Recovery (Bend, OR) asked to keep its ReferralFit listing current.');
  assertStringIncludes(email.text, 'No email address at the program was confirmed.');
  assertStringIncludes(email.text, "calling the main number on the program's website");
  assertStringIncludes(email.text, '2 claim requests are waiting.');
  assertEquals(email.headers, {});
  assertFalse(email.text.includes('/u#'));
  // An older database still compares the account's sign-in email with the
  // website. That email is not confirmed, so the comparison is never shown.
  const match = renderEmail(row('claim_request', { listing_name: 'X', email_matches_website: true, waiting: 1 }), LINKS, NOW);
  assertFalse(/match/i.test(match.text), 'an unconfirmed sign-in email is never offered as a match');
  assertStringIncludes(match.text, 'No email address at the program was confirmed.');
  assertFalse(match.text.includes('waiting.'));
});

Deno.test('claim decision email: approved and declined', () => {
  const yes = renderEmail(row('claim_decision', { listing_name: 'Juniper Ridge Recovery', approved: true, decision_note: '' }), LINKS, NOW);
  assertEquals(yes.subject, 'You can now manage Juniper Ridge Recovery on ReferralFit');
  assertStringIncludes(yes.text, 'Open the program portal: https://portal.referralfit.com');
  assertEquals(yes.headers, {});
  const no = renderEmail(row('claim_decision', { listing_name: 'Juniper Ridge Recovery', approved: false, decision_note: 'Email us from your program address.' }), LINKS, NOW);
  assertEquals(no.subject, 'About your ReferralFit listing request');
  assertStringIncludes(no.text, 'Note from ReferralFit: Email us from your program address.');
  assertStringIncludes(no.text, 'Reply to this email');
});

Deno.test('one-click unsubscribe never accepts an account email kind', () => {
  assertEquals(oneClickFrom(new URL(`https://x/?unsubscribe=${TOKEN}&kind=claim_decision`)), null);
});

Deno.test('Resend failures: retry, configuration, final', async () => {
  const { classifyResendFailure } = await import('./email.ts');
  // A key reused with a different body is a failure to look at, never "sent".
  assertEquals(classifyResendFailure(409, { name: 'invalid_idempotent_request' }), 'final');
  assertEquals(classifyResendFailure(409, { name: 'concurrent_idempotent_requests' }), 'retry');
  assertEquals(classifyResendFailure(401, { name: 'missing_api_key' }), 'config');
  assertEquals(classifyResendFailure(403, { name: 'invalid_api_key' }), 'config');
  assertEquals(classifyResendFailure(422, { name: 'invalid_from_address' }), 'config');
  assertEquals(classifyResendFailure(422, { name: 'validation_error', message: 'The example.com domain is not verified' }), 'config');
  assertEquals(classifyResendFailure(422, { name: 'validation_error', message: 'The `to` domain has no MX record' }), 'final');
  assertEquals(classifyResendFailure(422, { name: 'validation_error', message: 'Invalid `to` field' }), 'final');
  assertEquals(classifyResendFailure(429, null), 'retry');
  assertEquals(classifyResendFailure(503, null), 'retry');
  assertEquals(classifyResendFailure(400, null), 'final');
});

Deno.test('a retry renders the same email under the same key; a sender change gets a new key', async () => {
  const { idempotencyKey, preparedAt } = await import('./email.ts');
  const prepared = row('bed_reminder', {
    listing_name: 'Oaks', link_token: LINK, beds_updated_at: '2026-11-01T12:00:00Z', prepared_at: '2026-11-08T15:00:00Z',
  });
  assertEquals(preparedAt(prepared).toISOString(), '2026-11-08T15:00:00.000Z');
  const first = renderEmail(prepared, LINKS, preparedAt(prepared));
  const later = renderEmail(prepared, LINKS, preparedAt(prepared));
  assertEquals(first.text, later.text);
  const key = await idempotencyKey(prepared, 'A <a@x.com>', 'r@x.com', LINKS);
  assertEquals(key, await idempotencyKey(prepared, 'A <a@x.com>', 'r@x.com', LINKS));
  assert(key.startsWith(`${prepared.id}-`) && key.length <= 256);
  assert(key !== await idempotencyKey(prepared, 'B <b@x.com>', 'r@x.com', LINKS));
  assert(key !== await idempotencyKey({ ...prepared, email: 'new@example.com' }, 'A <a@x.com>', 'r@x.com', LINKS));
  assert(preparedAt(row('daily_summary', {})).getTime() > Date.now() - 5000, 'an unprepared row renders as of now');
});

Deno.test('an unknown kind is never rendered as a bed check-in', () => {
  let threw = false;
  try {
    renderEmail({ ...row('bed_reminder', {}), kind: 'something_new' as never }, LINKS, NOW);
  } catch {
    threw = true;
  }
  assert(threw);
});


const ASSESSMENT = {
  assessment_id: '22222222-2222-2222-2222-222222222222',
  link_token: LINK,
  practice_name: 'Okafor Family Interventions',
  logo_path: '33333333-3333-3333-3333-333333333333/logo-1731000000000.png',
  reply_to: 'Grace@Okafor.example.test',
  recipient_name: 'Maria Lopez',
  expires_at: '2026-12-08T16:00:00Z',
};

Deno.test('the family assessment invite: the practice\'s name and logo, the private link, nothing about the client', () => {
  const links = { ...LINKS, storageUrl: 'https://ref.supabase.co' };
  const email = renderEmail(row('family_assessment_invite', ASSESSMENT), links, NOW);
  assertEquals(email.subject, 'Okafor Family Interventions: your private family assessment');
  assertStringIncludes(email.text, `https://portal.referralfit.com/f#${LINK}`);
  assertStringIncludes(email.text, 'Hi Maria,');
  assertStringIncludes(email.text, 'call 911');
  assertStringIncludes(email.text, 'call or text 988');
  assertStringIncludes(email.text, 'works until December 8, 2026');
  assertStringIncludes(email.html, 'https://ref.supabase.co/storage/v1/object/public/org-logos/33333333-3333-3333-3333-333333333333/logo-1731000000000.png');
  assertStringIncludes(email.html, 'Sent for Okafor Family Interventions by');
  assertEquals(email.headers, {}, 'no unsubscribe: the family asked for nothing else');
  assertFalse(email.text.includes('Lopez'), 'only a first name');
});

Deno.test('the invite never goes out without a link, and a bad logo path is left out', () => {
  let threw = false;
  try { renderEmail(row('family_assessment_invite', { ...ASSESSMENT, link_token: 'short' }), LINKS, NOW); } catch { threw = true; }
  assert(threw);
  assertEquals(logoUrl('../../secret.png', { ...LINKS, storageUrl: 'https://ref.supabase.co' }), null);
  assertEquals(logoUrl(ASSESSMENT.logo_path, LINKS), null, 'no project URL, no logo');
  const email = renderEmail(row('family_assessment_invite', { ...ASSESSMENT, logo_path: 'x' }), { ...LINKS, storageUrl: 'https://ref.supabase.co' }, NOW);
  assertFalse(email.html.includes('<img'));
});

Deno.test('the invite is from the practice via ReferralFit, and replies reach the practitioner', () => {
  const sender = senderFor(row('family_assessment_invite', ASSESSMENT), 'ReferralFit <notifications@referralfit.com>', DEFAULT_REPLY_TO);
  assertEquals(sender, { from: '"Okafor Family Interventions via ReferralFit" <notifications@referralfit.com>', replyTo: 'grace@okafor.example.test' });
  const odd = senderFor(row('family_assessment_invite', { ...ASSESSMENT, practice_name: 'Evil <x@y.z>, "Inc"', reply_to: 'not an email' }), 'ReferralFit <notifications@referralfit.com>', DEFAULT_REPLY_TO);
  assertEquals(odd.from, '"Evil x y.z Inc via ReferralFit" <notifications@referralfit.com>');
  assertEquals(odd.replyTo, undefined, 'an unusable reply-to sends replies nowhere else, never to a default address');
  assertEquals(senderFor(row('daily_summary', {}), 'ReferralFit <n@r.com>', 'm@r.com'), { from: 'ReferralFit <n@r.com>', replyTo: 'm@r.com' });
  const body = resendBody(row('family_assessment_invite', ASSESSMENT), renderEmail(row('family_assessment_invite', ASSESSMENT), LINKS, NOW), sender.from, sender.replyTo);
  assertEquals(body.reply_to, 'grace@okafor.example.test');
});

Deno.test('a finished assessment: to the practitioner, no names or answers; urgent says so', () => {
  const plainEmail = renderEmail(row('family_assessment_submitted', { assessment_id: ASSESSMENT.assessment_id, urgent: false }), LINKS, NOW);
  assertEquals(plainEmail.subject, 'A family finished their assessment');
  const urgent = renderEmail(row('family_assessment_submitted', { assessment_id: ASSESSMENT.assessment_id, urgent: true }), LINKS, NOW);
  assertEquals(urgent.subject, 'A family assessment needs your attention today');
  assertStringIncludes(urgent.text, 'safety concerns');
  assertEquals(urgent.headers, {});
});

Deno.test('an urgent answer before the family finishes: to the practitioner, no names or answers', () => {
  const email = renderEmail(row('family_assessment_urgent', { assessment_id: ASSESSMENT.assessment_id, urgent: true }), LINKS, NOW);
  assertEquals(email.subject, 'A family assessment needs your attention today');
  assertStringIncludes(email.text, 'still filling out');
  assertStringIncludes(email.text, '988');
  assertEquals(email.headers, {});
  assertEquals(senderFor(row('family_assessment_urgent', {}), 'ReferralFit <n@r.com>', 'm@r.com'), { from: 'ReferralFit <n@r.com>', replyTo: 'm@r.com' });
});


// --- Program invitations and claim codes (20261128130000) ---------------------

const STOP = 'c'.repeat(64);
const INVITE = {
  invite_id: '44444444-4444-4444-4444-444444444444',
  to: 'intake@juniperridge.example',
  link_token: LINK,
  stop_token: STOP,
  practice_name: 'Brown Family Interventions',
  listing_name: 'Juniper Ridge Recovery',
  expires_at: '2026-12-28T16:00:00Z',
};

Deno.test('the program invitation: who invited, the listing, what claiming gives, why, and a way to stop', () => {
  const email = renderEmail(row('program_invite', INVITE), LINKS, NOW);
  assertEquals(email.subject, 'Keep the ReferralFit listing for Juniper Ridge Recovery current');
  assertStringIncludes(email.text, 'Brown Family Interventions invited you to manage your listing');
  assertStringIncludes(email.text, 'Brown Family Interventions asked us to invite you. Claim your listing');
  assertFalse(/works with you/i.test(email.text), 'ReferralFit does not vouch that the practice works with the program');
  assertStringIncludes(email.text, 'open beds, levels of care, insurance and admissions contacts');
  assertStringIncludes(email.text, 'It is free. Programs cannot pay for placement or ranking on ReferralFit.');
  assertStringIncludes(email.text, `Claim your listing: https://portal.referralfit.com/i#${LINK}`);
  assertStringIncludes(email.text, 'works until December 28, 2026');
  assertStringIncludes(email.text, 'You get this because Brown Family Interventions asked ReferralFit to invite Juniper Ridge Recovery.');
  assertStringIncludes(email.text, `Don't email me again: https://portal.referralfit.com/s#${STOP}`);
  assertEquals(email.headers['List-Unsubscribe'], `<https://ref.supabase.co/functions/v1/email-dispatch?unsubscribe=${STOP}&kind=program_mail>`);
  assertEquals(email.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assertFalse(email.html.includes(TOKEN), "the practitioner's own unsubscribe token is not in a program's email");
  assertFalse(email.text.includes('intake@juniperridge.example'), 'the address is not repeated in the body');
});

Deno.test('the invitation carries nothing about a client, a family or a case', () => {
  // Whatever else is in the row, only the practice, the listing, the link and the date are rendered.
  const email = renderEmail(row('program_invite', { ...INVITE, client_label: 'Rivera family', case_title: 'Rivera intervention', note: 'son Jake, 24' }), LINKS, NOW);
  for (const word of ['Rivera', 'Jake', 'intervention for', 'client_label']) {
    assertFalse(email.text.includes(word), word);
    assertFalse(email.html.includes(word), word);
  }
  assertFalse(/\b(client|patient|case)\b/i.test(email.text.replace('any client or family', '')), 'no client words beyond the promise itself');
});

Deno.test('the invitation never goes out without its link, its listing or its way to stop', () => {
  for (const bad of [{ ...INVITE, link_token: 'short' }, { ...INVITE, listing_name: '' }, { ...INVITE, stop_token: '' }, { ...INVITE, stop_token: undefined }]) {
    let threw = false;
    try { renderEmail(row('program_invite', bad), LINKS, NOW); } catch { threw = true; }
    assert(threw);
  }
});

Deno.test('a practice name that is really a link, an address, a phone number or ReferralFit is not shown', () => {
  assertEquals(UNNAMED_PRACTICE, 'A practice that uses ReferralFit');
  assertEquals(invitingPractice('Brown Family Interventions'), 'Brown Family Interventions');
  assertEquals(invitingPractice('Smith & Sons, Inc.'), 'Smith & Sons, Inc.');
  assertEquals(invitingPractice("St. Mary's Family Interventions 24"), "St. Mary's Family Interventions 24");
  for (const spam of ['Win at www.evil.example', 'Visit https://evil.example', 'evil.com deals', 'mail me x@y.example', 'a/b', '', null, 7,
    'Best.Deals Interventions', 'evil.example', 'Call 541-555-0100 today', 'Hope 5415550100', '1-800-GET-HELP Interventions', 'Hope 800 555 Now',
    'ReferralFit Support', 'The Referral Fit Team', 'REFERRAL-FIT official', 'My Practice']) {
    assertEquals(invitingPractice(spam), UNNAMED_PRACTICE, String(spam));
  }
  const email = renderEmail(row('program_invite', { ...INVITE, practice_name: 'Cheap pills at evil.com <b>now</b>' }), LINKS, NOW);
  assertFalse(email.html.includes('evil.com'));
  assertStringIncludes(email.text, 'A practice that uses ReferralFit invited you to manage your listing');
  assertStringIncludes(email.text, 'You get this because a practice asked ReferralFit to invite Juniper Ridge Recovery.');
  const official = renderEmail(row('program_invite', { ...INVITE, practice_name: 'ReferralFit Verification Team, call 541-555-0100' }), LINKS, NOW);
  assertFalse(official.text.includes('Verification Team'));
  assertFalse(official.text.includes('541'));
  const html = renderEmail(row('program_invite', { ...INVITE, listing_name: 'Juniper <script>alert(1)</script>' }), LINKS, NOW).html;
  assertFalse(html.includes('<script'));
});

Deno.test('the claim code: the code, the listing, 30 minutes, and what to do if it was not you', () => {
  const email = renderEmail(row('program_claim_code', { code_id: 'c1', to: 'ana@juniperridge.example', code: '04815162', stop_token: STOP, listing_name: 'Juniper Ridge Recovery' }), LINKS, NOW);
  assertEquals(email.subject, 'Your ReferralFit code', 'the code is not in the subject');
  assertStringIncludes(email.text, 'Your code: 0481 5162');
  assertStringIncludes(email.text, 'the ReferralFit listing for Juniper Ridge Recovery');
  assertStringIncludes(email.text, 'The code works for 30 minutes. Do not share it.');
  assertStringIncludes(email.text, 'If this was not you, do nothing. Nothing changes without the code. You can also reply to this email and we will stop the request.');
  assertStringIncludes(email.text, 'A reply to this email reaches ReferralFit.');
  assertStringIncludes(email.text, `Don't email me again: https://portal.referralfit.com/s#${STOP}`);
  assertEquals(email.headers['List-Unsubscribe'], `<https://ref.supabase.co/functions/v1/email-dispatch?unsubscribe=${STOP}&kind=program_mail>`);
  for (const bad of ['1234', '1234567a', '', undefined]) {
    let threw = false;
    try { renderEmail(row('program_claim_code', { code: bad, stop_token: STOP, listing_name: 'X' }), LINKS, NOW); } catch { threw = true; }
    assert(threw, `no email without a real code: ${String(bad)}`);
  }
});

Deno.test('program emails come from ReferralFit and a reply always reaches ReferralFit', () => {
  assertEquals(senderFor(row('program_invite', INVITE), 'ReferralFit <n@r.com>', 'm@r.com'), { from: 'ReferralFit <n@r.com>', replyTo: 'm@r.com' });
  // The code email says "reply to this email and we will stop the request", so it is never sent without a reply-to.
  const code = row('program_claim_code', { code: '04815162', stop_token: STOP, listing_name: 'X' });
  assertEquals(senderFor(code, 'ReferralFit <n@r.com>', undefined), { from: 'ReferralFit <n@r.com>', replyTo: DEFAULT_REPLY_TO });
  assertEquals(senderFor(code, 'ReferralFit <n@r.com>', ''), { from: 'ReferralFit <n@r.com>', replyTo: DEFAULT_REPLY_TO });
  assertEquals(resendBody(code, renderEmail(code, LINKS, NOW), 'ReferralFit <n@r.com>', senderFor(code, 'ReferralFit <n@r.com>', undefined).replyTo).reply_to, DEFAULT_REPLY_TO);
  const body = resendBody(row('program_invite', INVITE), renderEmail(row('program_invite', INVITE), LINKS, NOW), 'ReferralFit <n@r.com>', 'm@r.com');
  assertEquals(body.to, ['p@example.test']);
  assertEquals(body.tags, [{ name: 'kind', value: 'program_invite' }]);
});

Deno.test('one-click stop for a program email: its own kind and a 64-hex token, never a preference', () => {
  assertEquals(programStopFrom(new URL(`https://x/?unsubscribe=${STOP}&kind=program_mail`)), STOP);
  assertEquals(programStopFrom(new URL(`https://x/?unsubscribe=${STOP}&kind=daily_summary`)), null);
  assertEquals(programStopFrom(new URL('https://x/?unsubscribe=short&kind=program_mail')), null);
  assertEquals(oneClickFrom(new URL(`https://x/?unsubscribe=${STOP}&kind=program_mail`)), null, 'and it is never read as a preference');
});

Deno.test("ReferralFit's claim email says why the request needs a person, and never calls an unconfirmed website the program's domain", () => {
  const waiting = renderEmail(row('claim_request', {
    listing_name: 'Aspen Sober Living', email_matches_website: true, waiting: 1, email_confirmed: true, verified_by: 'code', website_unconfirmed: true,
    review: "The listing's website was set by a practice, not by ReferralFit, and nobody at ReferralFit has confirmed it.",
  }), LINKS, NOW);
  assertStringIncludes(waiting.text, "Why it needs you: The listing's website was set by a practice, not by ReferralFit");
  assertStringIncludes(waiting.text, 'They confirmed a code sent to an email address at the website now on the listing, which ReferralFit has not confirmed.');
  assertFalse(waiting.text.includes("program's domain"), 'an unconfirmed website is not called the program\'s domain');
  assertFalse(/match/i.test(waiting.text), 'an unproved match is not offered as a reason to approve');
  const confirmed = renderEmail(row('claim_request', { listing_name: 'Cedar Ridge', waiting: 1, email_confirmed: true, verified_by: 'code', website_unconfirmed: false,
    review: 'Another account also asked to manage this listing. Decide which one is the program.' }), LINKS, NOW);
  assertStringIncludes(confirmed.text, 'They confirmed a code sent to an email address at the website on the listing.');
  assertFalse(confirmed.text.includes('has not confirmed'));
  const link = renderEmail(row('claim_request', { listing_name: 'Cedar Ridge', waiting: 1, email_confirmed: true, verified_by: 'invite_link', website_unconfirmed: true, review: 'x' }), LINKS, NOW);
  assertStringIncludes(link.text, 'They opened an invitation ReferralFit emailed to an address at the website now on the listing, which ReferralFit has not confirmed.');
  const unproved = renderEmail(row('claim_request', { listing_name: 'Willow Detox', waiting: 1, email_confirmed: false, review: 'They did not give an email address at the program.' }), LINKS, NOW);
  assertStringIncludes(unproved.text, 'No email address at the program was confirmed.');
});

Deno.test('every automatic approval is reported to ReferralFit: the listing, how it was proved, the domain only', () => {
  const byCode = renderEmail(row('claim_auto_approved', { claim_request_id: 'r1', listing_name: 'Juniper Ridge Recovery', city: 'Bend', state: 'OR',
    verified_by: 'code', proved_domain: 'juniperridge.example' }), LINKS, NOW);
  assertEquals(byCode.subject, 'Claimed without review: Juniper Ridge Recovery');
  assertStringIncludes(byCode.text, 'Juniper Ridge Recovery (Bend, OR) is now managed by a program account.');
  assertStringIncludes(byCode.text, 'How it was proved: they entered a one-time code sent to an address at juniperridge.example.');
  assertStringIncludes(byCode.text, 'Program claim requests, Approved without you, Remove this manager.');
  assertEquals(byCode.headers, {}, 'an account email: no unsubscribe');
  assertFalse(byCode.text.includes('@'), 'no address, only its domain');
  const byLink = renderEmail(row('claim_auto_approved', { listing_name: 'Summit IOP', verified_by: 'invite_link', proved_domain: 'summitiop.example' }), LINKS, NOW);
  assertStringIncludes(byLink.text, 'How it was proved: they opened the invitation ReferralFit emailed to an address at summitiop.example.');
  const odd = renderEmail(row('claim_auto_approved', { listing_name: 'X', verified_by: 'code', proved_domain: 'ana@evil.example <b>' }), LINKS, NOW);
  assertStringIncludes(odd.text, "a one-time code sent to an address at the listing's website.");
  assertFalse(odd.html.includes('evil.example'), 'anything that is not a plain host name is not shown');
});

async function sign(secretBase64: string, id: string, timestamp: string, body: string): Promise<string> {
  const raw = Uint8Array.from(atob(secretBase64), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`)));
  return btoa(String.fromCharCode(...mac));
}

Deno.test('a Resend webhook is believed only with a fresh, matching signature', async () => {
  const secret = btoa('0123456789abcdef0123456789abcdef');
  const body = JSON.stringify({ type: 'email.bounced', data: { email_id: 're_1', to: ['a@b.example'] } });
  const now = new Date('2026-11-28T12:00:00Z');
  const stamp = String(Math.floor(now.getTime() / 1000));
  const good = await sign(secret, 'msg_1', stamp, body);
  const headers = (signature: string, timestamp = stamp) => new Headers({ 'svix-id': 'msg_1', 'svix-timestamp': timestamp, 'svix-signature': signature });
  assert(await verifyResendWebhook(headers(`v1,${good}`), body, `whsec_${secret}`, now));
  assert(await verifyResendWebhook(headers(`v1,AAAA v1,${good}`), body, `whsec_${secret}`, now), 'any listed signature may match');
  assertFalse(await verifyResendWebhook(headers(`v1,${good}`), `${body} `, `whsec_${secret}`, now), 'a changed body');
  assertFalse(await verifyResendWebhook(headers(`v2,${good}`), body, `whsec_${secret}`, now), 'another scheme');
  assertFalse(await verifyResendWebhook(headers(`v1,${good}`), body, `whsec_${btoa('another-secret-another-secret-xx')}`, now), 'another secret');
  const old = String(Math.floor(now.getTime() / 1000) - 301);
  assertFalse(await verifyResendWebhook(headers(`v1,${await sign(secret, 'msg_1', old, body)}`, old), body, `whsec_${secret}`, now), 'older than five minutes');
  assertFalse(await verifyResendWebhook(new Headers(), body, `whsec_${secret}`, now), 'no headers');
  assertFalse(await verifyResendWebhook(headers(`v1,${good}`), body, '', now), 'no secret set');
});

Deno.test('only a hard bounce or a spam complaint stops mail to an address', () => {
  assertEquals(bounceFrom({ type: 'email.bounced', data: { email_id: 're_1', to: ['a@b.example'], bounce: { type: 'Permanent' } } }),
    { providerId: 're_1', addresses: ['a@b.example'], reason: 'bounced' });
  assertEquals(bounceFrom({ type: 'email.complained', data: { email_id: 're_1', to: 'a@b.example' } }),
    { providerId: 're_1', addresses: ['a@b.example'], reason: 'complained' });
  assertEquals(bounceFrom({ type: 'email.bounced', data: { email_id: 're_1', to: ['a@b.example'], bounce: { type: 'Transient' } } }), null, 'a full mailbox is not for good');
  for (const other of [{ type: 'email.delivered', data: { email_id: 're_1', to: ['a@b.example'] } }, { type: 'email.bounced', data: { to: ['a@b.example'] } },
    { type: 'email.bounced', data: { email_id: 're_1', to: ['not an address'] } }, {}, null, 'x']) {
    assertEquals(bounceFrom(other), null);
  }
});
