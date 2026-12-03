import { FinancialRelationship, InsuranceNetworkPreference, Partner } from '../data';
import { type CardDifference } from '../lib/card-reading';
import { type PlanCosts, type SubscriberRelationship, type VobCosts, type VobStatus } from '../lib/insurance';
import { type PlanCostsDraft, type VobCostsDraft } from '../lib/family-cost-form';
import { type PendingLead } from '../lib/pending-leads';
import { CaseStatus } from '../lib/cases';
import { type AttachReason, type AttachTarget } from '../lib/case-hub';

// The four tabs in the bar (and the wide-web sidebar).
export type Tab = 'home' | 'cases' | 'directory' | 'referrals';
// Every screen the shell shows: the tabs, plus Match. Match is never in the
// bar: it opens from a case file ("Find programs") or from Quick match on
// Home (src/lib/case-hub.ts).
export type Route = Tab | 'match';
// "Which case is this for?": the match being given a case (the one on the
// Match form, or a saved match that has none), why it is asked, and the case
// picked so far.
// 'form': the match on the Match form. formLoad is which load of the form it
// was asked for (matchFormLoadsRef): once another match has been loaded, or
// the form cleared, a case saved later is not attached to whatever is there.
export type AttachCaseTarget = AttachTarget;
// search: what is typed in the sheet's search box (case titles).
export type AttachCaseRequest = { target: AttachCaseTarget; reason: AttachReason; caseId: string | null; search?: string };
// The ids a failed New lead / New case keeps for its retry, and what to say.
export type CreateRetry = {
  ids: { caseId: string; contactId: string; followUpId: string };
  message: string;
  retryable: boolean;
};
// A lead's retry is also kept on this device (src/lib/pending-leads.ts), so
// it survives the app being ended before it saves.
export type LeadRetry = PendingLead;
// attachTarget: the case was being made for a match ("New case" on "Which
// case is this for?"); the retry attaches it too.
export type CaseRetry = CreateRetry & { form: CaseFormState; attachTarget?: AttachCaseTarget | null };
export type TodayListSection = 'partnerPromises' | 'overdue' | 'needsNextStep' | 'today' | 'partnersDue';

// Where the case list / open case file on screen came from. 'cache' is the
// saved offline copy (read-only until the server is reached again);
// 'unavailable' means no connection and no saved copy. userId pins the copy
// to the account it belongs to so it is never persisted under another one.
export type CachedCopyState = { userId: string; source: 'remote' | 'cache' | 'unavailable'; savedAt: string; truncated: boolean };

export type CaseFormState = {
  title: string;
  status: CaseStatus;
  summary: string;
  leadSource: string;
  leadSourceDetail: string;
  contactName: string;
  contactRelationship: string;
  contactPhone: string;
  contactEmail: string;
};

export type CaseContactFormState = {
  id: string | null; // null = adding a new contact
  name: string;
  relationship: string;
  phone: string;
  email: string;
  note: string;
  isPrimary: boolean;
};

export type CaseEditFormState = {
  title: string;
  summary: string;
};

export type CaseBusinessFormState = {
  leadSource: string;
  leadSourceDetail: string;
  lostReason: string;
};

export type CasePaymentFormState = {
  eventId: string;
  amount: string;
  note: string;
};

// Insurance workflow (migration 20261001170000). The plan editor keeps the
// last four of the member id only: memberIdLast4() trims whatever is typed
// before it is held in state, so the full id never sits in memory either.
export type CaseBenefitsFormState = {
  carrier: string;
  planName: string;
  memberIdLast4: string;
  subscriberRelationship: SubscriberRelationship;
  costs: PlanCostsDraft; // deductible, out-of-pocket, coinsurance as typed (family-cost-form.ts)
  // The cost sharing the editor opened with: only amounts changed from it
  // are saved, so a teammate's update meanwhile is never sent back over.
  openedCosts: PlanCosts | null;
  // Opened from "Read the card into Benefits" (src/lib/card-reading.ts):
  // which fields the card filled, and where the card reads something other
  // than what the case already had (kept, and shown beside the reading).
  fromCard?: { filled: string[]; differences: CardDifference[]; cardCarrier: string; note: string };
  // The state whose regional and Medicaid plans the carrier list offers,
  // once picked here. Not saved: before it is picked the list follows the
  // case's match, or a state named in the case's title or summary.
  planState?: string;
};

export type VobRequestFormState = {
  caseId: string;
  partnerId: string | null;
  programName: string; // free text when no partner is chosen
  note: string;
};

export type VobAnswerFormState = {
  requestId: string;
  status: VobStatus;
  answeredBy: string;
  note: string;
  quoted: string; // whole dollars as typed
  costs: VobCostsDraft; // daily rates, copay, pre-authorization as typed
  openedCosts: VobCosts; // what the form opened with: only changed rates are saved
};

export type PartnerForm = {
  name: string;
  organization: string;
  types: Partner['type'][];
  city: string;
  state: string;
  phone: string;
  email: string;
  website: string;
  monthlyCost: string;
  insurance: string[];
  insuranceNetworks: Partial<Record<string, InsuranceNetworkPreference[]>>;
  // The program takes no insurance. Stored as the 'Cash pay' insurance entry.
  privatePayOnly: boolean;
  therapies: string[];
  note: string;
  touchCadence: string;
  // Disclosed to families and shown on cards; never part of the ranking.
  financialRelationship: FinancialRelationship;
  financialRelationshipNote: string;
};

// The workspace's own directory listing: the partner form's public fields
// (no cadence or private note) plus a public description.
export type OrgProfileForm = {
  name: string;
  organization: string;
  types: Partner['type'][];
  city: string;
  state: string;
  phone: string;
  email: string;
  website: string;
  monthlyCost: string;
  insurance: string[];
  insuranceNetworks: Partial<Record<string, InsuranceNetworkPreference[]>>;
  therapies: string[];
  description: string;
};

export type TimePeriod = 'AM' | 'PM';
