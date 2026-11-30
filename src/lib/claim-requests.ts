import { friendlyStoreError, StoreError } from './errors';
import { supabase } from './supabase';

// How a program comes to manage its directory listing, from ReferralFit's
// side (platform admins only; every RPC re-checks that on the server):
//   * claim requests (migration 20261108150000): a program signs up in the
//     portal, finds its listing and asks; the admin approves or declines in
//     Workspace > Program claim requests. Since 20261128130000 a request
//     that proves an email address at the program's own domain is approved
//     without the admin; each request still waiting says why it needs a
//     person (docs/PROGRAM_INVITES.md). The same screen has the staff
//     actions: "Website confirmed" (a website a practice set never approves
//     a claim until staff confirm it), "Remove this manager" (undo a claim,
//     which also turns automatic claims off for that listing) and "Allow
//     automatic claims again";
//   * a claim code (create_center_claim_code): the admin issues one from the
//     listing's Directory card and sends the program a link that opens the
//     portal with the code filled in.

export const PROGRAM_PORTAL_URL = 'https://portal.referralfit.com';

export type ProgramClaimRequest = {
  id: string;
  globalPartnerId: string;
  listingName: string;
  place: string;
  website: string;
  listingPhone: string;
  listingClaimed: boolean;
  /** The account's sign-in email. Not confirmed: it proves nothing, and is shown for contact only. */
  requesterEmail: string;
  contactName: string;
  contactRole: string;
  contactPhone: string;
  note: string;
  createdAt: string;
  /** Why it was not approved automatically, in plain words ('' from an older server). */
  reviewLabel: string;
  reviewReason: string;
  /** The address at the program they proved with a code, or '@domain' for an emailed invitation link ('' when nothing was proved). */
  verifiedEmail: string;
  /** How it was proved: 'code', 'invite_link', or '' (nothing proved). */
  verifiedBy: '' | 'code' | 'invite_link';
  /** The website on the listing was set by a practice and ReferralFit has not confirmed it. */
  websiteUnconfirmed: boolean;
  /** Automatic claims are off for this listing. */
  autoClaimsOff: boolean;
  /** The practice whose invitation brought them ('' when none did). */
  invitedBy: string;
};

type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function mapClaimRequest(row: Row): ProgramClaimRequest {
  return {
    id: text(row.id),
    globalPartnerId: text(row.global_partner_id),
    listingName: text(row.listing_name) || 'A program',
    place: [text(row.city), text(row.state)].filter(Boolean).join(', '),
    website: text(row.website),
    listingPhone: text(row.listing_phone),
    listingClaimed: row.listing_claimed === true,
    requesterEmail: text(row.requester_email),
    contactName: text(row.contact_name),
    contactRole: text(row.contact_role),
    contactPhone: text(row.contact_phone),
    note: text(row.note),
    createdAt: text(row.created_at),
    reviewLabel: text(row.review_label),
    reviewReason: text(row.review_reason),
    verifiedEmail: text(row.verified_email),
    verifiedBy: row.verified_by === 'code' || row.verified_by === 'invite_link' ? row.verified_by : '',
    websiteUnconfirmed: row.website_unconfirmed === true,
    autoClaimsOff: row.auto_claims_off === true,
    invitedBy: text(row.invited_by),
  };
}

/** The server does not have the claim-request migration yet. */
export function isMissingClaimRequests(error: { code?: string } | null | undefined): boolean {
  const code = error?.code;
  return code === 'PGRST202' || code === '42883' || code === '42P01';
}

/** Waiting requests, oldest first; null on a server without the feature. */
export async function fetchProgramClaimRequests(): Promise<ProgramClaimRequest[] | null> {
  const { data, error, status } = await supabase.rpc('list_program_claim_requests');
  if (isMissingClaimRequests(error)) return null;
  if (error) throw friendlyStoreError(error, status, 'Could not load claim requests.');
  return (Array.isArray(data) ? data : []).map((row) => mapClaimRequest(row as Row));
}

export async function decideProgramClaimRequest(id: string, approve: boolean, note: string): Promise<'approved' | 'declined'> {
  const { data, error, status } = await supabase.rpc('decide_program_claim_request', { p_id: id, p_approve: approve, p_note: note.trim() });
  if (error) throw friendlyStoreError(error, status, 'Could not save the decision.');
  return data === 'approved' ? 'approved' : 'declined';
}

// --- What the queue says about proof (pure, so it is unit-tested) ------------
// Only a proved address is ever shown as good news. The account's sign-in
// email is not confirmed in production, so it is never compared with the
// program's website and never coloured green.

/** The green line: what the person proved. '' when nothing was proved. */
export function proofLine(item: Pick<ProgramClaimRequest, 'verifiedBy' | 'verifiedEmail'>): string {
  if (item.verifiedBy === 'code') return `Proved by a code sent to ${item.verifiedEmail}`;
  if (item.verifiedBy === 'invite_link') return `Proved by opening the invitation ReferralFit emailed to an address at ${item.verifiedEmail.replace(/^@/, '')}`;
  return '';
}

/** Under the green line: where that address is, said plainly when ReferralFit has not confirmed the website. */
export function proofWhere(item: Pick<ProgramClaimRequest, 'verifiedBy' | 'websiteUnconfirmed'>): string {
  if (!item.verifiedBy) return '';
  return item.websiteUnconfirmed
    ? 'That address is at the website now on the listing, which ReferralFit has not confirmed. Open the website and check it is the program\'s own.'
    : 'That address is at the website on the listing.';
}

export const QUEUE_HELP = 'Oldest first. Approve when you are confident the person works at the program: they proved an address by code, or you called the main number on the program\'s website.';
export const UNCONFIRMED_SIGN_IN_LABEL = 'Sign-in email (not confirmed)';

/** What staff read before approving. */
export function approveDialog(item: Pick<ProgramClaimRequest, 'listingName' | 'verifiedBy' | 'verifiedEmail' | 'websiteUnconfirmed' | 'requesterEmail'>): { title: string; body: string } {
  const title = `Let this account manage ${item.listingName}?`;
  const after = 'They will manage the listing in the program portal and get an email now.';
  if (!item.verifiedBy) {
    return {
      title,
      body: `Nothing was proved. The sign-in email (${item.requesterEmail}) is not confirmed and proves nothing. Approve only if you called the main number on the program's website. ${after}`,
    };
  }
  return {
    title,
    body: item.websiteUnconfirmed
      ? `${proofLine(item)}. ${proofWhere(item)} Approve only if it is. ${after}`
      : `${proofLine(item)}. ${proofWhere(item)} ${after}`,
  };
}

/** What staff read before confirming a listing's website. */
export function confirmWebsiteDialog(item: Pick<ProgramClaimRequest, 'listingName' | 'website'>): { title: string; body: string } {
  return {
    title: `Is ${item.website.trim()} really ${item.listingName}'s website?`,
    body: 'A practice set this website, not ReferralFit. Open it first. Once you confirm it, a person who proves an email address at that website manages the listing without you. This does not approve the request: you still decide it.',
  };
}

export async function confirmListingWebsite(globalPartnerId: string, website: string): Promise<void> {
  const { error, status } = await supabase.rpc('confirm_listing_website', { p_global_id: globalPartnerId, p_website: website });
  if (error) throw friendlyStoreError(error, status, 'Could not confirm the website.');
}

// --- Claims approved without staff, and listings with automatic claims off ---

export type ProgramClaimActivity = {
  kind: 'auto_approved' | 'auto_off';
  globalPartnerId: string;
  listingName: string;
  place: string;
  website: string;
  listingPhone: string;
  happenedAt: string;
  verifiedBy: '' | 'code' | 'invite_link';
  /** The domain of the address that was proved (never the address). */
  provedDomain: string;
  /** The managing account's sign-in email. Not confirmed. */
  accountEmail: string;
  stillManaged: boolean;
};

export function mapClaimActivity(row: Row): ProgramClaimActivity | null {
  if (row.kind !== 'auto_approved' && row.kind !== 'auto_off') return null;
  return {
    kind: row.kind,
    globalPartnerId: text(row.global_partner_id),
    listingName: text(row.listing_name) || 'A program',
    place: [text(row.city), text(row.state)].filter(Boolean).join(', '),
    website: text(row.website),
    listingPhone: text(row.listing_phone),
    happenedAt: text(row.happened_at),
    verifiedBy: row.verified_by === 'code' || row.verified_by === 'invite_link' ? row.verified_by : '',
    provedDomain: text(row.proved_domain),
    accountEmail: text(row.account_email),
    stillManaged: row.still_managed === true,
  };
}

/** "a code sent to an address at juniperridge.com". */
export function howProved(item: Pick<ProgramClaimActivity, 'verifiedBy' | 'provedDomain'>): string {
  const at = item.provedDomain ? `an address at ${item.provedDomain}` : 'an address at the program';
  return item.verifiedBy === 'invite_link' ? `the invitation ReferralFit emailed to ${at}` : `a code sent to ${at}`;
}

/** Recent automatic approvals and listings with automatic claims off, newest first. Null on a server without them. */
export async function fetchProgramClaimActivity(): Promise<ProgramClaimActivity[] | null> {
  const { data, error, status } = await supabase.rpc('list_program_claim_activity');
  if (isMissingClaimRequests(error)) return null;
  if (error) throw friendlyStoreError(error, status, 'Could not load recent claims.');
  return (Array.isArray(data) ? data : []).map((row) => mapClaimActivity(row as Row)).filter((row): row is ProgramClaimActivity => row !== null);
}

/** Undo a claim: the listing's program accounts lose it and automatic claims go off for it. */
export async function removeProgramManager(globalPartnerId: string, words: string): Promise<number> {
  const { data, error, status } = await supabase.rpc('remove_program_manager', { p_global_id: globalPartnerId, p_words: words.trim() });
  if (error) throw friendlyStoreError(error, status, 'Could not remove the manager.');
  return typeof data === 'number' ? data : 0;
}

export async function setListingAutoClaims(globalPartnerId: string, allowed: boolean): Promise<void> {
  const { error, status } = await supabase.rpc('set_listing_auto_claims', { p_global_id: globalPartnerId, p_allowed: allowed });
  if (error) throw friendlyStoreError(error, status, 'Could not change automatic claims.');
}

export type ClaimCode = { code: string; expiresAt: string };

export async function issueClaimCode(globalPartnerId: string): Promise<ClaimCode> {
  const { data, error, status } = await supabase.rpc('create_center_claim_code', { p_global_partner_id: globalPartnerId });
  if (error) throw friendlyStoreError(error, status, 'Could not issue a claim code.');
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
  const code = text(row?.code);
  if (!/^[0-9a-z]{8,32}$/.test(code)) throw new StoreError('The server did not return a claim code.', false);
  return { code, expiresAt: text(row?.expires_at) };
}

/** The portal link that opens with the code filled in (code in the fragment). */
export function claimLink(code: string): string {
  return `${PROGRAM_PORTAL_URL}/claim#${code}`;
}

/** "December 7, 2026" from an ISO time, or '' for anything else. */
export function claimExpiryDate(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  return new Date(time).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

/** The message ReferralFit sends a program with its code. */
export function claimInviteMessage(programName: string, code: ClaimCode): string {
  const expires = claimExpiryDate(code.expiresAt);
  return [
    `Here is how to manage ${programName.trim() || 'your program'}'s listing on ReferralFit (free):`,
    '',
    `1. Open ${claimLink(code.code)}`,
    '2. Create your program account (or sign in).',
    '3. Your claim code is already filled in. Tap "Claim listing".',
    '',
    `Claim code: ${code.code}${expires ? ` (works until ${expires})` : ''}`,
    '',
    'You can then keep your open beds, levels of care, insurance and admissions contacts current, and answer placement requests from interventionists.',
  ].join('\n');
}

/** "3 hours ago", "2 days ago" for the queue. */
export function requestedAgo(iso: string, now = new Date()): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const minutes = Math.max(0, Math.round((now.getTime() - time) / 60000));
  if (minutes < 60) return minutes <= 1 ? 'just now' : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}
