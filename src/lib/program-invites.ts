// Inviting a partner program to claim its directory listing
// (docs/PROGRAM_INVITES.md, migration 20261128130000_program_invites.sql).
//
// Pure rules only: what the partner page says about the program's listing,
// what an invitation says, and when one can go out. No network here
// (program-invites-api.ts makes the calls), so all of it is unit-tested.
//
// What an invitation may carry: the practice's name, the program's own
// listing name, and what claiming gives the program. Never anything about a
// client, a family or a case. The server writes the email
// (supabase/functions/email-dispatch/email.ts); the preview below quotes it
// and scripts/program-invite-test.mjs holds the two together. Nothing here
// touches matching or ranking.

import type { PartnerType } from '../data';

export const PROGRAM_PORTAL_URL = 'https://portal.referralfit.com';

/** Where the partner's program stands in the shared directory. */
export type InviteListing = 'none' | 'pending' | 'archived' | 'unclaimed' | 'claimed';

/**
 * Whether ReferralFit can email the program for this practice right now:
 *   ok                   yes
 *   no_email             the partner has no email address
 *   not_program_address  the address is neither the one on the listing nor at the listing's website
 *   opted_out            the address asked not to get email from ReferralFit, or bounced
 *   wait                 this practice emailed them in the last 30 days (nextEmailAt)
 *   not_live             the listing is not live and unclaimed
 */
export type InviteEmail = 'ok' | 'no_email' | 'not_program_address' | 'opted_out' | 'wait' | 'not_live';

export type ProgramInviteState = {
  isProgram: boolean;
  /** This practice's name as the program will read it (the server's own wording). */
  practiceName: string;
  listing: InviteListing;
  listingName: string;
  /** When the program last confirmed its beds. Only for a claimed listing. */
  bedsUpdatedAt: string | null;
  /** This practice's last emailed invitation, and how its email fared. */
  emailedAt: string | null;
  emailDelivery: 'waiting' | 'sent' | 'failed' | null;
  /** This practice's last invitation link. */
  linkAt: string | null;
  email: InviteEmail;
  nextEmailAt: string | null;
};

type Row = Record<string, unknown>;

const LISTINGS: InviteListing[] = ['none', 'pending', 'archived', 'unclaimed', 'claimed'];
const EMAILS: InviteEmail[] = ['ok', 'no_email', 'not_program_address', 'opted_out', 'wait', 'not_live'];
const DELIVERIES = ['waiting', 'sent', 'failed'] as const;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const time = (value: unknown): string | null => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null);

/** The answer of program_invite_state, or null when it is not one. */
export function mapInviteState(row: Row | null | undefined): ProgramInviteState | null {
  if (!row || !LISTINGS.includes(row.listing as InviteListing)) return null;
  return {
    isProgram: row.is_program === true,
    practiceName: invitingPracticeName(text(row.practice_name)),
    listing: row.listing as InviteListing,
    listingName: text(row.listing_name),
    bedsUpdatedAt: time(row.beds_updated_at),
    emailedAt: time(row.emailed_at),
    emailDelivery: DELIVERIES.includes(row.email_delivery as typeof DELIVERIES[number]) ? row.email_delivery as typeof DELIVERIES[number] : null,
    linkAt: time(row.link_at),
    // An answer this build does not know reads as "not now", never as "ok".
    email: EMAILS.includes(row.email as InviteEmail) ? row.email as InviteEmail : 'not_live',
    nextEmailAt: time(row.next_email_at),
  };
}

/**
 * A treatment program, as the server's listing_is_program has it: it has a
 * type, and not only Interventionist or Therapist. Professionals keep their
 * own workspace profile and are never invited to claim.
 */
export function partnerIsProgram(types: readonly (PartnerType | string)[] | undefined): boolean {
  const list = types || [];
  return list.length > 0 && !list.every((type) => type === 'Interventionist' || type === 'Therapist');
}

/** "today", "yesterday", "9 days ago". */
export function daysAgo(iso: string, now: Date = new Date()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  const days = Math.floor((now.getTime() - then) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

/** "November 28" (this year) or "November 28, 2025". */
export function inviteDate(iso: string | null, now: Date = new Date()): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  return at.toLocaleDateString('en-US', at.getFullYear() === now.getFullYear()
    ? { month: 'long', day: 'numeric' }
    : { month: 'long', day: 'numeric', year: 'numeric' });
}

/** The badge and the sentence under it. */
export function listingStatus(state: ProgramInviteState, now: Date = new Date()): { badge: string; detail: string } {
  switch (state.listing) {
    case 'none':
      return {
        badge: 'Not in the shared directory',
        detail: 'Submit this partner to the shared directory first (below). Once it is sent for review, you can invite the program to claim its listing.',
      };
    case 'pending':
      return {
        badge: 'Listing under review',
        detail: 'ReferralFit is reviewing this listing. You can send the program an invitation link now. Email invitations start once it is approved.',
      };
    case 'archived':
      return { badge: 'Not currently listed', detail: 'This directory listing is not active, so there is nothing to claim right now.' };
    case 'claimed':
      return {
        badge: 'Claimed by the program',
        detail: state.bedsUpdatedAt
          ? `The program keeps this listing current. Beds confirmed ${daysAgo(state.bedsUpdatedAt, now)}.`
          : 'The program keeps this listing current. It has not confirmed its beds yet.',
      };
    default:
      return {
        badge: 'Not claimed yet',
        detail: 'Nobody at the program keeps this listing current yet. Invite them: it is free for programs, and you see their open beds once they confirm them.',
      };
  }
}

/** A link or an email can go out: a program whose listing is unclaimed or under review. */
export function canInvite(state: ProgramInviteState): boolean {
  return state.isProgram && (state.listing === 'unclaimed' || state.listing === 'pending');
}

/** ReferralFit can email the invitation now. */
export function canEmailInvite(state: ProgramInviteState): boolean {
  return canInvite(state) && state.listing === 'unclaimed' && state.email === 'ok';
}

/** Why the email is not offered, or '' (also '' when it is offered). */
export function emailBlockedReason(state: ProgramInviteState, now: Date = new Date()): string {
  if (!canInvite(state) || state.listing !== 'unclaimed') return '';
  switch (state.email) {
    case 'no_email':
      return 'No email address on file for this partner. Send them the link yourself, or add their address in Edit.';
    case 'not_program_address':
      return 'ReferralFit emails a program only at the address on its listing or at its own website. Send them the link yourself.';
    case 'opted_out':
      return 'This address does not take email from ReferralFit. You can still send them the link yourself.';
    case 'wait': {
      const after = inviteDate(state.nextEmailAt, now);
      return after ? `You can email them again after ${after}. You can send the link any time.` : 'You emailed them not long ago. You can send the link any time.';
    }
    default:
      return '';
  }
}

/** What happened to this practice's invitations so far, or ''. */
export function inviteHistory(state: ProgramInviteState, now: Date = new Date()): string {
  if (state.listing === 'claimed') return state.emailedAt || state.linkAt ? 'They claimed it after your invitation.' : '';
  const lines: string[] = [];
  if (state.emailedAt) {
    const on = inviteDate(state.emailedAt, now);
    if (state.emailDelivery === 'failed') lines.push(`The email of ${on} could not be delivered. Check the address in Edit, or send the link yourself.`);
    else if (state.emailDelivery === 'waiting') lines.push('The invitation email is on its way.');
    else lines.push(`Invited by email on ${on}.`);
  }
  if (state.linkAt && (!state.emailedAt || Date.parse(state.linkAt) > Date.parse(state.emailedAt))) {
    lines.push(`You made an invitation link on ${inviteDate(state.linkAt, now)}.`);
  }
  return lines.join(' ');
}

/** The practice's name as a program reads it (the server does the same). */
export function invitingPracticeName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 80);
  return !clean || clean.toLowerCase() === 'my practice' || /https?:|www\.|@|\.(com|net|org|io|co)\b|\//i.test(clean)
    ? 'A practice on ReferralFit'
    : clean;
}

// The sentences of the invitation email a practice is shown before it goes.
// Each must appear in the email's own template (email.ts), with the names in.
export const INVITE_EMAIL_SENTENCES = [
  '${practice} invited you to manage your listing',
  '${listing} is listed on ReferralFit, the directory interventionists and other practices use to find the right program for a family.',
  '${practice} works with you and asked us to invite you. Claim your listing to keep your open beds, levels of care, insurance and admissions contacts current. Practices see them when they look for a placement.',
  'It is free. Programs cannot pay for placement or ranking on ReferralFit.',
] as const;

function fill(sentence: string, practice: string, listing: string): string {
  return sentence.replace(/\$\{practice\}/g, practice).replace(/\$\{listing\}/g, listing);
}

/** The confirmation a practice reads before ReferralFit emails the program: exactly what is sent, and to whom. */
export function inviteConfirm(practiceName: string, listingName: string, email: string): { title: string; body: string } {
  const practice = invitingPracticeName(practiceName);
  const listing = listingName.trim() || 'your program';
  return {
    title: `Email this invitation to ${listing}?`,
    body: [
      `To: ${email.trim()}`,
      '',
      ...INVITE_EMAIL_SENTENCES.map((sentence) => fill(sentence, practice, listing)),
      '',
      'It has a button to claim the listing and a link to stop these emails. It names your practice and their listing, and says nothing about any client or family.',
    ].join('\n'),
  };
}

/** The portal link of an invitation (the token stays in the fragment), or null. */
export function inviteLink(token: unknown): string | null {
  return typeof token === 'string' && /^[0-9a-f]{64}$/.test(token) ? `${PROGRAM_PORTAL_URL}/i#${token}` : null;
}

/** The message a practice sends itself (a text, its own email) with the link. */
export function inviteLinkMessage(practiceName: string, listingName: string, link: string): string {
  const practice = invitingPracticeName(practiceName);
  const from = practice === 'A practice on ReferralFit' ? 'We use' : `${practice} uses`;
  return [
    `${from} ReferralFit to find the right program for each family, and ${listingName.trim() || 'your program'} is listed there.`,
    'Claim your listing to keep your open beds, levels of care, insurance and admissions contacts current. It is free, and programs cannot pay for placement.',
    link,
  ].join('\n\n');
}
