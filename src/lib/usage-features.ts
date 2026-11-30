// The features ReferralFit counts (docs/USAGE_COUNTS.md). This list is the
// one place the keys live: the app's UsageFeature type comes from it, and
// scripts/usage-test.mjs checks that the database's allow-list
// (public.usage_features, migration 20261128120000) and its pgTAP test hold
// exactly the same keys.
//
// A count is a key from this list and a number. Never a name, an id, or
// anything a person typed.
//
// Dependency-free so scripts/usage-test.mjs can load it in plain node.

/** Counted by the app with countUse() (src/lib/usage.ts). */
export const APP_USAGE_FEATURES = [
  'app_opened',
  'lead_created',
  'case_created',
  'case_closed',
  'partner_added',
  'partners_imported',
  'match_started',
  'match_saved',
  'match_from_assessment',
  'explain_opened',
  'explain_shared',
  'placement_request_sent',
  'placement_answer_logged',
  'packet_shared',
  'referral_logged',
  'outcome_logged',
  'follow_up_sent',
  'ai_draft',
  'day_review_run',
  'day_review_approved',
  'recorder_connected',
  'share_received',
  'voice_note',
  'conversation_file',
  'assessment_sent',
  'case_brief_shared',
  'card_read',
  'level_of_care_rated',
  'benefits_saved',
  'vob_requested',
  'handoff_sent',
  'intake_link_shared',
  'directory_viewed',
  'directory_submitted',
  'sample_removed',
  'program_invited',
] as const;

/**
 * Counted by the database itself, never by the app (the server refuses
 * these keys from count_use): a family finishing an assessment happens on a
 * web page, with no app open.
 */
export const SERVER_USAGE_FEATURES = ['assessment_received'] as const;

export const USAGE_FEATURES = [...APP_USAGE_FEATURES, ...SERVER_USAGE_FEATURES] as const;

/** A key the app may count. */
export type UsageFeature = (typeof APP_USAGE_FEATURES)[number];
/** Any key a staff report can hold. */
export type AnyUsageFeature = (typeof USAGE_FEATURES)[number];

const APP_KEYS: ReadonlySet<string> = new Set(APP_USAGE_FEATURES);

export function isUsageFeature(value: unknown): value is UsageFeature {
  return typeof value === 'string' && APP_KEYS.has(value);
}

/** Plain words for the staff panel. */
export const USAGE_FEATURE_LABELS: Record<AnyUsageFeature, string> = {
  app_opened: 'App opened',
  lead_created: 'Leads taken',
  case_created: 'Cases opened',
  case_closed: 'Cases closed',
  partner_added: 'Partners added',
  partners_imported: 'Partner imports',
  match_started: 'Matches started',
  match_saved: 'Matches saved',
  match_from_assessment: 'Matches from family answers',
  explain_opened: 'Family explanations opened',
  explain_shared: 'Family explanations shared',
  placement_request_sent: 'Placement requests sent',
  placement_answer_logged: 'Program answers logged by hand',
  packet_shared: 'Packets shared',
  referral_logged: 'Referrals logged',
  outcome_logged: 'Outcomes logged',
  follow_up_sent: 'Follow-ups sent',
  ai_draft: 'AI drafts',
  day_review_run: 'Day reviews run',
  day_review_approved: 'Day reviews approved',
  recorder_connected: 'Recorders connected',
  share_received: 'Notes shared in',
  voice_note: 'Voice notes',
  conversation_file: 'Transcripts and recordings read',
  assessment_sent: 'Family assessments sent',
  assessment_received: 'Family assessments finished',
  case_brief_shared: 'Case briefs shared',
  card_read: 'Insurance cards read',
  level_of_care_rated: 'Levels of care rated',
  benefits_saved: 'Insurance plans saved',
  vob_requested: 'Benefit checks requested',
  handoff_sent: 'Handoffs sent',
  intake_link_shared: 'Intake link shared',
  directory_viewed: 'Directory opened',
  directory_submitted: 'Directory submissions',
  sample_removed: 'Sample data removed',
  program_invited: 'Programs invited',
};

/** The label for a key, or the key itself for one this build does not know. */
export function usageFeatureLabel(feature: string): string {
  return (USAGE_FEATURE_LABELS as Record<string, string | undefined>)[feature] ?? feature.replace(/_/g, ' ');
}
