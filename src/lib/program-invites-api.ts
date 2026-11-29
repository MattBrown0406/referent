// The server calls behind ProgramInviteCard (docs/PROGRAM_INVITES.md): where a
// partner's program stands and what this practice sent it, and sending an
// invitation (ReferralFit emails it, or a link comes back to send by hand).
// The server checks everything again: the partner is this practice's, it is
// a treatment program with a live unclaimed listing, and the limits.

import { friendlyStoreError, StoreError } from './errors';
import { inviteLink, mapInviteState, type ProgramInviteState } from './program-invites';
import { supabase } from './supabase';

/** The server does not have the program-invites migration yet. */
export function isMissingProgramInvites(error: { code?: string } | null | undefined): boolean {
  const code = error?.code;
  return code === 'PGRST202' || code === '42883' || code === '42P01';
}

/** Where the partner's program stands. Null on a server without the feature, or when the partner is not on the server yet. */
export async function fetchProgramInviteState(partnerId: string): Promise<ProgramInviteState | null> {
  const { data, error, status } = await supabase.rpc('program_invite_state', { p_partner_id: partnerId });
  if (isMissingProgramInvites(error)) return null;
  // A partner saved offline and not sent yet: nothing to show until it is.
  if (error?.code === 'P0002') return null;
  if (error) throw friendlyStoreError(error, status, 'Could not load the invitation status.');
  return mapInviteState((Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null);
}

export type SentProgramInvite = {
  id: string;
  /** ReferralFit emails it. */
  emailed: boolean;
  /** The link to send by hand. Null for an email: its link is made when the email goes out, and only the program sees it. */
  link: string | null;
  expiresAt: string;
};

/**
 * Invite the partner's program. With `sendEmail`, ReferralFit emails the
 * program at the partner's address. Otherwise a link comes back for the
 * practice to text or email itself. A refusal carries the server's own
 * plain words (a limit, an address that opted out).
 */
export async function sendProgramInvite(partnerId: string, sendEmail: boolean): Promise<SentProgramInvite> {
  const { data, error, status } = await supabase.rpc('send_program_invite', { p_partner_id: partnerId, p_send_email: sendEmail });
  if (isMissingProgramInvites(error)) throw new StoreError('Invitations are not available yet. Try again a little later.', false);
  if (error) throw friendlyStoreError(error, status, 'The invitation could not be sent.');
  const row = ((Array.isArray(data) ? data[0] : data) || {}) as Record<string, unknown>;
  const link = inviteLink(row.token);
  if (typeof row.id !== 'string' || (!sendEmail && !link)) throw new StoreError('The invitation could not be sent. Try again.', false);
  return { id: row.id, emailed: row.emailed === true, link, expiresAt: typeof row.expires_at === 'string' ? row.expires_at : '' };
}
