import { Referral, ReferralDirection } from '../data';
import { CaseStatus, PaymentStatus } from '../lib/cases';

export const notificationPromptKey = (userId: string) => `referralfit-notification-prompt-v2:${userId.toLowerCase()}`;
export const notificationScheduleKey = (userId: string) => `referralfit-notification-scheduling-v2:${userId.toLowerCase()}`;
export const partnerSnoozeKey = (userId: string) => `referralfit-partner-snooze-v2:${userId.toLowerCase()}`;
export const welcomeKey = (userId: string) => `referralfit-welcome-v1:${userId.toLowerCase()}`;

// A foreground return within this window of the last refresh that reached the
// server is skipped; pull-to-refresh always runs.
export const FOREGROUND_REFRESH_MIN_INTERVAL_MS = 30_000;
// A server read set aside because something was saved while it was in
// flight is tried again this long after, once no save is running; a few
// times in a row at most.
export const CATCH_UP_REFRESH_MS = 2_000;
export const CATCH_UP_REFRESH_TRIES = 3;
// Long enough for an iOS sheet's dismissal to finish before the next presents.
export const SHEET_SWAP_MS = 600;
// Rows a long list shows before "Show more" (closed cases, referral history).
export const LIST_ROWS_SHOWN = 100;
// Cards each Today section shows before "Show more": every card carries its
// own call / text / done actions, and Today is the screen every launch opens.
export const TODAY_ROWS_SHOWN = 25;

// ─── Case files (v3) ────────────────────────────────────────────────────────

export const CASE_STATUSES: CaseStatus[] = ['inquiry', 'consult', 'deciding', 'engaged', 'intervention', 'placed', 'aftercare', 'closed', 'lost'];
export const PAYMENT_STATUSES: PaymentStatus[] = ['none', 'quoted', 'deposit', 'paid', 'partial', 'refunded'];

// Color-coded by stage: early (inquiry/consult) sage, working (deciding/
// engaged/intervention) blue, landed (placed/aftercare) forest, ended coral.
export const CASE_STATUS_COLORS: Record<CaseStatus, { bg: string; fg: string }> = {
  inquiry: { bg: '#E9EFE6', fg: '#5A7261' },
  consult: { bg: '#E9EFE6', fg: '#5A7261' },
  deciding: { bg: '#E2EBEE', fg: '#3D6470' },
  engaged: { bg: '#E2EBEE', fg: '#3D6470' },
  intervention: { bg: '#E2EBEE', fg: '#3D6470' },
  placed: { bg: '#DCEAE0', fg: '#1F5A49' },
  aftercare: { bg: '#DCEAE0', fg: '#1F5A49' },
  closed: { bg: '#F1EEEA', fg: '#73827D' },
  lost: { bg: '#F7E7E1', fg: '#B0603F' },
};

// Outcomes offered on the referral form. Assigning from a match leaves out
// "Placed": that answer is recorded through the admit check
// (record_placement_outcome), which also sets the 7/30/90-day check-ins.
export const LOG_REFERRAL_OUTCOMES: Referral['outcome'][] = ['Introduced', 'Consulted', 'Placed', 'Pending'];
export const ASSIGN_REFERRAL_OUTCOMES: Referral['outcome'][] = ['Introduced', 'Consulted', 'Pending'];

export const emptyReferral = {
  direction: 'Inbound' as ReferralDirection,
  partnerId: '',
  clientLabel: '',
  outcome: 'Introduced' as Referral['outcome'],
  note: '',
};
