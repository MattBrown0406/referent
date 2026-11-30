// Pure helpers for claiming a listing in the center portal
// (migration 20261108150000_claim_requests.sql).
//
// Two ways in, both on the signed-in "Claim your listing" screen:
//   * a claim code from ReferralFit; its invite link is /claim#<code>, which
//     fills the code in (kept for this tab while the program signs up);
//   * a claim request: find the program, ask, and ReferralFit approves.

export const CLAIM_CODE_STORAGE_KEY = 'referralfit-claim-code';

/** The claim code in a /claim link, or null. Codes are 8 to 32 lower-case letters and digits. */
export function claimCodeFromLocation(pathname: string, hash: string): string | null {
  if (!/^\/claim\/?$/.test(pathname)) return null;
  const code = hash.replace(/^#/, '').trim().toLowerCase();
  return /^[0-9a-z]{8,32}$/.test(code) ? code : null;
}

export type ClaimRequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

export type MyClaimRequest = {
  id: string;
  listingName: string;
  status: ClaimRequestStatus;
  decisionNote: string;
  createdAt: string;
};

const STATUSES: ClaimRequestStatus[] = ['pending', 'approved', 'declined', 'cancelled'];

export function toMyClaimRequest(row: Record<string, unknown> | null | undefined): MyClaimRequest | null {
  if (!row || typeof row.id !== 'string' || !STATUSES.includes(row.status as ClaimRequestStatus)) return null;
  return {
    id: row.id,
    listingName: typeof row.listing_name === 'string' && row.listing_name ? row.listing_name : 'your program',
    status: row.status as ClaimRequestStatus,
    decisionNote: typeof row.decision_note === 'string' ? row.decision_note : '',
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
  };
}

export type ClaimableListing = {
  id: string;
  name: string;
  place: string;
  website: string;
  claimed: boolean;
};

export function toClaimableListing(row: Record<string, unknown>): ClaimableListing | null {
  if (typeof row.id !== 'string') return null;
  return {
    id: row.id,
    name: typeof row.listing_name === 'string' && row.listing_name ? row.listing_name : 'Unnamed program',
    place: [row.city, row.state].filter((part) => typeof part === 'string' && part).join(', '),
    website: typeof row.website === 'string' ? row.website : '',
    claimed: row.claimed === true,
  };
}

/** A search worth sending: two characters or more. */
export function searchable(query: string): boolean {
  return query.trim().length >= 2;
}

/** The request form is ready to send: a name is required, the rest is optional. */
export function requestReady(form: { name: string }): boolean {
  return form.name.trim().length > 0;
}

// ─── Invitations and confirming by email (migration 20261128130000) ─────────
//
// A third way in: a practice invites the program (/i#<token>, the token in
// the fragment like every private link here). The link only says who invited
// the program and which listing; it gives no right to it. A program proves it
// is the program with a one-time code sent to an address at the domain of the
// listing's website (or by opening an invitation ReferralFit emailed to such
// an address). Whatever cannot be confirmed that way waits for ReferralFit.

export const INVITE_TOKEN_STORAGE_KEY = 'referralfit-program-invite';

/** The token in an /i link, or null. */
export function inviteTokenFromLocation(pathname: string, hash: string): string | null {
  if (!/^\/i\/?$/.test(pathname)) return null;
  const token = hash.replace(/^#/, '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(token) ? token : null;
}

/** open: can be claimed now. pending: ReferralFit is still reviewing the listing. */
export type InviteStatus = 'open' | 'claimed' | 'pending' | 'unavailable';

export type ProgramInvite = {
  listingId: string;
  listingName: string;
  place: string;
  website: string;
  practiceName: string;
  status: InviteStatus;
  expiresAt: string;
};

const INVITE_STATUSES: InviteStatus[] = ['open', 'claimed', 'pending', 'unavailable'];

export function toProgramInvite(row: Record<string, unknown> | null | undefined): ProgramInvite | null {
  if (!row || typeof row.listing_id !== 'string' || typeof row.listing_name !== 'string' || !row.listing_name) return null;
  return {
    listingId: row.listing_id,
    listingName: row.listing_name,
    place: [row.city, row.state].filter((part) => typeof part === 'string' && part).join(', '),
    website: typeof row.website === 'string' ? row.website : '',
    practiceName: typeof row.practice_name === 'string' && row.practice_name ? row.practice_name : 'A practice that uses ReferralFit',
    status: INVITE_STATUSES.includes(row.status as InviteStatus) ? row.status as InviteStatus : 'unavailable',
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : '',
  };
}

export function inviteHeadline(invite: ProgramInvite): string {
  return `${invite.practiceName} invited you to manage the ReferralFit listing for ${invite.listingName}`;
}

/** What the invitation page says when the listing cannot be claimed right now, or ''. */
export function inviteStatusNote(invite: ProgramInvite): string {
  if (invite.status === 'claimed') return `${invite.listingName} is already managed by an account at the program. Sign in with that account, or ask ReferralFit for help.`;
  if (invite.status === 'pending') return `ReferralFit is still reviewing the listing for ${invite.listingName}. It is usually live within one business day. Create your account now, then open this link again.`;
  if (invite.status === 'unavailable') return `The listing for ${invite.listingName} is not live right now. You can search for your program below.`;
  return '';
}

// Domains that never prove a person works at a program. The same list, in
// the same order, as public.program_claim_denied_domains() in the migration
// (scripts/program-invite-test.mjs compares them). The server decides; this
// copy only lets the form say so before sending.
export const CLAIM_DENIED_DOMAINS = [
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com',
  'rocketmail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me',
  'gmx.com', 'gmx.net', 'mail.com', 'zoho.com', 'zohomail.com', 'yandex.com', 'fastmail.com', 'hey.com',
  'tutanota.com', 'tuta.io', 'duck.com', 'hushmail.com',
  'comcast.net', 'att.net', 'verizon.net', 'sbcglobal.net', 'bellsouth.net', 'cox.net', 'charter.net',
  'spectrum.net', 'earthlink.net', 'frontier.com', 'centurylink.net', 'optonline.net', 'juno.com', 'netzero.net',
  'wixsite.com', 'wix.com', 'squarespace.com', 'godaddysites.com', 'godaddy.com', 'weebly.com', 'wordpress.com',
  'blogspot.com', 'webflow.io', 'carrd.co', 'site123.me', 'strikingly.com', 'mystrikingly.com', 'jimdofree.com',
  'jimdosite.com', 'webnode.com', 'webnode.page', 'square.site', 'business.site', 'google.com', 'github.io',
  'netlify.app', 'vercel.app', 'pages.dev', 'herokuapp.com', 'myshopify.com', 'hubspotpagebuilder.com',
  'linktr.ee', 'bit.ly', 'tinyurl.com', 'facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'linkedin.com',
  'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'yelp.com', 'psychologytoday.com', 'rehabs.com',
  'recovery.com', 'findtreatment.gov', 'samhsa.gov', 'apple.com', 'microsoft.com', 'referralfit.com',
];

const SECOND_LEVELS = ['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'or', 'ne', 'go', 'gob', 'nom', 'sch', 'ltd', 'plc'];

/** The domain of a well-formed address, lower case, or ''. Mirrors public.program_email_domain. */
export function emailDomain(email: string): string {
  const value = email.trim().toLowerCase();
  return value.length <= 254 && /^[^@\s"<>,;]+@[^@\s"<>,;]+\.[^@\s"<>,;]+$/.test(value) ? value.split('@')[1] : '';
}

/** The host of a website as typed ('https://www.example.com/x' -> 'example.com'). Mirrors public.directory_website_domain. */
export function websiteHost(website: string): string {
  return website.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split('/')[0].split('?')[0].split('#')[0]
    .replace(/:[0-9]*$/, '').replace(/^www\./, '');
}

/** The last two labels of a host, or three under a country code with a generic second level. Mirrors public.program_registrable_domain. */
export function registrableDomain(host: string): string {
  const value = host.trim().toLowerCase();
  const parts = value.split('.');
  const n = parts.length;
  if (n < 2 || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(value) || !/^[a-z]{2,}$/.test(parts[n - 1])) return '';
  if (parts[n - 1].length === 2 && SECOND_LEVELS.includes(parts[n - 2])) return n >= 3 ? parts.slice(n - 3).join('.') : '';
  return parts.slice(n - 2).join('.');
}

/**
 * Mirrors public.program_domain_denied: not a plain host name, on the list,
 * a government, school or military site, or a United States state or
 * locality name (anything at or under a two-letter state label, such as
 * state.mn.us, k12.or.us and portland.or.us, and the reserved fed, nsn, dni,
 * isa and kids).
 */
export function domainDenied(host: string): boolean {
  const value = host.trim().toLowerCase();
  const registrable = registrableDomain(value);
  return registrable === '' || CLAIM_DENIED_DOMAINS.includes(registrable) || CLAIM_DENIED_DOMAINS.includes(value)
    || /\.(gov|edu|mil)(\.[a-z]{2})?$/.test(value) || /^([^.]+\.)*([a-z]{2}|fed|nsn|dni|isa|kids)\.us$/.test(value);
}

/**
 * A website that is a page on a larger site: a path or a query follows the
 * host. Mirrors public.program_website_is_page.
 */
export function websiteIsPage(website: string): boolean {
  const rest = website.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^[^/?#]*/, '').split('#')[0].replace(/^\/+/, '');
  return rest !== '' && rest !== '?';
}

/** The address's domain is the website's own host or under it. Mirrors public.program_email_at_website. */
export function emailAtWebsite(domain: string, host: string): boolean {
  const d = domain.trim().toLowerCase();
  const h = host.trim().toLowerCase();
  return d !== '' && h !== '' && (d === h || d.endsWith(`.${h}`));
}

/**
 * A word of advice under the work email field, or ''. Never blocks sending:
 * a request that cannot be confirmed by email still goes to ReferralFit.
 */
export function workEmailHint(email: string, website: string): string {
  const value = email.trim();
  if (!value) return 'Leave this empty and ReferralFit reviews your request by hand, usually within one business day.';
  const domain = emailDomain(value);
  if (!domain) return 'Check the email address.';
  if (domainDenied(domain)) return 'That is a personal or shared email address, so ReferralFit will review your request by hand. To be approved right away, use your address at your program.';
  const host = websiteHost(website);
  if (host && websiteIsPage(website)) return 'The website on the listing is a page on a larger site, so ReferralFit will review your request by hand.';
  if (host && !domainDenied(host) && !emailAtWebsite(domain, host)) {
    return `That address is not at ${host}, the website on the listing, so ReferralFit will review your request by hand.`;
  }
  return '';
}

/** What a program reads when its request waits for ReferralFit. */
export function reviewMessage(reason: string): string {
  const lead = 'We could not verify automatically: ReferralFit will review your request, usually within one business day, and email you.';
  const why: Record<string, string> = {
    no_work_email: 'To be approved right away, enter your email address at your program below.',
    free_mail: 'A personal or shared email address cannot show that you work at the program. If you have an address at your program, enter it below.',
    domain_mismatch: 'That address is not at the website on your program\'s listing. If you have one that is, enter it below.',
    no_website: 'The listing has no website to check your email against.',
    shared_website: 'The listing\'s website is on a shared site, so an email address cannot show that you work at the program.',
    website_page: 'The listing\'s website is a page on a larger site, so an email address cannot show that you work at the program.',
    website_unconfirmed: 'ReferralFit has not yet checked the website on the listing, so it checks it first.',
    website_confirmed: 'ReferralFit has checked the website on the listing and is looking at your request.',
    auto_claims_off: 'ReferralFit approves every request for this listing by hand.',
    workspace_claim_waiting: 'Someone else also asked to manage this listing, so ReferralFit decides.',
    other_request_waiting: 'Someone else also asked to manage this listing, so ReferralFit decides.',
    already_claimed: 'Another account manages this listing now.',
    already_manages: 'This account already manages another listing.',
    address_opted_out: 'We could not send a code to that address. Use another address at your program.',
    too_many_codes: 'Too many codes were sent today, so no code was sent.',
    code_bounced: 'A code we sent for this request could not be delivered, so no more codes are sent.',
    listing_unavailable: 'The listing is not live right now.',
  };
  return why[reason] ? `${lead} ${why[reason]}` : lead;
}

/** Reasons a different address at the program could still fix. website_confirmed: no code went while the website was unchecked, and now one can. */
export function canRetryWithEmail(reason: string): boolean {
  return ['', 'no_work_email', 'free_mail', 'domain_mismatch', 'address_opted_out', 'code_not_confirmed', 'website_confirmed'].includes(reason);
}

export type ClaimOutcome =
  | { outcome: 'approved' }
  | { outcome: 'code_sent'; sentTo: string; expiresAt: string }
  | { outcome: 'review'; reason: string; kept: boolean };

/** The answer of start_program_claim and program_claim_send_code. */
export function toClaimOutcome(data: unknown): ClaimOutcome | null {
  const row = data && typeof data === 'object' ? data as Record<string, unknown> : null;
  if (!row) return null;
  if (row.outcome === 'approved') return { outcome: 'approved' };
  if (row.outcome === 'code_sent') {
    return { outcome: 'code_sent', sentTo: typeof row.sent_to === 'string' ? row.sent_to : '', expiresAt: typeof row.expires_at === 'string' ? row.expires_at : '' };
  }
  if (row.outcome === 'review') return { outcome: 'review', reason: typeof row.reason === 'string' ? row.reason : '', kept: row.kept === true };
  return null;
}

export type CodeOutcome =
  | { outcome: 'approved' }
  | { outcome: 'wrong'; triesLeft: number }
  | { outcome: 'locked' }
  | { outcome: 'expired' }
  | { outcome: 'review'; reason: string };

/** The answer of program_claim_check_code. */
export function toCodeOutcome(data: unknown): CodeOutcome | null {
  const row = data && typeof data === 'object' ? data as Record<string, unknown> : null;
  if (!row) return null;
  if (row.outcome === 'approved' || row.outcome === 'locked' || row.outcome === 'expired') return { outcome: row.outcome };
  if (row.outcome === 'wrong') return { outcome: 'wrong', triesLeft: typeof row.tries_left === 'number' ? Math.max(0, row.tries_left) : 0 };
  if (row.outcome === 'review') return { outcome: 'review', reason: typeof row.reason === 'string' ? row.reason : '' };
  return null;
}

export function codeMessage(result: CodeOutcome): string {
  if (result.outcome === 'wrong') return `That code is not right. ${result.triesLeft === 1 ? '1 try' : `${result.triesLeft} tries`} left.`;
  if (result.outcome === 'locked') return 'Too many tries with that code. Send a new code.';
  if (result.outcome === 'expired') return 'That code is no longer good. Send a new code.';
  return '';
}

/** The digits of a typed code ("1234 5678" is fine), at most eight. */
export function cleanCode(input: string): string {
  return input.replace(/[^0-9]/g, '').slice(0, 8);
}

export function codeReady(input: string): boolean {
  return cleanCode(input).length === 8;
}

export type ClaimProgress = MyClaimRequest & {
  listingId: string;
  reviewReason: string;
  emailConfirmed: boolean;
  code: { sentTo: string; expiresAt: string; triesLeft: number } | null;
};

/** The answer of my_program_claim_progress, or null when there is no request. */
export function toClaimProgress(data: unknown): ClaimProgress | null {
  const row = data && typeof data === 'object' ? data as Record<string, unknown> : null;
  const base = toMyClaimRequest(row);
  if (!row || !base) return null;
  const code = row.code && typeof row.code === 'object' ? row.code as Record<string, unknown> : null;
  return {
    ...base,
    listingId: typeof row.listing_id === 'string' ? row.listing_id : '',
    reviewReason: typeof row.review_reason === 'string' ? row.review_reason : '',
    emailConfirmed: row.email_confirmed === true,
    code: code && typeof code.sent_to === 'string'
      ? { sentTo: code.sent_to, expiresAt: typeof code.expires_at === 'string' ? code.expires_at : '', triesLeft: typeof code.tries_left === 'number' ? code.tries_left : 0 }
      : null,
  };
}

/** The 64-hex token of an /s ("do not email me again") link, or null. */
export function stopTokenFrom(hash: string): string | null {
  const token = hash.replace(/^#/, '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(token) ? token : null;
}

/** Why a new code was not sent, when the request itself stays as it was. */
export function noCodeMessage(reason: string): string {
  if (reason === 'free_mail') return 'No code was sent: that is a personal or shared email address. Use your address at your program.';
  if (reason === 'domain_mismatch') return 'No code was sent: that address is not at the website on your program\'s listing.';
  if (reason === 'no_work_email') return 'Enter your email address at your program.';
  return 'No code can be sent for this listing. ReferralFit will review your request.';
}

/** The work email to start the form with: the account's own, unless it is a personal one. */
export function startingWorkEmail(accountEmail: string): string {
  const domain = emailDomain(accountEmail);
  return domain && !domainDenied(domain) ? accountEmail.trim() : '';
}
