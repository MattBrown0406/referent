import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { Session } from '@supabase/supabase-js';
import {
  ClientPopulation,
  clientPopulations,
  FinancialRelationship,
  financialRelationshipLabel,
  financialRelationshipOptions,
  formatMoney,
  initialPartners,
  initialReferralMatches,
  initialReferrals,
  InsuranceNetworkPreference,
  insuranceProvidersForState,
  LocationPreference,
  locationPreferences,
  medicaidPlansByState,
  nationalInsuranceProviders,
  Partner,
  partnerTypes,
  paymentOptionsForState,
  PlacementReason,
  placementReasonOptions,
  Referral,
  ReferralDirection,
  ReferralMatch,
  regionalInsuranceByState,
  shortDate,
  stateOptions,
  therapyOptions,
} from './src/data';
import {
  BedOptions,
  defaultMustHaveNeeds,
  hasFinancialRelationship,
  isPopulationNeed,
  knownMonthlyCostForPartner,
  monthlyCostForPartner,
  networkCapabilitiesForPartner,
  placementCandidates,
  PlacementCandidate,
  ProgramScore,
  rankOfPartner,
  rankPrograms,
  scoreProgram,
  scoringWeights,
  trackRecordPrior,
  typesForPartner,
} from './src/lib/matching';
import { bedForFromPopulation, bedsCadenceLine, bedsLine, type BedFor } from './src/lib/beds';
import { supabase } from './src/lib/supabase';
import { checkLinkToken, confirmSessionStillValid, currentAuthSessionIdentity, forceLocalSignOut, isAuthNetworkError, offlineSessionFallback, resolveLaunchSession } from './src/lib/auth-session';
import { describeError, LeadTakenError, OfflineError, RejectedWritesError } from './src/lib/errors';
import { beginOverlay, overlayOpen, overlaysOpened } from './src/lib/overlay';
import LoginScreen from './src/lib/LoginScreen';
import BusinessDashboard from './src/lib/BusinessDashboard';
import NewLeadSheet, { type NewLeadDraft } from './src/lib/NewLeadSheet';
import OutreachSheet, { type OutreachSent, type OutreachSheetRequest } from './src/lib/OutreachSheet';
import DayReviewSheet from './src/lib/DayReviewSheet';
import { readSharedNote, useIncomingShare } from './src/lib/share-receiver';
import { shareKey, SHARE_UNREADABLE_MESSAGE, type SharedNote, type SharedPayload } from './src/lib/share-intake';
import { loadDayReviewReminder } from './src/lib/day-review-reminder';
import MatchExplanationSheet from './src/lib/MatchExplanationSheet';
import FamilyAssessmentSheet from './src/lib/FamilyAssessmentSheet';
import type { LevelOfCareSeed } from './src/lib/LevelOfCareSheet';
import { cardFill, cardReadingLine, type CardDifference, type CardReading } from './src/lib/card-reading';
import { countNewRecordings, FIELDY, finishWebConnect, recorderOnWeb, recordersHere, RECORDERS, removeBrowserRecorderSignIns, type RecorderId } from './src/lib/fieldy-api';
import { aiKeysSupported, getAnthropicKey, onAnthropicKeyChange, removeBrowserAnthropicKeys } from './src/lib/outreach-api';
import {
  caseRecipients,
  caseTarget,
  describeDue,
  dueAfter,
  followUpToComplete,
  initialCaseFollowUp,
  initialPartnerFollowUp,
  nextOutreachFollowUp,
  OUTREACH_INTERVAL_HOURS,
  outreachEventBody,
  outreachTimeline,
  partnerRecipient,
  partnerTarget,
} from './src/lib/outreach';
import WorkspaceScreen from './src/lib/WorkspaceScreen';
import ResetPasswordScreen from './src/lib/ResetPasswordScreen';
import { decideAuthLink, jwtEmail, linkEmailAllowed, parseAuthRedirect, retryWhileOffline } from './src/lib/auth-flows';
import { clearAuthFlowStart, clearAuthLinkFromAddressBar, currentWebOrigin, pruneAuthFlowEmails, readAuthFlowEmails, readAuthFlowStarts } from './src/lib/auth-link-guard';
import { DEFAULT_LEAD_SETTINGS, fetchCurrentOrgId, fetchLeadSettings, fetchWorkspaceMembers, memberDisplayName, type LeadSettings, type OrgMember } from './src/lib/org';
import { refreshPushRegistration, unregisterThisDevice } from './src/lib/push';
import { fetchEntitlements, NO_ENTITLEMENTS, type EntitlementState } from './src/lib/entitlements';
import GlobalDirectoryScreen from './src/lib/GlobalDirectoryScreen';
import { fetchListingBeds, fetchOrgDirectoryProfile, submitPartnerToDirectory, upsertOrgDirectoryProfile, type ListingBedsStatus, type OrgDirectoryProfile } from './src/lib/directory';
import { directoryCostLabel, directoryMissingFields, directoryMissingFieldsMessage, isIndividualProfessional, PRIVATE_PAY_ONLY } from './src/lib/directory-submission';
import CaseIntegrationPanel from './src/lib/CaseIntegrationPanel';
import {
  type BusinessData,
  fetchBusinessData,
  LEAD_SOURCES,
  parseWholeDollars,
  WHOLE_DOLLARS_HINT,
} from './src/lib/business';
import { billsOutOfNetwork, checkInSchedule, formatDays, formatRate } from './src/lib/outcomes';
import {
  type CaseBenefits,
  EMPTY_NETWORK_BENEFITS,
  EMPTY_VOB_COSTS,
  type PartnerPlanStatus,
  type PlanCosts,
  type SubscriberRelationship,
  type VobCosts,
  type VobRequest,
  type VobStatus,
  VOB_STATUSES,
  SUBSCRIBER_RELATIONSHIPS,
  changedVobCostsPatch,
  isVobAnswered,
  mergePlanCostsChanges,
  memberIdLast4,
  nextBusinessDay,
  planLabel,
  planNetworkStatusForPartner,
  planStatusLine,
  sortPlanStatuses,
  subscriberRelationshipLabel,
  vobChaseTitle,
  vobCostsFromRow,
  vobCostsToPatch,
  vobStatusLabel,
} from './src/lib/insurance';
import { DEFAULT_STAY_DAYS, familyCostCardLine, familyCostForProgram, familyCostPacketLines, perProgramNetwork, type FamilyCostEstimate } from './src/lib/family-cost';
import {
  NETWORK_BENEFIT_FIELDS,
  TRISTATE_OPTIONS,
  VOB_COST_FIELDS,
  parsePlanCostsDraft,
  parseVobCostsDraft,
  planCostsDraft,
  vobCostsDraft,
  type NetworkBenefitsDraft,
  type PlanCostsDraft,
  type VobCostsDraft,
} from './src/lib/family-cost-form';
import FamilyCostPanel from './src/lib/FamilyCostPanel';
import CredentialsCard, { ShieldChip, credentialProgramForPartner, credentialsForPartner, useCredentialIndex } from './src/lib/CredentialsCard';
import { credentialWatchItems, credentialWatchSubtitle, licenseConcernAlert, licenseOverrideNote, programIntegrity, type LicenseConcern, type ProgramIntegrity } from './src/lib/integrity';
import PlacementRequestSheet, { clearUnansweredSendKeys, type PlacementSheetRequest } from './src/lib/PlacementRequestSheet';
import { openCallOrText } from './src/lib/phone-actions';
import { IS_WEB, useWideWeb, WEB_PAGE, WEB_SHEET, WEB_SHEET_OVERLAY } from './src/lib/web-layout';
import PlacementCompare, { type CompareChoice } from './src/lib/PlacementCompare';
import HandoffsSheet from './src/lib/HandoffsSheet';
import {
  clearPlacementAnswerLinks, usePlacementRequests } from './src/lib/placement-api';
import { latestRequestForMatch, placementTodayItems, requestProgress, type PlacementRequest, type PlacementRequestView } from './src/lib/placement-requests';
import LevelOfCareSheet from './src/lib/LevelOfCareSheet';
import LevelOfCareCard, { AssessedLevelNote } from './src/lib/LevelOfCareCard';
import ProgramReferralCard from './src/lib/ProgramReferralCard';
import PartnerImportSheet from './src/lib/PartnerImportSheet';
import { contactFilesAvailable, deviceContactsAvailable } from './src/lib/partner-import-api';
import { useCaseAssessments } from './src/lib/level-of-care-api';
import { levelOfCarePacketLines, pathLabel, reasonNames, type PlacementLevel } from './src/lib/level-of-care';
import { matchFromAssessment } from './src/lib/assessment-match';
import { assessmentNames, BRIEF_HEADER, caseBriefText, shareBriefProblem } from './src/lib/case-brief';
import { currentAssessment as currentFamilyAssessment } from './src/lib/family-assessment';
import { listFamilyAssessments } from './src/lib/family-assessment-api';
import type { Answers } from './src/lib/assessment-schema';
import {
  assignMatchReferral,
  completeFollowUpWithNext,
  createFollowUp,
  recordPlacementOutcome,
  type ReferralOutcomePatch,
  createMatchProfile,
  deleteMatchProfile,
  createPartner,
  createReferral,
  createTouch,
  bindLocalWorkspace,
  flushWriteQueue,
  wipeAccountDataWithoutSession,
  finalizeMatchPacket,
  FollowUp,
  FollowUpKind,
  hydrate,
  readLaunchCopy,
  discardAllRejectedWrites,
  discardRejectedWrite,
  discardWaitingWrite,
  isOfflineSession,
  listRejectedWrites,
  listWaitingWrites,
  retryRejectedWrite,
  syncStatus,
  type RejectedWrite,
  isNetworkError,
  isPagingLimitError,
  isServerUnreachable,
  loadCaseFile,
  loadCaseList,
  logContactActivity,
  PartnerScorecard,
  pendingWriteCount,
  persistCache,
  persistCaseFile,
  persistCaseList,
  PlacementDecision,
  readBoundWorkspace,
  recordOutreachSent,
  recordPlacementDecision,
  refreshSnapshot,
  saveMatchWithCase,
  Snapshot,
  Touch,
  TouchKind,
  updateFollowUp,
  updateMatchProfile,
  updatePartner,
  updateReferralPacketStamp,
} from './src/lib/store';
import {
  activateReferralFitNotificationOwner,
  cancelReferralFitNotifications,
  getNotificationPermissionState,
  requestNotificationPermission,
  rescheduleNotifications,
  setDayReviewWaiting,
  subscribeToNotificationResponses,
  todayLoad,
} from './src/lib/notifications';
import {
  buildTodaySections,
  cardAssignee,
  casesNeedingNextStep,
  defaultTodayScope,
  leavesCaseWithoutNextStep,
  openStepCount,
  filterTodaySections,
  type TodayScope,
  followUpToCard,
  formatWaiting,
  minutesWaiting,
  newLeadCards,
  nextStepDate,
  partnersDueToday,
  prunePartnerSnoozes,
  skipFollowUpsOnCaseClose,
  snoozeDate,
  TodayCard,
  WhenChoice,
} from './src/lib/today';
import {
  leadsToRetryQuietly,
  mergePendingLeads,
  parsePendingLeads,
  pendingLeadInput,
  pendingLeadLabel,
  pendingLeadsKey,
  serializePendingLeads,
  type PendingLead,
} from './src/lib/pending-leads';
import {
  buildFitReasons,
  buildPacket,
  labelLooksLikeFullName,
  PacketAudience,
  PacketFitInput,
  packetFitInput,
  withDisclosure,
} from './src/lib/packet';
import * as ImagePicker from 'expo-image-picker';
import { MAX_CACHED_EVENTS_PER_FILE } from './src/lib/case-cache';
import {
  CaseContact,
  CaseDocument,
  CaseEvent,
  CaseEventKind,
  CaseRecord,
  CaseSearchResult,
  CaseStatus,
  assignCase,
  completeFollowUpWithCase,
  createCaseBundle,
  createCaseFileSignedUrl,
  createLead,
  fetchCaseBenefits,
  fetchPartnersForPlan,
  leadCallerRelationship,
  leadCaseTitle,
  leadFollowUpTitle,
  requestVob,
  saveCaseBenefits,
  saveDocumentWithEvent,
  deleteContact,
  deleteDocumentRow,
  isOpenCase,
  logCaseEvent,
  newDocumentId,
  newUuid,
  PaymentStatus,
  recordCasePayment,
  removeCaseFile,
  restoreDocumentRow,
  saveContactAtomic,
  searchCases,
  takeCase,
  updateCase,
  updateCaseBusinessDetailsWithEvent,
  updateCaseDetailsWithEvent,
  updateCasePaymentWithEvent,
  updateCaseWithEvent,
  updateVobStatus,
  uploadCaseFile,
} from './src/lib/cases';

type Tab = 'home' | 'match' | 'cases' | 'directory' | 'referrals';
// The ids a failed New lead / New case keeps for its retry, and what to say.
type CreateRetry = {
  ids: { caseId: string; contactId: string; followUpId: string };
  message: string;
  retryable: boolean;
};
// A lead's retry is also kept on this device (src/lib/pending-leads.ts), so
// it survives the app being ended before it saves.
type LeadRetry = PendingLead;
type CaseRetry = CreateRetry & { form: CaseFormState };
type IconName = React.ComponentProps<typeof Ionicons>['name'];

const COLORS = {
  ink: '#16352E',
  inkSoft: '#38564F',
  forest: '#1F5A49',
  sage: '#9EB7A2',
  mint: '#DCEAE0',
  mintPale: '#EDF4EF',
  cream: '#F6F4EE',
  white: '#FFFFFF',
  coral: '#D9795F',
  coralPale: '#F7E7E1',
  gold: '#D7AD58',
  gray: '#73827D',
  line: '#DDE4DF',
  blue: '#507C86',
};

const notificationPromptKey = (userId: string) => `referralfit-notification-prompt-v2:${userId.toLowerCase()}`;
const notificationScheduleKey = (userId: string) => `referralfit-notification-scheduling-v2:${userId.toLowerCase()}`;
const partnerSnoozeKey = (userId: string) => `referralfit-partner-snooze-v2:${userId.toLowerCase()}`;
const welcomeKey = (userId: string) => `referralfit-welcome-v1:${userId.toLowerCase()}`;

// Every table's PK is a Postgres `uuid` column, so client-generated ids MUST be
// valid UUIDs — a prefixed string like `p-1785096121092-t1etoz4` is rejected with
// "invalid input syntax for type uuid" on sync. The prefix argument is kept so
// call sites read the same, but it is intentionally unused.
function makeId(_prefix?: string) {
  return newUuid();
}

// A foreground return within this window of the last refresh that reached the
// server is skipped; pull-to-refresh always runs.
const FOREGROUND_REFRESH_MIN_INTERVAL_MS = 30_000;
// A server read set aside because something was saved while it was in
// flight is tried again this long after, once no save is running; a few
// times in a row at most.
const CATCH_UP_REFRESH_MS = 2_000;
const CATCH_UP_REFRESH_TRIES = 3;

// The Match form's fields in one comparable string (App's appliedMatchFormRef).
function matchFormSignature(values: unknown[]): string {
  return JSON.stringify(values);
}

function matchFormValuesFor(match: ReferralMatch | null): unknown[] {
  return [
    match?.id || null, match?.clientLabel || '', match?.levelOfCare || 'Any type', match?.state || 'ANY',
    match?.insurance || 'Cash pay', match?.networkPreferences?.length ? match.networkPreferences : ['In-network'],
    match?.maxBudget ? String(match.maxBudget) : '', match?.therapies || [],
    match ? (match.mustHaveTherapies ?? defaultMustHaveNeeds(match.therapies)) : [],
    match?.population || 'Any', match?.locationPreference || 'No preference',
  ];
}
// Long enough for an iOS sheet's dismissal to finish before the next presents.
const SHEET_SWAP_MS = 600;
// Rows a long list shows before "Show more" (closed cases, referral history).
const LIST_ROWS_SHOWN = 100;
// Cards each Today section shows before "Show more": every card carries its
// own call / text / done actions, and Today is the screen every launch opens.
const TODAY_ROWS_SHOWN = 25;
type TodayListSection = 'overdue' | 'needsNextStep' | 'today' | 'partnersDue';

// Where the case list / open case file on screen came from. 'cache' is the
// saved offline copy (read-only until the server is reached again);
// 'unavailable' means no connection and no saved copy. userId pins the copy
// to the account it belongs to so it is never persisted under another one.
type CachedCopyState = { userId: string; source: 'remote' | 'cache' | 'unavailable'; savedAt: string; truncated: boolean };

// ─── Case files (v3) ────────────────────────────────────────────────────────

const CASE_STATUSES: CaseStatus[] = ['inquiry', 'consult', 'deciding', 'engaged', 'intervention', 'placed', 'aftercare', 'closed', 'lost'];
const PAYMENT_STATUSES: PaymentStatus[] = ['none', 'quoted', 'deposit', 'paid', 'partial', 'refunded'];

// Color-coded by stage: early (inquiry/consult) sage, working (deciding/
// engaged/intervention) blue, landed (placed/aftercare) forest, ended coral.
const CASE_STATUS_COLORS: Record<CaseStatus, { bg: string; fg: string }> = {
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

type CaseFormState = {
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

function makeEmptyCaseForm(): CaseFormState {
  return {
    title: '',
    status: 'inquiry',
    summary: '',
    leadSource: 'Unspecified',
    leadSourceDetail: '',
    contactName: '',
    contactRelationship: '',
    contactPhone: '',
    contactEmail: '',
  };
}

type CaseContactFormState = {
  id: string | null; // null = adding a new contact
  name: string;
  relationship: string;
  phone: string;
  email: string;
  note: string;
  isPrimary: boolean;
};

function makeEmptyCaseContactForm(): CaseContactFormState {
  return { id: null, name: '', relationship: '', phone: '', email: '', note: '', isPrimary: false };
}

type CaseEditFormState = {
  title: string;
  summary: string;
};

type CaseBusinessFormState = {
  leadSource: string;
  leadSourceDetail: string;
  lostReason: string;
};

type CasePaymentFormState = {
  eventId: string;
  amount: string;
  note: string;
};

// Insurance workflow (migration 20261001170000). The plan editor keeps the
// last four of the member id only: memberIdLast4() trims whatever is typed
// before it is held in state, so the full id never sits in memory either.
type CaseBenefitsFormState = {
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
};

type VobRequestFormState = {
  caseId: string;
  partnerId: string | null;
  programName: string; // free text when no partner is chosen
  note: string;
};

type VobAnswerFormState = {
  requestId: string;
  status: VobStatus;
  answeredBy: string;
  note: string;
  quoted: string; // whole dollars as typed
  costs: VobCostsDraft; // daily rates, copay, pre-authorization as typed
  openedCosts: VobCosts; // what the form opened with: only changed rates are saved
};

// "2:14 PM" in the device's local time.
function clockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  let hour = date.getHours();
  const minute = String(date.getMinutes()).padStart(2, '0');
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  if (hour === 0) hour = 12;
  return `${hour}:${minute} ${suffix}`;
}

function relativeActivity(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  if (diff < 60_000) return 'just now';
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return `${Math.max(1, Math.floor(diff / 60_000))}m ago`;
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function caseEventIcon(kind: CaseEventKind): IconName {
  switch (kind) {
    case 'call': return 'call';
    case 'text': return 'chatbubble';
    case 'email': return 'mail';
    case 'meeting': return 'people';
    case 'voice_note': return 'mic';
    case 'status_change': return 'flag';
    case 'payment': return 'card';
    case 'referral': return 'paper-plane';
    case 'document': return 'document';
    case 'system': return 'cog';
    default: return 'create';
  }
}

function documentIcon(mimeType: string): IconName {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'application/pdf') return 'document-text';
  return 'document';
}

function todayKindIcon(card: TodayCard): IconName {
  switch (card.kind) {
    case 'first_call': return 'call-outline';
    case 'promised_call': return 'call';
    case 'consult': return 'calendar';
    case 'waiting_on': return 'hourglass-outline';
    case 'touch': return 'hand-left-outline';
    case 'check_in': return 'clipboard-outline';
    case 'referral_handshake': return 'paper-plane-outline';
    case 'cadence': return 'repeat';
    case 'no_next_step': return 'alert-circle-outline';
    default: return 'return-up-back';
  }
}

type PartnerForm = {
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

// The device-local calendar day of a timestamp (an evening entry in the US is
// still today, not tomorrow as a UTC slice would make it).
function localDayOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function localDateStamp() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function currentDateLabel() {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
    .format(new Date())
    .toUpperCase();
}

function makeEmptyPartnerForm(): PartnerForm {
  return {
  name: '',
  organization: '',
  types: ['Inpatient'],
  city: '',
  state: '',
  phone: '',
  email: '',
  website: '',
  monthlyCost: '',
  insurance: [],
  insuranceNetworks: {},
  privatePayOnly: false,
  therapies: [],
  note: '',
  touchCadence: '',
  financialRelationship: 'none',
  financialRelationshipNote: '',
  };
}

// The workspace's own directory listing: the partner form's public fields
// (no cadence or private note) plus a public description.
type OrgProfileForm = {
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

function makeEmptyOrgProfileForm(): OrgProfileForm {
  return {
    name: '',
    organization: '',
    types: ['Interventionist'],
    city: '',
    state: '',
    phone: '',
    email: '',
    website: '',
    monthlyCost: '',
    insurance: [],
    insuranceNetworks: {},
    therapies: [],
    description: '',
  };
}

function orgProfileFormFromListing(profile: OrgDirectoryProfile): OrgProfileForm {
  return {
    name: profile.name,
    organization: profile.organization,
    types: profile.types.length ? profile.types : ['Interventionist'],
    city: profile.city,
    state: profile.state,
    phone: profile.phone,
    email: profile.email,
    website: profile.website || '',
    monthlyCost: profile.monthlyCost ? String(profile.monthlyCost) : '',
    insurance: profile.insurance,
    insuranceNetworks: profile.insuranceNetworks,
    therapies: profile.therapies,
    description: profile.description,
  };
}

// typesForPartner, monthlyCostForPartner and networkCapabilitiesForPartner
// live in src/lib/matching.ts so the ranking and the UI read one definition.
function partnerTypeLabel(partner: Partner) {
  return typesForPartner(partner).join(' · ');
}

// Neutral activity line for partner cards and profiles: when, how many
// received, how many sent. No tallies of who owes whom.
function partnerActivityLine(partner: Partner, lastReferralOn?: string): string {
  const parts = [
    lastReferralOn ? `Last referral ${shortDate(lastReferralOn)}` : 'No referrals yet',
    `${partner.inbound} received`,
    `${partner.outbound} sent`,
  ];
  return parts.join(' · ');
}

function partnerShareMessage(partner: Partner) {
  return [
    partner.organization,
    `Contact: ${partner.name}`,
    partner.phone ? `Phone: ${partner.phone}` : '',
    partner.website ? `Website: ${partner.website}` : '',
  ].filter(Boolean).join('\n');
}

// A create that failed on the way (no signal, a timeout), not one the server
// refused: worth retrying as is, with the same ids (the server treats a
// same-id retry that already landed as a success). The data layer says so
// with OfflineError; anything else is a refusal.
function isRetryable(error: unknown): boolean {
  return error instanceof OfflineError || isServerUnreachable(error);
}

// Outcomes offered on the referral form. Assigning from a match leaves out
// "Placed": that answer is recorded through the admit check
// (record_placement_outcome), which also sets the 7/30/90-day check-ins.
const LOG_REFERRAL_OUTCOMES: Referral['outcome'][] = ['Introduced', 'Consulted', 'Placed', 'Pending'];
const ASSIGN_REFERRAL_OUTCOMES: Referral['outcome'][] = ['Introduced', 'Consulted', 'Pending'];

function addDaysStamp(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(`${label} after ${timeoutMs / 1000} seconds.`)), timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

const emptyReferral = {
  direction: 'Inbound' as ReferralDirection,
  partnerId: '',
  clientLabel: '',
  outcome: 'Introduced' as Referral['outcome'],
  note: '',
};

function AppIcon({ name, size = 20, color = COLORS.ink }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

function Pill({
  label,
  active = false,
  disabled = false,
  onPress,
  icon,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  icon?: IconName;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      activeOpacity={0.75}
      disabled={disabled}
      onPress={onPress}
      style={[styles.pill, active && styles.pillActive, disabled && { opacity: 0.5 }]}
    >
      {icon ? <AppIcon name={icon} size={14} color={active ? COLORS.white : COLORS.inkSoft} /> : null}
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function DropdownField({
  label,
  value,
  options,
  onChange,
  icon,
}: {
  label: string;
  value: string;
  options: { label: string; value: string; detail?: string }[];
  onChange: (value: string) => void;
  icon: IconName;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => (open ? beginOverlay() : undefined), [open]);
  const selected = options.find((option) => option.value === value) || options[0];
  return (
    <View style={styles.dropdownField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        accessibilityLabel={`${label}: ${selected?.label || value}`}
        accessibilityRole="button"
        activeOpacity={0.8}
        onPress={() => setOpen(true)}
        style={styles.dropdownButton}
      >
        <View style={styles.dropdownLeading}><AppIcon name={icon} size={18} color={COLORS.forest} /></View>
        <Text numberOfLines={1} style={styles.dropdownValue}>{selected?.label || value}</Text>
        <AppIcon name="chevron-down" size={18} color={COLORS.gray} />
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setOpen(false)}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <View style={styles.dropdownSheetHeader}>
              <View>
                <Text style={styles.dropdownSheetEyebrow}>SELECT</Text>
                <Text style={styles.dropdownSheetTitle}>{label}</Text>
              </View>
              <TouchableOpacity accessibilityLabel={`Close ${label}`} onPress={() => setOpen(false)} style={styles.closeButton}><AppIcon name="close" size={21} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.dropdownOptions}>
              {options.map((option) => {
                const active = option.value === value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => { onChange(option.value); setOpen(false); }}
                    style={[styles.dropdownOption, active && styles.dropdownOptionActive]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive]}>{option.label}</Text>
                      {option.detail ? <Text style={styles.dropdownOptionDetail}>{option.detail}</Text> : null}
                    </View>
                    {active ? <AppIcon name="checkmark-circle" size={20} color={COLORS.forest} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function MultiSelectDropdown({
  label,
  values,
  options,
  onChange,
  icon,
  emptyLabel = 'Any therapeutic need',
  selectedNoun = 'needs',
}: {
  label: string;
  values: string[];
  options: string[];
  onChange: (values: string[]) => void;
  icon: IconName;
  emptyLabel?: string;
  selectedNoun?: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => (open ? beginOverlay() : undefined), [open]);
  const [draftValues, setDraftValues] = useState<string[]>(values);
  const summary = values.length === 0
    ? emptyLabel
    : values.length === 1
      ? values[0]
      : `${values.length} ${selectedNoun} selected`;
  const toggle = (option: string) => setDraftValues((current) => current.includes(option)
    ? current.filter((item) => item !== option)
    : [...current, option]);
  const applySelections = () => {
    onChange(draftValues);
    setOpen(false);
  };

  return (
    <View style={styles.dropdownField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        accessibilityLabel={`${label}: ${summary}`}
        accessibilityRole="button"
        activeOpacity={0.8}
        onPress={() => { setDraftValues(values); setOpen(true); }}
        style={styles.dropdownButton}
      >
        <View style={styles.dropdownLeading}><AppIcon name={icon} size={18} color={COLORS.forest} /></View>
        <Text numberOfLines={1} style={styles.dropdownValue}>{summary}</Text>
        {values.length ? <View style={styles.multiSelectCount}><Text style={styles.multiSelectCountText}>{values.length}</Text></View> : null}
        <AppIcon name="chevron-down" size={18} color={COLORS.gray} />
      </TouchableOpacity>
      <Modal transparent visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setOpen(false)}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <View style={styles.dropdownSheetHeader}>
              <View>
                <Text style={styles.dropdownSheetEyebrow}>SELECT MULTIPLE</Text>
                <Text style={styles.dropdownSheetTitle}>{label}</Text>
              </View>
              <TouchableOpacity onPress={applySelections} style={styles.multiSelectDone}><Text style={styles.multiSelectDoneText}>Done</Text></TouchableOpacity>
            </View>
            <View style={styles.multiSelectActions}>
              <Text style={styles.multiSelectSelectionText}>{draftValues.length ? `${draftValues.length} selected` : 'No filters selected'}</Text>
              {draftValues.length ? <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Clear all ${label} selections`} style={styles.multiSelectClearButton} onPress={() => setDraftValues([])}><Text style={styles.multiSelectClear}>Clear all</Text></TouchableOpacity> : null}
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.dropdownOptions}>
              {options.map((option) => {
                const active = draftValues.includes(option);
                return (
                  <TouchableOpacity key={option} accessibilityRole="checkbox" accessibilityState={{ checked: active }} onPress={() => toggle(option)} style={[styles.dropdownOption, active && styles.dropdownOptionActive]}>
                    <Text style={[styles.dropdownOptionText, styles.multiSelectOptionText, active && styles.dropdownOptionTextActive]}>{option}</Text>
                    <AppIcon name={active ? 'checkbox' : 'square-outline'} size={21} color={active ? COLORS.forest : COLORS.gray} />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function SectionTitle({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) {
  return (
    <View style={styles.sectionTitleRow}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action ? (
        <TouchableOpacity onPress={onPress} style={styles.textAction}>
          <Text style={styles.textActionLabel}>{action}</Text>
          <AppIcon name="chevron-forward" size={14} color={COLORS.forest} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function Initials({ name, size = 48 }: { name: string; size?: number }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  return (
    <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.initialsText, { fontSize: size * 0.32 }]}>{letters || 'R'}</Text>
    </View>
  );
}

function PartnerCard({
  partner,
  onPress,
  onShare,
  compact = false,
  lastReferralOn,
  integrity,
}: {
  partner: Partner;
  onPress: () => void;
  onShare?: () => void;
  compact?: boolean;
  lastReferralOn?: string;
  // Credentials on file (Program Integrity Watch); undefined hides the chip.
  integrity?: ProgramIntegrity;
}) {
  const insurancePlanCount = partner.insurance.filter((plan) => plan !== 'Cash pay').length;
  return (
    <View style={[styles.partnerCard, compact && styles.partnerCardCompact]}>
      <TouchableOpacity activeOpacity={0.84} onPress={onPress}>
        <View style={styles.partnerCardTop}>
          <Initials name={partner.organization} size={compact ? 44 : 50} />
          <View style={styles.partnerCardIdentity}>
            <Text style={styles.partnerOrg} numberOfLines={1}>{partner.organization}</Text>
            <Text style={styles.partnerName} numberOfLines={1}>{partner.name}</Text>
          </View>
          {partner.favorite ? <AppIcon name="heart" size={18} color={COLORS.coral} /> : <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />}
        </View>
        <View style={styles.metaRow}>
          <View style={[styles.typeBadge, styles.partnerTypeBadge]}><Text numberOfLines={1} style={styles.typeBadgeText}>{partnerTypeLabel(partner)}</Text></View>
          <Text numberOfLines={1} style={styles.metaText}>{partner.city}, {partner.state}</Text>
        </View>
        {!compact ? (
          <View style={styles.tagRow}>
            {partner.therapies.slice(0, 3).map((therapy) => <View key={therapy} style={styles.miniTag}><Text style={styles.miniTagText}>{therapy}</Text></View>)}
            {partner.therapies.length > 3 ? <Text style={styles.moreTags}>+{partner.therapies.length - 3}</Text> : null}
          </View>
        ) : null}
      </TouchableOpacity>
      {!compact ? (
        <View style={styles.partnerFooter}>
            <View style={{ flex: 1, flexShrink: 1 }}>
              <Text style={styles.partnerFooterText}>{insurancePlanCount ? `${insurancePlanCount} insurance ${insurancePlanCount === 1 ? 'plan' : 'plans'}` : 'Cash pay only'} · {partnerActivityLine(partner, lastReferralOn)}</Text>
              {hasFinancialRelationship(partner) ? (
                <View style={[styles.disclosureBadge, { alignSelf: 'flex-start', marginTop: 6 }]}><AppIcon name="information-circle-outline" size={12} color={COLORS.coral} /><Text style={styles.disclosureBadgeText}>Disclosed relationship · {financialRelationshipLabel(partner.financialRelationship)}</Text></View>
              ) : null}
              {integrity ? <View style={styles.credentialChipRow}><ShieldChip integrity={integrity} /></View> : null}
            </View>
            {onShare ? (
              <TouchableOpacity accessibilityLabel={`Share ${partner.organization}`} accessibilityRole="button" onPress={onShare} style={styles.cardShareButton}>
                <AppIcon name="share-outline" size={17} color={COLORS.forest} />
              </TouchableOpacity>
            ) : null}
        </View>
      ) : null}
    </View>
  );
}

function EmptyState({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  return (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}><AppIcon name={icon} size={25} color={COLORS.forest} /></View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

type TimePeriod = 'AM' | 'PM';

function formatTwelveHourInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  const hourLength = digits.length === 3 && !digits.startsWith('0') ? 1 : 2;
  return `${digits.slice(0, hourLength)}:${digits.slice(hourLength)}`;
}

function storedTimeToTwelveHour(value?: string): { time: string; timePeriod: TimePeriod } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!match) return { time: '', timePeriod: 'AM' };
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return { time: '', timePeriod: 'AM' };
  return {
    time: `${hour % 12 || 12}:${String(minute).padStart(2, '0')}`,
    timePeriod: hour >= 12 ? 'PM' : 'AM',
  };
}

function twelveHourToStoredTime(value: string, period: TimePeriod): string | null {
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;
  const hourDigits = digits.length <= 2 ? digits : digits.slice(0, digits.length - 2);
  const minuteDigits = digits.length <= 2 ? '00' : digits.slice(-2);
  const hour = Number(hourDigits);
  const minute = Number(minuteDigits);
  if (!Number.isInteger(hour) || hour < 1 || hour > 12 || !Number.isInteger(minute) || minute > 59) return null;
  const hour24 = (hour % 12) + (period === 'PM' ? 12 : 0);
  return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export default function App() {
  // A wide browser window: sidebar instead of the bottom tabs (web-layout.ts).
  const wideWeb = useWideWeb();
  const [tab, setTab] = useState<Tab>('home');
  const [partners, setPartners] = useState<Partner[]>(initialPartners);
  const [referrals, setReferrals] = useState<Referral[]>(initialReferrals);
  const [referralMatches, setReferralMatches] = useState<ReferralMatch[]>(initialReferralMatches);
  const [loaded, setLoaded] = useState(false);
  const [authResolved, setAuthResolved] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  // True while the app was opened from a password-recovery email link and the
  // user has not yet set (or declined to set) a new password.
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [offline, setOffline] = useState(false);
  const [queuedWrites, setQueuedWrites] = useState(0);
  const [touches, setTouches] = useState<Touch[]>([]);
  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);
  const [showAddPartner, setShowAddPartner] = useState(false);
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [showAddReferral, setShowAddReferral] = useState(false);
  const [activeReferralMatchId, setActiveReferralMatchId] = useState<string | null>(null);
  const [touchPartner, setTouchPartner] = useState<Partner | null>(null);
  const [touchKind, setTouchKind] = useState<TouchKind>('call');
  const [touchNote, setTouchNote] = useState('');
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [scorecards, setScorecards] = useState<Record<string, PartnerScorecard>>({});
  // Case files (v3): the family file behind the ledger. Loaded after sign-in
  // from the cases tables; contacts/events/documents are per-case overlays
  // fetched when a case file is opened (kept server-side until then).
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  // The case file open right now, for work that finishes after an await: an
  // upload, an RPC, or a refresh started while another case was open must
  // never land in this one.
  const activeCaseIdRef = useRef<string | null>(null);
  activeCaseIdRef.current = activeCaseId;
  // Case-file fields that save when editing ends (summary, quote, paid). A
  // value still being typed when the file closes or another editor opens is
  // saved first instead of being lost with the keyboard.
  const pendingCaseFieldsRef = useRef<{ caseId: string; summary?: string; quoted?: string; paid?: string } | null>(null);
  // Every contact in the workspace, loaded with the case list so each case
  // card can show the family's primary name and phone. The open file's own
  // contact list is derived below; edits replace that case's slice in here.
  const [allCaseContacts, setAllCaseContacts] = useState<CaseContact[]>([]);
  // Follow-up outreach sheet. `origin` is where it renders: inside the case
  // file or partner profile when opened there (iOS presents a modal only from
  // the topmost one), otherwise at the root.
  const [outreach, setOutreach] = useState<(OutreachSheetRequest & { origin: 'root' | 'case' | 'partner' }) | null>(null);
  // Latest state for work that runs after an await or a retry timer (the
  // first follow-up of a newly added partner), where the render closure is stale.
  const latestSnapshotRef = useRef<Snapshot | null>(null);
  // A sheet opened inside the case file or partner profile closes with it,
  // so it can never reappear later over a different case, partner, or account.
  useEffect(() => {
    setOutreach((current) => {
      if (!current) return current;
      if (current.origin === 'case' && (current.target.kind !== 'case' || current.target.caseId !== activeCaseId)) return null;
      if (current.origin === 'partner' && (current.target.kind !== 'partner' || current.target.partnerId !== selectedPartner?.id)) return null;
      return current;
    });
  }, [activeCaseId, selectedPartner?.id]);
  const caseContacts = useMemo(
    () => (activeCaseId ? allCaseContacts.filter((item) => item.caseId === activeCaseId) : []),
    [allCaseContacts, activeCaseId],
  );
  const setCaseContacts = useCallback((caseId: string, next: CaseContact[]) => {
    setAllCaseContacts((current) => [...current.filter((item) => item.caseId !== caseId), ...next]);
  }, []);
  const [caseEvents, setCaseEvents] = useState<CaseEvent[]>([]);
  const [caseDocuments, setCaseDocuments] = useState<CaseDocument[]>([]);
  // Insurance workflow: the family's plan and the VOB requests, per case,
  // read from the server when a case opens or a match links to one. Not
  // part of the offline copy: a case file opened without a connection shows
  // "needs a connection" on the Benefits card instead.
  const [benefitsByCase, setBenefitsByCase] = useState<Record<string, CaseBenefits | null>>({});
  const [vobsByCase, setVobsByCase] = useState<Record<string, VobRequest[]>>({});
  const [benefitsLoadedFor, setBenefitsLoadedFor] = useState<Record<string, 'remote' | 'unavailable'>>({});
  const [benefitsForm, setBenefitsForm] = useState<CaseBenefitsFormState | null>(null);
  const [vobForm, setVobForm] = useState<VobRequestFormState | null>(null);
  // Referrals > Handoffs (src/lib/HandoffsSheet.tsx).
  const [showHandoffs, setShowHandoffs] = useState(false);
  const [vobRowLimit, setVobRowLimit] = useState(LIST_ROWS_SHOWN);
  const vobFormOpen = Boolean(vobForm);
  useEffect(() => { if (!vobFormOpen) setVobRowLimit(LIST_ROWS_SHOWN); }, [vobFormOpen]);
  const [vobAnswerForm, setVobAnswerForm] = useState<VobAnswerFormState | null>(null);
  const [vobSaving, setVobSaving] = useState(false);
  // True cost to the family (src/lib/family-cost.ts): the length of stay each
  // case's estimates use (30 days until changed; this device, this session),
  // and whether the server stores the amounts (false before 20261104120000).
  const [costDaysByCase, setCostDaysByCase] = useState<Record<string, number>>({});
  const [benefitCostsAvailable, setBenefitCostsAvailable] = useState(true);
  // "Which of my partners take this plan?" from partners_for_plan, keyed by
  // "<plan>|<state>". The Directory filter and the VOB suggestion list read it.
  const [planStatuses, setPlanStatuses] = useState<Record<string, PartnerPlanStatus[]>>({});
  const [directoryPlan, setDirectoryPlan] = useState('');
  const [caseListSource, setCaseListSource] = useState<CachedCopyState | null>(null);
  const [caseFileSource, setCaseFileSource] = useState<CachedCopyState | null>(null);
  // Pull-to-refresh on the Today, Cases, Directory and Referrals lists.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState('');
  // Queued offline changes the server refused, set aside so everything else
  // keeps syncing; the user reviews them (retry or discard) from a banner.
  const [rejectedWrites, setRejectedWrites] = useState(0);
  const [rejectedList, setRejectedList] = useState<RejectedWrite[] | null>(null);
  const [rejectedBusy, setRejectedBusy] = useState(false);
  const lastServerRefreshAtRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<'ok' | 'offline'> | null>(null);
  const catchUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const catchUpTriesRef = useRef(0);
  const refreshFromServerRef = useRef<((trigger: 'foreground' | 'pull') => Promise<'ok' | 'offline'>) | null>(null);
  const [showNewCase, setShowNewCase] = useState(false);
  const [showClosedCases, setShowClosedCases] = useState(false);
  // Long lists show this many rows, then "Show more" (search reaches them all):
  // a large practice's closed cases and referral history ran to thousands of
  // rows rendered at once, again on every keystroke anywhere in the app.
  const [closedCaseLimit, setClosedCaseLimit] = useState(LIST_ROWS_SHOWN);
  const [todayRowLimits, setTodayRowLimits] = useState<Record<TodayListSection, number>>({ overdue: TODAY_ROWS_SHOWN, needsNextStep: TODAY_ROWS_SHOWN, today: TODAY_ROWS_SHOWN, partnersDue: TODAY_ROWS_SHOWN });
  const [caseSearch, setCaseSearch] = useState('');
  const [caseSearchResults, setCaseSearchResults] = useState<CaseSearchResult[] | null>(null);
  const [pendingCaseMatchId, setPendingCaseMatchId] = useState<string | null>(null);
  const [caseSearching, setCaseSearching] = useState(false);
  const [caseForm, setCaseForm] = useState(makeEmptyCaseForm);
  const [caseContactForm, setCaseContactForm] = useState<CaseContactFormState | null>(null);
  const [caseEditForm, setCaseEditForm] = useState<CaseEditFormState | null>(null);
  const [caseBusinessForm, setCaseBusinessForm] = useState<CaseBusinessFormState | null>(null);
  const [casePaymentForm, setCasePaymentForm] = useState<CasePaymentFormState | null>(null);
  const [timelineDraft, setTimelineDraft] = useState('');
  const [timelineKind, setTimelineKind] = useState<CaseEventKind>('note');
  const [quickNoteContact, setQuickNoteContact] = useState<{ contact: CaseContact; kind: 'call' | 'text' | 'email' } | null>(null);
  const [quickNoteText, setQuickNoteText] = useState('');
  const [docLabel, setDocLabel] = useState('');
  const [docUploading, setDocUploading] = useState(false);
  const [docView, setDocView] = useState<{ url: string; mimeType: string; label: string } | null>(null);
  // Match Packet compose state: which partner + which match profile the
  // packet is for, and whether the assign-on-send flow should run.
  // licenseOverride: the practitioner went ahead past a license concern
  // (Program Integrity Watch); the packet's timeline entry says so.
  const [packetTarget, setPacketTarget] = useState<{ partner: Partner; match: ReferralMatch; assignOnSend: boolean; licenseOverride?: LicenseConcern | null } | null>(null);
  const [packetAudience, setPacketAudience] = useState<PacketAudience>('family');
  const [packetText, setPacketText] = useState('');
  // "Add the case brief" (src/lib/case-brief.ts) is reading the case's family assessment.
  const [packetBriefBusy, setPacketBriefBusy] = useState(false);
  // The financial-relationship disclosure was missing from the edited packet
  // and was put back on the end before sharing; the composer says so.
  const [packetDisclosureRestored, setPacketDisclosureRestored] = useState(false);
  // One-tap confirm shown when Share.share can't tell us whether the user
  // actually sent (iOS reports dismiss and send identically in most cases).
  const [packetSendConfirm, setPacketSendConfirm] = useState(false);
  // Outcome capture sheet, opened when completing an admit-check follow-up.
  const [outcomeFollowUp, setOutcomeFollowUp] = useState<FollowUp | null>(null);
  const [outcomeAnswer, setOutcomeAnswer] = useState<'yes' | 'no' | null>(null);
  const [outcomeAdmittedOn, setOutcomeAdmittedOn] = useState('');
  const [outcomeStars, setOutcomeStars] = useState(0);
  const [outcomeNote, setOutcomeNote] = useState('');
  // Post-placement check-ins (kind 'check_in') reuse the same sheet with one
  // question: still enrolled, completed, or left before completing.
  const [outcomeStatus, setOutcomeStatus] = useState<'enrolled' | 'completed' | 'left' | null>(null);
  const [notifPrePromptVisible, setNotifPrePromptVisible] = useState(false);
  const [welcomeVisible, setWelcomeVisible] = useState(false);
  const [showOrgProfile, setShowOrgProfile] = useState(false);
  const [orgProfileForm, setOrgProfileForm] = useState<OrgProfileForm>(makeEmptyOrgProfileForm);
  const [orgProfileExisting, setOrgProfileExisting] = useState<OrgDirectoryProfile | null>(null);
  const [orgProfileSaving, setOrgProfileSaving] = useState(false);
  const [notificationPermissionState, setNotificationPermissionState] = useState<'authorized' | 'askable' | 'blocked' | 'unsupported'>('unsupported');
  const [pendingNotificationPartnerId, setPendingNotificationPartnerId] = useState<string | null>(null);
  const authGenerationRef = useRef(0);
  const mutationActiveRef = useRef<symbol | null>(null);
  // Today Command Center (v4)
  const [partnerSnoozes, setPartnerSnoozes] = useState<Record<string, string>>({});
  const [showHomeMore, setShowHomeMore] = useState(false);
  const [doneCard, setDoneCard] = useState<TodayCard | null>(null); // "Done — what's next?" sheet
  const [nextStepCard, setNextStepCard] = useState<TodayCard | null>(null); // Set-next-step sheet
  const [caseNextStepCaseId, setCaseNextStepCaseId] = useState<string | null>(null); // Case-file next-step editor
  const [doneStatusPicker, setDoneStatusPicker] = useState(false); // Close-the-loop case status picker
  const [caseCloseLoopSaving, setCaseCloseLoopSaving] = useState(false);
  const [stepForm, setStepForm] = useState<{ kind: FollowUpKind; when: WhenChoice; customDate: string; time: string; timePeriod: TimePeriod; waitingOn: string; note: string }>({ kind: 'follow_up', when: 'tomorrow', customDate: '', time: '', timePeriod: 'AM', waitingOn: '', note: '' });
  const [snoozeCard, setSnoozeCard] = useState<TodayCard | null>(null);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickAddForm, setQuickAddForm] = useState<{ kind: FollowUpKind; title: string; targetType: 'none' | 'case' | 'partner'; targetId: string; targetSearch: string; when: WhenChoice; customDate: string; time: string; timePeriod: TimePeriod; waitingOn: string }>({ kind: 'follow_up', title: '', targetType: 'none', targetId: '', targetSearch: '', when: 'today', customDate: '', time: '', timePeriod: 'AM', waitingOn: '' });
  const [contactPick, setContactPick] = useState<{ card: TodayCard; action: 'call' | 'text'; contacts: CaseContact[] } | null>(null);
  const [todayQuickNote, setTodayQuickNote] = useState<{ card: TodayCard; action: 'call' | 'text'; contact?: CaseContact } | null>(null);
  const [partnerForm, setPartnerForm] = useState<PartnerForm>(makeEmptyPartnerForm);
  const [referralForm, setReferralForm] = useState(emptyReferral);
  const [referralSearch, setReferralSearch] = useState('');
  const [referralDirectionFilter, setReferralDirectionFilter] = useState<'All' | ReferralDirection>('All');
  const [referralRowLimit, setReferralRowLimit] = useState(LIST_ROWS_SHOWN);
  useEffect(() => { setReferralRowLimit(LIST_ROWS_SHOWN); }, [referralSearch, referralDirectionFilter]);
  const [showBusinessDashboard, setShowBusinessDashboard] = useState(false);
  const [showWorkspace, setShowWorkspace] = useState(false);
  const workspaceVisitRef = useRef(0);
  useEffect(() => {
    workspaceVisitRef.current += 1;
  }, [showWorkspace]);
  // Lead capture: the "New lead" quick-add sheet, the workspace's first-call
  // target and intake token (advisory; defaults when offline), and a slow
  // tick that keeps the NEW LEADS waiting clocks moving.
  const [showNewLead, setShowNewLead] = useState(false);
  // A New lead or New case that did not save keeps its draft and its ids:
  // the sheet reopens filled in, with the reason and a Retry that sends the
  // same ids again (the server treats a same-id retry that landed as success).
  // Every failed save waits here, oldest first, until it is retried or
  // cancelled: a second failure (lead A fails while the sheet is open on lead
  // B, then B fails too, e.g. both offline) must never displace the first,
  // which would then be lost without a word.
  const [leadRetries, setLeadRetries] = useState<LeadRetry[]>([]);
  const [caseRetries, setCaseRetries] = useState<CaseRetry[]>([]);
  // The retry the open New lead sheet / New case form was opened FOR (null:
  // a new one). Only its Save sends the kept ids: a lead that fails while the
  // sheet is open on another lead must not lend that lead its ids (a same-id
  // retry of a lead that did land is a no-op, so the second lead would be
  // dropped) nor its notice. It waits in leadRetries / caseRetries instead.
  const [leadSheetRetry, setLeadSheetRetry] = useState<LeadRetry | null>(null);
  const [caseFormRetry, setCaseFormRetry] = useState<CaseRetry | null>(null);
  // The retries waiting, for the reopen timers (state in their closures is
  // stale). A failed save's sheet reopens once the screen is clear, and only
  // while its retry is still waiting: saving or cancelling it (from a New
  // lead / New case opened meanwhile) or signing out drops the reopen.
  // Saving a different lead meanwhile, or another failing, does not.
  const leadRetriesRef = useRef<LeadRetry[]>([]);
  const caseRetriesRef = useRef<CaseRetry[]>([]);
  leadRetriesRef.current = leadRetries;
  caseRetriesRef.current = caseRetries;
  const leadSheetRetryRef = useRef<LeadRetry | null>(null);
  leadSheetRetryRef.current = leadSheetRetry;
  // The account whose unsaved leads have been read back from this device:
  // until then nothing is written (an empty list on screen must never
  // replace the stored ones before they are read).
  const pendingLeadsLoadedForRef = useRef<string | null>(null);
  const pendingLeadRetryRunningRef = useRef(false);
  const [leadSettings, setLeadSettings] = useState<LeadSettings>(DEFAULT_LEAD_SETTINGS);
  // Team basics: who is in the workspace (names on timeline rows, the
  // assignee pickers, "Take this lead") and the Today scope. A scope of null
  // means "not chosen yet": the default follows the member count (Mine with
  // staff, Everyone solo). A solo workspace never shows any of this.
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [todayScopeChoice, setTodayScopeChoice] = useState<TodayScope | null>(null);
  const [pendingNotificationCaseId, setPendingNotificationCaseId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => new Date());
  // The local day Today is sorted against (due today vs overdue). It moves at
  // midnight and on every return to the foreground, so a list left open
  // overnight, or reopened offline the next morning, is never a day behind.
  const [todayStamp, setTodayStamp] = useState(localDateStamp);
  const [entitlements, setEntitlements] = useState<EntitlementState>(NO_ENTITLEMENTS);
  const [showGlobalDirectory, setShowGlobalDirectory] = useState(false);
  // Import partners from the iPhone's contacts or (web) a .csv / .vcf file.
  const [showPartnerImport, setShowPartnerImport] = useState(false);
  // Day review: notes from the day (a recorder's summary, call notes) read by
  // AI on the user's own key, approved row by row (docs/DAY_REVIEW.md).
  const [showDayReview, setShowDayReview] = useState(false);
  // Recorders connected (Fieldy, Plaud): new recordings waiting (counted,
  // never reviewed until the user opens them), and which one the review
  // opened to read.
  const [recordingsWaiting, setRecordingsWaiting] = useState<Record<RecorderId, number>>({ fieldy: 0, plaud: 0 });
  const [dayReviewRecorder, setDayReviewRecorder] = useState<RecorderId | null>(null);
  const [showMatchExplanation, setShowMatchExplanation] = useState(false);
  const [directorySubmitBusy, setDirectorySubmitBusy] = useState(false);
  // Incremented after the account joins a different practice workspace, which
  // re-homes its rows server-side; bumping it re-runs the hydration effect.
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [businessData, setBusinessData] = useState<BusinessData>({ stages: [], integrations: [] });
  const [businessLoading, setBusinessLoading] = useState(false);
  const [businessError, setBusinessError] = useState('');
  const [search, setSearch] = useState('');
  const [directoryType, setDirectoryType] = useState('All');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const selectedMatchIdRef = useRef<string | null>(null);
  selectedMatchIdRef.current = selectedMatchId;
  // The Match form as last loaded from a profile, and as on screen now: equal
  // means nothing was typed since (launch then loads the server's version).
  const appliedMatchFormRef = useRef('');
  const currentMatchFormRef = useRef('');
  // Every load into the form (a profile picked, a new match started, launch):
  // a load that leaves the form looking the same still counts as a choice.
  const matchFormLoadsRef = useRef(0);
  const [matchClientLabel, setMatchClientLabel] = useState('');
  const [matchType, setMatchType] = useState('Any type');
  const [matchInsurance, setMatchInsurance] = useState('Cash pay');
  const [matchNetworkPreferences, setMatchNetworkPreferences] = useState<InsuranceNetworkPreference[]>(['In-network']);
  const [matchState, setMatchState] = useState('ANY');
  const [matchBudget, setMatchBudget] = useState('');
  const [matchTherapies, setMatchTherapies] = useState<string[]>([]);
  // Matching integrity: who the client is, where the family wants care, and
  // which selected needs are must-haves (hide a program) versus preferred
  // (score it). MAT is must-have by default when selected.
  const [matchPopulation, setMatchPopulation] = useState<ClientPopulation>('Any');
  const [matchLocationPreference, setMatchLocationPreference] = useState<LocationPreference>('No preference');
  const [matchMustHave, setMatchMustHave] = useState<string[]>([]);
  // "Has a bed for": off by default. When turned on, the client's population
  // picks men / women; the clinician can change it. Live counts come from
  // each linked directory listing (src/lib/beds.ts), never from the partner.
  const [bedFilterOn, setBedFilterOn] = useState(false);
  const [bedFor, setBedFor] = useState<BedFor>('any');
  const [listingBeds, setListingBeds] = useState<Record<string, ListingBedsStatus>>({});
  // Program Integrity Watch: bumped by every full refresh so credentials
  // (online only, never cached) are read again with everything else.
  const [credentialsNonce, setCredentialsNonce] = useState(0);
  // Placement Request: the "Ask programs" sheet, the answers screen, and a
  // program chosen there, handed to Assign & refer / Send packet once the
  // answers screen has closed. Answers never change the ranking.
  const [placementSheet, setPlacementSheet] = useState<PlacementSheetRequest | null>(null);
  const [placementCompareId, setPlacementCompareId] = useState<string | null>(null);
  const [pendingPlacementChoice, setPendingPlacementChoice] = useState<{ matchId: string; partnerId: string; choice: CompareChoice } | null>(null);
  // Level-of-care assessment: the case whose assessment sheet is showing,
  // inside the case file's own sheet (CaseDetailModal swaps its contents).
  // The sheet's guarded "back" for the Modal's onRequestClose.
  const [assessmentCaseId, setAssessmentCaseId] = useState<string | null>(null);
  // The family assessment on a case (src/lib/FamilyAssessmentSheet.tsx), and
  // the head start it gives the level-of-care sheet when opened from it.
  const [familyAssessmentCaseId, setFamilyAssessmentCaseId] = useState<string | null>(null);
  const [levelOfCareSeed, setLevelOfCareSeed] = useState<LevelOfCareSeed | null>(null);
  // What "See matches from these answers" filled in on the Match form, shown above it until another match loads.
  const [matchFromAnswers, setMatchFromAnswers] = useState<{ caseId: string; used: string[]; toCheck: string[] } | null>(null);
  const assessmentBackRef = useRef<() => void>(() => setAssessmentCaseId(null));
  // The family assessment sheet's card reading arrives after a wait: it is
  // handed to the newest render's handler, which checks the case is still
  // the one open and reads the plan as it is now.
  const cardReadRef = useRef<(caseId: string, reading: CardReading) => void>(() => undefined);
  // The shortlist the clinician saw when they started an assignment, so the
  // placement record can say what was shown and at what rank the pick sat.
  const [pendingPlacement, setPendingPlacement] = useState<{ matchProfileId: string; rankedIds: string[]; candidates: PlacementCandidate[] } | null>(null);
  const [placementReason, setPlacementReason] = useState<PlacementReason | null>(null);
  const [placementReasonNote, setPlacementReasonNote] = useState('');
  const matchClientLabelRef = useRef<TextInput>(null);
  // Bind every mutation to the account from the render that initiated it. If
  // auth changes mid-flight, store.ts rejects the stale account ID.
  const activeUserId = session?.user?.id || '';
  const activeUserIdRef = useRef(activeUserId);
  const activeOrgIdRef = useRef('');
  // Recorders connected: new recordings are counted when the app opens and
  // comes back (at most every 15 minutes), on this phone, straight from each
  // recorder; the Today card and the day review reminder follow the count.
  const fieldyCountRef = useRef({ at: 0, userId: '' });
  const fieldyCountGenerationRef = useRef(0);
  const recordingsWaitingRef = useRef<{ userId: string; counts: Record<RecorderId, number> }>({ userId: '', counts: { fieldy: 0, plaud: 0 } });
  const refreshFieldyWaiting = useCallback(async (force = false) => {
    const userId = activeUserIdRef.current;
    if (!userId || !recordersHere || !aiKeysSupported) return;
    const last = fieldyCountRef.current;
    if (!force && last.userId === userId && Date.now() - last.at < 15 * 60_000) return;
    fieldyCountRef.current = { at: Date.now(), userId };
    // Only the latest count counts: one started earlier that finishes later is dropped.
    const generation = ++fieldyCountGenerationRef.current;
    // Without an Anthropic key nothing can be reviewed: no card, no reminder.
    const key = await getAnthropicKey(userId).catch(() => null);
    const counts = key ? await Promise.all(RECORDERS.map((recorder) => countNewRecordings(recorder, userId))) : RECORDERS.map(() => 0);
    if (activeUserIdRef.current !== userId || generation !== fieldyCountGenerationRef.current) return;
    // A count that could not be read (offline, recorder down) keeps the last one
    // rather than saying nothing waits.
    const previous: Record<RecorderId, number> = recordingsWaitingRef.current.userId === userId ? recordingsWaitingRef.current.counts : { fieldy: 0, plaud: 0 };
    const next = { ...previous };
    RECORDERS.forEach((recorder, index) => { next[recorder.id] = counts[index] ?? previous[recorder.id]; });
    recordingsWaitingRef.current = { userId, counts: next };
    setRecordingsWaiting(next);
    void setDayReviewWaiting(RECORDERS.reduce((sum, recorder) => sum + next[recorder.id], 0), userId).catch(() => undefined);
  }, []);
  // Recordings just marked reviewed on this phone: the count (and with it the
  // reminder) drops at once. The recount that follows only confirms it, and
  // may fail or never answer.
  const lowerRecordingsWaiting = useCallback((recorder: RecorderId, reviewed: number) => {
    const userId = activeUserIdRef.current;
    if (!userId || reviewed <= 0 || recordingsWaitingRef.current.userId !== userId) return;
    const counts = { ...recordingsWaitingRef.current.counts };
    counts[recorder] = Math.max(0, counts[recorder] - reviewed);
    recordingsWaitingRef.current = { userId, counts };
    setRecordingsWaiting(counts);
    void setDayReviewWaiting(RECORDERS.reduce((sum, item) => sum + counts[item.id], 0), userId).catch(() => undefined);
  }, []);
  const fieldyWaiting = recordingsWaiting.fieldy + recordingsWaiting.plaud;
  const waitingRecorderRef = useRef<RecorderId | null>(null);
  // The recorder a "From your day" tap reads first: the one with the most waiting.
  const waitingRecorder: RecorderId | null = fieldyWaiting
    ? (recordingsWaiting.plaud > recordingsWaiting.fieldy ? 'plaud' : 'fieldy')
    : null;
  waitingRecorderRef.current = waitingRecorder;
  const waitingLine = recordingsWaiting.fieldy && recordingsWaiting.plaud
    ? `${fieldyWaiting} new recordings from Fieldy and Plaud`
    : recordingsWaiting.plaud
      ? `${recordingsWaiting.plaud} new Plaud ${recordingsWaiting.plaud === 1 ? 'recording' : 'recordings'}`
      : `${recordingsWaiting.fieldy} new Fieldy ${recordingsWaiting.fieldy === 1 ? 'conversation' : 'conversations'}`;
  useEffect(() => {
    if (!activeUserId) return undefined;
    void refreshFieldyWaiting(true);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void refreshFieldyWaiting(); });
    // The key added or removed: with none nothing can be reviewed, so the
    // card and the reminder go at once (and come back with a key).
    const unsubscribeKey = onAnthropicKeyChange((userId) => { if (userId === activeUserIdRef.current) void refreshFieldyWaiting(true); });
    return () => { subscription.remove(); unsubscribeKey(); };
  }, [activeUserId, refreshFieldyWaiting]);
  const businessLoadGenerationRef = useRef(0);
  const caseLoadGenerationRef = useRef(0);
  // Bumped by every local change (an optimistic write or a timeline entry). A
  // refresh that read the server before a change landed must not paint over
  // it: it skips applying what it read, and the next refresh catches up.
  const localChangeSerialRef = useRef(0);
  // Whether any sheet is up right now (kept current every render), so a sheet
  // opened on a timer never tries to present over another one.
  const anySheetOpenRef = useRef(false);
  // How many times the screen has gone from no sheet to a sheet. Work that
  // awaited compares it to tell that a sheet came up meanwhile, even one
  // already closed again (it may still be animating away).
  const sheetOpenedCountRef = useRef(0);
  // Sheets plus overlays (a picker, the share sheet) opened so far; both
  // counts only grow, so a change means one came up — maybe already gone.
  const screenOpenings = () => sheetOpenedCountRef.current + overlaysOpened();
  // The packet composer is closing (its nested confirm first, then itself).
  const packetClosingRef = useRef(false);
  // Each composer close gets a token; a rollback cancels a pending close.
  const packetCloseTokenRef = useRef(0);
  // A share sheet is up or on its way (beginShareSheet). A second tap before
  // it appears would ask iOS to present over it: that share never shows and
  // never settles, and its overlay would hold off every later sheet for good.
  const shareSheetRef = useRef(false);
  // When a notification asked to open something, and the case list as of the
  // latest render (the tap handler runs outside render).
  const pendingNotificationAtRef = useRef(0);
  const latestCasesRef = useRef<CaseRecord[]>([]);
  activeUserIdRef.current = activeUserId;

  const refreshBusiness = useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId) return;
    const requestGeneration = ++businessLoadGenerationRef.current;
    setBusinessLoading(true);
    setBusinessError('');
    try {
      const next = await fetchBusinessData();
      if (activeUserIdRef.current !== userId || requestGeneration !== businessLoadGenerationRef.current) return;
      setBusinessData(next);
    } catch (error) {
      if (activeUserIdRef.current !== userId || requestGeneration !== businessLoadGenerationRef.current) return;
      setBusinessError(describeError(error));
    } finally {
      if (activeUserIdRef.current === userId && requestGeneration === businessLoadGenerationRef.current) {
        setBusinessLoading(false);
      }
    }
  }, [session?.user?.id]);

  // Push a snapshot of in-memory state to the offline cache, refresh the
  // offline indicator + queued-write count, and recompute notifications.
  // Cases are app-side state (not part of the store Snapshot) and are passed
  // separately to the briefing scheduler.
  const syncDerived = useCallback(async (snapshot?: Snapshot, caseList?: CaseRecord[]) => {
    const userId = session?.user?.id;
    if (!userId) throw new Error('The account changed before local data could be saved.');
    const generation = authGenerationRef.current;
    const accountIsCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    // Taken now: a workspace switch while this waits on the cache lock never
    // gets this workspace's rows.
    const snapshotOrg = activeOrgIdRef.current || undefined;
    const data = snapshot || { partners, referrals, referralMatches, touches, followUps, scorecards };
    const activeCases = caseList ?? cases;
    await persistCache(data, userId, snapshotOrg);
    if (!accountIsCurrent()) throw new Error('The account changed before local data could be saved.');
    // Pending: still to send. Waiting (on a record the server lacks) and
    // rejected: the user's to review, so they sit in the banner, not the badge.
    const status = await syncStatus(userId).catch(() => null);
    if (!accountIsCurrent()) throw new Error('The account changed before local data could be saved.');
    const pending = status ? status.pending : await pendingWriteCount(userId);
    if (!accountIsCurrent()) throw new Error('The account changed before local data could be saved.');
    setQueuedWrites(pending);
    setOffline(pending > 0);
    setRejectedWrites(status ? status.waiting + status.rejected : 0);
    await withTimeout(
      rescheduleNotifications({ ...data, cases: activeCases }, userId),
      6000,
      'Notification scheduling timed out',
    );
    if (!accountIsCurrent()) throw new Error('The account changed before notification scheduling completed.');
  }, [session?.user?.id, partners, referrals, referralMatches, touches, followUps, scorecards, cases]);

  async function settleOptimisticWrite(
    operation: () => Promise<void>,
    nextSnapshot: Snapshot,
    previousSnapshot: Snapshot,
    rollback: () => void,
    label: string,
    nextCaseList?: CaseRecord[],
    previousCaseList?: CaseRecord[],
    // Called after a refused write is rolled back. Returning true means the
    // caller tells the user itself (a form reopened with a Retry), so the
    // generic "Not saved" alert is skipped: an alert up while a sheet
    // presents would wedge the sheet on iOS.
    options: { onRejected?: (error: unknown) => boolean } = {},
  ): Promise<boolean> {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const accountIsCurrent = () => Boolean(userId && activeUserIdRef.current === userId && authGenerationRef.current === generation);
    if (mutationActiveRef.current) {
      rollback();
      Alert.alert('Save in progress', `Wait for the current save to finish, then retry ${label.toLowerCase()}.`);
      return false;
    }
    localChangeSerialRef.current += 1;
    const mutationToken = Symbol(label);
    mutationActiveRef.current = mutationToken;
    let accepted = false;
    try {
      if (!accountIsCurrent()) return false;
      await operation();
      if (!accountIsCurrent()) return false;
      accepted = true; // Confirmed remotely or durably queued by store.ts.
      await syncDerived(nextSnapshot, nextCaseList);
      if (!accountIsCurrent()) return false;
      return true;
    } catch (error) {
      if (!accountIsCurrent()) return false;
      if (accepted) {
        Alert.alert('Local status unavailable', `${label} was accepted, but local status/notification refresh failed: ${describeError(error)}`);
        return true;
      }
      rollback();
      try {
        await syncDerived(previousSnapshot, previousCaseList);
        if (options.onRejected?.(error)) return false;
        if (error instanceof OfflineError) Alert.alert('Not saved', `${label} could not reach the server (no connection), so it was undone. Try again when you are back online.`);
        else Alert.alert('Not saved', `${label} was rejected and has been rolled back: ${describeError(error)}`);
      } catch (persistenceError) {
        Alert.alert('Not safely saved', `${label} was rejected (${describeError(error)}) and the rollback cache could not be persisted (${describeError(persistenceError)}). Refresh before continuing.`);
      }
      return false;
    } finally {
      if (mutationActiveRef.current === mutationToken) mutationActiveRef.current = null;
    }
  }

  // Event handlers execute synchronously until their first await. Checking
  // immediately before optimistic state changes guarantees the settlement call
  // takes the slot before another user action can interleave.
  function mutationSlotAvailable(label: string): boolean {
    if (!mutationActiveRef.current) return true;
    Alert.alert('Save in progress', `Wait for the current save to finish, then retry ${label.toLowerCase()}.`);
    return false;
  }

  // Apply a freshly loaded snapshot to state, restoring the match-form
  // selection exactly like the previous AsyncStorage loader did.
  // Every match field the form edits, from one saved profile (or blank), and
  // never a case link carried over from an earlier "Find placement".
  const applyMatchToForm = useCallback((match: ReferralMatch | null) => {
    appliedMatchFormRef.current = matchFormSignature(matchFormValuesFor(match));
    matchFormLoadsRef.current += 1;
    setMatchFromAnswers(null);
    setPendingCaseMatchId(null);
    setSelectedMatchId(match?.id || null);
    setMatchClientLabel(match?.clientLabel || '');
    setMatchType(match?.levelOfCare || 'Any type');
    setMatchState(match?.state || 'ANY');
    setMatchInsurance(match?.insurance || 'Cash pay');
    setMatchNetworkPreferences(match?.networkPreferences?.length ? match.networkPreferences : ['In-network']);
    setMatchBudget(match?.maxBudget ? String(match.maxBudget) : '');
    setMatchTherapies(match?.therapies || []);
    setMatchMustHave(match ? (match.mustHaveTherapies ?? defaultMustHaveNeeds(match.therapies)) : []);
    setMatchPopulation(match?.population || 'Any');
    setMatchLocationPreference(match?.locationPreference || 'No preference');
  }, []);

  // `resetMatchForm` is for a fresh load (sign-in, launch, account reset). A
  // refresh leaves the form alone — a profile being edited or a new draft —
  // unless the profile on screen was removed elsewhere.
  const applySnapshot = useCallback((snapshot: Snapshot, resetMatchForm = true) => {
    setPartners(snapshot.partners);
    setReferrals(snapshot.referrals);
    setTouches(snapshot.touches);
    setFollowUps(snapshot.followUps);
    setScorecards(snapshot.scorecards);
    setReferralMatches(snapshot.referralMatches);
    const onScreen = selectedMatchIdRef.current;
    if (!resetMatchForm && (!onScreen || snapshot.referralMatches.some((item) => item.id === onScreen))) return;
    applyMatchToForm(snapshot.referralMatches.find((item) => item.status === 'Matching') || null);
  }, [applyMatchToForm]);

  const resetAccountState = useCallback(() => {
    clearUnansweredSendKeys();
    clearPlacementAnswerLinks();
    // A review open for the account that signed out closes (it is cleared as it closes).
    setShowHandoffs(false);
    setShowPartnerImport(false);
    setShowDayReview(false);
    setDayReviewRecorder(null);
    setRecordingsWaiting({ fieldy: 0, plaud: 0 });
    recordingsWaitingRef.current = { userId: '', counts: { fieldy: 0, plaud: 0 } };
    setShowMatchExplanation(false);
    setOutreach(null);
    setAssessmentCaseId(null);
    setFamilyAssessmentCaseId(null);
    setLevelOfCareSeed(null);
    setPlacementSheet(null);
    setPlacementCompareId(null);
    setPendingPlacementChoice(null);
    setPendingNav(null);
    setPacketSendConfirm(false);
    packetClosingRef.current = false;
    packetCloseTokenRef.current += 1;
    setRejectedWrites(0);
    setRejectedList(null);
    setMembers([]);
    setTodayScopeChoice(null);
    setPendingNotificationCaseId(null);
    caseLoadGenerationRef.current += 1;
    businessLoadGenerationRef.current += 1;
    activeOrgIdRef.current = '';
    applySnapshot({ partners: [], referrals: [], referralMatches: [], touches: [], followUps: [], scorecards: {} });
    setEntitlements(NO_ENTITLEMENTS);
    setLeadSettings(DEFAULT_LEAD_SETTINGS);
    setCases([]);
    setAllCaseContacts([]);
    setCaseEvents([]);
    setCaseDocuments([]);
    setBenefitsByCase({});
    setVobsByCase({});
    setBenefitsLoadedFor({});
    setCostDaysByCase({});
    setBenefitCostsAvailable(true);
    setBenefitsForm(null);
    setVobForm(null);
    setVobAnswerForm(null);
    setPlanStatuses({});
    setDirectoryPlan('');
    setCaseListSource(null);
    setCaseFileSource(null);
    setPullRefreshing(false);
    setRefreshNotice('');
    lastServerRefreshAtRef.current = 0;
    refreshInFlightRef.current = null;
    if (catchUpTimerRef.current) clearTimeout(catchUpTimerRef.current);
    catchUpTimerRef.current = null;
    catchUpTriesRef.current = 0;
    setClosedCaseLimit(LIST_ROWS_SHOWN);
    setReferralRowLimit(LIST_ROWS_SHOWN);
    setTodayRowLimits({ overdue: TODAY_ROWS_SHOWN, needsNextStep: TODAY_ROWS_SHOWN, today: TODAY_ROWS_SHOWN, partnersDue: TODAY_ROWS_SHOWN });
    setActiveCaseId(null);
    setSelectedPartner(null);
    setTouchPartner(null);
    setTouchNote('');
    setPartnerForm(makeEmptyPartnerForm());
    setReferralForm(emptyReferral);
    setCaseForm(makeEmptyCaseForm());
    setCaseContactForm(null);
    setCaseEditForm(null);
    setCaseBusinessForm(null);
    setCasePaymentForm(null);
    setReferralSearch('');
    setReferralDirectionFilter('All');
    setShowBusinessDashboard(false);
    setShowWorkspace(false);
    setShowGlobalDirectory(false);
    // Forms and prompts close too. Left open, they come back on their own
    // once the reload finishes (beside any prompt it raises), and the
    // directory-profile form would publish the previous workspace's listing.
    setShowAddPartner(false);
    setEditingPartnerId(null);
    setShowAddReferral(false);
    setActiveReferralMatchId(null);
    setShowOrgProfile(false);
    setOrgProfileExisting(null);
    setOrgProfileForm(makeEmptyOrgProfileForm());
    setWelcomeVisible(false);
    setPendingPlacement(null);
    setBusinessData({ stages: [], integrations: [] });
    setBusinessLoading(false);
    setBusinessError('');
    setPacketTarget(null);
    setPacketText('');
    setDoneCard(null);
    setDoneStatusPicker(false);
    setCaseCloseLoopSaving(false);
    setNextStepCard(null);
    setSnoozeCard(null);
    setQuickNoteContact(null);
    setTodayQuickNote(null);
    setContactPick(null);
    setPartnerSnoozes({});
    setPendingNotificationPartnerId(null);
    setQueuedWrites(0);
    setOffline(false);
    setNotifPrePromptVisible(false);
    setNotificationPermissionState('unsupported');
    // Drafts and pickers from the previous account never carry over.
    setQuickAddForm({ kind: 'follow_up', title: '', targetType: 'none', targetId: '', targetSearch: '', when: 'today', customDate: '', time: '', timePeriod: 'AM', waitingOn: '' });
    setShowQuickAdd(false);
    setCaseSearch('');
    setCaseSearchResults(null);
    setOutcomeFollowUp(null);
    setDocView(null);
    setShowNewLead(false);
    setShowNewCase(false);
    // A draft kept for a retry belongs to the previous account. Its copy on
    // the device stays under that account and comes back at its next sign-in.
    pendingLeadsLoadedForRef.current = null;
    leadRetriesRef.current = [];
    caseRetriesRef.current = [];
    setLeadRetries([]);
    setCaseRetries([]);
    setLeadSheetRetry(null);
    setCaseFormRetry(null);
    setPacketDisclosureRestored(false);
    setTab('home');
  }, [applySnapshot]);

  // Resolve authentication separately from account hydration. The hydration
  // effect below runs on every user-id transition (including interactive sign
  // in) and generation-fences all async work against rapid account switching.
  // Auth session gate: resolve the current session; hydration is handled by
  // the user-id keyed effect below so interactive sign-in follows the same path.
  useEffect(() => {
    let mounted = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (event === 'SIGNED_OUT') setPasswordRecovery(false);
      if (event === 'INITIAL_SESSION' && !nextSession) {
        // No signal to refresh an expired login is not a sign-out: keep the
        // stored session for the offline cache (never for server writes).
        void offlineSessionFallback().then((fallback) => {
          if (!mounted) return;
          setSession(fallback);
          setAuthResolved(true);
        }).catch(() => { if (mounted) setAuthResolved(true); });
        return;
      }
      setSession(nextSession);
      setAuthResolved(true);
    });
    // Never strands an offline user on sign-in or waits out the ~25 s refresh retry.
    resolveLaunchSession()
      .then(({ session: launched }) => {
        if (!mounted) return;
        setSession(launched);
        setAuthResolved(true);
      })
      .catch(() => {
        if (mounted) setAuthResolved(true);
      });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Auth deep links (referralfit://auth/recovery, referralfit://auth/confirmed;
  // in a browser, the same paths on the web app's origin, read from the page
  // URL). supabase.ts sets detectSessionInUrl: false, so the tokens in the
  // link are exchanged here explicitly. A recovery link then opens
  // ResetPasswordScreen. Any app or page can open such a URL, so tokens are
  // used only on those two paths and only for a sign-up or reset this device
  // started in the last 24 hours (decideAuthLink, src/lib/auth-flows.ts); a
  // link for a different account than the one signed in asks before
  // switching. In a browser the tokens are then cleared from the address bar.
  useEffect(() => {
    let active = true;
    const webOrigin = currentWebOrigin();
    const here = webOrigin ? 'this browser' : 'this device';
    void pruneAuthFlowEmails();
    // iOS hands over the link while it is still waking the app, and requests
    // sent then are the ones that fail on a connection that went stale in the
    // background. Wait until the app is in front (at most 2 s).
    const whenActive = () => new Promise<void>((resolve) => {
      if (AppState.currentState === 'active') {
        resolve();
        return;
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        subscription.remove();
        resolve();
      };
      const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') finish(); });
      const timer = setTimeout(finish, 2000);
    });
    // Still no connection after the retries: the link's tokens are in hand
    // (the email link itself is used up), so keep them for Try again rather
    // than sending the person back for a new email.
    const offerRetry = (url: string, path: 'recovery' | 'confirmed') => Alert.alert(
      'No connection',
      `ReferralFit could not reach the server to finish ${path === 'recovery' ? 'your password reset' : 'confirming your email'}. Check your connection, then tap Try again. You only need a new link if you close ${webOrigin ? 'this page' : 'ReferralFit'} first.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Try again', onPress: () => openAuthUrl(url, { retry: true }) },
      ],
    );
    // getInitialURL and the 'url' event can both deliver the link that
    // launched the app: each link is handled once, and again only from Try
    // again. (A link opened twice from the email arrives with different
    // contents the second time: Supabase's "already used" answer.)
    const seenAuthUrls = new Set<string>();
    function openAuthUrl(url: string | null, { retry = false }: { retry?: boolean } = {}) {
      if (!url || (seenAuthUrls.has(url) && !retry)) return;
      seenAuthUrls.add(url);
      void handleAuthUrl(url);
    }
    async function handleAuthUrl(url: string | null) {
      if (!url || !active) return;
      // Only parsed so non-auth URLs stay cheap; decideAuthLink re-checks.
      if (!parseAuthRedirect(url, webOrigin)) return;
      clearAuthLinkFromAddressBar();
      const decision = decideAuthLink(url, await readAuthFlowStarts(), Date.now(), webOrigin);
      if (!active || decision.action === 'ignore') return;
      if (decision.action === 'error') {
        Alert.alert('That link could not be used', `It has expired or was already used. Request a new one from the sign-in screen${decision.path === 'recovery' ? ' with “Forgot password?”' : ''}.`);
        return;
      }
      if (decision.action === 'not_started') {
        Alert.alert(
          decision.path === 'recovery' ? 'Request a new reset link' : 'Sign in to continue',
          decision.path === 'recovery'
            ? `For your security, a password reset link works only on the ${webOrigin ? 'browser' : 'device'} that asked for it, within a day. Use “Forgot password?” in ${here} to get a new one.`
            : `If you just confirmed your email, sign in with your email and password. A confirmation link signs you in only on the ${webOrigin ? 'browser' : 'device'} where you created the account.`,
        );
        return;
      }
      const redirect = decision.redirect;
      await whenActive();
      if (!active) return;
      // Only for an email this device asked for: a real link to someone
      // else's account (a look-alike email right after "Forgot password?")
      // never signs this device into that account.
      const startedFor = await readAuthFlowEmails(decision.flow);
      if (!active) return;
      const refuseOtherAccount = () => Alert.alert(
        'That link is for another account',
        `It was not sent to the email ${webOrigin ? 'this browser' : 'this phone'} asked for, so nothing was changed. Request a new link from the sign-in screen, and open it from your own email.`,
      );
      // The link's account, before anything about this device's session
      // changes: first its token's own claims (no network: a link for
      // another address is refused outright), then as the server reads the
      // token (claims are not signed until checked).
      let linkUserId: string | null = null;
      if (redirect.kind === 'tokens') {
        if (!linkEmailAllowed(jwtEmail(redirect.accessToken), startedFor)) {
          refuseOtherAccount();
          return;
        }
        const checked = await retryWhileOffline(
          () => checkLinkToken(redirect.accessToken),
          (outcome) => !outcome.ok && outcome.reason === 'unreachable',
          { keepGoing: () => active },
        );
        if (!active) return;
        const current = await currentAuthSessionIdentity({ allowOffline: true }).catch(() => null);
        if (!active) return;
        if (!checked.ok) {
          if (checked.reason === 'unreachable') {
            offerRetry(url, decision.path);
            return;
          }
          // Expired (left unopened for an hour): signing in refreshes with
          // the link's other token, which only a check afterwards can read.
          // Only when nobody is signed in here, so there is nothing to lose.
          if (current) {
            Alert.alert('That link has expired', `Request a new one from the sign-in screen and open it in ${here}.`);
            return;
          }
        } else {
          if (!linkEmailAllowed(checked.email, startedFor)) {
            refuseOtherAccount();
            return;
          }
          linkUserId = checked.userId;
        }
        if (current && linkUserId !== current.userId.toLowerCase()) {
          // A browser keeps one account's data: the one signed in now loses
          // what has not reached its workspace. Send what can be sent first.
          let unsentNote = '';
          if (webOrigin) {
            await flushWriteQueue(current.userId).catch(() => undefined);
            const status = await syncStatus(current.userId).catch(() => null);
            if (!active) return;
            const unsent = status ? status.pending + status.waiting + status.rejected : 0;
            if (unsent) unsentNote = ` ${unsent} ${unsent === 1 ? 'change' : 'changes'} made here for the account signed in now ${unsent === 1 ? 'has' : 'have'} not reached its workspace and will be removed from this browser.`;
          }
          const switchAccounts = await new Promise<boolean>((resolve) => {
            Alert.alert(
              'Switch accounts?',
              `This link is for a different ReferralFit account than the one signed in on ${webOrigin ? 'this browser' : 'this phone'}. Switching signs ${webOrigin ? 'this browser' : 'this phone'} into that account.${unsentNote}`,
              [
                { text: 'Stay signed in', style: 'cancel', onPress: () => resolve(false) },
                { text: 'Switch', style: 'destructive', onPress: () => resolve(true) },
              ],
              { cancelable: true, onDismiss: () => resolve(false) },
            );
          });
          if (!active || !switchAccounts) return;
        }
      }
      const result = redirect.kind === 'tokens'
        ? await retryWhileOffline(
          () => supabase.auth.setSession({ access_token: redirect.accessToken, refresh_token: redirect.refreshToken }),
          (outcome) => isAuthNetworkError(outcome.error),
          { keepGoing: () => active },
        )
        // Exchanged once: supabase-js drops the code's verifier even when the
        // request fails, so a retry could not succeed.
        : await supabase.auth.exchangeCodeForSession(redirect.code);
      if (!active) return;
      if (result.error) {
        // No connection is not an expired link: the tokens still work.
        if (redirect.kind === 'tokens' && isAuthNetworkError(result.error)) {
          offerRetry(url, decision.path);
          return;
        }
        Alert.alert('That link has expired', `Request a new one from the sign-in screen and open it in ${here}.`);
        return;
      }
      // The account the server signed in, checked again: the same one the
      // token was checked for (a code link has no token to check first).
      const signedIn = result.data.session?.user;
      if (!linkEmailAllowed(signedIn?.email, startedFor) || (linkUserId && signedIn?.id?.toLowerCase() !== linkUserId)) {
        let signedOut = !(await supabase.auth.signOut({ scope: 'local' })).error;
        if (!signedOut) signedOut = await forceLocalSignOut().then(() => true, () => false);
        if (!active) return;
        if (signedOut) refuseOtherAccount();
        else Alert.alert('Sign out now', `That link signed ${webOrigin ? 'this browser' : 'this phone'} into an account it did not ask for. Sign out from Settings.`);
        return;
      }
      // One link per start: a second link needs the flow started again.
      await clearAuthFlowStart(decision.flow);
      if (!active) return;
      if (decision.path === 'recovery') setPasswordRecovery(true);
    }
    Linking.getInitialURL().then((url) => { openAuthUrl(url); }).catch(() => undefined);
    const listener = Linking.addEventListener('url', ({ url }) => { openAuthUrl(url); });
    return () => {
      active = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    if (!authResolved) return undefined;
    const generation = ++authGenerationRef.current;
    mutationActiveRef.current = null;
    const userId = session?.user?.id;
    resetAccountState();

    // The web app keeps practice data only for the account signed in here
    // now, and none when nobody is: a session that ended any way (another
    // device signed out, a revoked token, another account signing in, a
    // browser reopened after any of these) takes it out, as Sign out does.
    if (IS_WEB) {
      // The Anthropic key too: only the account signed in here keeps one in this browser.
      removeBrowserAnthropicKeys(userId);
      // And a Fieldy sign-in (revoked at Fieldy in the background).
      removeBrowserRecorderSignIns(userId);
      void wipeAccountDataWithoutSession(userId)
        .then((unsent) => {
          if (unsent <= 0 || generation !== authGenerationRef.current) return;
          const lost = `${unsent} ${unsent === 1 ? 'change' : 'changes'} made here had not reached ${userId ? 'that account’s' : 'your'} workspace and could not be saved.`;
          if (!userId) Alert.alert('Signed out', `You were signed out, and this browser’s copy of your practice’s data was removed. ${lost}`);
          else Alert.alert('Another account’s data was removed', `This browser held data for the account signed in here before. ${lost}`);
        })
        .catch((error) => {
          if (!userId) Alert.alert('Practice data still in this browser', `It could not be removed: ${describeError(error)}. Clear this site’s data in the browser’s settings.`);
        });
    }

    if (!userId) {
      cancelReferralFitNotifications().catch(() => undefined);
      setLoaded(true);
      return undefined;
    }

    // In a browser, back from Fieldy's sign-in: finished for this account
    // only (fieldy-api finishWebConnect checks the tab, the account, the
    // state and the issuer), then said so.
    if (IS_WEB) {
      void finishWebConnect(userId).then((done) => {
        if (!done || generation !== authGenerationRef.current) return;
        void refreshFieldyWaiting(true);
        Alert.alert(
          `${done.recorder.name} is connected`,
          `${done.status.email ? `Connected as ${done.status.email}. ` : ''}Open Review notes to read your new ${done.recorder.name} ${done.recorder.noun}s; you approve each item before anything is saved.`,
          [
            { text: 'Later', style: 'cancel' },
            { text: 'Review notes', onPress: () => { setDayReviewRecorder(null); setShowDayReview(true); } },
          ],
        );
      }).catch((error) => {
        if (generation !== authGenerationRef.current) return;
        Alert.alert('Fieldy was not connected', error instanceof Error ? error.message : 'Try connecting again from Review notes.');
      });
    }

    setLoaded(false);
    let active = true;
    // Once the saved copy is on screen, sheets can be open: an alert or a
    // prompt waits for them to close (iOS wedges a sheet presented over one).
    let showingSaved = false;
    const launchStartedAt = Date.now();
    const whenScreenClear = (open: () => void, untilRefreshed = false) => {
      // Up to about 2 minutes, and not once a refresh since has worked:
      // "Could not load account" is the only sign a launch failed while the
      // saved copy shows.
      if (showingSaved) {
        afterSheetCloses(open, {
          ifScreenBusy: 'wait',
          maxWaits: 200,
          stillWanted: () => !untilRefreshed || lastServerRefreshAtRef.current < launchStartedAt,
        });
      } else open();
    };
    (async () => {
      try {
        // With no signal the server cannot name the workspace; the caches are
        // read under the binding last verified on this device (never bound →
        // nothing cached → the original error surfaces).
        let orgId: string;
        const offlineBound = (await isOfflineSession(userId)) ? await readBoundWorkspace(userId) : null;
        if (offlineBound) {
          orgId = offlineBound;
        } else {
          try {
            orgId = await fetchCurrentOrgId();
          } catch (error) {
            if (!isNetworkError(error)) throw error;
            const bound = await readBoundWorkspace(userId);
            if (!bound) throw error;
            orgId = bound;
          }
        }
        if (!active || generation !== authGenerationRef.current) return;
        await bindLocalWorkspace(userId, orgId);
        if (!active || generation !== authGenerationRef.current) return;
        activeOrgIdRef.current = orgId;
        // Leads that did not save before the app was last ended: back on
        // Today as unsaved, and retried quietly (same ids) once online.
        await loadPendingLeads(userId);
        if (!active || generation !== authGenerationRef.current) return;
        // The time this account picked for the day review reminder (or
        // "off"), before its schedule can be made: a save during the rest of
        // launch already schedules.
        await loadDayReviewReminder(userId);
        if (!active || generation !== authGenerationRef.current) return;
        await activateReferralFitNotificationOwner(userId);
        if (!active || generation !== authGenerationRef.current) return;

        // A returning user sees the saved copy at once; the server copy read
        // below replaces it, unless something was saved meanwhile (then the
        // screen is newer than that read, and the next refresh brings the
        // rest). A first sign-in has no copy and waits for the server.
        const serialBeforeRead = localChangeSerialRef.current;
        const launchCopy = await readLaunchCopy(userId).catch(() => null);
        if (!active || generation !== authGenerationRef.current) return;
        showingSaved = Boolean(launchCopy);
        // The Match form as this launch loaded it from the saved copy: a
        // profile picked or a new match started meanwhile changes it.
        let launchMatchForm: string | null = null;
        let launchMatchLoads = -1;
        if (launchCopy) {
          applySnapshot(launchCopy.snapshot);
          launchMatchForm = appliedMatchFormRef.current;
          launchMatchLoads = matchFormLoadsRef.current;
          if (launchCopy.caseList) {
            setCases(launchCopy.caseList.list.cases);
            setAllCaseContacts(launchCopy.caseList.list.contacts);
            setCaseListSource({ userId, source: 'cache', savedAt: launchCopy.caseList.savedAt, truncated: false });
          }
          setLoaded(true);
          // The saved copy shows its waiting changes: so do the badge and the
          // banner (sign-out on the web reads them to warn about unsent work).
          const savedStatus = await syncStatus(userId).catch(() => null);
          if (!active || generation !== authGenerationRef.current) return;
          if (savedStatus) {
            setQueuedWrites(savedStatus.pending);
            setRejectedWrites(savedStatus.waiting + savedStatus.rejected);
            if (savedStatus.pending > 0) setOffline(true);
          }
        }
        const changedMeanwhile = () => showingSaved
          && (localChangeSerialRef.current !== serialBeforeRead || Boolean(mutationActiveRef.current));
        // Set when the server's copy was left unshown: read again once the
        // change that beat it is saved.
        let skippedServerCopy = false;

        const result = await hydrate(userId);
        if (!active || generation !== authGenerationRef.current) return;
        if (changedMeanwhile()) {
          lastServerRefreshAtRef.current = 0;
          skippedServerCopy = true;
        } else {
          // The Match form keeps anything done to it while the saved copy
          // showed (typed, a profile picked, a new match started); exactly as
          // launch loaded it, it loads the server's profile (edited elsewhere
          // since).
          const formAsLaunched = launchMatchForm !== null && matchFormLoadsRef.current === launchMatchLoads
            && appliedMatchFormRef.current === launchMatchForm && currentMatchFormRef.current === launchMatchForm;
          applySnapshot(result.snapshot, !showingSaved || formAsLaunched);
        }
        const hydratedStatus = await syncStatus(userId).catch(() => null);
        if (!active || generation !== authGenerationRef.current) return;
        const setAside = hydratedStatus ? hydratedStatus.waiting + hydratedStatus.rejected : 0;
        setRejectedWrites(setAside);
        if (result.notice) setRefreshNotice(result.notice);
        else if (result.syncError && !setAside) setRefreshNotice('Some offline changes have not synced yet. Pull down to try again.');

        // The case list and its contacts load here (from the server, or the
        // saved copy when there is no signal); each file's timeline and
        // documents are fetched per case when it is opened.
        let activeCaseList: CaseRecord[] = [];
        let activeContacts: CaseContact[] = [];
        let caseListLoad: CachedCopyState | null = null;
        try {
          const load = await loadCaseList(userId);
          ({ cases: activeCaseList, contacts: activeContacts } = load.list);
          caseListLoad = { userId, source: load.source, savedAt: load.savedAt, truncated: false };
        } catch (error) {
          // Only when there is no saved copy at all (or a real server error).
          if (active && generation === authGenerationRef.current) {
            const detail = describeError(error);
            whenScreenClear(() => Alert.alert('Case files unavailable', `Case files could not be loaded: ${detail}`));
          }
        }
        if (!active || generation !== authGenerationRef.current) return;
        if (changedMeanwhile() || (!caseListLoad && showingSaved)) {
          // Not shown (newer screen) or not read (a failed read keeps the
          // saved list): read again soon.
          skippedServerCopy = true;
        }
        if (!changedMeanwhile() && (caseListLoad || !showingSaved)) {
          // A failed read leaves the saved case list on screen.
          setCases(activeCaseList);
          setAllCaseContacts(activeContacts);
          setCaseListSource(caseListLoad);
        }

        try {
          const nextBusinessData = await fetchBusinessData();
          if (!active || generation !== authGenerationRef.current) return;
          setBusinessData(nextBusinessData);
          setBusinessError('');
        } catch (error) {
          if (active && generation === authGenerationRef.current) setBusinessError(describeError(error));
        }

        // Subscription state is advisory UI context; failures fall back to
        // the free tier rather than blocking hydration.
        try {
          const nextEntitlements = await fetchEntitlements();
          if (!active || generation !== authGenerationRef.current) return;
          setEntitlements(nextEntitlements);
        } catch {
          if (active && generation === authGenerationRef.current) setEntitlements(NO_ENTITLEMENTS);
        }

        // Lead settings (first-call target, intake link) are advisory UI
        // context too; the defaults are fine offline.
        try {
          const nextLeadSettings = await fetchLeadSettings();
          if (!active || generation !== authGenerationRef.current) return;
          setLeadSettings(nextLeadSettings);
        } catch {
          if (active && generation === authGenerationRef.current) setLeadSettings(DEFAULT_LEAD_SETTINGS);
        }
        try {
          const nextMembers = await fetchWorkspaceMembers();
          if (!active || generation !== authGenerationRef.current) return;
          setMembers(nextMembers);
        } catch {
          if (active && generation === authGenerationRef.current) setMembers([]);
        }
        // A member who turned push on gets this device re-registered quietly;
        // this never prompts and never fails loudly.
        void refreshPushRegistration(userId);
        // Signed out from another device while this one was closed: follow.
        void confirmSessionStillValid(0);

        const pending = await pendingWriteCount(userId);
        if (!active || generation !== authGenerationRef.current) return;
        setQueuedWrites(pending);
        setOffline(result.source === 'cache' || caseListLoad?.source === 'cache' || pending > 0);
        if (skippedServerCopy || changedMeanwhile()) {
          lastServerRefreshAtRef.current = 0;
          scheduleCatchUpRefresh();
        } else if (result.source === 'remote') {
          lastServerRefreshAtRef.current = Date.now();
        }

        const welcomeSeen = await AsyncStorage.getItem(welcomeKey(userId));
        if (!active || generation !== authGenerationRef.current) return;
        const showWelcome = welcomeSeen !== 'seen';
        if (showWelcome) whenScreenClear(() => setWelcomeVisible(true));

        const permission = await getNotificationPermissionState();
        if (!active || generation !== authGenerationRef.current) return;
        setNotificationPermissionState(permission);
        if (permission === 'authorized') {
          const scheduling = await AsyncStorage.getItem(notificationScheduleKey(userId));
          if (!active || generation !== authGenerationRef.current) return;
          if (scheduling !== 'disabled') {
            // From what is on screen when something was saved during launch
            // (a reminder completed or added is in it, not in the read above).
            const scheduleFrom = (changedMeanwhile() || !caseListLoad) && latestSnapshotRef.current
              ? { ...latestSnapshotRef.current, cases: latestCasesRef.current }
              : { ...result.snapshot, cases: activeCaseList };
            rescheduleNotifications(scheduleFrom, userId)
              .catch((error) => {
                if (active && generation === authGenerationRef.current) {
                  const detail = describeError(error);
                  whenScreenClear(() => Alert.alert('Notifications unavailable', detail));
                }
              });
          }
        } else if (!showWelcome && permission === 'askable') {
          const decision = await AsyncStorage.getItem(notificationPromptKey(userId));
          if (active && generation === authGenerationRef.current && decision !== 'dismissed') {
            // The first visit ends at Today. Settings can enable reminders at any time.
            whenScreenClear(() => setNotifPrePromptVisible(true));
          }
        }
      } catch (error) {
        if (active && generation === authGenerationRef.current) {
          const detail = describeError(error);
          whenScreenClear(() => Alert.alert('Could not load account', detail), true);
        }
      } finally {
        if (active && generation === authGenerationRef.current) setLoaded(true);
      }
    })();

    return () => {
      active = false;
      authGenerationRef.current += 1;
    };
  }, [authResolved, session?.user?.id, workspaceEpoch, applySnapshot, resetAccountState]);

  // Membership changes can happen from another owner's device. Realtime is the
  // fast path; the foreground check below is the durable fallback.
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return undefined;
    let active = true;
    const channel = supabase
      .channel(`workspace-membership-${userId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'org_members',
        filter: `user_id=eq.${userId}`,
      }, () => {
        void fetchCurrentOrgId().then(async (orgId) => {
          if (!active || activeUserIdRef.current !== userId || orgId === activeOrgIdRef.current) return;
          await bindLocalWorkspace(userId, orgId);
          if (!active || activeUserIdRef.current !== userId) return;
          activeOrgIdRef.current = orgId;
          setWorkspaceEpoch((epoch) => epoch + 1);
        }).catch(() => undefined);
      })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  // One refresh path for the foreground return and pull-to-refresh: flush
  // queued writes first, then re-read the snapshot, the case list and
  // contacts, business data, entitlements and the one open case file. Every
  // read is paged, so this is cheap enough to run unconditionally. Concurrent
  // calls share one run; a foreground return inside the debounce window is
  // skipped. Resolves 'offline' (nothing reached the server) instead of
  // throwing so callers can show a quiet notice rather than an alert.
  // What a skipped read would have shown arrives a moment later: the screen
  // never keeps an older copy as if it were current (and the next edit is
  // never compared against it).
  const scheduleCatchUpRefresh = useCallback(() => {
    if (catchUpTimerRef.current || catchUpTriesRef.current >= CATCH_UP_REFRESH_TRIES) return;
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const wait = (waits: number) => {
      catchUpTimerRef.current = setTimeout(() => {
        catchUpTimerRef.current = null;
        if (activeUserIdRef.current !== userId || authGenerationRef.current !== generation) return;
        if ((mutationActiveRef.current || refreshInFlightRef.current) && waits < 20) {
          wait(waits + 1);
          return;
        }
        catchUpTriesRef.current += 1;
        void refreshFromServerRef.current?.('pull').catch(() => undefined);
      }, CATCH_UP_REFRESH_MS);
    };
    wait(0);
  }, []);

  // After a change made on the server (an import, a referral logged from the
  // case card): a refresh already in flight may have read before it, so wait
  // for that one and read again.
  const refreshAfterServerChange = useCallback(() => {
    const again = () => { void refreshFromServerRef.current?.('pull').catch(() => undefined); };
    const running = refreshInFlightRef.current;
    if (running) {
      void running.then(again, again);
      return;
    }
    again();
  }, []);

  const refreshFromServer = useCallback(async (trigger: 'foreground' | 'pull'): Promise<'ok' | 'offline'> => {
    const userId = session?.user?.id;
    if (!userId) return 'ok';
    if (trigger === 'foreground' && Date.now() - lastServerRefreshAtRef.current < FOREGROUND_REFRESH_MIN_INTERVAL_MS) return 'ok';
    if (refreshInFlightRef.current) return refreshInFlightRef.current;
    const generation = authGenerationRef.current;
    const stillCurrent = () => generation === authGenerationRef.current && activeUserIdRef.current === userId;
    const run = (async (): Promise<'ok' | 'offline'> => {
      // Taken before the flush: a change saved any time after this point means
      // what this refresh reads may be older than the screen.
      const serialBeforeRead = localChangeSerialRef.current;
      try {
        // Keep the flush → refresh ordering: queued writes land before the
        // snapshot that would otherwise re-queue them is read back.
        await flushWriteQueue(userId);
      } catch (error) {
        // Refused changes were set aside; everything else synced. Say so, and
        // carry on (checked first: a refusal reason can mention a "timeout").
        if (!(error instanceof RejectedWritesError)) {
          if (isServerUnreachable(error)) return 'offline';
          throw error;
        }
      }
      if (!stillCurrent()) return 'ok';
      const refreshedStatus = await syncStatus(userId).catch(() => null);
      if (!stillCurrent()) return 'ok';
      setRejectedWrites(refreshedStatus ? refreshedStatus.waiting + refreshedStatus.rejected : 0);
      if (!stillCurrent()) return 'ok';
      const changedMeanwhile = () => localChangeSerialRef.current !== serialBeforeRead || Boolean(mutationActiveRef.current);
      const refreshed = await refreshSnapshot(userId);
      if (!stillCurrent()) return 'ok';
      if (!refreshed) return 'offline';
      if (changedMeanwhile()) {
        // Something was saved while this read was in flight; what was read is
        // older than the screen. Leave it, and read again once the save is done.
        lastServerRefreshAtRef.current = 0;
        scheduleCatchUpRefresh();
        return 'ok';
      }
      lastServerRefreshAtRef.current = Date.now();
      applySnapshot(refreshed, false);
      // The case list and contacts reload; the timeline is re-read for the one
      // open case file (below), never for every case.
      const caseLoad = await loadCaseList(userId);
      if (!stillCurrent()) return 'ok';
      if (changedMeanwhile()) {
        lastServerRefreshAtRef.current = 0;
        scheduleCatchUpRefresh();
        return 'ok';
      }
      setCases(caseLoad.list.cases);
      setAllCaseContacts(caseLoad.list.contacts);
      setCaseListSource({ userId, source: caseLoad.source, savedAt: caseLoad.savedAt, truncated: false });
      try {
        const nextBusinessData = await fetchBusinessData();
        if (!stillCurrent()) return 'ok';
        setBusinessData(nextBusinessData);
        setBusinessError('');
      } catch (error) {
        if (stillCurrent()) setBusinessError(describeError(error));
      }
      try {
        const nextEntitlements = await fetchEntitlements();
        if (!stillCurrent()) return 'ok';
        setEntitlements(nextEntitlements);
      } catch {
        // Preserve the last known entitlement state during a transient
        // foreground refresh failure; server-side gates remain authoritative.
      }
      try {
        const nextLeadSettings = await fetchLeadSettings();
        if (!stillCurrent()) return 'ok';
        setLeadSettings(nextLeadSettings);
      } catch {
        // Keep the last known target and intake link on a transient failure.
      }
      const openCaseId = activeCaseIdRef.current;
      const caseGeneration = caseLoadGenerationRef.current;
      if (openCaseId) {
        const fileLoad = await loadCaseFile(userId, openCaseId);
        if (!stillCurrent()) return 'ok';
        // The user may have closed this case or opened another meanwhile, or
        // added to its timeline since the read began.
        if (caseLoadGenerationRef.current === caseGeneration && activeCaseIdRef.current === openCaseId && !changedMeanwhile()) {
          setCaseEvents(fileLoad.file.events);
          setCaseDocuments(fileLoad.file.documents);
          setCaseFileSource({ userId, source: fileLoad.source, savedAt: fileLoad.savedAt, truncated: fileLoad.truncated });
          await loadCaseBenefits(openCaseId);
          if (!stillCurrent()) return 'ok';
        }
      }
      try {
        const nextMembers = await fetchWorkspaceMembers();
        if (!stillCurrent()) return 'ok';
        setMembers(nextMembers);
      } catch {
        // Keep the last known member list.
      }
      setCredentialsNonce((nonce) => nonce + 1);
      // A change that landed meanwhile saves its own copy; never overwrite it with this read.
      if (!changedMeanwhile()) await syncDerived(refreshed, caseLoad.list.cases);
      if (stillCurrent()) {
        setRefreshNotice('');
        catchUpTriesRef.current = 0;
      }
      return 'ok';
    })();
    refreshInFlightRef.current = run;
    try {
      return await run;
    } finally {
      if (refreshInFlightRef.current === run) refreshInFlightRef.current = null;
    }
  }, [session?.user?.id, activeCaseId, applySnapshot, syncDerived, scheduleCatchUpRefresh]);
  refreshFromServerRef.current = refreshFromServer;

  // Pull-to-refresh: always runs, stops the spinner on failure, and reports
  // a lost connection inline instead of with an alert.
  async function pullToRefresh() {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    try {
      const outcome = await refreshFromServer('pull');
      if (outcome === 'offline') setRefreshNotice('No connection — showing saved data.');
    } catch (error) {
      if (isPagingLimitError(error)) setRefreshNotice(describeError(error));
      else setRefreshNotice(isServerUnreachable(error) ? 'No connection — showing saved data.' : `Refresh failed: ${describeError(error)}`);
    } finally {
      setPullRefreshing(false);
    }
  }

  // Flush queued offline writes and refresh when the app returns to the
  // foreground. The workspace check stays unconditional (it is the durable
  // fallback for a membership change made on another device).
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return undefined;
    const generation = authGenerationRef.current;
    let active = true;
    const stillCurrent = () => active
      && generation === authGenerationRef.current
      && activeUserIdRef.current === userId;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !stillCurrent()) return;
      (async () => {
        const currentOrgId = await fetchCurrentOrgId();
        if (!stillCurrent()) return;
        if (currentOrgId !== activeOrgIdRef.current) {
          await bindLocalWorkspace(userId, currentOrgId);
          if (!stillCurrent()) return;
          activeOrgIdRef.current = currentOrgId;
          setWorkspaceEpoch((epoch) => epoch + 1);
          return;
        }
        await refreshFromServer('foreground');
      })().catch((error) => {
        // Offline: the header badge already says so and the saved copies stay
        // on screen; alerting on every foreground return would be noise.
        if (stillCurrent() && isPagingLimitError(error)) setRefreshNotice(describeError(error));
        else if (stillCurrent() && !isServerUnreachable(error)) Alert.alert('Sync issue', describeError(error));
      }).finally(() => {
        // Signed out from another device meanwhile: this one follows, after
        // the refresh has sent what the still-valid token could save.
        if (stillCurrent()) void confirmSessionStillValid();
      });
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [session?.user?.id, refreshFromServer]);

  // Keep the saved offline copies in step with what is on screen. Case writes
  // are online-only, so an in-memory case list or open file that came from the
  // server (and any edit that then landed) is live data worth keeping; a copy
  // that itself came from the cache is never written back.
  useEffect(() => {
    if (!caseListSource || caseListSource.source !== 'remote') return;
    void persistCaseList({ cases, contacts: allCaseContacts }, caseListSource.userId).catch(() => undefined);
  }, [cases, allCaseContacts, caseListSource]);
  useEffect(() => {
    if (!activeCaseId || !caseFileSource || caseFileSource.source !== 'remote') return;
    void persistCaseFile(activeCaseId, { events: caseEvents, documents: caseDocuments }, caseFileSource.userId).catch(() => undefined);
  }, [activeCaseId, caseEvents, caseDocuments, caseFileSource]);

  // Tapping a notification opens the case, partner, or Workspace it is about
  // — but never by closing what the user has open. If a sheet, a compose or
  // share sheet, or a picker is up, the tap waits (up to 10 minutes) until the
  // user closes it, then opens its target. Nothing is dismissed for them, so
  // no sheet can be left frozen half-closed.
  const [pendingNav, setPendingNav] = useState<{ target: Parameters<Parameters<typeof subscribeToNotificationResponses>[0]>[0]; partnerId?: string; caseId?: string; placementRequestId?: string; at: number } | null>(null);
  const notificationTapRef = useRef<(...args: Parameters<Parameters<typeof subscribeToNotificationResponses>[0]>) => void>(() => undefined);
  notificationTapRef.current = (target, partnerId, caseId, placementRequestId) => {
    setPendingNav({ target, partnerId, caseId, placementRequestId, at: Date.now() });
    // A lead that arrived since the last refresh is not on this phone yet.
    if (target === 'case' && caseId && !latestCasesRef.current.some((item) => item.id === caseId)) {
      void refreshFromServer('pull').catch(() => undefined);
    }
  };
  useEffect(() => {
    if (!pendingNav) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let clearSince = 0;
    const check = () => {
      if (Date.now() - pendingNav.at > 10 * 60_000) {
        setPendingNav(null);
        return;
      }
      if (anySheetOpenRef.current || overlayOpen()) {
        clearSince = 0;
      } else if (!clearSince) {
        // The screen just cleared; let any closing sheet finish animating.
        clearSince = Date.now();
      } else if (Date.now() - clearSince >= SHEET_SWAP_MS) {
        const { target, partnerId, caseId, placementRequestId } = pendingNav;
        setPendingNav(null);
        if (target === 'placement') {
          // A program answered: its request's answers, read fresh on open.
          setTab('home');
          if (placementRequestId) openPlacementCompare(placementRequestId);
          return;
        }
        if (target === 'case') {
          setTab('home');
          if (caseId) {
            pendingNotificationAtRef.current = Date.now();
            setPendingNotificationCaseId(caseId);
            if (!latestCasesRef.current.some((item) => item.id === caseId)) void refreshFromServer('pull').catch(() => undefined);
          }
          return;
        }
        if (target === 'workspace') {
          setTab('home');
          setShowWorkspace(true);
          return;
        }
        if (target === 'day_review') {
          // The day review reminder: the review opens and reads the recorder with the most waiting.
          setTab('home');
          setDayReviewRecorder(waitingRecorderRef.current ?? 'fieldy');
          setShowDayReview(true);
          return;
        }
        setTab(target);
        if (partnerId) {
          pendingNotificationAtRef.current = Date.now();
          setPendingNotificationPartnerId(partnerId);
        }
        return;
      }
      timer = setTimeout(check, 300);
    };
    check();
    return () => { if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNav]);
  useEffect(() => {
    if (!session?.user?.id) return undefined;
    // Through a ref, so the handler always sees this render's state (the
    // subscription itself lives for the whole sign-in).
    return subscribeToNotificationResponses((target, partnerId, caseId, placementRequestId) => notificationTapRef.current(target, partnerId, caseId, placementRequestId));
  }, [session?.user?.id]);

  // Share to ReferralFit (docs/DAY_REVIEW.md): text or a link shared from
  // another app opens Review notes with it in the notes box, never sent to
  // the AI on its own. Kept here, in memory only, until the sheet takes it:
  // through sign-in (nobody signed in when it came: whoever signs in next),
  // the Face ID lock (the lock's cover hides the sheet until it opens), or an
  // open sheet (it waits until that one is closed, as a notification tap
  // does). A share that came for one account never opens in another. Two
  // shares before the first is taken wait in turn, each going into the box.
  const [pendingShares, setPendingShares] = useState<(SharedNote & { id: string; userId: string | null; key: string })[]>([]);
  const pendingShare = pendingShares[0] ?? null;
  const shareSignInAskedRef = useRef<string | null>(null);
  const shareAccountRef = useRef<{ resolved: boolean; userId: string | null }>({ resolved: false, userId: null });
  shareAccountRef.current = { resolved: authResolved, userId: session?.user?.id ?? null };
  const lastShareRef = useRef<{ key: string; at: number } | null>(null);
  const shareCountRef = useRef(0);
  const showDayReviewRef = useRef(false);
  showDayReviewRef.current = showDayReview;
  useIncomingShare((payload: SharedPayload) => {
    const key = shareKey(payload);
    const now = Date.now();
    // iOS can hand the same share over twice (as the app opens and as it comes to the front).
    if (lastShareRef.current && lastShareRef.current.key === key && now - lastShareRef.current.at < 60_000) return;
    lastShareRef.current = { key, at: now };
    const account = shareAccountRef.current;
    void readSharedNote(payload).then((note) => {
      if (!note) {
        Alert.alert('Nothing to add', SHARE_UNREADABLE_MESSAGE);
        return;
      }
      shareCountRef.current += 1;
      const id = `share-${now}-${shareCountRef.current}`;
      const userId = account.resolved ? account.userId : null;
      setPendingShares((current) => [...current, { ...note, id, userId, key }]);
      if (account.resolved && account.userId && anySheetOpenRef.current && !showDayReviewRef.current) {
        Alert.alert('Shared to ReferralFit', 'It opens in Review notes when you close this screen.');
      }
    }).catch(() => Alert.alert('Nothing to add', SHARE_UNREADABLE_MESSAGE));
  });
  useEffect(() => {
    if (!pendingShare) return undefined;
    const userId = session?.user?.id ?? null;
    if (!authResolved || !loaded) return undefined;
    if (!userId) {
      // One that came for an account that has since signed out waits for it, without a word.
      if (!pendingShare.userId && shareSignInAskedRef.current !== pendingShare.id) {
        shareSignInAskedRef.current = pendingShare.id;
        Alert.alert('Sign in to review it', 'What you shared opens in Review notes once you sign in. It is kept only while ReferralFit stays open.');
      }
      return undefined;
    }
    if (pendingShare.userId && pendingShare.userId !== userId) {
      // Shared while another account was signed in here: never shown to this one.
      setPendingShares((current) => current.filter((share) => !share.userId || share.userId === userId));
      return undefined;
    }
    // The review sheet takes it itself (DayReviewSheet incomingShare).
    if (passwordRecovery || showDayReview) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let clearSince = 0;
    const check = () => {
      if (anySheetOpenRef.current || overlayOpen()) {
        clearSince = 0;
      } else if (!clearSince) {
        // The screen just cleared; let any closing sheet finish animating.
        clearSince = Date.now();
      } else if (Date.now() - clearSince >= SHEET_SWAP_MS) {
        setDayReviewRecorder(null);
        setShowDayReview(true);
        return;
      }
      timer = setTimeout(check, 300);
    };
    check();
    return () => { if (timer) clearTimeout(timer); };
  }, [pendingShare, session?.user?.id, authResolved, loaded, passwordRecovery, showDayReview]);

  useEffect(() => {
    if (!pendingNotificationCaseId) return;
    // A tap's case opens only onto a clear screen and within a minute; after
    // that the user has moved on and it would hijack whatever they opened.
    if (Date.now() - pendingNotificationAtRef.current > 60_000 || anySheetOpenRef.current) {
      setPendingNotificationCaseId(null);
      return;
    }
    if (!cases.some((item) => item.id === pendingNotificationCaseId)) return;
    openCaseById(pendingNotificationCaseId);
    setPendingNotificationCaseId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNotificationCaseId, cases]);

  // The open profile follows the partner list: after a refresh it shows a
  // teammate's change, and Edit starts from it instead of writing the older
  // copy back over it.
  useEffect(() => {
    setSelectedPartner((current) => {
      if (!current) return current;
      const fresh = partners.find((item) => item.id === current.id);
      return fresh && fresh !== current ? fresh : current;
    });
  }, [partners]);

  useEffect(() => {
    if (!pendingNotificationPartnerId) return;
    if (Date.now() - pendingNotificationAtRef.current > 60_000 || anySheetOpenRef.current) {
      setPendingNotificationPartnerId(null);
      return;
    }
    const partner = partners.find((item) => item.id === pendingNotificationPartnerId);
    if (!partner) return;
    setSelectedPartner(partner);
    setPendingNotificationPartnerId(null);
  }, [pendingNotificationPartnerId, partners]);

  // Virtual cadence snoozes are namespaced by account. A global legacy snooze
  // blob is never imported because it has no trustworthy owner metadata.
  useEffect(() => {
    const userId = session?.user?.id;
    setPartnerSnoozes({});
    if (!userId) return undefined;
    let active = true;
    AsyncStorage.getItem(partnerSnoozeKey(userId))
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as Record<string, string>;
        setPartnerSnoozes(prunePartnerSnoozes(parsed, new Date()));
      })
      .catch((error) => {
        if (active) Alert.alert('Snoozes unavailable', `Saved snoozes could not be loaded: ${describeError(error)}`);
      });
    return () => { active = false; };
  }, [session?.user?.id]);

  const totals = useMemo(() => ({
    inbound: partners.reduce((sum, partner) => sum + partner.inbound, 0),
    outbound: partners.reduce((sum, partner) => sum + partner.outbound, 0),
    active: partners.filter((partner) => partner.inbound + partner.outbound > 0).length,
  }), [partners]);

  // Most recent referral date per partner, either direction, for the neutral
  // activity line on cards and profiles.
  const lastReferralByPartner = useMemo(() => {
    const latest: Record<string, string> = {};
    for (const referral of referrals) {
      if (!latest[referral.partnerId] || referral.date > latest[referral.partnerId]) latest[referral.partnerId] = referral.date;
    }
    return latest;
  }, [referrals]);

  // "Takes <plan>": partners_for_plan decides (the linked listing counts);
  // until it answers, the partner's own data stands in with the same rule.
  const directoryPlanStatuses = directoryPlan ? planStatuses[`${directoryPlan}|ANY`] : undefined;
  useEffect(() => {
    if (!directoryPlan || directoryPlanStatuses) return;
    void loadPlanStatuses(directoryPlan, 'ANY');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directoryPlan, directoryPlanStatuses]);

  // Server answers by plan and state, then by partner: planStatusFor and the
  // Directory filter look a partner up instead of scanning the whole list for
  // every partner (millions of comparisons in a large network).
  const planStatusIndex = useMemo(() => {
    const index = new Map<string, Map<string, PartnerPlanStatus>>();
    for (const [key, list] of Object.entries(planStatuses)) index.set(key, new Map(list.map((item) => [item.partnerId, item])));
    return index;
  }, [planStatuses]);

  const directoryPartners = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const fromServer = directoryPlan ? planStatusIndex.get(`${directoryPlan}|ANY`) : undefined;
    return partners
      .filter((partner) => directoryType === 'All' || typesForPartner(partner).includes(directoryType as Partner['type']))
      .filter((partner) => !needle || `${partner.name} ${partner.organization} ${partner.city} ${partner.state} ${partnerTypeLabel(partner)} ${partner.therapies.join(' ')}`.toLowerCase().includes(needle))
      .filter((partner) => !directoryPlan || (fromServer?.get(partner.id)?.networkStatus || planNetworkStatusForPartner(partner, directoryPlan)) === 'in_network')
      .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || a.organization.localeCompare(b.organization));
  }, [partners, directoryType, search, directoryPlan, planStatusIndex]);

  // The match's own payment stays listed even when this state's list lacks
  // it (paymentOptionsForState), so the form never shows Cash pay for a
  // match that ranks by a carrier.
  const insuranceOptions = useMemo(() => paymentOptionsForState(matchState, matchInsurance), [matchState, matchInsurance]);

  const insuranceDropdownOptions = useMemo(() => {
    const stateName = stateOptions.find((state) => state.code === matchState)?.name;
    return insuranceOptions.map((provider) => {
      let detail: string | undefined;
      if (provider !== 'Cash pay' && matchState === 'ANY' && nationalInsuranceProviders.includes(provider)) {
        detail = 'Major national provider';
      } else if (provider !== 'Cash pay' && matchState !== 'ANY' && medicaidPlansByState[matchState]?.includes(provider)) {
        detail = `Medicaid program or plan in ${stateName}`;
      } else if (provider !== 'Cash pay' && matchState !== 'ANY' && regionalInsuranceByState[matchState]?.includes(provider)) {
        detail = `Regional commercial plan in ${stateName}`;
      } else if (provider !== 'Cash pay' && nationalInsuranceProviders.includes(provider)) {
        detail = 'Major national provider';
      } else if (provider !== 'Cash pay' && !insuranceProvidersForState(matchState).includes(provider)) {
        detail = 'This match\'s payment (not on this state\'s list)';
      }
      return { label: provider, value: provider, detail };
    });
  }, [insuranceOptions, matchState]);

  const partnerInsuranceOptions = useMemo(() => {
    const stateCode = partnerForm.state.trim().toUpperCase();
    const validState = stateOptions.some((state) => state.code === stateCode);
    const plansForState = insuranceProvidersForState(validState ? stateCode : 'ANY').filter((plan) => plan !== 'Cash pay');
    return Array.from(new Set([...plansForState, ...partnerForm.insurance.filter((plan) => plan !== 'Cash pay')]));
  }, [partnerForm.state, partnerForm.insurance]);

  const orgProfileInsuranceOptions = useMemo(() => {
    const stateCode = orgProfileForm.state.trim().toUpperCase();
    const validState = stateOptions.some((state) => state.code === stateCode);
    const plansForState = insuranceProvidersForState(validState ? stateCode : 'ANY').filter((plan) => plan !== 'Cash pay');
    return Array.from(new Set([...plansForState, ...orgProfileForm.insurance.filter((plan) => plan !== 'Cash pay')]));
  }, [orgProfileForm.state, orgProfileForm.insurance]);

  // The criteria as they stand in the form, in the shape the ranker reads. A
  // profile that is not saved yet ranks under a fixed draft id, so its tie
  // rotation is stable while the clinician edits. The client label is left
  // out (the ranker never reads it), so typing a label does not re-rank every
  // program on each keystroke; saving and the packet use matchClientLabel.
  const draftMatchProfile = useMemo((): ReferralMatch => ({
    id: selectedMatchId || 'draft',
    clientLabel: '',
    levelOfCare: matchType as ReferralMatch['levelOfCare'],
    state: matchState,
    insurance: matchInsurance,
    networkPreferences: matchNetworkPreferences,
    maxBudget: matchInsurance === 'Cash pay' ? parseWholeDollars(matchBudget) || undefined : undefined,
    therapies: matchTherapies,
    mustHaveTherapies: matchMustHave,
    population: matchPopulation,
    locationPreference: matchLocationPreference,
    status: 'Matching',
    createdAt: '',
    updatedAt: '',
  }), [selectedMatchId, matchType, matchState, matchInsurance, matchNetworkPreferences, matchBudget, matchTherapies, matchMustHave, matchPopulation, matchLocationPreference]);

  // The case behind the match profile on screen (a saved profile's case, or
  // the case "Find placement" started from). Its VOB answers label the
  // results; "Request VOB" lands there.
  const matchCaseId = useMemo(() => {
    const saved = selectedMatchId ? referralMatches.find((item) => item.id === selectedMatchId) : undefined;
    return saved?.caseId || pendingCaseMatchId || null;
  }, [selectedMatchId, referralMatches, pendingCaseMatchId]);
  const matchCaseVobs = matchCaseId ? vobsByCase[matchCaseId] || [] : [];
  useEffect(() => {
    if (tab !== 'match' || !matchCaseId || benefitsLoadedFor[matchCaseId]) return;
    void loadCaseBenefits(matchCaseId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, matchCaseId]);

  // Live bed counts for partners linked to a directory listing, read from
  // the listing itself (fetch_listing_beds). Refreshed when the set of linked
  // partners changes or the clinician turns the bed filter on. Offline, or on
  // a server without the migration, every count is simply unknown.
  const linkedListingIds = useMemo(
    () => Array.from(new Set(partners.map((partner) => partner.globalPartnerId).filter((id): id is string => Boolean(id)))).sort().join(','),
    [partners],
  );
  useEffect(() => {
    if (!session?.user?.id || !linkedListingIds) { setListingBeds({}); return undefined; }
    let active = true;
    fetchListingBeds(linkedListingIds.split(','))
      .then((next) => { if (active) setListingBeds(Object.fromEntries(next)); })
      .catch(() => { /* unknown counts never hide a program */ });
    return () => { active = false; };
  }, [session?.user?.id, linkedListingIds, bedFilterOn]);

  const bedOptions = useMemo((): BedOptions => ({ bedFor: bedFilterOn ? bedFor : null, beds: listingBeds }), [bedFilterOn, bedFor, listingBeds]);

  // Program Integrity Watch (src/lib/integrity.ts): each partner's
  // credentials, its directory listing's plus the practice's own checks.
  // DISPLAY ONLY: rankPrograms below never reads them. Online only; on a
  // server without 20261104130000 the index is 'unavailable' and every
  // credential chip, card and prompt stays hidden.
  // Scoped to the account AND the workspace (workspaceEpoch): after a move to
  // another workspace the last one's credentials never show, even when the
  // first read for the new one fails. The same holds for the two hooks below.
  const credentialIndex = useCredentialIndex(session?.user?.id, linkedListingIds, credentialsNonce, workspaceEpoch);
  // Placement Request (src/lib/placement-requests.ts): this practice's
  // requests and the programs' answers, read again on every full refresh.
  // DISPLAY ONLY: rankPrograms below never reads them and nothing writes
  // back to matching. Online only; on a server without 20261104140000 the
  // state is 'unavailable' and every placement button, card and screen hides.
  const placement = usePlacementRequests(session?.user?.id, credentialsNonce, workspaceEpoch);
  const placementAvailable = placement.state.status === 'ready';
  // Level-of-care assessment (src/lib/level-of-care.ts): the open case
  // file's assessments and the match's case's, read again on every full
  // refresh. Matching reads only the CHOSEN level, as the match's level of
  // care; scores and ranking never read anything else. Online only; on a
  // server without 20261104150000 every card, note and packet line hides.
  const caseAssessments = useCaseAssessments(session?.user?.id, credentialsNonce, [activeCaseId, tab === 'match' ? matchCaseId : null], workspaceEpoch);
  const matchAssessment = tab === 'match' ? caseAssessments.currentFor(matchCaseId) : null;
  const integrityByPartner = useMemo(() => {
    const result = new Map<string, ProgramIntegrity>();
    if (credentialIndex.state.status !== 'ready') return result;
    for (const partner of partners) result.set(partner.id, programIntegrity(credentialsForPartner(credentialIndex.state.index, partner), todayStamp));
    return result;
  }, [partners, credentialIndex.state, todayStamp]);
  // The Directory list's chip: programs always; an interventionist or
  // therapist only once something is on file (no accreditation to expect).
  function directoryChipFor(partner: Partner): ProgramIntegrity | undefined {
    const integrity = integrityByPartner.get(partner.id);
    if (!integrity) return undefined;
    return integrity.onFile > 0 || !isIndividualProfessional(typesForPartner(partner)) ? integrity : undefined;
  }
  // Today's one card: programs referred to in the last 12 months whose
  // license or accreditation has expired or expires within 30 days.
  const credentialWatch = useMemo(
    () => (credentialIndex.state.status === 'ready'
      ? credentialWatchItems({ partners, referrals, integrityFor: (id) => integrityByPartner.get(id) ?? null, today: todayStamp })
      : []),
    [credentialIndex.state.status, partners, referrals, integrityByPartner, todayStamp],
  );

  function bedLineForPartner(partner: Partner): string {
    return partner.globalPartnerId ? bedsLine(listingBeds[partner.globalPartnerId]) : '';
  }

  // Hard requirements hide, the 0-100 score orders, cost then a seeded
  // rotation breaks ties (src/lib/matching.ts). Referral counts are not an
  // input: the ranker never reads inbound/outbound. With the bed filter on, a
  // confirmed 0 hides; an unknown count sorts below a confirmed open bed.
  const matches = useMemo(
    () => rankPrograms(draftMatchProfile, partners, scorecards, bedOptions),
    [draftMatchProfile, partners, scorecards, bedOptions],
  );

  // Id lookups (Today's cards, the referral list): one Map per list instead
  // of a linear find per row per render.
  const partnerById = useMemo(() => new Map(partners.map((item) => [item.id, item])), [partners]);
  const caseById = useMemo(() => new Map(cases.map((item) => [item.id, item])), [cases]);

  // A new lead's first-call alarm (notifications.ts firstCallAlarmTimes)
  // ends as soon as the lead is called or texted, which is a timeline write
  // that does not rebuild the reminders by itself. Rebuild them whenever the
  // set of first calls that should ring changes (the plan is compared before
  // anything is applied, so an unchanged plan costs nothing).
  const firstCallAlarmKey = useMemo(() => followUps
    .filter((item) => item.status === 'open' && item.kind === 'first_call' && item.dueTime)
    .map((item) => `${item.id}:${item.dueOn}:${item.dueTime}:${item.snoozedUntil || ''}:${item.caseId && caseById.get(item.caseId)?.firstTouchAt ? 'touched' : ''}`)
    .sort()
    .join('|'), [followUps, caseById]);
  const firstCallAlarmKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const previous = firstCallAlarmKeyRef.current;
    firstCallAlarmKeyRef.current = firstCallAlarmKey;
    if (previous === null || previous === firstCallAlarmKey || !activeUserId) return;
    void rescheduleNotifications({ partners, referrals, referralMatches, followUps, cases }, activeUserId).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstCallAlarmKey]);
  // The contact each case card shows (CaseRow), found once per change rather
  // than by scanning every contact for every row.
  // What a handoff's alias must not contain: the case's title and its
  // contacts' names (HandoffsSheet checks; the server checks again).
  const handoffCaseNames = useCallback((caseId: string | undefined): string[] => {
    if (!caseId) return [];
    const title = caseById.get(caseId)?.title;
    return [...(title ? [title] : []), ...allCaseContacts.filter((contact) => contact.caseId === caseId).map((contact) => contact.name)];
  }, [caseById, allCaseContacts]);
  const primaryContactByCase = useMemo(() => {
    const index = new Map<string, CaseContact>();
    for (const contact of allCaseContacts) if (contact.isPrimary && !index.has(contact.caseId)) index.set(contact.caseId, contact);
    return index;
  }, [allCaseContacts]);
  const referralById = useMemo(() => new Map(referrals.map((item) => [item.id, item])), [referrals]);
  // Referrals' "Partner activity": the five most recently referred-with.
  const recentPartnerActivity = useMemo(() => partners.slice()
    .sort((a, b) => (lastReferralByPartner[b.id] || '').localeCompare(lastReferralByPartner[a.id] || '') || a.organization.localeCompare(b.organization))
    .slice(0, 5), [partners, lastReferralByPartner]);

  // "Choose this program" on the answers screen: the request's saved match
  // is on the form by now (choosePlacementProgram loaded it), so the usual
  // Assign & refer / Send packet flow runs exactly as from a match card,
  // once the answers screen has finished closing. It is never duplicated.
  useEffect(() => {
    const pending = pendingPlacementChoice;
    if (!pending || selectedMatchId !== pending.matchId) return;
    setPendingPlacementChoice(null);
    afterSheetCloses(() => {
      const partner = partnerById.get(pending.partnerId);
      if (!partner) return;
      if (pending.choice === 'refer') {
        void openMatchedReferral(partner.id);
        return;
      }
      const shown = matches.find((item) => item.partner.id === partner.id);
      const match = referralMatches.find((item) => item.id === pending.matchId);
      if (!match) return;
      void openPacketComposer(partner, shown ?? scoreProgram(match, partner, scorecards[partner.id], trackRecordPrior(scorecards)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPlacementChoice, selectedMatchId]);

  // Sorted once per change to the list (it was re-sorted on every render,
  // which also re-ran the filter below each time).
  const sortedReferrals = useMemo(
    () => referrals.slice().sort((a, b) => b.date.localeCompare(a.date)),
    [referrals],
  );

  const recentReferrals = useMemo(() => sortedReferrals.slice(0, 5), [sortedReferrals]);

  const filteredReferrals = useMemo(() => {
    const needle = referralSearch.trim().toLowerCase();
    return sortedReferrals.filter((referral) => {
      if (referralDirectionFilter !== 'All' && referral.direction !== referralDirectionFilter) return false;
      if (!needle) return true;
      const partner = partnerById.get(referral.partnerId);
      return [
        referral.clientLabel,
        referral.outcome,
        referral.note,
        partner?.name,
        partner?.organization,
      ].filter(Boolean).join(' ').toLowerCase().includes(needle);
    });
  }, [sortedReferrals, referralSearch, referralDirectionFilter, partnerById]);

  const activeReferralMatches = referralMatches.filter((item) => item.status === 'Matching' || item.status === 'Referred');

  function loadReferralMatch(referralMatch: ReferralMatch) {
    applyMatchToForm(referralMatch);
  }

  // Needs and must-haves move together: a need that leaves the selection
  // leaves the must-have list, and a newly selected MAT starts as must-have.
  function updateMatchTherapies(next: string[]) {
    setMatchMustHave((current) => [
      ...current.filter((need) => next.includes(need)),
      ...defaultMustHaveNeeds(next.filter((need) => !matchTherapies.includes(need) && !current.includes(need))),
    ]);
    setMatchTherapies(next);
  }

  function toggleMustHave(need: string) {
    setMatchMustHave((current) => (current.includes(need) ? current.filter((item) => item !== need) : [...current, need]));
  }

  function toggleMatchNetworkPreference(preference: InsuranceNetworkPreference) {
    setMatchNetworkPreferences((current) => {
      if (!current.includes(preference)) return [...current, preference];
      if (current.length === 1) return current;
      return current.filter((item) => item !== preference);
    });
  }

  function startNewReferralMatch() {
    applyMatchToForm(null);
    requestAnimationFrame(() => matchClientLabelRef.current?.focus());
  }

  function removeReferralMatch(item: ReferralMatch) {
    Alert.alert(
      'Remove from active matches?',
      `This removes ${item.clientLabel}'s saved matching criteria. Existing case and referral records will not be deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            if (!mutationSlotAvailable('The match removal')) return;
            const previousMatches = referralMatches;
            const previousCases = cases;
            const previousReferrals = referrals;
            const previousSelectedMatchId = selectedMatchId;
            const nextMatches = previousMatches.filter((match) => match.id !== item.id);
            const nextCases = previousCases.map((record) => record.matchProfileId === item.id ? { ...record, matchProfileId: undefined } : record);
            const nextReferrals = previousReferrals.map((referral) => referral.matchProfileId === item.id ? { ...referral, matchProfileId: undefined } : referral);
            const nextActive = nextMatches.find((match) => match.status === 'Matching' || match.status === 'Referred');
            setReferralMatches(nextMatches);
            setCases(nextCases);
            setReferrals(nextReferrals);
            if (selectedMatchId === item.id) {
              if (nextActive) loadReferralMatch(nextActive);
              else startNewReferralMatch();
            }
            void settleOptimisticWrite(
              () => deleteMatchProfile(item.id, activeUserId),
              { partners, referrals: nextReferrals, referralMatches: nextMatches, touches, followUps, scorecards },
              { partners, referrals: previousReferrals, referralMatches: previousMatches, touches, followUps, scorecards },
              () => {
                setReferralMatches(previousMatches);
                setCases(previousCases);
                setReferrals(previousReferrals);
                setSelectedMatchId(previousSelectedMatchId);
                if (previousSelectedMatchId === item.id) loadReferralMatch(item);
              },
              'The match removal',
            );
          },
        },
      ],
    );
  }

  async function saveCurrentReferralMatch(): Promise<ReferralMatch | null> {
    if (!matchClientLabel.trim()) {
      Alert.alert('Name this match', 'Add a private client or family label so you can return to it later.');
      return null;
    }
    if (!mutationSlotAvailable('The match')) return null;
    const existing = referralMatches.find((item) => item.id === selectedMatchId);
    const now = new Date().toISOString();
    // A match started from a case file (Find placement) inherits its case.
    const linkedCaseId = pendingCaseMatchId || existing?.caseId;
    const referralMatch: ReferralMatch = {
      id: existing?.id || makeId('m'),
      clientLabel: matchClientLabel.trim(),
      levelOfCare: matchType as ReferralMatch['levelOfCare'],
      state: matchState,
      insurance: matchInsurance,
      networkPreferences: matchNetworkPreferences,
      maxBudget: matchInsurance === 'Cash pay' ? parseWholeDollars(matchBudget) || undefined : undefined,
      therapies: matchTherapies,
      mustHaveTherapies: matchMustHave.filter((need) => matchTherapies.includes(need)),
      population: matchPopulation,
      locationPreference: matchLocationPreference,
      status: existing?.status || 'Matching',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      assignedPartnerId: existing?.assignedPartnerId,
      referralId: existing?.referralId,
      caseId: linkedCaseId || undefined,
    };
    const previousMatches = referralMatches;
    const previousCases = cases;
    const previousSelectedMatchId = selectedMatchId;
    const previousPendingCaseMatchId = pendingCaseMatchId;
    const nextMatches = [referralMatch, ...previousMatches.filter((item) => item.id !== referralMatch.id)];
    const nextCases = linkedCaseId
      ? previousCases.map((item) => item.id === linkedCaseId ? { ...item, matchProfileId: referralMatch.id, updatedAt: now } : item)
      : previousCases;
    setReferralMatches(nextMatches);
    setCases(nextCases);
    setSelectedMatchId(referralMatch.id);
    setPendingCaseMatchId(null);
    const saved = await settleOptimisticWrite(
      () => linkedCaseId
        ? saveMatchWithCase(referralMatch, linkedCaseId, activeUserId)
        : (existing ? updateMatchProfile(referralMatch, activeUserId) : createMatchProfile(referralMatch, activeUserId)),
      { partners, referrals, referralMatches: nextMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches: previousMatches, touches, followUps, scorecards },
      () => {
        setReferralMatches(previousMatches);
        setCases(previousCases);
        setSelectedMatchId(previousSelectedMatchId);
        setPendingCaseMatchId(previousPendingCaseMatchId);
      },
      'The match',
    );
    return saved ? referralMatch : null;
  }

  async function openMatchedReferral(partnerId: string) {
    const openings = screenOpenings();
    const referralMatch = await saveCurrentReferralMatch();
    if (!referralMatch) return;
    // The save can take a few seconds. A sheet opened meanwhile (a match
    // card's profile) means the user moved on: presenting over it, or as it
    // closes, would freeze the new sheet. The count catches one already
    // closed again. The match itself is saved.
    if (anySheetOpenRef.current || overlayOpen() || screenOpenings() !== openings) return;
    setPendingPlacement({ matchProfileId: referralMatch.id, rankedIds: matches.map((item) => item.partner.id), candidates: placementCandidates(matches) });
    setPlacementReason(null);
    setPlacementReasonNote('');
    setActiveReferralMatchId(referralMatch.id);
    setReferralForm({
      ...emptyReferral,
      direction: 'Outbound',
      partnerId,
      clientLabel: referralMatch.clientLabel,
      outcome: 'Introduced',
    });
    setShowAddReferral(true);
  }

  // ─── Placement Request ──────────────────────────────────────────────────
  // "Ask programs" sends ONE de-identified request (built on the server from
  // the saved match) to up to 8 of the ranked programs; the answers screen
  // shows their replies in that same ranked order. ETHICS: answers never
  // change ranking or scores, programs cannot pay to be asked, and nothing
  // identifies the client until the packet goes out through the usual flow.

  // From the match results. The match is saved first (as for a packet),
  // and the sheet lists the programs in the order on screen.
  async function openPlacementSheet() {
    const openings = screenOpenings();
    const saved = await currentOrSavedMatch();
    if (!saved) return;
    if (anySheetOpenRef.current || overlayOpen() || screenOpenings() !== openings) return;
    setPlacementSheet({
      match: saved,
      caseTitle: saved.caseId ? caseById.get(saved.caseId)?.title : undefined,
      // The note may not name anyone on the case (identifying-text.ts).
      contactNames: saved.caseId ? caseContactNames(saved.caseId) : [],
      options: matches.map((score, index) => ({
        partner: score.partner,
        rank: index + 1,
        line: `${partnerTypeLabel(score.partner)} · ${score.partner.city}, ${score.partner.state}`,
        integrity: integrityByPartner.get(score.partner.id) ?? null,
      })),
    });
  }

  // The names on a case: what text programs read may never carry them.
  function caseContactNames(caseId: string): string[] {
    const id = caseId.toLowerCase();
    return allCaseContacts.filter((item) => item.caseId.toLowerCase() === id).map((item) => item.name).filter((name) => name.trim() !== '');
  }

  // From Today or a saved match card (nothing else is up then), or after
  // another sheet has finished closing.
  function openPlacementCompare(requestId: string) {
    const view = placement.state.requests.find((item) => item.request.id === requestId);
    const match = view?.request.matchProfileId ? referralMatches.find((item) => item.id === view.request.matchProfileId) : undefined;
    // The family-cost estimate beside each answer needs the case's benefits.
    if (match?.caseId && !benefitsLoadedFor[match.caseId]) void loadCaseBenefits(match.caseId);
    if (anySheetOpenRef.current || overlayOpen()) {
      afterSheetCloses(() => setPlacementCompareId(requestId));
      return;
    }
    setPlacementCompareId(requestId);
  }

  // How the practitioner knows the request: its saved match's label.
  function placementLabelFor(request: PlacementRequest): string {
    const match = request.matchProfileId ? referralMatches.find((item) => item.id === request.matchProfileId) : undefined;
    return match?.clientLabel || (request.caseId ? caseById.get(request.caseId)?.title : '') || 'Placement request';
  }

  // The family's estimated cost at that program (true cost to the family),
  // shown to the practitioner only. scoreProgram here reads the network
  // status for the estimate; the order on the answers screen never moves.
  function placementCostLine(view: PlacementRequestView, partner: Partner): string | null {
    const match = view.request.matchProfileId ? referralMatches.find((item) => item.id === view.request.matchProfileId) : undefined;
    if (!match) return null;
    const score = scoreProgram(match, partner, scorecards[partner.id], trackRecordPrior(scorecards));
    const cost = familyCostFor(match.caseId, match.insurance, partner, score.networkStatus);
    return cost ? `${familyCostCardLine(cost)}${cost.known && cost.balanceBilling ? ' · balance billing possible' : ''}` : null;
  }

  function placementMatchSaved(view: PlacementRequestView): boolean {
    return Boolean(view.request.matchProfileId && referralMatches.some((item) => item.id === view.request.matchProfileId));
  }

  // "Choose this program": close the answers screen, put the request's saved
  // match on the form, and let the effect above start the usual flow.
  function choosePlacementProgram(view: PlacementRequestView, partner: Partner, choice: CompareChoice) {
    const match = view.request.matchProfileId ? referralMatches.find((item) => item.id === view.request.matchProfileId) : undefined;
    if (!match) {
      Alert.alert('Saved match removed', 'This request\'s saved match was removed. Open the program from the Directory to refer the family.');
      return;
    }
    setPlacementCompareId(null);
    loadReferralMatch(match);
    setTab('match');
    setPendingPlacementChoice({ matchId: match.id, partnerId: partner.id, choice });
  }

  // iOS shows one sheet at a time from a screen: presenting the next while the
  // last is still animating away fails silently, and React Native then thinks
  // it is showing, so that sheet stays stuck until restart. Close first, then
  // open once the dismissal has finished (same delay used elsewhere here).
  // `ifScreenBusy`: when another sheet is up at that moment, 'skip' (the
  // user moved on; default), 'wait' and try again (prompts the app offers on
  // its own), or 'ignore' (the step closes a sheet rather than opening one).
  // `stillWanted` lets the caller cancel, e.g. after a rollback.
  function afterSheetCloses(open: () => void, options: { ifScreenBusy?: 'skip' | 'wait' | 'ignore'; stillWanted?: () => boolean; maxWaits?: number } = {}) {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const attempt = (tries: number, settling = false) => {
      setTimeout(() => {
        if (activeUserIdRef.current !== userId || authGenerationRef.current !== generation) return;
        if (options.stillWanted && !options.stillWanted()) return;
        const busy = anySheetOpenRef.current || overlayOpen();
        if (options.ifScreenBusy !== 'ignore' && (busy || settling)) {
          // 'wait': once the screen is clear, give whatever just closed one
          // more delay to finish animating away before presenting.
          if (options.ifScreenBusy === 'wait' && tries < (options.maxWaits ?? 50)) attempt(tries + 1, busy);
          return;
        }
        open();
      }, SHEET_SWAP_MS);
    };
    attempt(0);
  }

  function openReferral(direction: ReferralDirection, partnerId?: string) {
    if (!partners.length) {
      Alert.alert('Add a partner first', 'Create the person or program in your Directory before logging a referral.');
      setTab('directory');
      return;
    }
    setActiveReferralMatchId(null);
    setReferralForm({ ...emptyReferral, direction, partnerId: partnerId || partners[0]?.id || '' });
    if (selectedPartner) {
      setSelectedPartner(null);
      afterSheetCloses(() => setShowAddReferral(true));
    } else {
      setShowAddReferral(true);
    }
  }

  // ─── Match Packet ───────────────────────────────────────────────────────

  // Save the match profile as it currently stands (or reuse the saved one),
  // so the packet always reflects the same criteria the matcher used.
  async function currentOrSavedMatch(): Promise<ReferralMatch | null> {
    return saveCurrentReferralMatch();
  }

  // The packet's "why this fits" comes from the same scoring the ranker ran
  // (src/lib/matching.ts scoreProgram), so the two can never disagree.
  function fitInputForMatch(matchProfile: ReferralMatch, partner: Partner): PacketFitInput {
    const score = scoreProgram(matchProfile, partner, scorecards[partner.id], trackRecordPrior(scorecards));
    return packetFitInput(score, matchProfile);
  }

  // True cost to the family (src/lib/family-cost.ts) for one program, from
  // the linked case's plan and VOB answers. Display only: the ranking never
  // reads it. Null when there is nothing to estimate from: no linked case,
  // its benefits not loaded, or (insured) no plan on file.
  // A match whose payment is not the plan on file (another carrier, or no
  // carrier on the plan) gets no estimate from that plan's numbers: the
  // card says "unknown — the match's payment isn't the plan on file".
  function familyCostFor(caseId: string | null | undefined, insurance: string, partner: Partner, networkStatus: PacketFitInput['networkStatus']): FamilyCostEstimate | null {
    if (!caseId || benefitsLoadedFor[caseId] !== 'remote' || !benefitCostsAvailable) return null;
    const plan = benefitsByCase[caseId] ?? null;
    if (insurance !== 'Cash pay' && !plan) return null;
    return familyCostForProgram({ insurance, plan, planCarrier: plan?.carrier ?? '', requests: vobsByCase[caseId] || [], partner, perProgram: perProgramNetwork(networkStatus), days: costDaysByCase[caseId] });
  }

  // The family copy's side-by-side estimate. buildPacket leaves it out of
  // the program's copy whatever is passed: the family's finances stay theirs.
  function packetCostLines(matchProfile: ReferralMatch, partner: Partner, networkStatus: PacketFitInput['networkStatus']): string[] {
    const caseId = matchProfile.caseId;
    if (!caseId || !familyCostFor(caseId, matchProfile.insurance, partner, networkStatus)) return [];
    return familyCostPacketLines({
      insurance: matchProfile.insurance,
      plan: benefitsByCase[caseId] ?? null,
      planCarrier: benefitsByCase[caseId]?.carrier ?? '',
      requests: vobsByCase[caseId] || [],
      partner,
      perProgram: perProgramNetwork(networkStatus),
      days: costDaysByCase[caseId],
    });
  }

  // A program with a disclosed financial relationship needs one more tap
  // before it is assigned, in either flow. The wording is plain on purpose.
  function confirmDisclosedRelationship(partner: Partner, proceed: () => void) {
    if (!hasFinancialRelationship(partner)) {
      proceed();
      return;
    }
    Alert.alert(
      'Disclosed relationship',
      `${partner.organization} has a disclosed financial relationship with your practice (${financialRelationshipLabel(partner.financialRelationship).toLowerCase()}). It did not affect the ranking, and the family packet will say so. Continue with this program?`,
      [
        { text: 'Go back', style: 'cancel' },
        { text: 'Continue', onPress: proceed },
      ],
    );
  }

  // Program Integrity Watch: a program whose state license shows expired or
  // could not be confirmed needs one more tap before a referral or a packet.
  // An Alert, never a sheet. `proceed` gets the concern so the referral can
  // record that the practitioner went ahead anyway. No concern (or no
  // credentials loaded): proceed runs at once, exactly as before.
  function licenseConcernFor(partner: Partner): LicenseConcern | null {
    return integrityByPartner.get(partner.id)?.licenseConcern ?? null;
  }

  function confirmLicenseConcern(partner: Partner, action: 'refer' | 'packet', proceed: (concern: LicenseConcern | null) => void) {
    const concern = licenseConcernFor(partner);
    if (!concern) {
      proceed(null);
      return;
    }
    const prompt = licenseConcernAlert(partner.organization || partner.name, concern, action);
    Alert.alert(prompt.title, prompt.message, [
      { text: 'Go back', style: 'cancel' },
      { text: prompt.proceed, onPress: () => proceed(concern) },
    ]);
  }

  // From a recommended match card: the profile only gets assigned (status →
  // Referred) if the packet is actually sent. The shortlist is captured now,
  // while the card order the clinician saw is still on screen.
  async function openPacketComposer(partner: Partner, score: ProgramScore, licenseChecked = false, licenseOverride: LicenseConcern | null = null) {
    if (!licenseChecked && licenseConcernFor(partner)) {
      // The composer presents once the Alert has finished going away.
      confirmLicenseConcern(partner, 'packet', (concern) => afterSheetCloses(() => { void openPacketComposer(partner, score, true, concern); }));
      return;
    }
    const openings = screenOpenings();
    const matchProfile = await currentOrSavedMatch();
    if (!matchProfile) return;
    // As in openMatchedReferral: never present over (or as it closes) a sheet opened during the save.
    if (anySheetOpenRef.current || overlayOpen() || screenOpenings() !== openings) return;
    // Already referred to this same program: a second packet only stamps the
    // existing referral (as from the saved match's "Send packet"). Assigning
    // again would log a second outbound referral and a second admit check.
    const alreadyReferred = matchProfile.status === 'Referred' && matchProfile.assignedPartnerId === partner.id && Boolean(matchProfile.referralId);
    setPlacementReason(null);
    setPlacementReasonNote('');
    if (alreadyReferred) setPendingPlacement(null);
    else setPendingPlacement({ matchProfileId: matchProfile.id, rankedIds: matches.map((item) => item.partner.id), candidates: placementCandidates(matches) });
    const reasons = buildFitReasons(matchProfile, partner, packetFitInput(score, matchProfile));
    // For the program's copy: the case's level-of-care rationale (read now if not yet).
    if (matchProfile.caseId && !caseAssessments.entryFor(matchProfile.caseId)) void caseAssessments.load(matchProfile.caseId);
    setPacketDisclosureRestored(false);
    setPacketTarget({ partner, match: matchProfile, assignOnSend: !alreadyReferred, licenseOverride });
    setPacketAudience('family');
    setPacketText(buildPacket(matchProfile, partner, reasons, 'family', packetCostLines(matchProfile, partner, score.networkStatus)));
  }

  // From a Referred profile (assigned partner): the assignment already
  // exists, so sending only logs the packet + follow-up on that referral.
  function openPacketForAssigned(matchProfile: ReferralMatch, licenseChecked = false, licenseOverride: LicenseConcern | null = null) {
    const partner = partners.find((item) => item.id === matchProfile.assignedPartnerId);
    if (!partner) return;
    if (!licenseChecked && licenseConcernFor(partner)) {
      confirmLicenseConcern(partner, 'packet', (concern) => afterSheetCloses(() => openPacketForAssigned(matchProfile, true, concern)));
      return;
    }
    const fitInput = fitInputForMatch(matchProfile, partner);
    const reasons = buildFitReasons(matchProfile, partner, fitInput);
    if (matchProfile.caseId && !caseAssessments.entryFor(matchProfile.caseId)) void caseAssessments.load(matchProfile.caseId);
    setPacketDisclosureRestored(false);
    setPacketTarget({ partner, match: matchProfile, assignOnSend: false, licenseOverride });
    setPacketAudience('family');
    setPacketText(buildPacket(matchProfile, partner, reasons, 'family', packetCostLines(matchProfile, partner, fitInput.networkStatus)));
  }

  // Regenerate the editable text when the audience toggle flips. Edits made
  // in the textarea are replaced — same behavior as re-tapping a template.
  function switchPacketAudience(audience: PacketAudience) {
    if (!packetTarget) return;
    setPacketAudience(audience);
    setPacketDisclosureRestored(false);
    const fitInput = fitInputForMatch(packetTarget.match, packetTarget.partner);
    const costLines = audience === 'family' ? packetCostLines(packetTarget.match, packetTarget.partner, fitInput.networkStatus) : [];
    // The level-of-care rationale: the program's copy only (buildPacket drops it from the family's).
    const rationaleLines = audience === 'partner' ? levelOfCarePacketLines(caseAssessments.currentFor(packetTarget.match.caseId), packetTarget.match.levelOfCare) : [];
    setPacketText(buildPacket(packetTarget.match, packetTarget.partner, buildFitReasons(packetTarget.match, packetTarget.partner, fitInput, audience), audience, costLines, rationaleLines));
  }

  // "Add the case brief": the program's copy of the packet gets the brief
  // built from the case's finished family assessment, appended to the text
  // the practitioner can still edit before sharing.
  const packetTargetRef = useRef(packetTarget);
  packetTargetRef.current = packetTarget;
  const packetAudienceRef = useRef(packetAudience);
  packetAudienceRef.current = packetAudience;
  async function addCaseBriefToPacket() {
    const target = packetTarget;
    const caseId = target?.match.caseId;
    if (!target || !caseId || packetBriefBusy || packetAudience !== 'partner') return;
    if (packetText.includes(BRIEF_HEADER)) { Alert.alert('Already in the packet', 'The case brief is already in this packet.'); return; }
    setPacketBriefBusy(true);
    try {
      const list = await listFamilyAssessments(caseId);
      // The program's copy only: never the family's, even if the toggle moved meanwhile.
      if (packetTargetRef.current !== target || packetAudienceRef.current !== 'partner') return;
      const newest = currentFamilyAssessment(list);
      const finished = newest?.status === 'submitted' ? newest : list.find((item) => item.status === 'submitted') ?? null;
      if (!finished) { Alert.alert('No case brief yet', 'The case brief comes from a finished family assessment. Send the family the assessment from the case file.'); return; }
      const rating = caseAssessments.currentFor(caseId);
      const brief = caseBriefText({
        answers: finished.answers,
        planCarrier: benefitsByCase[caseId]?.carrier || '',
        rated: rating ? { chosenLevel: rating.chosenLevel, recommended: pathLabel(rating.recommendation) } : null,
      });
      if (!brief) { Alert.alert('Nothing to add', 'The family’s answers do not have enough for a brief.'); return; }
      const problem = shareBriefProblem(brief, [...handoffCaseNames(caseId), ...assessmentNames(finished.answers)]);
      if (problem) { Alert.alert('Check the brief', `${problem} Open the family assessment to edit and share the brief from there.`); return; }
      setPacketText((current) => (current.includes(BRIEF_HEADER) ? current : `${current.replace(/\s+$/, '')}\n\n${brief}`));
    } catch (error) {
      if (packetTargetRef.current === target) Alert.alert('Could not add the brief', describeError(error));
    } finally {
      setPacketBriefBusy(false);
    }
  }

  // The placement record for an assignment made from a match: what was
  // shown, what was picked, at what rank, and why when it was not the top.
  function buildPlacementDecision(matchProfile: ReferralMatch, partner: Partner, referralId: string, now: Date): PlacementDecision | null {
    const placement = pendingPlacement && pendingPlacement.matchProfileId === matchProfile.id
      ? pendingPlacement
      : { matchProfileId: matchProfile.id, rankedIds: matches.map((item) => item.partner.id), candidates: placementCandidates(matches) };
    const rank = rankOfPartner(placement.rankedIds.map((id) => ({ partner: { id } })), partner.id);
    if (rank > 1 && !placementReason) return null;
    return {
      id: makeId('pd'),
      matchProfileId: matchProfile.id,
      caseId: matchProfile.caseId,
      referralId,
      chosenPartnerId: partner.id,
      chosenRank: rank,
      reason: rank > 1 ? placementReason || undefined : undefined,
      reasonNote: rank > 1 ? placementReasonNote.trim() : '',
      candidates: placement.candidates,
      weights: scoringWeights(),
      decidedAt: now.toISOString(),
    };
  }

  function placementRankFor(matchProfileId: string, partnerId: string): number {
    const placement = pendingPlacement && pendingPlacement.matchProfileId === matchProfileId ? pendingPlacement : null;
    const rankedIds = placement ? placement.rankedIds : matches.map((item) => item.partner.id);
    return rankOfPartner(rankedIds.map((id) => ({ partner: { id } })), partnerId);
  }

  function clearPendingPlacement() {
    setPendingPlacement(null);
    setPlacementReason(null);
    setPlacementReasonNote('');
  }

  // One share sheet at a time. Returns its end call (which also ends its
  // overlay), or null while one is already up or on its way.
  function beginShareSheet(): (() => void) | null {
    if (shareSheetRef.current) return null;
    shareSheetRef.current = true;
    const endOverlay = beginOverlay();
    return () => {
      shareSheetRef.current = false;
      endOverlay();
    };
  }

  async function sharePacketText() {
    if (!packetTarget || packetClosingRef.current) return;
    // EKRA: an edited packet that lost the financial-relationship disclosure
    // gets it back on the end before sharing, and the composer says so.
    const ensured = withDisclosure(packetText, packetTarget.partner);
    if (ensured.added) {
      setPacketText(ensured.text);
      setPacketDisclosureRestored(true);
    }
    const endOverlay = beginShareSheet();
    if (!endOverlay) return;
    try {
      const result = await Share.share({
        title: `Placement recommendation — ${packetTarget.match.clientLabel}`,
        message: ensured.text,
      });
      endOverlay();
      // Honest platform note: on iOS, UIActivityViewController does not
      // reliably distinguish "shared" from "dismissed" — dismissing the sheet
      // can resolve with activityType null and no error, and some share
      // extensions report success before the user confirms. Rather than guess,
      // we always ask the one-tap confirm before running post-send automation.
      if (result.action === Share.sharedAction || result.action === Share.dismissedAction) {
        setPacketSendConfirm(true);
      }
    } catch {
      endOverlay();
      Alert.alert('Unable to share', 'The share sheet could not be opened. Please try again.');
    }
  }

  function closePacketComposer() {
    const token = ++packetCloseTokenRef.current;
    const finish = () => {
      if (packetCloseTokenRef.current !== token) return; // cancelled by a rollback
      setPacketSendConfirm(false);
      setPacketTarget(null);
      setPacketAudience('family');
      setPacketDisclosureRestored(false);
      clearPendingPlacement();
      packetClosingRef.current = false;
    };
    if (packetSendConfirm) {
      // The confirm is nested in the composer: iOS has to finish closing it
      // before the composer itself can close, or the composer stays frozen.
      packetClosingRef.current = true;
      setPacketSendConfirm(false);
      afterSheetCloses(finish, { ifScreenBusy: 'ignore', stillWanted: () => packetCloseTokenRef.current === token });
      return;
    }
    finish();
  }

  // Post-send automation ("the loop"): referral + touch + follow-up, all
  // through the sync data layer so they queue offline like everything else.
  // If the profile wasn't assigned yet, this runs the SAME assignment code
  // path as the manual "Assign & refer" flow (assignMatchReferral: referral
  // insert first, then the match profile update) — not a duplicate of it.
  function finalizePacketSend(disclosureConfirmed = false) {
    if (!packetTarget) return;
    // Assigning from a packet: a pick below the top needs a reason, and a
    // program with a disclosed relationship needs one more tap.
    if (packetTarget.assignOnSend) {
      if (placementRankFor(packetTarget.match.id, packetTarget.partner.id) > 1 && !placementReason) {
        Alert.alert('One more thing', 'This program was not the top match. Choose the reason so the placement record is complete.');
        return;
      }
      if (!disclosureConfirmed && hasFinancialRelationship(packetTarget.partner)) {
        confirmDisclosedRelationship(packetTarget.partner, () => finalizePacketSend(true));
        return;
      }
    }
    if (!mutationSlotAvailable('The packet log')) return;
    const previousMatchUi = {
      selectedMatchId, matchClientLabel, matchType, matchInsurance,
      matchNetworkPreferences, matchState, matchBudget, matchTherapies,
      matchMustHave, matchPopulation, matchLocationPreference,
      tab, packetTarget, packetSendConfirm, packetAudience, packetText,
    };
    const { partner, match, assignOnSend, licenseOverride } = packetTarget;
    const overrideNote = licenseOverride ? licenseOverrideNote(partner.organization || partner.name, licenseOverride, 'packet') : '';
    const now = new Date();
    const todayStamp = localDateStamp();
    // A packet sent on a case-linked profile links everything it creates.
    const caseId = match.caseId;
    let nextMatches = referralMatches;
    let referral: Referral | null = null;
    let assignedMatch: ReferralMatch | null = null;

    if (assignOnSend) {
      // New outbound referral linked to the profile, packet fields set.
      referral = {
        id: makeId('r'),
        partnerId: partner.id,
        direction: 'Outbound',
        date: todayStamp,
        clientLabel: match.clientLabel,
        outcome: 'Introduced',
        // With no case file to hold it, the override stays with the referral.
        note: overrideNote && !match.caseId ? `Match packet sent. ${overrideNote}` : 'Match packet sent',
        packetSentAt: now.toISOString(),
        matchProfileId: match.id,
        caseId,
      };
      assignedMatch = {
        ...match,
        status: 'Referred',
        assignedPartnerId: partner.id,
        referralId: referral.id,
        updatedAt: now.toISOString(),
      };
      nextMatches = referralMatches.map((item) => (item.id === match.id ? (assignedMatch as ReferralMatch) : item));
      setReferralMatches(nextMatches);
      if (selectedMatchId === match.id) {
        const nextActive = referralMatches.find((item) => item.status === 'Matching' && item.id !== match.id);
        if (nextActive) loadReferralMatch(nextActive);
        else startNewReferralMatch();
      }
    } else if (match.referralId) {
      // Already assigned: stamp the packet fields onto the existing referral.
      referral = referrals.find((item) => item.id === match.referralId) || null;
      if (referral) {
        referral = { ...referral, packetSentAt: now.toISOString(), matchProfileId: referral.matchProfileId || match.id, caseId: referral.caseId || caseId };
      }
    }
    if (!referral) {
      closePacketComposer();
      return;
    }
    const referralId = referral.id;

    const touch: Touch = {
      id: makeId('t'),
      partnerId: partner.id,
      kind: 'text',
      note: 'Sent match packet',
      occurredAt: now.toISOString(),
    };
    // One admit check per referral: a packet sent again for a referral that
    // already has an open check, or already has its answer, adds none.
    const admitCheckOpen = followUps.some((item) => item.referralId === referralId && item.status === 'open' && item.kind !== 'check_in' && item.kind !== 'referral_handshake');
    const needsAdmitCheck = assignOnSend || (!admitCheckOpen && referral.admitted == null);
    const followUp: FollowUp | null = needsAdmitCheck ? {
      id: makeId('f'),
      partnerId: partner.id,
      referralId,
      caseId,
      title: 'Check in — did they admit?',
      dueOn: addDaysStamp(3),
      status: 'open',
      note: '',
    } : null;

    const nextReferrals = [referral, ...referrals.filter((item) => item.id !== referralId)];
    const nextTouches = [touch, ...touches];
    const nextFollowUps = followUp ? [followUp, ...followUps] : followUps;
    // Activity-count + last-contact optimistic bumps mirror addReferral/saveTouch;
    // the server (counts view, touches trigger) stays canonical. These counts
    // are shown as activity only; the ranker never reads them.
    const nextPartners = partners.map((item) => item.id === partner.id
      ? {
          ...item,
          outbound: item.outbound + (assignOnSend ? 1 : 0),
          lastContact: todayStamp,
        }
      : item);
    setReferrals(nextReferrals);
    setTouches(nextTouches);
    setFollowUps(nextFollowUps);
    setPartners(nextPartners);
    closePacketComposer();

    const previousSnapshot: Snapshot = { partners, referrals, referralMatches, touches, followUps, scorecards };
    const snapshot: Snapshot = { partners: nextPartners, referrals: nextReferrals, referralMatches: nextMatches, touches: nextTouches, followUps: nextFollowUps, scorecards };
    let packetEvent: CaseEvent | null = null;
    if (caseId) {
      const eventId = makeId('e');
      packetEvent = {
        id: eventId,
        caseId,
        kind: 'referral',
        body: overrideNote ? `Sent packet to ${partner.organization}. ${overrideNote}` : `Sent packet to ${partner.organization}`,
        referralId,
        occurredAt: now.toISOString(),
      };
      applyCaseEvent(packetEvent);
    }

    // The placement record is written after the assignment it describes.
    const decision = assignOnSend && assignedMatch ? buildPlacementDecision(assignedMatch, partner, referralId, now) : null;
    const packetReferral = referral;
    const packetWrite = followUp
      ? async () => {
        await finalizeMatchPacket(packetReferral, assignedMatch, touch, followUp, packetEvent, activeUserId);
        if (decision) await recordPlacementDecision(decision, activeUserId);
      }
      // No new admit check: finalize_match_packet always inserts one, so
      // stamp the referral and log the touch on their own (both queue
      // offline); the case timeline entry is best effort, as elsewhere.
      : async () => {
        await updateReferralPacketStamp(referralId, packetReferral.packetSentAt as string, packetReferral.matchProfileId || match.id, activeUserId);
        await createTouch(touch, activeUserId);
        if (packetEvent) {
          const event = packetEvent;
          logCaseEvent(event.caseId, event.kind, event.body, { referralId }, event.id).catch(() => {
            setCaseEvents((current) => current.filter((item) => item.id !== event.id));
          });
        }
      };
    void settleOptimisticWrite(
      packetWrite,
      snapshot,
      previousSnapshot,
      () => {
        setPartners(partners); setReferrals(referrals); setReferralMatches(referralMatches);
        setTouches(touches); setFollowUps(followUps);
        if (packetEvent) setCaseEvents((current) => current.filter((item) => item.id !== packetEvent?.id));
        setSelectedMatchId(previousMatchUi.selectedMatchId);
        setMatchClientLabel(previousMatchUi.matchClientLabel);
        setMatchType(previousMatchUi.matchType);
        setMatchInsurance(previousMatchUi.matchInsurance);
        setMatchNetworkPreferences(previousMatchUi.matchNetworkPreferences);
        setMatchState(previousMatchUi.matchState);
        setMatchBudget(previousMatchUi.matchBudget);
        setMatchTherapies(previousMatchUi.matchTherapies);
        setMatchMustHave(previousMatchUi.matchMustHave);
        setMatchPopulation(previousMatchUi.matchPopulation);
        setMatchLocationPreference(previousMatchUi.matchLocationPreference);
        setTab(previousMatchUi.tab);
        // Cancel a composer close still in progress, and reopen the composer
        // (never its nested confirm) once the screen is clear.
        packetCloseTokenRef.current += 1;
        packetClosingRef.current = false;
        setPacketSendConfirm(false);
        afterSheetCloses(() => setPacketTarget((current) => current ?? previousMatchUi.packetTarget));
        setPacketAudience(previousMatchUi.packetAudience);
        setPacketText(previousMatchUi.packetText);
      },
      'The packet log',
    ).then((saved) => {
      if (!saved) return;
      Alert.alert('Packet logged', followUp
        ? `Referral logged, touch recorded, and a follow-up was set for ${shortDate(followUp.dueOn)}.`
        : 'Packet stamped on the existing referral and the touch recorded. Its admit check is already on Today, or its answer is already recorded.');
    });
  }

  // ─── Case files ─────────────────────────────────────────────────────────
  // Every case mutation: optimistic local update first, then the server
  // write; on failure the local update is rolled back and an alert explains.
  // (Case data is deliberately not queued offline — see src/lib/cases.ts.)

  const activeCase = cases.find((item) => item.id === activeCaseId) || null;

  // Open a case file: refresh the list + contacts and fetch the timeline and
  // documents for just this case (those stay server-side until a file opens).
  // With no signal both fall back to their saved copies; the two loads are
  // independent so a list that cannot refresh never hides a saved timeline.
  function openCase(caseId: string) {
    const userId = activeUserId;
    const generation = ++caseLoadGenerationRef.current;
    const stillCurrent = () => Boolean(userId) && activeUserIdRef.current === userId && caseLoadGenerationRef.current === generation;
    setActiveCaseId(caseId);
    activeCaseIdRef.current = caseId;
    setCaseEvents([]);
    setCaseDocuments([]);
    setDocView(null);
    // An editor left over from another case file (a late rollback) must
    // never open over this one: it would save to this case.
    setFamilyAssessmentCaseId(null);
    setLevelOfCareSeed(null);
    setCaseContactForm(null);
    setCaseEditForm(null);
    setCaseBusinessForm(null);
    setCasePaymentForm(null);
    setCaseNextStepCaseId(null);
    setQuickNoteContact(null);
    setBenefitsForm(null);
    setVobForm(null);
    setVobAnswerForm(null);
    setAssessmentCaseId(null);
    setCaseFileSource(null);
    setTimelineDraft('');
    setTimelineKind('note');
    setDocLabel('');
    loadCaseList(userId)
      .then((load) => {
        if (!stillCurrent()) return;
        setCases(load.list.cases);
        setAllCaseContacts(load.list.contacts);
        setCaseListSource({ userId, source: load.source, savedAt: load.savedAt, truncated: false });
      })
      .catch(() => undefined); // no server and no saved copy: keep the list already on screen
    loadCaseFile(userId, caseId)
      .then((load) => {
        if (!stillCurrent()) return;
        setCaseEvents(load.file.events);
        setCaseDocuments(load.file.documents);
        setCaseFileSource({ userId, source: load.source, savedAt: load.savedAt, truncated: load.truncated });
      })
      .catch(() => {
        if (!stillCurrent()) return;
        setCaseEvents([]);
        setCaseDocuments([]);
        setCaseFileSource({ userId, source: 'unavailable', savedAt: '', truncated: false });
      });
    void loadCaseBenefits(caseId);
  }

  function notePendingCaseField(caseId: string, field: 'summary' | 'quoted' | 'paid', text: string) {
    const current = pendingCaseFieldsRef.current;
    pendingCaseFieldsRef.current = { ...(current && current.caseId === caseId ? current : { caseId }), [field]: text };
  }

  function takePendingCaseField(caseId: string, field: 'summary' | 'quoted' | 'paid'): string | undefined {
    const current = pendingCaseFieldsRef.current;
    if (!current || current.caseId !== caseId || current[field] === undefined) return undefined;
    const text = current[field];
    const { [field]: _taken, ...rest } = current;
    pendingCaseFieldsRef.current = rest as typeof current;
    return text;
  }

  function commitCaseSummary(record: CaseRecord, text: string) {
    if (text.trim() !== record.summary) saveCaseSummary(record, text);
  }

  function commitCaseQuoted(record: CaseRecord, text: string) {
    const amount = parseWholeDollars(text);
    if (amount === undefined) {
      Alert.alert('Check the quote', WHOLE_DOLLARS_HINT);
      return;
    }
    if (amount !== record.quotedAmount) saveCasePayment(record, { quotedAmount: amount });
  }

  function commitCasePaid(record: CaseRecord, text: string) {
    const parsed = parseWholeDollars(text);
    if (parsed === undefined) {
      Alert.alert('Check the amount paid', WHOLE_DOLLARS_HINT);
      return;
    }
    const amount = parsed ?? 0;
    if (amount !== record.paidAmount) saveCasePayment(record, { paidAmount: amount });
  }

  // Save whatever is still being typed in the open case file (one field at a
  // time has the keyboard, so at most one save runs).
  function flushPendingCaseFields() {
    const pending = pendingCaseFieldsRef.current;
    if (!pending) return;
    const record = cases.find((item) => item.id === pending.caseId);
    pendingCaseFieldsRef.current = null;
    if (!record) return;
    if (pending.summary !== undefined) commitCaseSummary(record, pending.summary);
    else if (pending.quoted !== undefined) commitCaseQuoted(record, pending.quoted);
    else if (pending.paid !== undefined) commitCasePaid(record, pending.paid);
  }

  function closeCase() {
    flushPendingCaseFields();
    caseLoadGenerationRef.current += 1;
    setActiveCaseId(null);
    activeCaseIdRef.current = null;
    setCaseEvents([]);
    setCaseDocuments([]);
    setCaseFileSource(null);
    setCaseContactForm(null);
    setCaseEditForm(null);
    setCaseBusinessForm(null);
    setCasePaymentForm(null);
    setCaseNextStepCaseId(null);
    setQuickNoteContact(null);
    setDocView(null);
    setBenefitsForm(null);
    setVobForm(null);
    setVobAnswerForm(null);
    setAssessmentCaseId(null);
    setFamilyAssessmentCaseId(null);
    setLevelOfCareSeed(null);
  }

  // ─── Insurance workflow: the Benefits card ──────────────────────────────
  // The plan and the VOB requests for one case, straight from the server.
  // Never cached: a case opened offline shows the card as unavailable.
  async function loadCaseBenefits(caseId: string): Promise<void> {
    const userId = activeUserId;
    if (!userId) return;
    try {
      const file = await fetchCaseBenefits(caseId);
      if (activeUserIdRef.current !== userId) return;
      setBenefitsByCase((current) => ({ ...current, [caseId]: file.plan }));
      setVobsByCase((current) => ({ ...current, [caseId]: file.requests }));
      setBenefitCostsAvailable(file.costsAvailable);
      setBenefitsLoadedFor((current) => ({ ...current, [caseId]: 'remote' }));
    } catch {
      if (activeUserIdRef.current !== userId) return;
      setBenefitsLoadedFor((current) => ({ ...current, [caseId]: 'unavailable' }));
    }
  }

  // partners_for_plan for one plan (and optional state), cached by key for
  // the session. Returns the cached answer at once when it is there.
  async function loadPlanStatuses(plan: string, state: string): Promise<PartnerPlanStatus[] | null> {
    const key = `${plan}|${state || 'ANY'}`;
    if (planStatuses[key]) return planStatuses[key];
    const userId = activeUserId;
    if (!userId || !plan || plan === 'Cash pay') return null;
    try {
      const rows = await fetchPartnersForPlan(plan, state || 'ANY');
      if (activeUserIdRef.current !== userId) return null;
      setPlanStatuses((current) => ({ ...current, [key]: rows }));
      return rows;
    } catch {
      return null;
    }
  }

  // The client-side reading of a partner's own data, used while the server
  // answer is loading or unreachable. Same rule as partners_for_plan minus
  // the linked listing, which the server reads.
  function planStatusFor(partner: Partner, plan: string, state: string): PartnerPlanStatus {
    const key = `${plan}|${state || 'ANY'}`;
    const fromServer = planStatusIndex.get(key)?.get(partner.id);
    if (fromServer) return fromServer;
    return {
      partnerId: partner.id,
      organization: partner.organization,
      networkStatus: planNetworkStatusForPartner(partner, plan),
      source: planNetworkStatusForPartner(partner, plan) === 'unknown' ? 'none' : 'partner',
      sameState: !state || state === 'ANY' ? null : partner.state === state,
    };
  }

  // The plan editor opens only on what the server holds for this case right
  // now (benefitsLoadedFor 'remote'): an editor opened on nothing, or on a
  // copy a failed refresh left behind, would save its blanks over the plan.
  function benefitsEditorBlock(caseId: string): { title: string; message: string } | null {
    const loaded = benefitsLoadedFor[caseId];
    if (loaded === 'remote') return null;
    return loaded === 'unavailable'
      ? { title: 'Benefits need a connection', message: 'The plan could not be loaded, so it cannot be edited yet. Pull to refresh once you are back online.' }
      : { title: 'Benefits are still loading', message: 'The plan is on its way from the server. Try again in a moment.' };
  }

  function openBenefitsEditor(record: CaseRecord) {
    const blocked = benefitsEditorBlock(record.id);
    if (blocked) {
      Alert.alert(blocked.title, blocked.message);
      if (benefitsLoadedFor[record.id] === 'unavailable') void loadCaseBenefits(record.id);
      return;
    }
    const plan = benefitsByCase[record.id];
    setBenefitsForm({
      carrier: plan?.carrier || '',
      planName: plan?.planName || '',
      memberIdLast4: plan?.memberIdLast4 || '',
      subscriberRelationship: plan?.subscriberRelationship || '',
      costs: planCostsDraft(plan),
      openedCosts: plan ? { inNetwork: plan.inNetwork, outOfNetwork: plan.outOfNetwork, oonBenefits: plan.oonBenefits } : null,
    });
  }

  // "Read the card into Benefits" from the family assessment: the plan
  // editor opens on what the case holds now, with only the empty fields
  // filled from the card and every difference shown. Saving is the normal
  // save. A reading for a case that is no longer open is dropped.
  function openBenefitsFromCard(caseId: string, reading: CardReading) {
    const record = cases.find((item) => item.id === caseId);
    if (!record || activeCaseIdRef.current !== caseId || familyAssessmentCaseId !== caseId || benefitsForm) return;
    const blocked = benefitsEditorBlock(caseId);
    if (blocked) {
      Alert.alert(blocked.title, `${blocked.message}\n\nRead from the card: ${cardReadingLine(reading)}.`);
      if (benefitsLoadedFor[caseId] === 'unavailable') void loadCaseBenefits(caseId);
      return;
    }
    const plan = benefitsByCase[caseId];
    const fill = cardFill({ carrier: plan?.carrier || '', planName: plan?.planName || '', memberIdLast4: plan?.memberIdLast4 || '' }, reading);
    setBenefitsForm({
      carrier: fill.fields.carrier,
      planName: fill.fields.planName,
      memberIdLast4: fill.fields.memberIdLast4,
      subscriberRelationship: plan?.subscriberRelationship || '',
      costs: planCostsDraft(plan),
      openedCosts: plan ? { inNetwork: plan.inNetwork, outOfNetwork: plan.outOfNetwork, oonBenefits: plan.oonBenefits } : null,
      fromCard: { filled: fill.filled, differences: fill.differences, cardCarrier: reading.cardCarrier, note: reading.note },
    });
  }
  cardReadRef.current = openBenefitsFromCard;

  // The plan editor's "Use the card's" on one difference: that field takes the card's reading.
  function takeCardReading(difference: CardDifference) {
    setBenefitsForm((current) => {
      if (!current?.fromCard) return current;
      return {
        ...current,
        [difference.field]: difference.read,
        fromCard: {
          ...current.fromCard,
          filled: [...current.fromCard.filled, difference.label],
          differences: current.fromCard.differences.filter((item) => item.field !== difference.field),
        },
      };
    });
  }

  // One cost field of the plan editor (network: inNetwork / outOfNetwork).
  function setBenefitsCost(network: 'inNetwork' | 'outOfNetwork', key: keyof NetworkBenefitsDraft, value: string) {
    setBenefitsForm((current) => (current ? { ...current, costs: { ...current.costs, [network]: { ...current.costs[network], [key]: value } } } : current));
  }

  function saveBenefits(record: CaseRecord) {
    const form = benefitsForm;
    if (!form) return;
    if (!mutationSlotAvailable('The insurance plan')) return;
    const last4 = memberIdLast4(form.memberIdLast4);
    if (form.memberIdLast4.trim() && last4.length !== 4) {
      Alert.alert('Member id', 'Enter the last four characters of the member id, or leave it blank.');
      return;
    }
    // The amounts are whole dollars, checked as the server checks them. A
    // server without them (benefitCostsAvailable) keeps what it had: none.
    const parsedCosts = benefitCostsAvailable ? parsePlanCostsDraft(form.costs) : null;
    if (parsedCosts && !parsedCosts.ok) {
      Alert.alert('Plan benefits', parsedCosts.message);
      return;
    }
    const previousPlan = benefitsByCase[record.id] ?? null;
    // Only the amounts changed in the editor move; the rest stay as the case
    // holds them now (a teammate may have changed one meanwhile).
    const costs = parsedCosts?.ok ? mergePlanCostsChanges(previousPlan, form.openedCosts, parsedCosts.value) : {
      inNetwork: previousPlan?.inNetwork ?? EMPTY_NETWORK_BENEFITS,
      outOfNetwork: previousPlan?.outOfNetwork ?? EMPTY_NETWORK_BENEFITS,
      oonBenefits: previousPlan?.oonBenefits ?? null,
    };
    const optimistic: CaseBenefits = {
      caseId: record.id,
      carrier: form.carrier.trim(),
      planName: form.planName.trim(),
      memberIdLast4: last4,
      subscriberRelationship: form.subscriberRelationship,
      ...costs,
      updatedAt: new Date().toISOString(),
    };
    setBenefitsByCase((current) => ({ ...current, [record.id]: optimistic }));
    setBenefitsForm(null);
    const eventId = makeId('e');
    let saved: Awaited<ReturnType<typeof saveCaseBenefits>> | null = null;
    void settleOptimisticWrite(
      async () => {
        saved = await saveCaseBenefits(record.id, eventId, {
          carrier: optimistic.carrier,
          planName: optimistic.planName,
          memberIdLast4: optimistic.memberIdLast4,
          subscriberRelationship: optimistic.subscriberRelationship,
          ...(parsedCosts?.ok ? { costs: parsedCosts.value, costsOpened: form.openedCosts } : {}),
        });
      },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setBenefitsByCase((current) => ({ ...current, [record.id]: previousPlan })),
      'The insurance plan',
    ).then((ok) => {
      if (!ok || !saved) return;
      const confirmed = saved as Awaited<ReturnType<typeof saveCaseBenefits>>;
      setBenefitsByCase((current) => ({
        ...current,
        [record.id]: { ...optimistic, carrier: confirmed.carrier, planName: confirmed.planName, memberIdLast4: confirmed.memberIdLast4, subscriberRelationship: confirmed.subscriberRelationship, updatedAt: confirmed.occurredAt },
      }));
      if (confirmed.eventBody && activeCaseId === record.id) {
        applyCaseEvent({ id: eventId, caseId: record.id, kind: 'system', body: confirmed.eventBody, occurredAt: confirmed.occurredAt, actorId: activeUserId.toLowerCase() });
      }
    });
  }

  // "Request VOB" from the Benefits card: opens the picker, pre-filled with
  // the partners that take the plan (in-network first) when a plan is set.
  function openVobRequest(record: CaseRecord, partnerId: string | null = null) {
    const plan = benefitsByCase[record.id];
    const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
    if (plan?.carrier) void loadPlanStatuses(plan.carrier, linked?.state || 'ANY');
    setVobForm({ caseId: record.id, partnerId, programName: '', note: '' });
  }

  // Creates the request (status requested), the chase follow-up due the
  // next business day and assigned to whoever asked, and the timeline entry,
  // in one server transaction. The optimistic rows match what lands.
  function submitVobRequest(form: VobRequestFormState) {
    const record = cases.find((item) => item.id === form.caseId);
    if (!record) return;
    const partner = form.partnerId ? partners.find((item) => item.id === form.partnerId) : undefined;
    const programName = partner ? partner.organization : form.programName.trim();
    if (!programName) {
      Alert.alert('Which program?', 'Pick a partner or type the program name.');
      return;
    }
    if (!mutationSlotAvailable('The VOB request')) return;
    const now = new Date();
    const id = makeId('v');
    const followUpId = makeId('f');
    const eventId = makeId('e');
    const dueOn = nextBusinessDay(localDateStamp());
    const optimistic: VobRequest = {
      id,
      caseId: record.id,
      partnerId: partner?.id,
      globalPartnerId: partner?.globalPartnerId,
      programName,
      status: 'requested',
      requestedAt: now.toISOString(),
      requestedBy: activeUserId.toLowerCase(),
      answeredBy: '',
      note: form.note.trim(),
      quotedOutOfPocket: null,
      ...EMPTY_VOB_COSTS,
      followUpId,
    };
    const followUp: FollowUp = {
      id: followUpId,
      caseId: record.id,
      partnerId: partner?.id,
      kind: 'waiting_on',
      waitingOn: programName,
      title: vobChaseTitle(programName),
      dueOn,
      note: '',
      status: 'open',
      assignedTo: activeUserId.toLowerCase(),
    };
    const previousVobs = vobsByCase[record.id] || [];
    const previousFollowUps = followUps;
    const nextFollowUps = [followUp, ...previousFollowUps];
    setVobsByCase((current) => ({ ...current, [record.id]: [optimistic, ...previousVobs] }));
    setFollowUps(nextFollowUps);
    setVobForm(null);
    const eventBody = `VOB requested: ${programName}`;
    if (activeCaseId === record.id) {
      applyCaseEvent({ id: eventId, caseId: record.id, kind: 'system', body: eventBody, occurredAt: optimistic.requestedAt, actorId: activeUserId.toLowerCase() });
    }
    let saved: Awaited<ReturnType<typeof requestVob>> | null = null;
    void settleOptimisticWrite(
      async () => {
        saved = await requestVob({
          id, caseId: record.id, partnerId: partner?.id, programName, note: optimistic.note, dueOn, followUpId, eventId,
        });
      },
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setVobsByCase((current) => ({ ...current, [record.id]: previousVobs }));
        setFollowUps(previousFollowUps);
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      },
      'The VOB request',
    ).then((ok) => {
      if (!ok || !saved) return;
      const confirmed = saved as Awaited<ReturnType<typeof requestVob>>;
      setVobsByCase((current) => ({
        ...current,
        [record.id]: (current[record.id] || []).map((item) => item.id === id
          ? { ...item, programName: confirmed.programName, globalPartnerId: confirmed.globalPartnerId, requestedAt: confirmed.requestedAt, followUpId: confirmed.followUpId }
          : item),
      }));
      if (confirmed.dueOn && confirmed.dueOn !== dueOn) {
        setFollowUps((current) => current.map((item) => item.id === followUpId ? { ...item, dueOn: confirmed.dueOn as string } : item));
      }
    });
  }

  // One tap from a match result or a partner profile. The case comes from
  // the match profile when it is linked to one; otherwise the user picks
  // among the most recently active open cases.
  function quickRequestVob(partner: Partner, caseId?: string) {
    const submit = (targetCaseId: string) => {
      const record = cases.find((item) => item.id === targetCaseId);
      if (!record) return;
      const already = (vobsByCase[targetCaseId] || []).find((item) => item.partnerId === partner.id && !isVobAnswered(item.status));
      if (already) {
        Alert.alert('Already asked', `A VOB request to ${partner.organization} is still open on ${record.title}.`);
        return;
      }
      Alert.alert(
        'Request VOB',
        `Ask ${partner.organization} to verify benefits for ${record.title}? A reminder to check on it lands on your Today list the next business day.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Request VOB', onPress: () => submitVobRequest({ caseId: targetCaseId, partnerId: partner.id, programName: '', note: '' }) },
        ],
      );
    };
    if (caseId && cases.some((item) => item.id === caseId)) {
      submit(caseId);
      return;
    }
    const candidates = cases.filter(isOpenCase).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
    if (!candidates.length) {
      Alert.alert('No open case', 'Open a case file for the family first, then request the VOB from there.');
      return;
    }
    Alert.alert('Which family?', 'The VOB request lands on the case file.', [
      ...candidates.map((record): { text: string; onPress: () => void } => ({
        text: record.title,
        onPress: () => submit(record.id),
      })),
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function openVobAnswer(request: VobRequest) {
    setVobAnswerForm({
      requestId: request.id,
      status: request.status,
      answeredBy: request.answeredBy,
      note: request.note,
      quoted: request.quotedOutOfPocket == null ? '' : String(request.quotedOutOfPocket),
      costs: vobCostsDraft(request),
      openedCosts: { allowedDailyRate: request.allowedDailyRate, billedDailyRate: request.billedDailyRate, copayPerDay: request.copayPerDay, precertRequired: request.precertRequired },
    });
  }

  // Records what the program said. A status change is written to the
  // timeline by the server with the member who recorded it; an answer also
  // completes the chase follow-up.
  function saveVobAnswer(record: CaseRecord) {
    const form = vobAnswerForm;
    if (!form || vobSaving) return;
    const current = (vobsByCase[record.id] || []).find((item) => item.id === form.requestId);
    if (!current) return;
    const quotedParsed = parseWholeDollars(form.quoted);
    if (quotedParsed === undefined) {
      Alert.alert('Out of pocket', 'Enter whole dollars, or leave it blank.');
      return;
    }
    const parsedCosts = benefitCostsAvailable ? parseVobCostsDraft(form.costs) : null;
    if (parsedCosts && !parsedCosts.ok) {
      Alert.alert('Daily rates', parsedCosts.message);
      return;
    }
    if (!mutationSlotAvailable('The VOB update')) return;
    const quoted = quotedParsed ?? null;
    const nowIso = new Date().toISOString();
    const statusChanged = form.status !== current.status;
    const optimistic: VobRequest = {
      ...current,
      status: form.status,
      answeredBy: form.answeredBy.trim(),
      note: form.note.trim(),
      quotedOutOfPocket: quoted,
      // Only the rates changed in the form move; the rest stay as they are now.
      ...(parsedCosts?.ok ? vobCostsFromRow({ ...vobCostsToPatch(current), ...changedVobCostsPatch(form.openedCosts, parsedCosts.value) }) : {}),
      answeredAt: isVobAnswered(form.status) ? (statusChanged || !current.answeredAt ? nowIso : current.answeredAt) : undefined,
    };
    const previousVobs = vobsByCase[record.id] || [];
    const previousFollowUps = followUps;
    const nextFollowUps = statusChanged && isVobAnswered(form.status) && current.followUpId
      ? previousFollowUps.map((item) => item.id === current.followUpId && item.status === 'open' ? { ...item, status: 'done' as const, completedAt: nowIso } : item)
      : previousFollowUps;
    setVobsByCase((state) => ({ ...state, [record.id]: previousVobs.map((item) => item.id === current.id ? optimistic : item) }));
    setFollowUps(nextFollowUps);
    setVobAnswerForm(null);
    setVobSaving(true);
    const eventId = makeId('e');
    let saved: Awaited<ReturnType<typeof updateVobStatus>> | null = null;
    void settleOptimisticWrite(
      async () => {
        saved = await updateVobStatus(current.id, eventId, {
          status: form.status,
          answeredBy: optimistic.answeredBy,
          note: optimistic.note,
          quotedOutOfPocket: quoted,
          ...(parsedCosts?.ok ? { costs: parsedCosts.value, costsOpened: form.openedCosts } : {}),
        });
      },
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setVobsByCase((state) => ({ ...state, [record.id]: previousVobs }));
        setFollowUps(previousFollowUps);
      },
      'The VOB update',
    ).then((ok) => {
      setVobSaving(false);
      if (!ok || !saved) return;
      const confirmed = saved as Awaited<ReturnType<typeof updateVobStatus>>;
      setVobsByCase((state) => ({
        ...state,
        [record.id]: (state[record.id] || []).map((item) => item.id === current.id
          ? { ...item, status: confirmed.status, answeredAt: confirmed.answeredAt, answeredBy: confirmed.answeredBy, note: confirmed.note, quotedOutOfPocket: confirmed.quotedOutOfPocket }
          : item),
      }));
      if (confirmed.eventBody && activeCaseId === record.id) {
        applyCaseEvent({ id: eventId, caseId: record.id, kind: 'system', body: confirmed.eventBody, occurredAt: confirmed.occurredAt, actorId: activeUserId.toLowerCase() });
      }
      // The answer completed the VOB's step: if that was the case's last
      // open one, ask for the next.
      if (nextFollowUps !== previousFollowUps) promptNextStepIfNone(record, nextFollowUps);
    });
  }

  // Insert or replace an event in the local timeline and reflect the
  // activity on the case's updated_at ordering.
  function applyCaseEvent(event: CaseEvent) {
    localChangeSerialRef.current += 1;
    if (activeCaseIdRef.current === event.caseId) {
      setCaseEvents((current) => [event, ...current.filter((item) => item.id !== event.id)]);
    }
    // Mirror the server's first-touch trigger: the first logged call, text,
    // email, or meeting stamps first_touch_at once, which is what takes a
    // lead off NEW LEADS and feeds speed to lead. The next refresh re-reads
    // the authoritative value either way.
    const isTouch = event.kind === 'call' || event.kind === 'text' || event.kind === 'email' || event.kind === 'meeting';
    setCases((current) => current.map((item) => item.id === event.caseId
      ? { ...item, updatedAt: event.occurredAt, firstTouchAt: isTouch && !item.firstTouchAt ? event.occurredAt : item.firstTouchAt }
      : item));
  }

  function failCaseChange(message: string, rollback: () => void) {
    if (message.includes('Account changed before the case operation completed')) return;
    rollback();
    Alert.alert('Case file', message);
  }

  function saveNewCase() {
    if (!caseForm.title.trim()) {
      Alert.alert('Name the case', 'A title is required — the family name and who the case is about works well.');
      return;
    }
    if (!mutationSlotAvailable('The case')) return;
    // A retry of a case that did not save sends the same ids again (only
    // from the form opened for that retry).
    const retrying = caseFormRetry;
    const ids = retrying?.ids ?? { caseId: makeId('c'), contactId: makeId('cc'), followUpId: makeId('f') };
    const submittedForm = caseForm;
    if (retrying) setCaseRetries((current) => current.filter((item) => item !== retrying));
    setCaseFormRetry(null);
    const now = new Date().toISOString();
    const record: CaseRecord = {
      id: ids.caseId,
      title: caseForm.title.trim(),
      status: caseForm.status,
      summary: caseForm.summary.trim(),
      leadSource: caseForm.leadSource,
      leadSourceDetail: caseForm.leadSourceDetail.trim(),
      lostReason: '',
      stageChangedAt: now,
      paymentStatus: 'none',
      quotedAmount: null,
      paidAmount: 0,
      createdAt: now,
      updatedAt: now,
    };
    const hasPrimaryContact = Boolean(caseForm.contactName.trim() || caseForm.contactPhone.trim() || caseForm.contactEmail.trim());
    const primaryContact: CaseContact | null = hasPrimaryContact ? {
      id: ids.contactId,
      caseId: record.id,
      name: caseForm.contactName.trim(),
      relationship: caseForm.contactRelationship.trim(),
      phone: caseForm.contactPhone.trim(),
      email: caseForm.contactEmail.trim(),
      isPrimary: true,
      note: '',
    } : null;
    const previous = cases;
    setCases([record, ...cases]);
    setShowNewCase(false);
    setCaseForm(makeEmptyCaseForm());
    let nextFollowUps = followUps;
    let firstCall: FollowUp | null = null;
    if (record.status === 'inquiry') {
      // AUTO-CREATE (v4): a new inquiry is a new lead — the first call goes
      // on today's list automatically. Case-linked, due today.
      firstCall = {
        id: ids.followUpId,
        caseId: record.id,
        kind: 'first_call',
        title: `First call — ${record.title}`,
        dueOn: localDateStamp(),
        status: 'open',
        note: '',
      };
    } else {
      // Follow-up timeline: any other open case starts with a follow-up 48
      // hours out (closed and lost cases get none).
      firstCall = initialCaseFollowUp(ids.followUpId, record, new Date());
    }
    if (firstCall) {
      nextFollowUps = [firstCall, ...followUps];
      setFollowUps(nextFollowUps);
    }
    void settleOptimisticWrite(
      () => createCaseBundle(record, primaryContact, firstCall, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setFollowUps(followUps);
      },
      'The case',
      [record, ...previous],
      previous,
      {
        // The form closed and reset before the write. Bring it back filled
        // in, with the reason and the same ids, once it has finished closing.
        onRejected: (error) => {
          const retryable = isRetryable(error);
          // The form is filled back in only when it reopens for this retry:
          // it may be open on another case by now.
          const retry: CaseRetry = {
            ids,
            retryable,
            form: submittedForm,
            message: retryable
              ? 'The case did not reach the server (no connection). Nothing is lost: tap Retry when you have signal.'
              : `The case was not saved: ${describeError(error)}`,
          };
          caseRetriesRef.current = [...caseRetriesRef.current, retry];
          setCaseRetries((current) => [...current, retry]);
          // As for a lead: a file opened on the unsaved case closes with it.
          if (activeCaseIdRef.current === ids.caseId) closeCase();
          afterSheetCloses(() => { setCaseForm(retry.form); setCaseFormRetry(retry); setShowNewCase(true); }, { ifScreenBusy: 'wait', stillWanted: () => caseRetriesRef.current.includes(retry) });
          return true;
        },
      },
    ).then((saved) => { if (saved) afterSheetCloses(() => openCase(record.id)); });
  }

  function openNewCaseForm() {
    // A case still waiting for its retry (the oldest) opens with its draft,
    // not blank (and a reopen still pending for it then finds it taken or
    // done).
    const waiting = caseRetries[0] ?? null;
    setCaseFormRetry(waiting);
    setCaseForm(waiting ? waiting.form : makeEmptyCaseForm());
    setShowNewCase(true);
  }

  function closeNewCaseForm() {
    // Cancelling a retry's form discards that draft; cancelling a new case
    // leaves one still waiting for its retry alone.
    const session = caseFormRetry;
    if (session) setCaseRetries((current) => current.filter((item) => item !== session));
    setCaseFormRetry(null);
    setShowNewCase(false);
  }

  function changeCaseStatus(record: CaseRecord, status: CaseStatus) {
    if (status === record.status) return;
    if (!mutationSlotAvailable('The case status change')) return;
    const changedAt = new Date().toISOString();
    const updated: CaseRecord = { ...record, status, stageChangedAt: changedAt, updatedAt: changedAt };
    const previous = cases;
    const next = previous.map((item) => (item.id === record.id ? updated : item));
    setCases(next);
    // Closed or lost: its open steps are skipped (check-ins stay), as the
    // server's close trigger does, so they leave Today now.
    const nextFollowUps = skipFollowUpsOnCaseClose(followUps, record.id, record.status, status, changedAt);
    if (nextFollowUps !== followUps) setFollowUps(nextFollowUps);
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: record.id,
      kind: 'status_change',
      body: `${record.status} → ${status}`,
      occurredAt: updated.updatedAt,
    };
    applyCaseEvent(event);
    // Reopened from closed or lost: the server brings back the steps that
    // close skipped (the app never loads skipped steps), so read them back.
    const inactive = (value: CaseStatus) => value === 'closed' || value === 'lost';
    const reopening = inactive(record.status) && !inactive(status);
    void settleOptimisticWrite(
      () => updateCaseWithEvent(updated, event),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        if (nextFollowUps !== followUps) setFollowUps(followUps);
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      },
      'The case status change', next, previous,
    ).then((saved) => {
      if (saved && reopening) readBackReopenedCase();
    });
  }

  // A closed or lost case was reopened: the server put back the steps its
  // close skipped, and this device never loads skipped steps, so read them
  // back. A refresh already running began before the reopen (it finds the
  // change and keeps nothing it read), so a fresh one follows it.
  function readBackReopenedCase() {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const running = refreshInFlightRef.current;
    void (running ? running.catch(() => 'ok' as const) : Promise.resolve('ok' as const))
      .then(() => {
        if (activeUserIdRef.current !== userId || authGenerationRef.current !== generation) return 'ok' as const;
        return refreshFromServer('pull');
      })
      .catch(() => undefined);
  }

  function saveCasePayment(record: CaseRecord, patch: { paymentStatus?: PaymentStatus; quotedAmount?: number | null; paidAmount?: number }) {
    if (!mutationSlotAvailable('The payment change')) return;
    const derivedStatus: PaymentStatus = patch.paymentStatus || (
      patch.paidAmount !== undefined || patch.quotedAmount !== undefined
        ? (() => {
          const paid = patch.paidAmount ?? record.paidAmount;
          const quoted = patch.quotedAmount !== undefined ? patch.quotedAmount : record.quotedAmount;
          if (paid === 0) return quoted == null ? 'none' : 'quoted';
          return quoted != null && paid >= quoted ? 'paid' : 'partial';
        })()
        : record.paymentStatus
    );
    const updated: CaseRecord = { ...record, ...patch, paymentStatus: derivedStatus, updatedAt: new Date().toISOString() };
    const previous = cases;
    const next = previous.map((item) => (item.id === record.id ? updated : item));
    setCases(next);
    const bits: string[] = [];
    if (patch.paymentStatus && patch.paymentStatus !== record.paymentStatus) bits.push(`Payment: ${record.paymentStatus} → ${patch.paymentStatus}`);
    if (patch.quotedAmount !== undefined && patch.quotedAmount !== record.quotedAmount) bits.push(`Quoted ${patch.quotedAmount != null ? formatMoney(patch.quotedAmount) : '—'}`);
    if (patch.paidAmount !== undefined && patch.paidAmount !== record.paidAmount) bits.push(`Paid ${formatMoney(patch.paidAmount)}`);
    const body = bits.join(' · ') || 'Payment updated';
    const eventId = makeId('e');
    const event: CaseEvent = { id: eventId, caseId: record.id, kind: 'payment', body, occurredAt: updated.updatedAt };
    let confirmedPayment: Awaited<ReturnType<typeof updateCasePaymentWithEvent>> | null = null;
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => { confirmedPayment = await updateCasePaymentWithEvent(record.id, eventId, patch); },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      },
      'The payment change', next, previous,
    ).then((saved) => {
      if (!saved || !confirmedPayment) return;
      const confirmed = confirmedPayment as Awaited<ReturnType<typeof updateCasePaymentWithEvent>>;
      setCases((current) => current.map((item) => item.id === record.id ? {
        ...item,
        paidAmount: confirmed.paidAmount,
        paymentStatus: confirmed.paymentStatus,
        quotedAmount: confirmed.quotedAmount,
        updatedAt: confirmed.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === eventId ? {
        ...item,
        body: confirmed.eventBody,
        occurredAt: confirmed.occurredAt,
      } : item));
    });
  }

  function selectCasePaymentStatus(record: CaseRecord, status: PaymentStatus) {
    if (status === record.paymentStatus) return;

    if (status === 'quoted' && record.paidAmount === 0 && record.quotedAmount == null) {
      // iOS and the web app's dialog both take a typed amount; Android's Alert cannot.
      if (Platform.OS === 'android') {
        Alert.alert('Enter the quote first', 'Add the quoted amount. The payment status will change to quoted automatically.');
        return;
      }
      Alert.prompt(
        'Enter quoted amount',
        'A case can only be marked quoted when it has a quote. Enter the whole-dollar amount and both will be saved together.',
        (value) => {
          if (value == null || value.trim() === '') return;
          const normalized = value.trim();
          if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(normalized)) {
            Alert.alert('Enter a valid quote', 'Use a positive whole-dollar amount, such as 7500 or $7,500.');
            return;
          }
          const quotedAmount = Number(normalized.replace(/[$,]/g, ''));
          if (!Number.isSafeInteger(quotedAmount) || quotedAmount <= 0 || quotedAmount > 10000000) {
            Alert.alert('Enter a valid quote', 'The quote must be between $1 and $10,000,000.');
            return;
          }
          saveCasePayment(record, { paymentStatus: 'quoted', quotedAmount });
        },
        'plain-text',
        '',
        'number-pad',
      );
      return;
    }

    if (status === 'quoted' && record.paidAmount > 0) {
      Alert.alert('Payment already recorded', 'Quoted status requires a zero paid total. Correct the paid amount first, or keep the current payment status.');
      return;
    }
    if (status === 'none' && (record.paidAmount > 0 || record.quotedAmount != null)) {
      Alert.alert('Clear payment amounts first', 'None requires both the quoted amount and paid total to be empty or zero.');
      return;
    }
    if ((status === 'deposit' || status === 'partial') && record.paidAmount <= 0) {
      Alert.alert('Record a payment first', 'Deposit and partial statuses require a paid amount greater than zero.');
      return;
    }
    if (status === 'partial' && record.quotedAmount != null && record.paidAmount >= record.quotedAmount) {
      Alert.alert('Already fully paid', 'The paid total meets or exceeds the quote, so this case cannot be marked partial.');
      return;
    }
    if (status === 'paid' && (record.paidAmount <= 0 || (record.quotedAmount != null && record.paidAmount < record.quotedAmount))) {
      Alert.alert('Paid total is too low', 'Paid status requires a positive paid total that meets or exceeds the quote.');
      return;
    }

    saveCasePayment(record, { paymentStatus: status });
  }

  function saveCaseSummary(record: CaseRecord, summary: string) {
    if (!mutationSlotAvailable('The case summary')) return;
    const updated: CaseRecord = { ...record, summary: summary.trim(), updatedAt: new Date().toISOString() };
    const previous = cases;
    const next = previous.map((item) => (item.id === record.id ? updated : item));
    setCases(next);
    void settleOptimisticWrite(
      () => updateCase(updated),
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setCases(previous),
      'The case summary', next, previous,
    );
  }

  function saveCaseDetails() {
    if (!activeCase || !caseEditForm) return;
    const title = caseEditForm.title.trim();
    const summary = caseEditForm.summary.trim();
    if (!title) {
      Alert.alert('Name the case', 'A case name is required.');
      return;
    }
    if (title === activeCase.title && summary === activeCase.summary) {
      setCaseEditForm(null);
      return;
    }
    if (!mutationSlotAvailable('The case details')) return;
    const detailsPatch: { title?: string; summary?: string } = {};
    if (title !== activeCase.title) detailsPatch.title = title;
    if (summary !== activeCase.summary) detailsPatch.summary = summary;
    const updated: CaseRecord = { ...activeCase, ...detailsPatch, updatedAt: new Date().toISOString() };
    const previous = cases;
    const next = previous.map((item) => (item.id === activeCase.id ? updated : item));
    const changes: string[] = [];
    if (detailsPatch.title !== undefined) changes.push(`Case name: ${activeCase.title} → ${title}`);
    if (detailsPatch.summary !== undefined) changes.push('Summary updated');
    const event: CaseEvent = {
      id: makeId('e'),
      caseId: activeCase.id,
      kind: 'system',
      body: changes.join(' · '),
      occurredAt: updated.updatedAt,
    };
    let confirmedDetails: Awaited<ReturnType<typeof updateCaseDetailsWithEvent>> | null = null;
    setCases(next);
    setCaseEditForm(null);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => {
        confirmedDetails = await updateCaseDetailsWithEvent(activeCase.id, event.id, detailsPatch, event.body);
      },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The case details', next, previous,
    ).then((saved) => {
      if (!saved || !confirmedDetails) return;
      const confirmed = confirmedDetails as Awaited<ReturnType<typeof updateCaseDetailsWithEvent>>;
      setCases((current) => current.map((item) => item.id === activeCase.id ? {
        ...item,
        ...(detailsPatch.title !== undefined ? { title: confirmed.title } : {}),
        ...(detailsPatch.summary !== undefined ? { summary: confirmed.summary } : {}),
        updatedAt: confirmed.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === event.id ? {
        ...item,
        body: confirmed.eventBody,
        occurredAt: confirmed.occurredAt,
      } : item));
    });
  }

  function saveCaseBusinessDetails() {
    if (!activeCase || !caseBusinessForm) return;
    const leadSource = caseBusinessForm.leadSource.trim() || 'Unspecified';
    const leadSourceDetail = caseBusinessForm.leadSourceDetail.trim();
    const lostReason = caseBusinessForm.lostReason.trim();
    if (leadSource === activeCase.leadSource
      && leadSourceDetail === activeCase.leadSourceDetail
      && lostReason === activeCase.lostReason) {
      setCaseBusinessForm(null);
      return;
    }
    if (!mutationSlotAvailable('The case business details')) return;
    const updatedAt = new Date().toISOString();
    const updated: CaseRecord = { ...activeCase, leadSource, leadSourceDetail, lostReason, updatedAt };
    const previous = cases;
    const next = previous.map((item) => item.id === activeCase.id ? updated : item);
    const changes: string[] = [];
    if (leadSource !== activeCase.leadSource) changes.push(`Lead source: ${activeCase.leadSource} → ${leadSource}`);
    if (leadSourceDetail !== activeCase.leadSourceDetail) changes.push('Lead-source detail updated');
    if (lostReason !== activeCase.lostReason) changes.push(lostReason ? 'Lost reason updated' : 'Lost reason cleared');
    const event: CaseEvent = {
      id: makeId('e'),
      caseId: activeCase.id,
      kind: 'system',
      body: changes.join(' · ') || 'Business details updated',
      occurredAt: updatedAt,
    };
    let confirmed: Awaited<ReturnType<typeof updateCaseBusinessDetailsWithEvent>> | null = null;
    setCases(next);
    setCaseBusinessForm(null);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => {
        confirmed = await updateCaseBusinessDetailsWithEvent(activeCase.id, event.id, {
          leadSource,
          leadSourceDetail,
          lostReason,
        }, event.body);
      },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The case business details', next, previous,
    ).then((saved) => {
      if (!saved || !confirmed) return;
      const result = confirmed as Awaited<ReturnType<typeof updateCaseBusinessDetailsWithEvent>>;
      setCases((current) => current.map((item) => item.id === activeCase.id ? {
        ...item,
        leadSource: result.leadSource,
        leadSourceDetail: result.leadSourceDetail,
        lostReason: result.lostReason,
        updatedAt: result.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === event.id ? {
        ...item,
        body: result.eventBody,
        occurredAt: result.occurredAt,
      } : item));
      void refreshBusiness();
    });
  }

  function addCasePayment() {
    if (!activeCase || !casePaymentForm) return;
    const paymentForm = casePaymentForm;
    const amount = parseWholeDollars(casePaymentForm.amount) ?? 0;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 10000000) {
      Alert.alert('Enter a payment', 'Add the amount received in whole dollars, up to $10,000,000.');
      return;
    }
    if (!mutationSlotAvailable('The additional payment')) return;
    const paidAmount = activeCase.paidAmount + amount;
    const paymentStatus: PaymentStatus = activeCase.quotedAmount != null && paidAmount >= activeCase.quotedAmount ? 'paid' : 'partial';
    const updated: CaseRecord = { ...activeCase, paidAmount, paymentStatus, updatedAt: new Date().toISOString() };
    const note = paymentForm.note.trim();
    const event: CaseEvent = {
      id: paymentForm.eventId,
      caseId: activeCase.id,
      kind: 'payment',
      body: `Payment received: ${formatMoney(amount)}${note ? ` · ${note}` : ''} · Total paid: ${formatMoney(paidAmount)}`,
      occurredAt: updated.updatedAt,
    };
    const previous = cases;
    const next = previous.map((item) => (item.id === activeCase.id ? updated : item));
    const paymentCaseId = activeCase.id;
    let confirmedPayment: Awaited<ReturnType<typeof recordCasePayment>> | null = null;
    setCases(next);
    setCasePaymentForm(null);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => { confirmedPayment = await recordCasePayment(activeCase.id, event.id, amount, note); },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        // Reopened only over its own case file: shown in another one, Save
        // would record this payment on the wrong family.
        if (activeCaseIdRef.current === paymentCaseId) setCasePaymentForm(paymentForm);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The additional payment', next, previous,
    ).then((saved) => {
      if (!saved || !confirmedPayment) return;
      const confirmed = confirmedPayment as Awaited<ReturnType<typeof recordCasePayment>>;
      setCases((current) => current.map((item) => item.id === activeCase.id ? {
        ...item,
        paidAmount: confirmed.paidAmount,
        paymentStatus: confirmed.paymentStatus,
        updatedAt: confirmed.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === event.id ? {
        ...item,
        body: confirmed.eventBody,
        occurredAt: confirmed.occurredAt,
      } : item));
    });
  }

  function saveCaseContact() {
    if (!caseContactForm || !activeCase) return;
    if (!caseContactForm.name.trim()) {
      Alert.alert('Name the contact', 'Add at least a name so you know who this is later.');
      return;
    }
    if (!mutationSlotAvailable('The case contact')) return;
    const form = caseContactForm;
    const existing = caseContacts.find((item) => item.id === form.id) || null;
    const contact: CaseContact = {
      id: form.id || makeId('cc'),
      caseId: activeCase.id,
      name: form.name.trim(),
      relationship: form.relationship.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      note: form.note.trim(),
      isPrimary: form.isPrimary || (!existing && caseContacts.length === 0),
    };
    // Exactly one primary: the RPC demotes the old primary and upserts this
    // contact in one transaction; the same result is mirrored optimistically.
    const previousContacts = caseContacts;
    const baseContacts = contact.isPrimary
      ? caseContacts.map((item) => ({ ...item, isPrimary: false }))
      : caseContacts;
    const nextContacts = existing
      ? baseContacts.map((item) => item.id === contact.id ? contact : item)
      : [...baseContacts, contact];
    setCaseContacts(activeCase.id, nextContacts);
    setCaseContactForm(null);
    void settleOptimisticWrite(
      () => saveContactAtomic(contact),
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setCaseContacts(activeCase.id, previousContacts),
      'The case contact', cases, cases,
    );
  }

  function removeCaseContact(contact: CaseContact) {
    Alert.alert('Remove contact?', `${contact.name} will be removed from this case file.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => {
        if (!mutationSlotAvailable('The contact removal')) return;
        const previousContacts = caseContacts;
        const nextContacts = caseContacts.filter((item) => item.id !== contact.id);
        setCaseContacts(contact.caseId, nextContacts);
        void settleOptimisticWrite(
          () => deleteContact(contact.id),
          { partners, referrals, referralMatches, touches, followUps, scorecards },
          { partners, referrals, referralMatches, touches, followUps, scorecards },
          () => setCaseContacts(contact.caseId, previousContacts),
          'The contact removal', cases, cases,
        );
      } },
    ]);
  }

  // ─── Follow-up outreach ─────────────────────────────────────────────────
  // Draft (by hand or with AI), send from the phone's own Messages / Mail /
  // dialer, and — once it is sent or the call is logged — close the step it
  // came from and set the next follow-up 48 hours out (src/lib/outreach.ts).

  // Who signs a draft: the member name, or (offline, before members load) the
  // name given at sign-up.
  const senderName = members.find((member) => member.userId === activeUserId.toLowerCase())?.displayName
    || (typeof session?.user?.user_metadata?.display_name === 'string' ? session.user.user_metadata.display_name : '')
    || '';
  latestSnapshotRef.current = { partners, referrals, referralMatches, touches, followUps, scorecards };
  currentMatchFormRef.current = matchFormSignature([
    selectedMatchId, matchClientLabel, matchType, matchState, matchInsurance, matchNetworkPreferences,
    matchBudget, matchTherapies, matchMustHave, matchPopulation, matchLocationPreference,
  ]);
  latestCasesRef.current = cases;
  const sheetOpenNow = Boolean(
    selectedPartner || showAddPartner || showAddReferral || touchPartner || packetTarget || outcomeFollowUp
    || activeCaseId || showNewCase || showNewLead || showOrgProfile || showBusinessDashboard || showGlobalDirectory || showPartnerImport || showDayReview || showMatchExplanation
    || showWorkspace || doneCard || nextStepCard || snoozeCard || showQuickAdd || contactPick || todayQuickNote
    || outreach || rejectedList || welcomeVisible || notifPrePromptVisible
    || placementSheet || placementCompareId || showHandoffs,
  );
  if (sheetOpenNow && !anySheetOpenRef.current) sheetOpenedCountRef.current += 1;
  anySheetOpenRef.current = sheetOpenNow;

  // From the case file or a profile there is no card: the step this outreach
  // would close is the one the timeline rules pick (never a consult, a
  // waiting-on item, a check-in, or a referral's admit check).
  function currentOutreachStep(target: OutreachSheetRequest['target']): FollowUp | undefined {
    return followUpToComplete(followUps, target, dueAfter(new Date(), OUTREACH_INTERVAL_HOURS).dueOn) || undefined;
  }

  function openOutreachForCase(record: CaseRecord, origin: 'root' | 'case', startedFrom?: FollowUp, contactId?: string) {
    const contacts = allCaseContacts.filter((item) => item.caseId === record.id);
    const target = caseTarget(record);
    setOutreach({ origin, target, recipients: caseRecipients(contacts), initialRecipientKey: contactId, startedFrom: startedFrom ?? currentOutreachStep(target) });
  }

  function openOutreachForPartner(partner: Partner, origin: 'root' | 'partner', startedFrom?: FollowUp) {
    const recipient = partnerRecipient(partner);
    const target = partnerTarget(partner);
    setOutreach({ origin, target, recipients: recipient ? [recipient] : [], startedFrom: startedFrom ?? currentOutreachStep(target) });
  }

  function openOutreachForCard(card: TodayCard) {
    if (card.caseId) {
      const record = cases.find((item) => item.id === card.caseId);
      if (!record) {
        Alert.alert('Case not loaded yet', 'Pull down to refresh, then try again.');
        return;
      }
      openOutreachForCase(record, 'root', card.followUp);
      return;
    }
    if (card.partnerId) {
      const partner = partners.find((item) => item.id === card.partnerId);
      if (!partner) {
        Alert.alert('Partner not found', 'Pull down to refresh, then try again.');
        return;
      }
      openOutreachForPartner(partner, 'root', card.followUp);
      return;
    }
    Alert.alert('No one to reach', 'Link this item to a case or partner to draft a follow-up.');
  }

  async function loadOutreachCaseEvents(caseId: string): Promise<CaseEvent[]> {
    const { file } = await loadCaseFile(activeUserId, caseId);
    return file.events;
  }

  // One atomic, replay-safe write (record_outreach_sent): the step it came
  // from is done, the text/email/call is on the case timeline or the
  // partner's touches, and the next step is due 48 hours after the send.
  async function recordOutreach(sent: OutreachSent): Promise<FollowUp | null> {
    if (!mutationSlotAvailable('The follow-up')) return null;
    const userId = activeUserId;
    const sentAtIso = sent.sentAt.toISOString();
    const planned = nextOutreachFollowUp({ id: makeId('f'), target: sent.target, sentAt: sent.sentAt });
    const completed = followUpToComplete(followUps, sent.target, planned.dueOn, sent.startedFromId);
    // Keep the owner of the step it replaces, while they are still on the team.
    const owner = completed?.assignedTo && members.some((member) => member.userId === completed.assignedTo?.toLowerCase())
      ? completed.assignedTo
      : undefined;
    const next: FollowUp = owner ? { ...planned, assignedTo: owner } : planned;
    const event: CaseEvent | null = sent.target.kind === 'case' ? {
      id: makeId('e'),
      caseId: sent.target.caseId,
      kind: sent.channel,
      body: outreachEventBody(sent.channel, sent.recipient, sent.callResult),
      contactId: sent.recipient.contactId,
      occurredAt: sentAtIso,
    } : null;
    const touch: Touch | null = sent.target.kind === 'partner' ? {
      id: makeId('t'),
      partnerId: sent.target.partnerId,
      kind: sent.channel,
      note: outreachEventBody(sent.channel, sent.recipient, sent.callResult),
      occurredAt: sentAtIso,
    } : null;
    const previousFollowUps = followUps;
    const previousTouches = touches;
    const previousPartners = partners;
    const previousCases = cases;
    const nextFollowUps = [next, ...followUps.map((item) => (item.id === completed?.id
      ? { ...item, status: 'done' as const, completedAt: sentAtIso, snoozedUntil: undefined }
      : item))];
    const todayStamp = localDateStamp();
    const nextTouches = touch ? [touch, ...touches] : touches;
    const nextPartners = touch
      ? partners.map((partner) => (partner.id === touch.partnerId ? { ...partner, lastContact: todayStamp } : partner))
      : partners;
    setFollowUps(nextFollowUps);
    if (touch) {
      setTouches(nextTouches);
      setPartners(nextPartners);
      setSelectedPartner((current) => (current && current.id === touch.partnerId ? { ...current, lastContact: todayStamp } : current));
    }
    if (event) applyCaseEvent(event);
    const saved = await settleOptimisticWrite(
      () => recordOutreachSent(completed?.id ?? null, next, event, touch, userId),
      { partners: nextPartners, referrals, referralMatches, touches: nextTouches, followUps: nextFollowUps, scorecards },
      { partners: previousPartners, referrals, referralMatches, touches: previousTouches, followUps: previousFollowUps, scorecards },
      () => {
        setFollowUps(previousFollowUps);
        setTouches(previousTouches);
        setPartners(previousPartners);
        if (event) {
          setCaseEvents((current) => current.filter((item) => item.id !== event.id));
          setCases(previousCases); // undoes the first-touch / activity stamp too
        }
      },
      'The follow-up',
    );
    return saved ? next : null;
  }

  // The first step of a new partner's timeline (added by hand or from the
  // directory), unless one is already open. It waits — briefly, on a timer —
  // for the partner to be in state and for any save in progress to finish,
  // so adding two partners back to back never drops the second one's step.
  function scheduleFirstPartnerFollowUp(partnerId: string, attempt = 0) {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const base = latestSnapshotRef.current;
    const partner = base?.partners.find((item) => item.id === partnerId);
    if (!userId) return;
    if (!base || !partner || mutationActiveRef.current) {
      if (attempt < 40) {
        setTimeout(() => {
          if (activeUserIdRef.current === userId && authGenerationRef.current === generation) scheduleFirstPartnerFollowUp(partnerId, attempt + 1);
        }, 500);
      }
      return;
    }
    if (base.followUps.some((item) => item.status === 'open' && item.partnerId === partnerId && !item.caseId)) return;
    const followUp = initialPartnerFollowUp(makeId('f'), partner, new Date());
    const nextSnapshot: Snapshot = { ...base, followUps: [followUp, ...base.followUps] };
    setFollowUps(nextSnapshot.followUps);
    void settleOptimisticWrite(
      () => createFollowUp(followUp, userId),
      nextSnapshot,
      base,
      () => setFollowUps((current) => current.filter((item) => item.id !== followUp.id)),
      'The first follow-up',
    );
  }

  function OutreachSheetView() {
    return (
      <OutreachSheet
        request={outreach}
        userId={activeUserId}
        senderName={senderName}
        touches={touches}
        caseEvents={caseEvents}
        loadCaseEvents={loadOutreachCaseEvents}
        onClose={() => setOutreach(null)}
        onSent={recordOutreach}
      />
    );
  }

  // One-tap contact action: open the dialer/messages/mail AND log the
  // timeline event, then offer the skippable quick note.
  async function contactAction(contact: CaseContact, kind: 'call' | 'text' | 'email') {
    if (!activeCase) return;
    const target = kind === 'call' ? contact.phone.replace(/[^\d+]/g, '') : kind === 'text' ? contact.phone.replace(/[^\d+]/g, '') : contact.email;
    if (!target) {
      Alert.alert('Nothing to send to', kind === 'email' ? 'This contact has no email address.' : 'This contact has no phone number.');
      return;
    }
    if (kind === 'email') {
      try {
        const url = `mailto:${target}`;
        const supported = await Linking.canOpenURL(url);
        if (!supported) throw new Error('Unsupported contact action');
        await Linking.openURL(url);
      } catch {
        Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
        return;
      }
      // A browser says nothing about whether a mail app opened (a computer
      // may have none): ask, as for a call or a text.
      if (IS_WEB) {
        const sent = await new Promise<boolean>((resolve) => {
          Alert.alert(`Email ${contact.name}`, `${target}\n\nYour email app should open. Log it here once it is sent.`, [
            { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
            { text: 'I emailed', onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) });
        });
        if (!sent) return;
      }
    } else {
      const opened = await openCallOrText(kind, contact.phone, contact.name);
      if (opened === 'declined') return;
      if (opened === 'failed') {
        Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
        return;
      }
    }
    const verbs = { call: 'Called', text: 'Texted', email: 'Emailed' } as const;
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: activeCase.id,
      kind,
      body: `${verbs[kind]} ${contact.name}${contact.relationship ? ` (${contact.relationship})` : ''}`,
      contactId: contact.id,
      occurredAt: new Date().toISOString(),
    };
    applyCaseEvent(event);
    logCaseEvent(activeCase.id, kind, event.body, { contactId: contact.id }, eventId)
      .catch((error) => failCaseChange(`The ${kind} could not be logged: ${error.message}`, () => {
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      }));
    setQuickNoteContact({ contact, kind });
    setQuickNoteText('');
  }

  function saveQuickNote() {
    if (!quickNoteContact || !activeCase || !quickNoteText.trim()) {
      setQuickNoteContact(null);
      setQuickNoteText('');
      return;
    }
    const { contact } = quickNoteContact;
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: activeCase.id,
      kind: 'note',
      body: quickNoteText.trim(),
      contactId: contact.id,
      occurredAt: new Date().toISOString(),
    };
    applyCaseEvent(event);
    setQuickNoteContact(null);
    setQuickNoteText('');
    logCaseEvent(activeCase.id, 'note', event.body, { contactId: contact.id }, eventId)
      .catch((error) => failCaseChange(`The note could not be saved: ${error.message}`, () => {
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      }));
  }

  function addTimelineEntry() {
    if (!activeCase || !timelineDraft.trim()) return;
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: activeCase.id,
      kind: timelineKind,
      body: timelineDraft.trim(),
      occurredAt: new Date().toISOString(),
    };
    applyCaseEvent(event);
    setTimelineDraft('');
    setTimelineKind('note');
    logCaseEvent(activeCase.id, event.kind, event.body, {}, eventId)
      .catch((error) => failCaseChange(`The entry could not be saved: ${error.message}`, () => {
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      }));
  }

  // ─── Case documents (private bucket, signed URLs only) ───────────────────

  async function pickCaseDocument() {
    if (!activeCase || !session?.user?.id) return;
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({ quality: 0.8, allowsMultipleSelection: false });
    } catch {
      Alert.alert('Photos unavailable', 'The photo library could not be opened. Case documents need a development build (expo-image-picker is a native module).');
      return;
    }
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    const documentId = newDocumentId();
    const fileName = asset.fileName || `photo-${Date.now()}.jpg`;
    const mimeType = asset.mimeType || 'image/jpeg';
    const label = docLabel.trim() || fileName.replace(/\.[^.]+$/, '');
    setDocUploading(true);
    let uploadedPath: string | null = null;
    let metadataSaved = false;
    try {
      const { storagePath } = await uploadCaseFile({
        ownerId: session.user.id,
        caseId: activeCase.id,
        documentId,
        localUri: asset.uri,
        fileName,
        mimeType,
        sizeBytes: asset.fileSize ?? null,
      });
      uploadedPath = storagePath;
      const document: CaseDocument = {
        id: documentId,
        caseId: activeCase.id,
        label,
        storagePath,
        mimeType,
        sizeBytes: asset.fileSize ?? null,
        createdAt: new Date().toISOString(),
      };
      const eventId = makeId('e');
      const event: CaseEvent = {
        id: eventId,
        caseId: activeCase.id,
        kind: 'document',
        body: `Added document: ${label}`,
        documentId: document.id,
        occurredAt: new Date().toISOString(),
      };
      await saveDocumentWithEvent(document, event);
      metadataSaved = true;
      if (activeCaseIdRef.current === document.caseId) setCaseDocuments((current) => [...current, document]);
      setDocLabel('');
      applyCaseEvent(event);
    } catch (error) {
      let cleanupWarning = '';
      if (uploadedPath && !metadataSaved) {
        try {
          await removeCaseFile(uploadedPath);
        } catch (cleanupError) {
          cleanupWarning = ` The uploaded file also needs cleanup: ${describeError(cleanupError)}`;
        }
      }
      Alert.alert('Upload failed', `The document could not be uploaded: ${describeError(error)}.${cleanupWarning}`);
    } finally {
      setDocUploading(false);
    }
  }

  async function viewCaseDocument(document: CaseDocument) {
    try {
      const url = await createCaseFileSignedUrl(document.storagePath);
      if (document.mimeType.startsWith('image/')) {
        setDocView({ url, mimeType: document.mimeType, label: document.label });
      } else {
        Linking.openURL(url).catch(() => Alert.alert('Unable to open', 'This device could not open that document.'));
      }
    } catch (error) {
      // Documents open through a 60-second signed link, so unlike the saved
      // timeline they cannot be shown from the offline copy.
      if (isServerUnreachable(error)) {
        Alert.alert('Connection needed', 'Documents open through a short-lived signed link, so this one needs a connection. The saved copy lists it but cannot open it.');
        return;
      }
      Alert.alert('Could not open', describeError(error));
    }
  }

  function removeCaseDocument(document: CaseDocument) {
    Alert.alert('Delete document?', `"${document.label}" will be permanently removed.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const linkedEventIds = caseEvents.filter((event) => event.documentId === document.id).map((event) => event.id);
        setCaseDocuments((current) => current.filter((item) => item.id !== document.id));
        try {
          await deleteDocumentRow(document.id);
          try {
            await removeCaseFile(document.storagePath);
          } catch (storageError) {
            try {
              await restoreDocumentRow(document, linkedEventIds);
            } catch (restoreError) {
              throw new Error(`File deletion failed (${describeError(storageError)}) and document metadata recovery also failed (${describeError(restoreError)}). Refresh the case before retrying.`);
            }
            throw storageError;
          }
        } catch (error) {
          // Put the document back only into its own case file: another one
          // may be open by now, and its saved copy would take this list.
          failCaseChange(`The document could not be deleted: ${describeError(error)}`, () => {
            if (activeCaseIdRef.current !== document.caseId) return;
            setCaseDocuments((current) => (current.some((item) => item.id === document.id) ? current : [...current, document]));
          });
        }
      } },
    ]);
  }

  // ─── Case search ("the 14 months ago moment") ────────────────────────────

  useEffect(() => {
    const query = caseSearch.trim();
    if (!query) {
      setCaseSearchResults(null);
      setCaseSearching(false);
      return;
    }
    setCaseSearching(true);
    let cancelled = false;
    const userId = activeUserId;
    const timer = setTimeout(() => {
      searchCases(query)
        .then((results) => { if (!cancelled && userId && activeUserIdRef.current === userId) { setCaseSearchResults(results); setCaseSearching(false); } })
        .catch(() => { if (!cancelled && userId && activeUserIdRef.current === userId) { setCaseSearchResults([]); setCaseSearching(false); } });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [caseSearch, activeUserId]);

  // ─── Case → Match linkage ────────────────────────────────────────────────

  // "Find placement" on a case file: pre-fill the match form with hints from
  // the case summary (state code, insurance name, cash budget). When the new
  // profile is saved on the Match tab it is linked back to the case
  // (pendingCaseMatchId), and the case row points at the profile.
  //
  // `level` (Level-of-care assessment: "Find placement with this level"):
  // the chosen level goes on the match form as its level of care, exactly as
  // if picked by hand. Nothing else changes; the practitioner saves as usual.
  function startMatchForCase(record: CaseRecord, level?: PlacementLevel) {
    const existing = referralMatches.find((item) => item.id === record.matchProfileId);
    if (existing) {
      loadReferralMatch(existing);
      if (level) setMatchType(level);
      setTab('match');
      closeCase();
      return;
    }
    const text = `${record.title} ${record.summary}`;
    const stateHint = stateOptions.find((state) => new RegExp(`\\b${state.code}\\b`).test(text) || text.toLowerCase().includes(state.name.toLowerCase()));
    // The plan on the case file is the family's payment; words in the
    // title or summary are only a guess when no plan with a carrier is on
    // file (so the match and the plan's cost estimate agree).
    const planCarrier = (benefitsByCase[record.id]?.carrier || '').trim();
    const insuranceHint = planCarrier || nationalInsuranceProviders.find((provider) => provider !== 'Cash pay' && text.toLowerCase().includes(provider.toLowerCase()));
    const budgetMatch = text.match(/\$\s?([\d,]{3,})/);
    const budgetHint = budgetMatch ? String(Number(budgetMatch[1].replace(/,/g, '')) || '') : '';
    applyMatchToForm(null); // nothing carried over from the previous family
    setPendingCaseMatchId(record.id);
    setMatchClientLabel(record.title);
    setMatchState(stateHint?.code || 'ANY');
    setMatchInsurance(insuranceHint || 'Cash pay');
    setMatchBudget(insuranceHint ? '' : budgetHint);
    if (level) setMatchType(level);
    setTab('match');
    closeCase();
  }

  // "See matches from these answers" (finished family assessment,
  // src/lib/assessment-match.ts): Find placement as above, then the
  // family's answers on top. A saved match of the case keeps everything the
  // answers do not speak to; nothing is saved until the practitioner saves.
  function startMatchFromAssessment(record: CaseRecord, answers: Answers) {
    const existing = referralMatches.find((item) => item.id === record.matchProfileId);
    const fill = () => {
      const text = `${record.title} ${record.summary}`;
      const stateHint = stateOptions.find((state) => new RegExp(`\\b${state.code}\\b`).test(text) || text.toLowerCase().includes(state.name.toLowerCase()));
      const state = existing ? existing.state : stateHint?.code || 'ANY';
      const result = matchFromAssessment({
        answers,
        planCarrier: benefitsByCase[record.id]?.carrier || '',
        ratedLevel: caseAssessments.currentFor(record.id)?.chosenLevel ?? null,
        insuranceOptions: insuranceProvidersForState(state),
        needOptions: therapyOptions,
      });
      startMatchForCase(record, (result.levelOfCare as PlacementLevel | null) ?? undefined);
      if (result.population !== 'Any') setMatchPopulation(result.population);
      if (result.needs.length) {
        const base = existing ? existing.therapies : [];
        const next = Array.from(new Set([...base, ...result.needs]));
        // Population needs are always required; every other need from the
        // answers is a preference (it raises a program, never hides one).
        const required = existing ? (existing.mustHaveTherapies ?? defaultMustHaveNeeds(existing.therapies)) : [];
        setMatchTherapies(next);
        setMatchMustHave(required.filter((need) => next.includes(need)));
      }
      if (result.insurance !== 'Cash pay') { setMatchInsurance(result.insurance); setMatchBudget(''); }
      setMatchFromAnswers({ caseId: record.id, used: result.used, toCheck: result.toCheck });
    };
    if (!existing) { fill(); return; }
    Alert.alert(
      'Update the saved match?',
      'This case already has a match. Fill it in from the family’s answers? Fields the answers do not cover stay as they are, and nothing is saved until you save the match.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Fill it in', onPress: fill },
      ],
    );
  }

  // ─── Today Command Center ───────────────────────────────────────────────
  // Home is a prioritized operating list built from open follow_ups (mirroring
  // the today_actions view semantics client-side) + virtual partner-cadence
  // cards. Every card action either logs work or forces a decision.

  function followUpContext(followUp: FollowUp) {
    const partner = followUp.partnerId ? partnerById.get(followUp.partnerId) : undefined;
    const linkedCase = followUp.caseId ? caseById.get(followUp.caseId) : undefined;
    const referral = followUp.referralId ? referralById.get(followUp.referralId) : undefined;
    return {
      caseTitle: linkedCase?.title,
      partnerName: partner ? partner.organization : undefined,
      partnerPhone: partner?.phone || undefined,
      // Every outbound referral is waiting on the admit answer until one is
      // recorded, whether it went out by packet or by Assign & refer (which
      // never stamps packetSentAt).
      // A handoff's reminder is about the handoff, not the admit answer.
      referralAwaitingAnswer: Boolean(referral && referral.direction === 'Outbound' && referral.admitted == null && followUp.kind !== 'referral_handshake'),
    };
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => setTodayStamp(localDateStamp());
    const scheduleMidnight = () => {
      if (timer) clearTimeout(timer);
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
      timer = setTimeout(() => { sync(); scheduleMidnight(); }, Math.max(1000, next.getTime() - now.getTime()));
    };
    scheduleMidnight();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      sync();
      scheduleMidnight();
    });
    return () => {
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  const allTodaySections = useMemo(() => {
    const now = new Date();
    const leads = newLeadCards(cases, allCaseContacts, followUps, leadSettings.leadResponseTargetMinutes, now);
    // A closed or lost case's steps leave Today because closing skips them
    // (skipFollowUpsOnCaseClose, as the server does), not by case status: a
    // step scheduled on the case after it closed still shows.
    // An open lead or case with no open step at all: listed until one is set.
    const needsNextStep = casesNeedingNextStep(cases, followUps, now);
    return buildTodaySections(followUps, partnersDueToday(partners, now, partnerSnoozes), now, followUpContext, leads, needsNextStep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followUps, partners, cases, allCaseContacts, referrals, partnerSnoozes, leadSettings.leadResponseTargetMinutes, todayStamp]);

  // Mine / Everyone. Only a workspace with staff has the choice; "Mine"
  // keeps what is assigned to me and anything nobody has taken yet, so an
  // unowned item never disappears from everyone's list at once.
  const teamWorkspace = members.length > 1;
  const todayScope: TodayScope = teamWorkspace ? (todayScopeChoice ?? defaultTodayScope(members.length)) : 'everyone';
  const caseAssignee = (caseId: string) => caseById.get(caseId)?.assignedTo;
  const todaySections = useMemo(
    () => filterTodaySections(allTodaySections, todayScope, activeUserId, caseAssignee),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allTodaySections, todayScope, activeUserId, cases],
  );

  function cardAssigneeLabel(card: TodayCard): string {
    if (!card.followUp && card.kind !== 'no_next_step') return '';
    const assignee = cardAssignee(card, caseAssignee);
    if (!assignee) return 'Unassigned';
    return assignee === activeUserId.toLowerCase() ? 'Yours' : `Assigned to ${memberDisplayName(members, assignee)}`;
  }

  // Assign a case, or take it. The server writes the timeline entry and
  // returns its wording so the optimistic row matches; a failure rolls the
  // case back and says so.
  async function assignCaseTo(caseId: string, assignedTo: string | null) {
    const record = cases.find((item) => item.id === caseId);
    if (!record) return;
    const previousAssignee = record.assignedTo;
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    // A refresh that read the server before this lands must not paint over it.
    localChangeSerialRef.current += 1;
    setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: assignedTo || undefined } : item)));
    const eventId = makeId('e');
    try {
      const saved = await assignCase(caseId, assignedTo, eventId);
      if (!stillCurrent()) return;
      // …nor one that started while this was in flight.
      localChangeSerialRef.current += 1;
      if (activeCaseIdRef.current === caseId) {
        applyCaseEvent({ id: eventId, caseId, kind: 'system', body: saved.eventBody, occurredAt: saved.occurredAt, actorId: activeUserId.toLowerCase() });
      }
    } catch (error) {
      // Undo this one assignment only, and only in the account and workspace
      // it was made in: the list on screen may be newer, or someone else's.
      if (!stillCurrent()) return;
      localChangeSerialRef.current += 1;
      setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: previousAssignee } : item)));
      Alert.alert('Assignment not saved', describeError(error));
    }
  }

  // "Take this lead" on a NEW LEADS card: claim a lead nobody has taken yet.
  // Two teammates can tap at once. take_case only claims an unassigned lead:
  // the later tap is refused (LeadTakenError, naming who has it) and nothing
  // changes on the server, so the card shows the real owner instead of
  // reverting to a stale copy. Taking a lead that is already yours (or a
  // replay) succeeds without a second timeline entry.
  async function takeLead(caseId: string) {
    const record = cases.find((item) => item.id === caseId);
    if (!record) return;
    const previousAssignee = record.assignedTo;
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    localChangeSerialRef.current += 1;
    setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: userId.toLowerCase() } : item)));
    const eventId = makeId('e');
    try {
      const saved = await takeCase(caseId, eventId);
      if (!stillCurrent()) return;
      localChangeSerialRef.current += 1;
      if (saved.eventBody && activeCaseIdRef.current === caseId) {
        applyCaseEvent({ id: eventId, caseId, kind: 'system', body: saved.eventBody, occurredAt: saved.occurredAt, actorId: userId.toLowerCase() });
      }
    } catch (error) {
      if (!stillCurrent()) return;
      localChangeSerialRef.current += 1;
      if (error instanceof LeadTakenError) {
        const holder = error.takenBy || previousAssignee || undefined;
        setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: holder } : item)));
        const holderName = error.takenBy ? members.find((member) => member.userId === error.takenBy)?.displayName : undefined;
        Alert.alert('Already taken', holderName ? `${holderName} already took this lead.` : error.message);
        void refreshFromServer('pull').catch(() => undefined);
        return;
      }
      setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: previousAssignee } : item)));
      Alert.alert('Lead not taken', describeError(error));
    }
  }

  function assigneeChoices(onPick: (userId: string | null) => void): { text: string; style?: 'cancel'; onPress?: () => void }[] {
    return [
      ...members.map((member) => ({
        text: member.userId === activeUserId.toLowerCase() ? `${member.displayName} (you)` : member.displayName,
        onPress: () => onPick(member.userId),
      })),
      { text: 'Unassigned', onPress: () => onPick(null) },
      { text: 'Cancel', style: 'cancel' as const },
    ];
  }

  function pickCaseAssignee(record: CaseRecord) {
    Alert.alert('Assigned to', 'Who is handling this case? Its follow-ups follow unless one is assigned on its own.', assigneeChoices((userId) => { void assignCaseTo(record.id, userId); }));
  }

  function pickFollowUpAssignee(followUp: FollowUp) {
    Alert.alert('Assigned to', 'Who is handling this follow-up?', assigneeChoices((userId) => {
      const updated: FollowUp = { ...followUp, assignedTo: userId };
      persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
    }));
  }

  function followUpAssigneeLabel(followUp: FollowUp, record: CaseRecord): string {
    if (followUp.assignedTo) return followUp.assignedTo === activeUserId.toLowerCase() ? 'You' : memberDisplayName(members, followUp.assignedTo);
    if (record.assignedTo) return `${record.assignedTo === activeUserId.toLowerCase() ? 'You' : memberDisplayName(members, record.assignedTo)} (case)`;
    return 'Assign';
  }

  // "note · Maria · by Mikayla · 2h ago"; a completed follow-up reads
  // "Done by Mikayla, 2:14 PM". Names only: who did what, never how much.
  function timelineMetaLine(event: CaseEvent, contactName?: string): string {
    const actor = teamWorkspace && event.actorId ? memberDisplayName(members, event.actorId) : '';
    if (actor && event.kind === 'system' && /^(Completed|Done)\b/.test(event.body)) {
      return `Done by ${actor}, ${clockTime(event.occurredAt)}`;
    }
    const bits = [event.kind.replace('_', ' ')];
    if (contactName) bits.push(contactName);
    if (actor) bits.push(`by ${actor}`);
    bits.push(relativeActivity(event.occurredAt));
    return bits.join(' · ');
  }

  // The NEW LEADS clocks tick every 30 seconds while a lead is waiting.
  useEffect(() => {
    if (!todaySections.newLeads.length) return undefined;
    setNowTick(new Date());
    const timer = setInterval(() => setNowTick(new Date()), 30000);
    return () => clearInterval(timer);
  }, [todaySections.newLeads.length]);

  async function reloadLeadSettings() {
    try {
      setLeadSettings(await fetchLeadSettings());
    } catch {
      // Keep what we have; the Workspace screen already reported the failure.
    }
  }

  // "New lead": the case, its primary contact, and the first-call follow-up
  // land together (create_lead). The first call is due today at now + target
  // when that stays inside today; past midnight it is simply due today.
  function saveNewLead(draft: NewLeadDraft) {
    if (!mutationSlotAvailable('The lead')) return;
    // A retry of a lead that did not save sends the same ids again (only
    // from the sheet opened for that retry).
    const retrying = leadSheetRetry;
    const ids = retrying?.ids ?? { caseId: makeId('c'), contactId: makeId('cc'), followUpId: makeId('f') };
    // Off the waiting list while this save runs; its copy on the device
    // stays until the server has the lead (removePendingLeadCopy below).
    if (retrying) leadRetriesRef.current = leadRetriesRef.current.filter((item) => item !== retrying);
    if (retrying) setLeadRetries((current) => current.filter((item) => item !== retrying));
    setLeadSheetRetry(null);
    const now = new Date();
    const nowIso = now.toISOString();
    const capturedAt = retrying?.capturedAt ?? nowIso;
    const leadUserId = activeUserIdRef.current;
    const leadOrgId = activeOrgIdRef.current;
    const title = leadCaseTitle(draft);
    const record: CaseRecord = {
      id: ids.caseId,
      title,
      status: 'inquiry',
      summary: draft.urgency === 'immediate_danger' ? 'Caller reported immediate danger when this lead arrived.' : '',
      leadSource: draft.leadSource,
      leadSourceDetail: '',
      lostReason: '',
      stageChangedAt: nowIso,
      paymentStatus: 'none',
      quotedAmount: null,
      paidAmount: 0,
      leadCapturedAt: nowIso,
      leadUrgency: draft.urgency,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const contact: CaseContact = {
      id: ids.contactId,
      caseId: record.id,
      name: draft.callerName,
      relationship: leadCallerRelationship(draft.aboutRelationship),
      phone: draft.phone,
      email: draft.email,
      isPrimary: true,
      note: '',
    };
    const due = new Date(now.getTime() + leadSettings.leadResponseTargetMinutes * 60000);
    const dueOn = localDateStamp();
    const dueTime = due.getDate() === now.getDate()
      ? `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`
      : null;
    const firstCall: FollowUp = {
      id: ids.followUpId,
      caseId: record.id,
      kind: 'first_call',
      title: leadFollowUpTitle(title),
      dueOn,
      dueTime: dueTime ?? undefined,
      status: 'open',
      note: '',
    };
    const previousCases = cases;
    const previousContacts = allCaseContacts;
    const previousFollowUps = followUps;
    const nextFollowUps = [firstCall, ...followUps];
    setCases([record, ...cases]);
    setAllCaseContacts([contact, ...allCaseContacts]);
    setFollowUps(nextFollowUps);
    setShowNewLead(false);
    // Written to the device before the save is sent: if iOS ends the app
    // mid-save, the lead is still here at the next launch (and a retry with
    // the same ids is a no-op if this save did land).
    const pendingCopy: LeadRetry = {
      draft,
      ids,
      retryable: true,
      message: 'The lead has not reached the server yet. It is kept on this phone and sent again when you are back online.',
      orgId: leadOrgId,
      capturedAt,
      dueOn,
      dueTime,
    };
    void writePendingLeadCopy(leadUserId, pendingCopy);
    void settleOptimisticWrite(
      () => createLead({
        caseId: record.id,
        contactId: contact.id,
        followUpId: firstCall.id,
        callerName: draft.callerName,
        phone: draft.phone,
        email: draft.email,
        aboutRelationship: draft.aboutRelationship,
        aboutFirstName: draft.aboutFirstName,
        leadSource: draft.leadSource,
        urgency: draft.urgency,
        dueOn,
        dueTime,
      }, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setCases(previousCases);
        setAllCaseContacts(previousContacts);
        setFollowUps(previousFollowUps);
      },
      'The lead',
      [record, ...previousCases],
      previousCases,
      {
        // The sheet closed before the write. Bring it back with the draft,
        // the reason, and the same ids, once it has finished closing.
        onRejected: (error) => {
          const retryable = isRetryable(error);
          const retry: LeadRetry = { ...pendingCopy, retryable, message: leadRetryMessage(retryable, error) };
          leadRetriesRef.current = [...leadRetriesRef.current, retry];
          setLeadRetries((current) => [...current, retry]);
          // A file opened on the unsaved case closes with it (else the
          // screen stays "busy" and the sheet never returns).
          if (activeCaseIdRef.current === ids.caseId) closeCase();
          afterSheetCloses(() => { setLeadSheetRetry(retry); setShowNewLead(true); }, { ifScreenBusy: 'wait', stillWanted: () => leadRetriesRef.current.includes(retry) });
          return true;
        },
      },
    ).then((saved) => {
      inFlightPendingLeadsRef.current.delete(ids.caseId);
      // Saved: the server has it, so the device copy goes. Refused or not
      // reached: it is in leadRetries now, and is written from there.
      if (activeUserIdRef.current === leadUserId) void persistPendingLeads(leadUserId);
      if (saved) setLeadRetries((current) => current.filter((item) => item.ids.caseId !== ids.caseId));
    });
  }

  function leadRetryMessage(retryable: boolean, error: unknown): string {
    return retryable
      ? 'The lead did not reach the server (no connection). It is kept on this phone and sent again when you are back online, or tap Retry.'
      : `The lead was not saved: ${describeError(error)}`;
  }

  // ─── Unsaved leads kept on the device (src/lib/pending-leads.ts) ─────────
  // A save on its way (written before it is sent, so an app ended mid-save
  // keeps it) plus every lead waiting for its retry. One writer, in order.
  const inFlightPendingLeadsRef = useRef(new Map<string, LeadRetry>());
  const pendingLeadWriteChainRef = useRef<Promise<void>>(Promise.resolve());

  function persistPendingLeads(userId: string): Promise<void> {
    const run = async () => {
      if (!userId || pendingLeadsLoadedForRef.current !== userId || activeUserIdRef.current !== userId) return;
      const leads = mergePendingLeads(leadRetriesRef.current, Array.from(inFlightPendingLeadsRef.current.values()));
      try {
        if (leads.length) await AsyncStorage.setItem(pendingLeadsKey(userId), serializePendingLeads(leads));
        else await AsyncStorage.removeItem(pendingLeadsKey(userId));
      } catch {
        // The lead is still on screen with its Retry; the next change writes again.
      }
    };
    const next = pendingLeadWriteChainRef.current.catch(() => undefined).then(run);
    pendingLeadWriteChainRef.current = next;
    return next;
  }

  function writePendingLeadCopy(userId: string, lead: LeadRetry): Promise<void> {
    inFlightPendingLeadsRef.current.set(lead.ids.caseId, lead);
    return persistPendingLeads(userId);
  }

  async function loadPendingLeads(userId: string): Promise<void> {
    inFlightPendingLeadsRef.current.clear();
    let stored: LeadRetry[] = [];
    try {
      stored = parsePendingLeads(await AsyncStorage.getItem(pendingLeadsKey(userId)));
    } catch {
      stored = [];
    }
    if (activeUserIdRef.current !== userId) return;
    pendingLeadsLoadedForRef.current = userId;
    if (!stored.length) return;
    const merged = mergePendingLeads(leadRetriesRef.current, stored);
    leadRetriesRef.current = merged;
    setLeadRetries(merged);
  }

  // Every change to the waiting list is written to the device.
  useEffect(() => {
    if (!activeUserId || pendingLeadsLoadedForRef.current !== activeUserId) return;
    void persistPendingLeads(activeUserId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadRetries, activeUserId]);

  // Send the waiting leads again, without asking, with the SAME ids
  // (create_lead: a repeat of a lead that landed is a no-op success, so this
  // never makes a second lead). Only leads that failed for want of a
  // connection, never the one open in the sheet, and never while another
  // save holds the slot. Stops at the first one that still cannot get
  // through. A refusal stays on Today with its reason for the person to fix.
  async function retryPendingLeadsQuietly(): Promise<void> {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    if (!userId || pendingLeadRetryRunningRef.current || pendingLeadsLoadedForRef.current !== userId) return;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    const waiting = leadsToRetryQuietly(leadRetriesRef.current, activeOrgIdRef.current, leadSheetRetryRef.current);
    if (!waiting.length || mutationActiveRef.current) return;
    pendingLeadRetryRunningRef.current = true;
    let savedAny = false;
    try {
      for (const lead of waiting) {
        if (!stillCurrent() || mutationActiveRef.current) break;
        if (!leadRetriesRef.current.includes(lead) || leadSheetRetryRef.current === lead) continue;
        const token = Symbol('The lead');
        mutationActiveRef.current = token;
        try {
          await createLead(pendingLeadInput(lead, localDateStamp()), userId);
          if (!stillCurrent()) break;
          savedAny = true;
          leadRetriesRef.current = leadRetriesRef.current.filter((item) => item.ids.caseId !== lead.ids.caseId);
          setLeadRetries((current) => current.filter((item) => item.ids.caseId !== lead.ids.caseId));
        } catch (error) {
          if (!stillCurrent()) break;
          if (isRetryable(error)) break; // still offline: try again later
          const refused: LeadRetry = { ...lead, retryable: false, message: leadRetryMessage(false, error) };
          leadRetriesRef.current = leadRetriesRef.current.map((item) => (item === lead ? refused : item));
          setLeadRetries((current) => current.map((item) => (item.ids.caseId === lead.ids.caseId ? refused : item)));
        } finally {
          if (mutationActiveRef.current === token) mutationActiveRef.current = null;
        }
      }
    } finally {
      pendingLeadRetryRunningRef.current = false;
    }
    // The saved leads (and their first calls) come from the server now.
    if (savedAny && stillCurrent()) {
      lastServerRefreshAtRef.current = 0;
      void refreshFromServer('foreground').catch(() => undefined);
    }
  }

  // When to try: back in the foreground, when the connection comes back
  // (the offline badge clears), and every 30 seconds while a lead waits and
  // the app is open (there is no network-change event without a new native
  // module, and a cheap retry that fails fast is the same thing).
  useEffect(() => {
    if (!activeUserId) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void retryPendingLeadsQuietly();
    });
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUserId]);
  useEffect(() => {
    if (!offline) void retryPendingLeadsQuietly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);
  const quietRetryCount = leadRetries.filter((item) => item.retryable).length;
  useEffect(() => {
    if (!activeUserId || !quietRetryCount) return undefined;
    void retryPendingLeadsQuietly();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void retryPendingLeadsQuietly();
    }, 30000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUserId, quietRetryCount]);

  // A lead still waiting for its retry (the oldest) opens with its draft,
  // not blank.
  function openNewLeadSheet() {
    setLeadSheetRetry(leadRetries[0] ?? null);
    setShowNewLead(true);
  }

  function closeNewLeadSheet() {
    // Cancelling a retry's sheet discards that draft; cancelling a new lead
    // leaves one still waiting for its retry alone.
    const session = leadSheetRetry;
    if (session) setLeadRetries((current) => current.filter((item) => item !== session));
    setLeadSheetRetry(null);
    setShowNewLead(false);
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const todayCounts = useMemo(() => todayLoad(followUps, partners), [followUps, partners, todayStamp]);

  function openCaseById(caseId: string) {
    if (activeCaseId === caseId) return;
    openCase(caseId);
  }

  // THE RULE: completing anything requires an outcome. Backed items always
  // open the "Done — what's next?" sheet; only virtual partner cards and
  // unlinked standalone items may complete plainly (cadence self-reschedules).
  function validatedStepDueTime(): string | undefined | null {
    if (stepForm.kind !== 'consult' || !stepForm.time.trim()) return undefined;
    const dueTime = twelveHourToStoredTime(stepForm.time, stepForm.timePeriod);
    if (dueTime) return dueTime;
    Alert.alert('Check the time', 'Enter a time from 1:00 through 12:59, then choose AM or PM.');
    return null;
  }

  function openDoneSheet(card: TodayCard) {
    // A handoff's reminder moves on when its step is marked, from the
    // program's link or here: Done opens Handoffs.
    if (card.kind === 'referral_handshake') {
      setShowHandoffs(true);
      return;
    }
    if (card.virtual || (!card.caseId && !card.referralId)) {
      if (card.virtual) openTouchLogger(partners.find((item) => item.id === card.partnerId) as Partner);
      else if (card.followUp) completePlainFollowUp(card.followUp);
      return;
    }
    setNextStepCard(null);
    setDoneStatusPicker(false);
    setStepForm({ kind: 'follow_up', when: 'tomorrow', customDate: '', time: '', timePeriod: 'AM', waitingOn: '', note: '' });
    setDoneCard(card);
  }

  function openDoneNextStepFlow(card: TodayCard) {
    // Keep the existing Done native Modal mounted and switch its inner
    // content. Presenting a second sibling Modal over it is unreliable on iOS.
    // Preselect a sensible kind so one tap can finish: first_call → Consult
    // (book it), waiting_on → keep waiting.
    const followUp = card.followUp;
    const suggested: FollowUpKind = followUp?.kind === 'first_call' ? 'consult' : followUp?.kind === 'waiting_on' ? 'waiting_on' : 'follow_up';
    setStepForm({
      kind: suggested,
      when: followUp?.kind === 'first_call' ? 'in3days' : 'tomorrow',
      customDate: '',
      time: '',
      timePeriod: 'AM',
      waitingOn: followUp?.waitingOn || '',
      note: '',
    });
    setNextStepCard(card);
  }

  function openNextStepSheet(card: TodayCard) {
    const followUp = card.followUp;
    const existingTime = storedTimeToTwelveHour(followUp?.dueTime);
    setStepForm({
      kind: followUp?.kind || (card.virtual ? 'touch' : 'follow_up'),
      when: 'tomorrow',
      customDate: '',
      time: existingTime.time,
      timePeriod: existingTime.timePeriod,
      waitingOn: followUp?.waitingOn || '',
      note: followUp?.note || '',
    });
    setNextStepCard(card);
  }

  // Complete with nothing after — allowed only for unlinked standalone items.
  function completePlainFollowUp(followUp: FollowUp) {
    const updated: FollowUp = { ...followUp, status: 'done', completedAt: new Date().toISOString(), snoozedUntil: undefined };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  // Log a 'system' timeline event on a case-linked card action. Timeline
  // failures are visible and the optimistic event is removed.
  function logTodaySystemEvent(caseId: string, body: string) {
    const eventId = makeId('e');
    const event: CaseEvent = { id: eventId, caseId, kind: 'system', body, occurredAt: new Date().toISOString() };
    applyCaseEvent(event);
    logCaseEvent(caseId, 'system', body, {}, eventId).catch((error) => {
      setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      Alert.alert('Timeline not saved', `The main action was saved, but its case timeline entry failed: ${error.message}`);
    });
  }

  // Done → "Next step…": complete the current item AND create the next
  // follow_up, carrying the case/partner links forward.
  function confirmDoneNextStep() {
    const card = doneCard;
    if (!card?.followUp) return;
    if (!mutationSlotAvailable('The completed step and its next step')) return;
    const followUp = card.followUp;
    const now = new Date().toISOString();
    const dueOn = nextStepDate(stepForm.when, new Date(), stepForm.customDate);
    const dueTime = validatedStepDueTime();
    if (dueTime === null) return;
    const completed: FollowUp = { ...followUp, status: 'done', completedAt: now, snoozedUntil: undefined };
    const next: FollowUp = {
      id: makeId('f'),
      partnerId: followUp.partnerId,
      referralId: followUp.referralId,
      caseId: followUp.caseId,
      // Whoever had this step has the next one (complete_follow_up_with_next
      // takes assigned_to in the next-step row).
      assignedTo: followUp.assignedTo,
      kind: stepForm.kind,
      title: nextStepTitle(stepForm.kind, card),
      dueOn,
      dueTime,
      waitingOn: stepForm.kind === 'waiting_on' ? stepForm.waitingOn.trim() : undefined,
      note: stepForm.note.trim(),
      status: 'open',
    };
    const nextFollowUps = [next, ...followUps.map((item) => (item.id === followUp.id ? completed : item))];
    setFollowUps(nextFollowUps);
    setNextStepCard(null);
    setDoneCard(null);
    const event: CaseEvent | null = followUp.caseId ? {
      id: makeId('e'),
      caseId: followUp.caseId,
      kind: 'system',
      body: `Completed: ${followUp.title} — set next: ${next.title} (${shortDate(next.dueOn)}${next.dueTime ? ` ${next.dueTime}` : ''})`,
      occurredAt: now,
    } : null;
    if (event) applyCaseEvent(event);
    void settleOptimisticWrite(
      () => completeFollowUpWithNext(completed, next, event, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setFollowUps(followUps);
        if (event) setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The completed step and its next step',
    );
  }

  function nextStepTitle(kind: FollowUpKind, card: TodayCard): string {
    const anchor = card.context.caseTitle || card.context.partnerName || card.title;
    switch (kind) {
      case 'promised_call': return `Call back — ${anchor}`;
      case 'consult': return `Consult — ${anchor}`;
      case 'waiting_on': return `Check — ${stepForm.waitingOn.trim() || anchor}`;
      case 'touch': return `Reach out — ${anchor}`;
      case 'first_call': return `First call — ${anchor}`;
      default: return `Follow up — ${anchor}`;
    }
  }

  // Done → "Close the loop": referral admit-checks route to the existing
  // outcome capture; case-linked items complete + optionally advance/close
  // the case; partner items complete plainly.
  function confirmDoneCloseLoop() {
    const card = doneCard;
    if (!card?.followUp || caseCloseLoopSaving) return;
    const followUp = card.followUp;
    if (card.kind === 'check_in' && card.referralId) {
      // A post-placement check-in: same sheet, one question, stars
      // pre-filled with the current family experience.
      const referral = referrals.find((item) => item.id === card.referralId);
      setDoneCard(null);
      afterSheetCloses(() => {
        setOutcomeFollowUp(followUp);
        setOutcomeAnswer(null);
        setOutcomeAdmittedOn(referral?.admittedOn || localDateStamp());
        setOutcomeStars(referral?.familyExperience || 0);
        setOutcomeNote('');
        setOutcomeStatus(referral?.completed === true ? 'completed'
          : referral?.completed === false ? 'left'
            : referral?.stillEnrolled === true ? 'enrolled' : null);
      });
      return;
    }
    if (card.referralId && card.context.referralAwaitingAnswer) {
      // Reuse the packet outcome sheet as-is (admitted? experience stars).
      setDoneCard(null);
      afterSheetCloses(() => {
        setOutcomeFollowUp(followUp);
        setOutcomeAnswer(null);
        setOutcomeAdmittedOn(localDateStamp());
        setOutcomeStars(0);
        setOutcomeNote('');
      });
      return;
    }
    if (card.caseId) {
      // Keep the same native Modal mounted and change only its inner content.
      // Unmounting and immediately remounting this sheet could leave an
      // invisible iOS modal overlay intercepting every touch.
      setDoneStatusPicker(true);
      return;
    }
    setDoneCard(null);
    completePlainFollowUp(followUp);
  }

  // A step completed on a path other than the Done sheet (a VOB answered, an
  // outcome recorded) that left an open case with no open step: ask for the
  // next one once the screen is clear. "Later" leaves it under NEEDS A NEXT
  // STEP on Today until one is set.
  function promptNextStepIfNone(record: CaseRecord, list: FollowUp[]) {
    if (!isOpenCase(record) || openStepCount(list, record.id) > 0) return;
    afterSheetCloses(() => {
      Alert.alert(
        'Set the next step',
        `${record.title} has no open step now. Set what comes next so it stays on Today, or close the case.`,
        [
          { text: 'Later', style: 'cancel' },
          { text: 'Set next step', onPress: () => openNextStepForCase(record) },
        ],
      );
    }, { ifScreenBusy: 'wait' });
  }

  // Case-linked close-the-loop: complete the item and set the case status
  // (status 'keep' = leave it where it is).
  function closeLoopWithStatus(status: CaseStatus | 'keep') {
    const card = doneCard;
    if (!card?.followUp || caseCloseLoopSaving) return;
    if (!mutationSlotAvailable('The follow-up and case status')) return;
    const followUp = card.followUp;
    const record = cases.find((item) => item.id === followUp.caseId);
    if (!record) {
      Alert.alert('Case file', 'The linked case could not be found. Refresh before closing this step.');
      return;
    }
    // An open case always keeps an open step: its last one is completed only
    // with a next step (Next step…) or by closing the case (closed / lost).
    if (leavesCaseWithoutNextStep(followUps, followUp.id, record.id, status === 'keep' ? record.status : status)) {
      Alert.alert('Set the next step', 'This is the last open step on this case. Set what comes next, or close the case as closed or lost, so it does not drop off Today.');
      return;
    }
    const now = new Date().toISOString();
    const completed: FollowUp = { ...followUp, status: 'done', completedAt: now, snoozedUntil: undefined };
    const updatedCase: CaseRecord = {
      ...record,
      status: status === 'keep' ? record.status : status,
      updatedAt: now,
    };
    const event: CaseEvent = {
      id: makeId('e'),
      caseId: record.id,
      kind: 'system',
      body: `Completed: ${followUp.title} — closed the loop${status !== 'keep' ? ` (case → ${status})` : ''}`,
      occurredAt: now,
    };
    const previousCases = cases;
    const previousFollowUps = followUps;
    const nextCases = cases.map((item) => item.id === record.id ? updatedCase : item);
    // Closing or losing the case skips its other open steps (check-ins stay),
    // as the server's close trigger does.
    const nextFollowUps = skipFollowUpsOnCaseClose(
      followUps.map((item) => item.id === followUp.id ? completed : item),
      record.id, record.status, updatedCase.status, now,
    );
    // Reopened from closed or lost (a check-in done with a new status): the
    // server brings back the steps the close skipped, as in changeCaseStatus.
    const inactive = (value: CaseStatus) => value === 'closed' || value === 'lost';
    const reopening = inactive(record.status) && !inactive(updatedCase.status);
    setCaseCloseLoopSaving(true);
    setCases(nextCases);
    setFollowUps(nextFollowUps);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      () => completeFollowUpWithCase(completed, updatedCase, event, status !== 'keep'),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setCases(previousCases);
        setFollowUps(previousFollowUps);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The follow-up and case status',
      nextCases,
      previousCases,
    ).then((saved) => {
      if (!saved) return;
      if (reopening) readBackReopenedCase();
      // The original status-pill press has fully settled before dismissing the
      // native sheet, avoiding the stale transparent-overlay race on iOS.
      requestAnimationFrame(() => {
        setDoneCard((current) => current?.id === card.id ? null : current);
        setDoneStatusPicker(false);
      });
    }).finally(() => setCaseCloseLoopSaving(false));
  }

  // Set Next Step WITHOUT completing: retype/reschedule the current item
  // (kind/due_on/due_time/waiting_on/note), or MATERIALIZE a one-off
  // follow_up for a virtual cadence card (the only way a cadence card gets a
  // concrete next step — the cadence itself still self-heals on a touch).
  function confirmNextStep() {
    const card = nextStepCard;
    if (!card) return;
    if (!mutationSlotAvailable('The next step')) return;
    const dueOn = nextStepDate(stepForm.when, new Date(), stepForm.customDate);
    const dueTime = validatedStepDueTime();
    if (dueTime === null) return;
    const waitingOn = stepForm.kind === 'waiting_on' ? stepForm.waitingOn.trim() : undefined;
    setNextStepCard(null);
    if (card.virtual) {
      const created: FollowUp = {
        id: makeId('f'),
        partnerId: card.virtual.partnerId,
        kind: stepForm.kind,
        title: nextStepTitle(stepForm.kind, card),
        dueOn,
        dueTime,
        waitingOn,
        note: stepForm.note.trim(),
        status: 'open',
      };
      const nextFollowUps = [created, ...followUps];
      setFollowUps(nextFollowUps);
      void settleOptimisticWrite(
        () => createFollowUp(created, activeUserId),
        { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
        { partners, referrals, referralMatches, touches, followUps, scorecards },
        () => setFollowUps(followUps), 'The next step',
      );
      return;
    }
    const followUp = card.followUp as FollowUp;
    const updated: FollowUp = {
      ...followUp,
      kind: stepForm.kind,
      dueOn,
      dueTime,
      waitingOn,
      note: stepForm.note.trim(),
      snoozedUntil: undefined, // a fresh next step clears any snooze
    };
    if (followUp.caseId) logTodaySystemEvent(followUp.caseId, `Next step: ${followUp.title} → ${updated.title} (${shortDate(updated.dueOn)}${updated.dueTime ? ` ${updated.dueTime}` : ''})`);
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  function openCaseNextStep(record: CaseRecord) {
    setStepForm({ kind: 'follow_up', when: 'tomorrow', customDate: '', time: '', timePeriod: 'AM', waitingOn: '', note: '' });
    setCaseNextStepCaseId(record.id);
  }

  // From Today (NEEDS A NEXT STEP) or a prompt: the next-step editor lives
  // inside the case file, so open the file first (same render batch).
  function openNextStepForCase(record: CaseRecord) {
    if (activeCaseIdRef.current !== record.id) openCase(record.id);
    openCaseNextStep(record);
  }

  function saveCaseNextStep(record: CaseRecord) {
    if (!mutationSlotAvailable('The case next step')) return;
    const dueOn = nextStepDate(stepForm.when, new Date(), stepForm.customDate);
    const dueTime = validatedStepDueTime();
    if (dueTime === null) return;
    const waitingOn = stepForm.kind === 'waiting_on' ? stepForm.waitingOn.trim() : undefined;
    const titleAnchor = record.title;
    const title = stepForm.kind === 'promised_call' ? `Call back — ${titleAnchor}`
      : stepForm.kind === 'consult' ? `Consult — ${titleAnchor}`
        : stepForm.kind === 'waiting_on' ? `Check — ${waitingOn || titleAnchor}`
          : stepForm.kind === 'touch' ? `Reach out — ${titleAnchor}`
            : stepForm.kind === 'first_call' ? `First call — ${titleAnchor}`
              : `Follow up — ${titleAnchor}`;
    const followUp: FollowUp = {
      id: makeId('f'),
      caseId: record.id,
      kind: stepForm.kind,
      title,
      dueOn,
      dueTime,
      waitingOn,
      note: stepForm.note.trim(),
      status: 'open',
    };
    const previousFollowUps = followUps;
    const nextFollowUps = [followUp, ...previousFollowUps];
    setFollowUps(nextFollowUps);
    setCaseNextStepCaseId(null);
    void settleOptimisticWrite(
      () => createFollowUp(followUp, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => setFollowUps(previousFollowUps),
      'The case next step',
    );
  }

  // Snooze: backed items write snoozed_until (today_actions hides them until
  // then); virtual partner cards use the local AsyncStorage snooze map and
  // materialize nothing.
  async function confirmSnooze(choice: 'plus1' | 'plus2' | 'nextweek') {
    const card = snoozeCard;
    if (!card) return;
    const until = snoozeDate(choice, new Date());
    setSnoozeCard(null);
    if (card.virtual) {
      const userId = session?.user?.id;
      const generation = authGenerationRef.current;
      if (!userId) {
        Alert.alert('Snooze not saved', 'Sign in again before snoozing this partner.');
        return;
      }
      const previous = partnerSnoozes;
      const next = prunePartnerSnoozes({ ...partnerSnoozes, [card.virtual.partnerId]: until }, new Date());
      setPartnerSnoozes(next);
      try {
        await AsyncStorage.setItem(partnerSnoozeKey(userId), JSON.stringify(next));
      } catch (error) {
        if (activeUserIdRef.current === userId && authGenerationRef.current === generation) {
          setPartnerSnoozes(previous);
          Alert.alert('Snooze not saved', `The on-device snooze could not be stored: ${describeError(error)}`);
        }
      }
      return;
    }
    const followUp = card.followUp as FollowUp;
    const updated: FollowUp = { ...followUp, snoozedUntil: until };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  // Call/Text from a card. Target resolution: case-linked → the case's
  // primary contact (action sheet when several have numbers); partner-linked
  // → the partner's phone. Every completed action logs (case_event and/or
  // partner touch) and offers the same quick-note prompt the case file uses.
  function cardContactAction(card: TodayCard, action: 'call' | 'text') {
    const launch = async (digits: string, who: string): Promise<boolean> => {
      const opened = await openCallOrText(action, digits, who);
      if (opened === 'failed') Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
      return opened === 'done';
    };
    const clean = (phone: string) => phone.replace(/[^\d+]/g, '');
    if (card.caseId) {
      const record = cases.find((item) => item.id === card.caseId);
      // Contacts are loaded for the whole workspace with the case list, so
      // this works from memory (and offline); foreground refresh keeps it fresh.
      const contacts = allCaseContacts.filter((item) => item.caseId === card.caseId && item.phone.trim());
      if (!contacts.length) {
        Alert.alert('No phone on file', `This case has no contact with a phone number.${record ? ' Add one in the case file.' : ''}`);
        return;
      }
      const primary = contacts.find((item) => item.isPrimary) || contacts[0];
      if (contacts.length > 1) {
        setContactPick({ card, action, contacts });
        return;
      }
      launch(primary.phone, primary.name).then((opened) => {
        if (opened) logCardContactRef.current(card, action, primary);
      });
      return;
    }
    if (card.partnerId) {
      const partner = partners.find((item) => item.id === card.partnerId);
      const digits = partner ? clean(partner.phone) : '';
      if (!digits) {
        Alert.alert('No phone on file', `${partner?.organization || 'This partner'} has no phone number — add one in the Directory.`);
        return;
      }
      launch(partner?.phone ?? digits, partner?.organization || 'this partner').then((opened) => {
        if (opened) logCardContactRef.current(card, action, undefined);
      });
      return;
    }
    Alert.alert('No one to reach', 'Link this item to a case or partner to call or text from here.');
  }

  // The logging half of a card call/text. A case event and partner touch are
  // committed/queued as one owner-fenced operation after the OS handoff succeeds.
  // Called after the call or text app returns (which can take minutes): the
  // newest render's copy, so it logs on top of data refreshed meanwhile,
  // never on the snapshot from the tap.
  const logCardContactRef = useRef(logCardContact);
  logCardContactRef.current = logCardContact;
  function logCardContact(card: TodayCard, action: 'call' | 'text', contact?: CaseContact, options: { deferNoteSheet?: boolean } = {}) {
    if (!mutationSlotAvailable('The contact log')) return;
    const now = new Date().toISOString();
    const verb = action === 'call' ? 'Called' : 'Texted';
    const previousTouches = touches;
    const previousPartners = partners;
    const event: CaseEvent | null = card.caseId && contact ? {
      id: makeId('e'),
      caseId: card.caseId,
      kind: action,
      body: `${verb} ${contact.name}${contact.relationship ? ` (${contact.relationship})` : ''} — ${card.title}`,
      contactId: contact.id,
      occurredAt: now,
    } : null;
    const touch: Touch | null = card.partnerId
      ? { id: makeId('t'), partnerId: card.partnerId, kind: action, note: card.title, occurredAt: now }
      : null;
    if (event) applyCaseEvent(event);
    const nextTouches = touch ? [touch, ...previousTouches] : previousTouches;
    const todayStamp = localDateStamp();
    const nextPartners = touch
      ? previousPartners.map((partner) => partner.id === touch.partnerId ? { ...partner, lastContact: todayStamp } : partner)
      : previousPartners;
    if (touch) {
      setTouches(nextTouches);
      setPartners(nextPartners);
    }
    setQuickNoteText('');
    // From the contact picker, the note sheet waits for the picker to close.
    if (options.deferNoteSheet) afterSheetCloses(() => setTodayQuickNote({ card, action, contact }));
    else setTodayQuickNote({ card, action, contact });
    if (!event && !touch) return;
    void settleOptimisticWrite(
      () => logContactActivity(event, touch, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches: nextTouches, followUps, scorecards },
      { partners: previousPartners, referrals, referralMatches, touches: previousTouches, followUps, scorecards },
      () => {
        if (event) setCaseEvents((current) => current.filter((item) => item.id !== event.id));
        setTouches(previousTouches);
        setPartners(previousPartners);
      },
      'The contact log',
    );
  }

  function saveTodayQuickNote() {
    const note = quickNoteText.trim();
    const target = todayQuickNote;
    if (!note || !target) return;
    if (!mutationSlotAvailable('The contact note')) return;
    setTodayQuickNote(null);
    setQuickNoteText('');
    const now = new Date().toISOString();
    const previousTouches = touches;
    const event: CaseEvent | null = target.card.caseId && target.contact
      ? { id: makeId('e'), caseId: target.card.caseId, kind: 'note', body: note, contactId: target.contact.id, occurredAt: now }
      : null;
    const touch: Touch | null = target.card.partnerId
      ? { id: makeId('t'), partnerId: target.card.partnerId, kind: 'other', note, occurredAt: now }
      : null;
    if (event) applyCaseEvent(event);
    const nextTouches = touch ? [touch, ...previousTouches] : previousTouches;
    if (touch) setTouches(nextTouches);
    if (!event && !touch) return;
    void settleOptimisticWrite(
      () => logContactActivity(event, touch, activeUserId),
      { partners, referrals, referralMatches, touches: nextTouches, followUps, scorecards },
      { partners, referrals, referralMatches, touches: previousTouches, followUps, scorecards },
      () => {
        if (event) setCaseEvents((current) => current.filter((item) => item.id !== event.id));
        setTouches(previousTouches);
      },
      'The contact note',
    );
  }

  // Quick-add ("I need to…"): the 5-second capture. kind + who + when →
  // a follow_up, optionally linked to a case or partner.
  function saveQuickAdd() {
    if (!quickAddForm.title.trim()) {
      Alert.alert('Say what it is', 'One line is enough — "I promised Sarah I\'d call Thursday".');
      return;
    }
    const quickDueTime = quickAddForm.kind === 'consult' && quickAddForm.time.trim()
      ? twelveHourToStoredTime(quickAddForm.time, quickAddForm.timePeriod)
      : undefined;
    if (quickAddForm.kind === 'consult' && quickAddForm.time.trim() && !quickDueTime) {
      Alert.alert('Check the time', 'Enter a time from 1:00 through 12:59, then choose AM or PM.');
      return;
    }
    if (!mutationSlotAvailable('The follow-up')) return;
    const linkedCase = quickAddForm.targetType === 'case' ? cases.find((item) => item.id === quickAddForm.targetId) : undefined;
    const linkedPartner = quickAddForm.targetType === 'partner' ? partners.find((item) => item.id === quickAddForm.targetId) : undefined;
    const followUp: FollowUp = {
      id: makeId('f'),
      caseId: linkedCase?.id,
      partnerId: linkedPartner?.id,
      kind: quickAddForm.kind,
      title: quickAddForm.title.trim(),
      dueOn: nextStepDate(quickAddForm.when, new Date(), quickAddForm.customDate),
      dueTime: quickDueTime || undefined,
      waitingOn: quickAddForm.kind === 'waiting_on' ? quickAddForm.waitingOn.trim() : undefined,
      status: 'open',
      note: '',
    };
    const nextFollowUps = [followUp, ...followUps];
    setFollowUps(nextFollowUps);
    setShowQuickAdd(false);
    setQuickAddForm({ kind: 'follow_up', title: '', targetType: 'none', targetId: '', targetSearch: '', when: 'today', customDate: '', time: '', timePeriod: 'AM', waitingOn: '' });
    void settleOptimisticWrite(
      () => createFollowUp(followUp, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setFollowUps(followUps), 'The follow-up',
    );
  }

  function persistFollowUpChange(updated: FollowUp, nextFollowUps: FollowUp[]) {
    if (!mutationSlotAvailable('The follow-up change')) return;
    const previousFollowUps = followUps;
    setFollowUps(nextFollowUps);
    void settleOptimisticWrite(
      () => updateFollowUp(updated, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => setFollowUps(previousFollowUps), 'The follow-up change',
    );
  }

  function skipFollowUp(followUp: FollowUp) {
    const updated: FollowUp = { ...followUp, status: 'skipped', completedAt: new Date().toISOString() };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  function snoozeFollowUp(followUp: FollowUp, days: number) {
    const updated: FollowUp = { ...followUp, dueOn: addDaysStamp(days) };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  function closeOutcomeSheet() {
    setOutcomeFollowUp(null);
    setOutcomeAnswer(null);
    setOutcomeStars(0);
    setOutcomeNote('');
    setOutcomeStatus(null);
  }

  // The admit question and every later check-in go through one server path
  // (record_placement_outcome): it updates the referral, completes the
  // follow-up, and creates the 7 / 30 / 90 day check-ins once for an
  // admission. Those check-ins are server-made, so a refresh follows.
  function saveOutcome() {
    const followUp = outcomeFollowUp;
    if (!followUp) return;
    const checkIn = followUp.kind === 'check_in';
    if (checkIn ? !outcomeStatus : !outcomeAnswer) return;
    if (!mutationSlotAvailable('The outcome')) return;
    const now = new Date().toISOString();
    const completed: FollowUp = { ...followUp, status: 'done', completedAt: now };
    const nextFollowUps = followUps.map((item) => (item.id === followUp.id ? completed : item));
    setFollowUps(nextFollowUps);
    let nextReferrals = referrals;
    let write: () => Promise<void>;
    let admission = false;
    if (followUp.referralId) {
      const referralId = followUp.referralId;
      const current = referrals.find((item) => item.id === referralId);
      const stars = outcomeStars > 0 ? outcomeStars : null;
      const note = outcomeNote.trim();
      let patch: ReferralOutcomePatch;
      if (checkIn) {
        const completedProgram = outcomeStatus === 'completed' ? true : outcomeStatus === 'left' ? false : null;
        patch = {
          stillEnrolled: outcomeStatus === 'enrolled',
          completed: completedProgram,
          completedOn: completedProgram ? (current?.completedOn || localDateStamp()) : null,
          familyExperience: stars,
          checkIn: true,
          ...(note ? { outcomeNote: current?.outcomeNote ? `${current.outcomeNote}\n${note}` : note } : {}),
        };
      } else if (outcomeAnswer === 'yes') {
        admission = true;
        patch = { admitted: true, admittedOn: outcomeAdmittedOn || localDateStamp(), outcome: 'Placed', familyExperience: stars, outcomeNote: note };
      } else {
        patch = { admitted: false, outcomeNote: note };
      }
      const local: Partial<Referral> = {
        ...(patch.admitted !== undefined ? { admitted: patch.admitted } : {}),
        ...(patch.admittedOn ? { admittedOn: patch.admittedOn } : {}),
        ...(patch.outcome ? { outcome: patch.outcome } : {}),
        ...(patch.familyExperience !== undefined ? { familyExperience: patch.familyExperience } : {}),
        ...(patch.outcomeNote !== undefined ? { outcomeNote: patch.outcomeNote } : {}),
        ...(patch.completed !== undefined ? { completed: patch.completed } : {}),
        ...(patch.completedOn !== undefined ? { completedOn: patch.completedOn || undefined } : {}),
        ...(patch.stillEnrolled !== undefined ? { stillEnrolled: patch.stillEnrolled } : {}),
        ...(patch.checkIn ? { lastCheckInAt: now } : {}),
      };
      nextReferrals = referrals.map((item) => (item.id === referralId ? { ...item, ...local } : item));
      setReferrals(nextReferrals);
      write = () => recordPlacementOutcome(referralId, patch, completed, activeUserId);
    } else {
      write = () => updateFollowUp(completed, activeUserId);
    }
    closeOutcomeSheet();
    void settleOptimisticWrite(
      write,
      { partners, referrals: nextReferrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setFollowUps(followUps);
        setReferrals(referrals);
      },
      'The outcome',
    ).then((saved) => {
      // Pull the server-created check-ins onto Today (no-op when offline:
      // they arrive with the next successful refresh after the queue flushes).
      if (saved && admission) void refreshFromServer('pull');
      // No admission: no check-ins follow, so this may have been the case's
      // last open step.
      const outcomeCase = saved && !admission && completed.caseId ? cases.find((item) => item.id === completed.caseId) : undefined;
      if (outcomeCase) promptNextStepIfNone(outcomeCase, nextFollowUps);
    });
  }

  function outcomeNotYet() {
    // "Not yet" isn't an outcome — snooze the check-in +4 days and keep it open.
    if (!outcomeFollowUp) return;
    snoozeFollowUp(outcomeFollowUp, 4);
    closeOutcomeSheet();
  }

  function openNewPartner() {
    setEditingPartnerId(null);
    setPartnerForm(makeEmptyPartnerForm());
    setShowAddPartner(true);
  }

  function openEditPartner(partner: Partner) {
    setEditingPartnerId(partner.id);
    setPartnerForm({
      name: partner.name,
      organization: partner.organization,
      types: typesForPartner(partner),
      city: partner.city === '—' ? '' : partner.city,
      state: partner.state === '—' ? '' : partner.state,
      phone: partner.phone,
      email: partner.email,
      website: partner.website || '',
      monthlyCost: monthlyCostForPartner(partner) ? String(monthlyCostForPartner(partner)) : '',
      insurance: partner.insurance.filter((plan) => plan !== 'Cash pay'),
      insuranceNetworks: Object.fromEntries(
        partner.insurance.filter((plan) => plan !== 'Cash pay').map((plan) => [plan, networkCapabilitiesForPartner(partner, plan)]),
      ),
      privatePayOnly: partner.insurance.length > 0 && partner.insurance.every((plan) => plan === PRIVATE_PAY_ONLY),
      therapies: partner.therapies,
      note: partner.note,
      touchCadence: partner.touchCadenceDays ? String(partner.touchCadenceDays) : '',
      financialRelationship: partner.financialRelationship || 'none',
      financialRelationshipNote: partner.financialRelationshipNote || '',
    });
    if (selectedPartner) {
      setSelectedPartner(null);
      afterSheetCloses(() => setShowAddPartner(true));
    } else {
      setShowAddPartner(true);
    }
  }

  function closePartnerForm() {
    setShowAddPartner(false);
    setEditingPartnerId(null);
    setPartnerForm(makeEmptyPartnerForm());
  }

  async function sharePartner(partner: Partner) {
    // From a Directory card no sheet is under the share sheet, so only this
    // keeps a notification tap or timed sheet from presenting over it.
    const endOverlay = beginShareSheet();
    if (!endOverlay) return;
    try {
      await Share.share({
        title: `${partner.organization} referral contact`,
        message: partnerShareMessage(partner),
      });
      endOverlay();
    } catch {
      endOverlay();
      Alert.alert('Unable to share', 'The share sheet could not be opened. Please try again.');
    }
  }

  function savePartner() {
    if (!partnerForm.name.trim() || !partnerForm.organization.trim()) {
      Alert.alert('A little more detail', 'Add a contact name and organization first.');
      return;
    }
    if (!partnerForm.types.length) {
      Alert.alert('Choose a partner type', 'Select at least one level of care or provider type.');
      return;
    }
    const unclassifiedInsurance = partnerForm.insurance.find((plan) => !partnerForm.insuranceNetworks[plan]?.length);
    if (unclassifiedInsurance) {
      Alert.alert('Choose IN or OON', `Mark ${unclassifiedInsurance} as in-network, out-of-network, or both.`);
      return;
    }
    const monthlyCost = parseWholeDollars(partnerForm.monthlyCost);
    if (monthlyCost === undefined) {
      Alert.alert('Check the monthly cost', WHOLE_DOLLARS_HINT);
      return;
    }
    if (!mutationSlotAvailable('The partner')) return;
    const existing = partners.find((partner) => partner.id === editingPartnerId);
    const cadence = partnerForm.touchCadence ? Number(partnerForm.touchCadence) : undefined;
    const partner: Partner = {
      id: existing?.id || makeId('p'),
      name: partnerForm.name.trim(),
      organization: partnerForm.organization.trim(),
      type: partnerForm.types[0],
      types: partnerForm.types,
      city: partnerForm.city.trim() || '—',
      state: partnerForm.state.trim().toUpperCase() || '—',
      regions: existing?.regions || ['Nationwide'],
      phone: partnerForm.phone.trim(),
      email: partnerForm.email.trim(),
      website: partnerForm.website.trim(),
      monthlyCost: monthlyCost ?? 0,
      cashMin: monthlyCost ?? 0,
      cashMax: monthlyCost ?? 0,
      insurance: partnerForm.insurance.length ? partnerForm.insurance : partnerForm.privatePayOnly ? [PRIVATE_PAY_ONLY] : [],
      insuranceNetworks: partnerForm.insuranceNetworks,
      therapies: partnerForm.therapies,
      populations: existing?.populations || ['Adults'],
      levels: partnerForm.types,
      note: partnerForm.note.trim(),
      inbound: existing?.inbound || 0,
      outbound: existing?.outbound || 0,
      lastContact: existing?.lastContact || localDateStamp(),
      favorite: existing?.favorite,
      touchCadenceDays: cadence && cadence > 0 ? cadence : undefined,
      financialRelationship: partnerForm.financialRelationship,
      financialRelationshipNote: partnerForm.financialRelationship === 'none' ? '' : partnerForm.financialRelationshipNote.trim(),
      createdAt: existing?.createdAt || new Date().toISOString(),
      // Directory linkage is server-owned; an edit never changes it.
      globalPartnerId: existing?.globalPartnerId,
      globalListingStatus: existing?.globalListingStatus,
      directoryRejectedAt: existing?.directoryRejectedAt,
      directoryReviewNote: existing?.directoryReviewNote,
    };
    const nextPartners = existing
      ? partners.map((item) => item.id === partner.id ? partner : item)
      : [partner, ...partners];
    setPartners(nextPartners);
    setPartnerForm(makeEmptyPartnerForm());
    setShowAddPartner(false);
    setEditingPartnerId(null);
    // Opens with the partner as it stands then: a save refused meanwhile
    // has already put the earlier version back.
    afterSheetCloses(() => setSelectedPartner((current) => current ?? latestSnapshotRef.current?.partners.find((item) => item.id === partner.id) ?? partner), {
      stillWanted: () => Boolean(latestSnapshotRef.current?.partners.some((item) => item.id === partner.id)),
    });
    void settleOptimisticWrite(
      () => existing ? updatePartner(partner, activeUserId) : createPartner(partner, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      // A refusal reverts the profile only while it shows this partner. It
      // never opens one: the form may still be closing, or another sheet up.
      () => { setPartners(partners); setSelectedPartner((current) => (current?.id === partner.id ? existing || null : current)); },
      'The partner',
    ).then((saved) => {
      // Follow-up timeline: a new partner's first follow-up is due a day out.
      if (saved && !existing) scheduleFirstPartnerFollowUp(partner.id);
    });
  }

  // Send one of the practice's own partners — a program, an interventionist,
  // or a therapist — to ReferralFit for review. The server is the authority
  // on completeness (suggest_global_listing); the button only shows when the
  // mirrored rule says the partner is ready.
  async function submitPartnerForDirectory(partner: Partner) {
    if (directorySubmitBusy) return;
    // A save still in flight may be the very partner being submitted, and the
    // server reviews its own copy — so queued edits have to land first.
    if (!mutationSlotAvailable('The directory submission')) return;
    if (queuedWrites > 0) {
      Alert.alert('Still syncing', 'Your latest changes have not finished syncing yet. Submit this partner once they are saved.');
      return;
    }
    const userId = activeUserId;
    // The workspace can change under the same account while this is in
    // flight; the generation tells the two apart.
    const generation = authGenerationRef.current;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    setDirectorySubmitBusy(true);
    try {
      const result = await submitPartnerToDirectory(partner.id);
      if (!stillCurrent()) return;
      if (!result.linked) {
        Alert.alert('Already in your list', 'Another entry in your list is already linked to this directory listing, so this one stays in your list only.');
        return;
      }
      // Only the link fields change, applied to the list as it stands now:
      // anything saved or refreshed during the request is kept.
      const link: Pick<Partner, 'globalPartnerId' | 'globalListingStatus' | 'directoryRejectedAt' | 'directoryReviewNote'> = {
        globalPartnerId: result.listingId,
        globalListingStatus: result.status,
        directoryRejectedAt: undefined,
        directoryReviewNote: undefined,
      };
      const base = latestSnapshotRef.current ?? { partners, referrals, referralMatches, touches, followUps, scorecards };
      const nextPartners = base.partners.map((item) => item.id === partner.id ? { ...item, ...link } : item);
      setPartners(nextPartners);
      setSelectedPartner((current) => current?.id === partner.id ? { ...current, ...link } : current);
      await syncDerived({ ...base, partners: nextPartners }, latestCasesRef.current).catch(() => undefined);
      if (!stillCurrent()) return;
      if (result.status === 'pending') {
        Alert.alert('Sent for review', 'ReferralFit will review this listing before it appears in the shared directory. It stays in your list either way, and your relationship notes are not shared.');
      } else {
        Alert.alert('Already in the directory', 'This one was already listed, so your entry is now linked to that listing.');
      }
    } catch (error) {
      if (stillCurrent()) {
        Alert.alert('Not submitted yet', isServerUnreachable(error)
          ? 'You appear to be offline. It is saved to your list; submit it once you are connected.'
          : describeError(error));
      }
    } finally {
      setDirectorySubmitBusy(false);
    }
  }

  function addReferral(disclosureConfirmed = false, licenseOverride: LicenseConcern | null = null) {
    if (!referralForm.partnerId || !referralForm.clientLabel.trim()) {
      Alert.alert('A little more detail', 'Choose a partner and add a client or family label.');
      return;
    }
    const chosenPartner = partners.find((item) => item.id === referralForm.partnerId);
    if (activeReferralMatchId && chosenPartner) {
      // Assigning from a match: a pick below the top needs a reason, and a
      // program with a disclosed relationship needs one more tap.
      if (placementRankFor(activeReferralMatchId, chosenPartner.id) > 1 && !placementReason) {
        Alert.alert('One more thing', 'This program was not the top match. Choose the reason so the placement record is complete.');
        return;
      }
      if (!disclosureConfirmed && hasFinancialRelationship(chosenPartner)) {
        confirmDisclosedRelationship(chosenPartner, () => addReferral(true));
        return;
      }
    }
    // Referring a client out (Assign & refer, or an outbound referral) to a
    // program whose state license shows expired or could not be confirmed:
    // one more tap, and the referral records that it went ahead anyway.
    if (chosenPartner && !licenseOverride && (activeReferralMatchId || referralForm.direction === 'Outbound') && licenseConcernFor(chosenPartner)) {
      confirmLicenseConcern(chosenPartner, 'refer', (concern) => addReferral(disclosureConfirmed, concern));
      return;
    }
    if (!mutationSlotAvailable('The referral')) return;
    const previousReferralUi = {
      referralForm, showAddReferral, activeReferralMatchId, tab,
      selectedMatchId, matchClientLabel, matchType, matchInsurance,
      matchNetworkPreferences, matchState, matchBudget, matchTherapies,
      matchMustHave, matchPopulation, matchLocationPreference,
    };
    // Assign & refer (from a match): the referral is linked to the match
    // profile and its case, exactly as a packet send links it, so the case
    // file lists it and its admit answer can be recorded. "Placed" is not
    // offered on that form: admission is recorded through the admit check
    // below (record_placement_outcome), never typed onto the referral.
    const matchForReferral = activeReferralMatchId ? referralMatches.find((item) => item.id === activeReferralMatchId) || null : null;
    // A license override goes on the case timeline when there is a case,
    // otherwise on the referral's own note.
    const overrideNote = licenseOverride && chosenPartner ? licenseOverrideNote(chosenPartner.organization || chosenPartner.name, licenseOverride) : '';
    const overrideCaseId = overrideNote ? matchForReferral?.caseId : undefined;
    const referral: Referral = {
      id: makeId('r'),
      partnerId: referralForm.partnerId,
      direction: matchForReferral ? 'Outbound' : referralForm.direction,
      date: localDateStamp(),
      clientLabel: referralForm.clientLabel.trim(),
      outcome: matchForReferral && referralForm.outcome === 'Placed' ? 'Introduced' : referralForm.outcome,
      note: [referralForm.note.trim(), overrideNote && !overrideCaseId ? overrideNote : ''].filter(Boolean).join('\n'),
      ...(matchForReferral ? { matchProfileId: matchForReferral.id, caseId: matchForReferral.caseId } : {}),
    };
    const overrideEvent: CaseEvent | null = overrideCaseId ? {
      id: makeId('e'),
      caseId: overrideCaseId,
      kind: 'referral',
      body: overrideNote,
      referralId: referral.id,
      occurredAt: new Date().toISOString(),
    } : null;
    // The same "did they admit?" check the packet path sets, so Today asks
    // and the outcome lands on the referral and the partner's track record.
    const admitCheck: FollowUp | null = matchForReferral ? {
      id: makeId('f'),
      partnerId: referral.partnerId,
      referralId: referral.id,
      caseId: matchForReferral.caseId,
      title: 'Check in — did they admit?',
      dueOn: addDaysStamp(3),
      status: 'open',
      note: '',
    } : null;
    const nextReferrals = [referral, ...referrals];
    setReferrals(nextReferrals);
    const nextFollowUps = admitCheck ? [admitCheck, ...followUps] : followUps;
    if (admitCheck) setFollowUps(nextFollowUps);
    let assignedMatch: ReferralMatch | null = null;
    let nextMatches = referralMatches;
    if (activeReferralMatchId) {
      const nextActiveMatch = referralMatches.find((item) => item.status === 'Matching' && item.id !== activeReferralMatchId);
      assignedMatch = matchForReferral;
      nextMatches = referralMatches.map((item) => item.id === activeReferralMatchId
        ? {
            ...item,
            clientLabel: referral.clientLabel,
            status: 'Referred' as const,
            assignedPartnerId: referral.partnerId,
            referralId: referral.id,
            updatedAt: new Date().toISOString(),
          }
        : item);
      setReferralMatches(nextMatches);
      if (nextActiveMatch) loadReferralMatch(nextActiveMatch);
      else startNewReferralMatch();
    }
    const nextPartners = partners.map((partner) => partner.id === referral.partnerId
      ? {
          ...partner,
          inbound: partner.inbound + (referral.direction === 'Inbound' ? 1 : 0),
          outbound: partner.outbound + (referral.direction === 'Outbound' ? 1 : 0),
          lastContact: referral.date,
        }
      : partner);
    setPartners(nextPartners);
    if (overrideEvent) applyCaseEvent(overrideEvent);
    setShowAddReferral(false);
    setReferralForm(emptyReferral);
    if (activeReferralMatchId) setTab('referrals');
    setActiveReferralMatchId(null);
    const snapshot: Snapshot = { partners: nextPartners, referrals: nextReferrals, referralMatches: nextMatches, touches, followUps: nextFollowUps, scorecards };
    // The placement record is written after the assignment it describes.
    const decision = assignedMatch && chosenPartner ? buildPlacementDecision(assignedMatch, chosenPartner, referral.id, new Date()) : null;
    clearPendingPlacement();
    // Assignment flow: referral first, then the match profile update, then
    // the admit check (queued in that order offline).
    void settleOptimisticWrite(
      async () => {
        if (assignedMatch) {
          await assignMatchReferral(referral, { ...assignedMatch, clientLabel: referral.clientLabel, status: 'Referred', assignedPartnerId: referral.partnerId, referralId: referral.id, updatedAt: new Date().toISOString() }, activeUserId);
          if (admitCheck) await createFollowUp(admitCheck, activeUserId);
          if (decision) await recordPlacementDecision(decision, activeUserId);
        } else {
          await createReferral(referral, activeUserId);
        }
        // After the referral it names (queued behind it offline). Best
        // effort: the referral stands even if the timeline entry does not.
        if (overrideEvent) {
          await logContactActivity(overrideEvent, null, activeUserId).catch(() => {
            setCaseEvents((current) => current.filter((item) => item.id !== overrideEvent.id));
          });
        }
      },
      snapshot,
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setPartners(partners); setReferrals(referrals); setReferralMatches(referralMatches);
        if (overrideEvent) setCaseEvents((current) => current.filter((item) => item.id !== overrideEvent.id));
        if (admitCheck) setFollowUps(followUps);
        setReferralForm(previousReferralUi.referralForm);
        // The form reopens once its sheet has finished closing and nothing
        // else is up (presenting during the dismissal freezes it on iOS).
        if (previousReferralUi.showAddReferral) afterSheetCloses(() => setShowAddReferral(true));
        setActiveReferralMatchId(previousReferralUi.activeReferralMatchId);
        setTab(previousReferralUi.tab);
        setSelectedMatchId(previousReferralUi.selectedMatchId);
        setMatchClientLabel(previousReferralUi.matchClientLabel);
        setMatchType(previousReferralUi.matchType);
        setMatchInsurance(previousReferralUi.matchInsurance);
        setMatchNetworkPreferences(previousReferralUi.matchNetworkPreferences);
        setMatchState(previousReferralUi.matchState);
        setMatchBudget(previousReferralUi.matchBudget);
        setMatchTherapies(previousReferralUi.matchTherapies);
        setMatchMustHave(previousReferralUi.matchMustHave);
        setMatchPopulation(previousReferralUi.matchPopulation);
        setMatchLocationPreference(previousReferralUi.matchLocationPreference);
      },
      'The referral',
    );
  }

  function openTouchLogger(partner: Partner) {
    setTouchPartner(partner);
    setTouchKind('call');
    setTouchNote('');
  }

  function saveTouch() {
    if (!touchPartner) return;
    if (!mutationSlotAvailable('The touch')) return;
    const now = new Date();
    const touch: Touch = {
      id: makeId('t'),
      partnerId: touchPartner.id,
      kind: touchKind,
      note: touchNote.trim(),
      occurredAt: now.toISOString(),
    };
    const nextTouches = [touch, ...touches];
    setTouches(nextTouches);
    // Reflect last contact locally right away; the server trigger keeps
    // partners.last_contact_at in sync for the canonical value.
    const todayStamp = localDateStamp();
    const nextPartners = partners.map((partner) => partner.id === touchPartner.id
      ? { ...partner, lastContact: todayStamp }
      : partner);
    setPartners(nextPartners);
    setSelectedPartner((current) => current?.id === touchPartner.id ? { ...current, lastContact: todayStamp } : current);
    setTouchPartner(null);
    setTouchNote('');
    setTouchKind('call');
    void settleOptimisticWrite(
      () => createTouch(touch, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches: nextTouches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => { setTouches(touches); setPartners(partners); setSelectedPartner((current) => current?.id === touch.partnerId ? partners.find((item) => item.id === touch.partnerId) || current : current); },
      'The touch',
    );
  }

  function toggleFavorite(id: string) {
    const target = partners.find((partner) => partner.id === id);
    if (!target) return;
    if (!mutationSlotAvailable('The favorite change')) return;
    const updated = { ...target, favorite: !target.favorite };
    const nextPartners = partners.map((partner) => partner.id === id ? updated : partner);
    setPartners(nextPartners);
    setSelectedPartner((current) => current?.id === id ? { ...current, favorite: !current.favorite } : current);
    void settleOptimisticWrite(
      () => updatePartner(updated, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => { setPartners(partners); setSelectedPartner((current) => current?.id === id ? target : current); },
      'The favorite change',
    );
  }

  function confirmSignOut() {
    // A browser may be shared, so signing out of the web app leaves none of
    // the practice's data in it; the phone keeps its offline copy.
    const unsaved = queuedWrites + rejectedWrites;
    const message = IS_WEB
      ? `This removes your practice’s data from this browser. Everything saved stays in your workspace.${unsaved ? ` ${unsaved} ${unsaved === 1 ? 'change has' : 'changes have'} not reached your workspace yet and will be lost if they cannot be saved now.` : ''}`
      : 'Offline data remains in this account’s isolated on-device cache.';
    Alert.alert('Sign out?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: async () => {
        try {
          const userId = activeUserIdRef.current;
          // Best effort: no signal must never trap someone signed in.
          await unregisterThisDevice(userId || undefined).catch(() => undefined);
          await cancelReferralFitNotifications().catch(() => undefined);
          if (IS_WEB && userId) {
            // Save what can still be saved, then remove the cache, the
            // queue and every saved case copy (store.ts). Needs no session,
            // so it works when the session has already gone too.
            await flushWriteQueue(userId).catch(() => undefined);
            await wipeAccountDataWithoutSession();
            removeBrowserAnthropicKeys();
            removeBrowserRecorderSignIns();
          }
          // Offline, supabase-js cannot sign out (it tries to refresh first and
          // gives up after ~25 s without clearing anything): clear it here.
          // Only this device or browser: signing out of the web app on a
          // shared computer never signs the phone out (nor the reverse).
          if (await isOfflineSession(activeUserIdRef.current).catch(() => false)) {
            await forceLocalSignOut();
          } else {
            const { error } = await supabase.auth.signOut({ scope: 'local' });
            if (error) {
              if (isAuthNetworkError(error) || isNetworkError(error)) await forceLocalSignOut();
              else throw error;
            }
          }
          setSession(null);
          resetAccountState();
        } catch (error) {
          Alert.alert('Could not sign out', describeError(error));
        }
      } },
    ]);
  }

  function renderHeader(title?: string) {
    return (
      <View style={styles.header}>
        <View style={styles.brandRow}>
          {/* With the sidebar, the brand is in the sidebar; a title stays. */}
          {wideWeb ? null : <Image accessibilityLabel="ReferralFit partner network logo" source={require('./assets/icon-referent-symbiosis.png')} style={styles.brandMark} />}
          {wideWeb && !title ? null : (
            <TouchableOpacity accessibilityLabel={title || 'ReferralFit'} activeOpacity={0.7} onLongPress={confirmSignOut} delayLongPress={1200}>
              <Text style={styles.brandName}>{title || 'ReferralFit'}</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.headerActions}>
          {/* A browser has no pull to refresh. */}
          {IS_WEB ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Refresh"
              style={styles.headerIconButton}
              disabled={pullRefreshing}
              onPress={() => { void pullToRefresh(); }}
            >
              {pullRefreshing ? <ActivityIndicator size="small" color={COLORS.gray} /> : <AppIcon name="refresh-outline" size={20} color={COLORS.gray} />}
            </TouchableOpacity>
          ) : null}
          {/* Workspace: team, notifications, privacy, sign out, Delete account.
              Its own icon, so it never reads as the Directory tab (people).
              With the sidebar it is the sidebar's Settings. */}
          {wideWeb ? null : (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Workspace and settings"
              style={styles.headerIconButton}
              onPress={() => setShowWorkspace(true)}
            >
              <AppIcon name="settings-outline" size={20} color={COLORS.gray} />
            </TouchableOpacity>
          )}
          {notificationPermissionState === 'blocked' ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Notifications are off. Open device settings"
              style={styles.headerIconButton}
              onPress={() => Linking.openSettings().catch((error) => Alert.alert('Settings unavailable', describeError(error)))}
            >
              <AppIcon name="notifications-off-outline" size={20} color={COLORS.coral} />
            </TouchableOpacity>
          ) : null}
          {offline ? (
            <View style={styles.offlineBadge}>
              <AppIcon name="cloud-offline-outline" size={13} color={COLORS.gray} />
              <Text numberOfLines={2} style={styles.offlineBadgeText}>Offline — showing cached data{queuedWrites > 0 ? ` · ${queuedWrites} to sync` : ''}</Text>
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  // Pull-to-refresh control shared by the four list screens, plus the inline
  // notice a failed pull leaves behind (cleared by the next refresh that
  // reaches the server).
  function renderRefreshControl() {
    return <RefreshControl refreshing={pullRefreshing} onRefresh={() => { void pullToRefresh(); }} tintColor={COLORS.forest} colors={[COLORS.forest]} />;
  }

  function renderRefreshNotice() {
    return (
      <>
        {rejectedWrites > 0 ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`${rejectedWrites} ${rejectedWrites === 1 ? 'change' : 'changes'} not saved. Review.`}
            onPress={() => { void openRejectedWrites(); }}
            style={[styles.refreshNotice, styles.rejectedNotice]}
          >
            <AppIcon name="alert-circle-outline" size={15} color={COLORS.coral} />
            <Text style={styles.refreshNoticeText}>{rejectedWrites} {rejectedWrites === 1 ? 'change' : 'changes'} made offline could not be saved. Tap to review.</Text>
          </TouchableOpacity>
        ) : null}
        {refreshNotice ? (
          <View style={styles.refreshNotice}>
            <AppIcon name="cloud-offline-outline" size={14} color={COLORS.gray} />
            <Text style={styles.refreshNoticeText}>{refreshNotice}</Text>
          </View>
        ) : null}
      </>
    );
  }

  async function openRejectedWrites() {
    const userId = activeUserIdRef.current;
    if (!userId) return;
    try {
      const [rejected, waiting] = await Promise.all([listRejectedWrites(userId), listWaitingWrites(userId)]);
      if (activeUserIdRef.current === userId) setRejectedList([...rejected, ...waiting]);
    } catch (error) {
      Alert.alert('Could not open the list', describeError(error));
    }
  }

  // Retry or discard one set-aside change (or discard all), then re-read the
  // workspace so the screen matches the server.
  async function resolveRejectedWrite(action: 'retry' | 'discard' | 'discard_all', item?: RejectedWrite) {
    const userId = activeUserIdRef.current;
    if (!userId || rejectedBusy) return;
    setRejectedBusy(true);
    try {
      if (action === 'retry' && item && item.status === 'rejected') await retryRejectedWrite(userId, item.id);
      else if (action === 'discard' && item) {
        if (item.status === 'waiting') await discardWaitingWrite(userId, item.id);
        else await discardRejectedWrite(userId, item.id);
      } else if (action === 'discard_all') {
        await discardAllRejectedWrites(userId);
        for (const waiting of await listWaitingWrites(userId)) await discardWaitingWrite(userId, waiting.id);
      }
    } catch (error) {
      if (activeUserIdRef.current === userId) Alert.alert(action === 'retry' ? 'Still not saved' : 'Could not discard', describeError(error));
    }
    try {
      const serialBeforeRead = localChangeSerialRef.current;
      const snapshot = await refreshSnapshot(userId);
      // Never paint a read over a change saved while it was in flight.
      if (snapshot && activeUserIdRef.current === userId && localChangeSerialRef.current === serialBeforeRead && !mutationActiveRef.current) applySnapshot(snapshot, false);
    } catch {
      // The next refresh catches up.
    }
    if (activeUserIdRef.current === userId) {
      const [rejected, waiting] = await Promise.all([listRejectedWrites(userId).catch(() => []), listWaitingWrites(userId).catch(() => [])]);
      const list = [...rejected, ...waiting];
      setRejectedWrites(list.length);
      // Only refresh the sheet if it is still open; never reopen it.
      setRejectedList((current) => (current && list.length ? list : null));
    }
    setRejectedBusy(false);
  }

  function RejectedWritesSheet() {
    if (!rejectedList) return null;
    const close = () => setRejectedList(null);
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Changes not saved</Text>
            <View style={{ width: 44 }} />
          </View>
          <ScrollView contentContainerStyle={styles.modalContent}>
            <Text style={styles.formIntro}>These changes were made without a connection and could not be saved: the server refused them, or they need a record that never reached it. Everything else has synced. Retry one if the problem is fixed, or discard it.</Text>
            {rejectedList.map((item) => (
              <View key={item.id} style={styles.infoCard}>
                <Text style={styles.touchLogTitle}>{item.summary}</Text>
                <Text style={styles.touchLogNote}>{item.status === 'waiting' ? `Waiting for a record that has not reached the server. ${item.reason}` : item.reason}</Text>
                <Text style={styles.touchLogNote}>{relativeActivity(item.rejectedAt)}{item.heldChanges > 0 ? ` · +${item.heldChanges} related ${item.heldChanges === 1 ? 'change' : 'changes'}` : ''}</Text>
                <View style={[styles.caseSectionActions, { marginTop: 8 }]}>
                  {item.status === 'rejected' ? (
                    <TouchableOpacity accessibilityRole="button" disabled={rejectedBusy} onPress={() => { void resolveRejectedWrite('retry', item); }} style={styles.caseSectionAction}>
                      <AppIcon name="refresh" size={15} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Retry</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity accessibilityRole="button" disabled={rejectedBusy} onPress={() => { void resolveRejectedWrite('discard', item); }} style={styles.caseSectionAction}>
                    <AppIcon name="trash-outline" size={15} color={COLORS.coral} /><Text style={[styles.caseSectionActionText, { color: COLORS.coral }]}>Discard</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
            {rejectedList.length > 1 ? (
              <TouchableOpacity
                accessibilityRole="button"
                disabled={rejectedBusy}
                onPress={() => Alert.alert('Discard all?', 'These changes will not be saved.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Discard all', style: 'destructive', onPress: () => { void resolveRejectedWrite('discard_all'); } },
                ])}
                style={styles.textButtonCenter}
              >
                <Text style={[styles.caseSectionActionText, { color: COLORS.coral }]}>Discard all</Text>
              </TouchableOpacity>
            ) : null}
            {rejectedBusy ? <ActivityIndicator color={COLORS.forest} /> : null}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    );
  }

  // "Showing saved copy" line for a case list or case file that came from
  // the offline cache (or could not be loaded at all).
  function renderSavedCopyNotice(copy: CachedCopyState | null, what: 'case list' | 'case file') {
    if (!copy || copy.source === 'remote') return null;
    const body = copy.source === 'unavailable'
      ? `No connection and no saved copy of this ${what} yet. Reconnect and pull down to refresh.`
      : `Showing saved copy from ${relativeActivity(copy.savedAt) || 'earlier'}.${copy.truncated ? ` Latest ${MAX_CACHED_EVENTS_PER_FILE} timeline entries only.` : ''}${what === 'case file' ? ' Opening a document needs a connection.' : ''}`;
    return (
      <View style={styles.refreshNotice}>
        <AppIcon name="cloud-offline-outline" size={14} color={COLORS.gray} />
        <Text style={styles.refreshNoticeText}>{body}</Text>
      </View>
    );
  }

  // The visible speed-to-lead clock on a NEW LEADS card: time since the lead
  // arrived against the workspace target, plus the danger flag when the
  // caller reported someone in danger right now.
  function renderLeadClock(lead: NonNullable<TodayCard['lead']>) {
    const waited = minutesWaiting(lead.arrivedAt, nowTick);
    const late = waited > lead.targetMinutes;
    return (
      <View style={styles.todayLeadBadgeRow}>
        {lead.immediateDanger ? <Text style={styles.todayLeadDanger}>⚠️ Caller reported immediate danger</Text> : null}
        <Text style={[styles.todayLeadClock, late && styles.todayLeadClockLate]} accessibilityLabel={`Waiting ${formatWaiting(waited)}`}>
          ⏱ {formatWaiting(waited)} waiting{late ? ` · past the ${lead.targetMinutes} min target` : ` · target ${lead.targetMinutes} min`}
        </Text>
      </View>
    );
  }

  // Compact action row for the Today list. Primary row: Call / Text / Done;
  // the ⋯ overflow opens one sheet with Snooze + Set Next Step — all five
  // actions reachable in one tap + one sheet.
  // A case with no open step: open it, call, or set the next step at once.
  function NoNextStepRow({ card }: { card: TodayCard }) {
    const record = card.caseId ? caseById.get(card.caseId) : undefined;
    return (
      <View style={[styles.todayRow, styles.todayRowOverdue]}>
        <View style={[styles.todayKindIcon, styles.todayKindIconOverdue]}>
          <AppIcon name={todayKindIcon(card)} size={16} color={COLORS.coral} />
        </View>
        <View style={styles.todayRowBody}>
          <TouchableOpacity activeOpacity={0.7} onPress={() => { if (card.caseId) openCaseById(card.caseId); }}>
            <Text numberOfLines={2} style={styles.todayRowTitle}>{card.title}</Text>
            {card.subtitle ? <Text numberOfLines={1} style={styles.todayRowMeta}>{card.subtitle}</Text> : null}
            {teamWorkspace && cardAssigneeLabel(card) ? <Text style={styles.todayRowMeta}>{cardAssigneeLabel(card)}</Text> : null}
          </TouchableOpacity>
          <View style={styles.todayActionRow}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Call — ${card.title}`} onPress={() => cardContactAction(card, 'call')} style={styles.todayIconButton}>
              <AppIcon name="call" size={15} color={COLORS.forest} />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Set the next step — ${card.title}`} onPress={() => { if (record) openNextStepForCase(record); }} style={styles.todayDoneButton}>
              <Text style={styles.todayDoneButtonText}>Set next step</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  function TodayCardRow({ card, overdue }: { card: TodayCard; overdue?: boolean }) {
    const openLinked = () => {
      if (card.caseId) openCaseById(card.caseId);
      else if (card.partnerId) {
        const partner = partners.find((item) => item.id === card.partnerId);
        if (partner) setSelectedPartner(partner);
      }
    };
    return (
      <View style={[styles.todayRow, overdue && styles.todayRowOverdue]}>
        <View style={[styles.todayKindIcon, overdue && styles.todayKindIconOverdue]}>
          <AppIcon name={todayKindIcon(card)} size={16} color={overdue ? COLORS.coral : COLORS.forest} />
        </View>
        <View style={styles.todayRowBody}>
          <TouchableOpacity activeOpacity={card.caseId || card.partnerId ? 0.7 : 1} onPress={openLinked}>
            <Text numberOfLines={2} style={styles.todayRowTitle}>{card.title}</Text>
            {overdue ? <Text style={styles.todayOverdueBadge}>{card.daysOverdue} {card.daysOverdue === 1 ? 'day' : 'days'} overdue</Text> : null}
            {card.lead ? renderLeadClock(card.lead) : null}
            {card.subtitle ? <Text numberOfLines={1} style={styles.todayRowMeta}>{card.subtitle}</Text> : null}
            {teamWorkspace && cardAssigneeLabel(card) ? <Text style={styles.todayRowMeta}>{cardAssigneeLabel(card)}</Text> : null}
          </TouchableOpacity>
          {teamWorkspace && card.lead && card.caseId && !caseAssignee(card.caseId) ? (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Take this lead — ${card.title}`} onPress={() => { void takeLead(card.caseId as string); }} style={[styles.todayDoneButton, styles.todayTakeButton]}>
              <Text style={styles.todayDoneButtonText}>Take this lead</Text>
            </TouchableOpacity>
          ) : null}
          <View style={styles.todayActionRow}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Call — ${card.title}`} onPress={() => cardContactAction(card, 'call')} style={card.lead ? styles.todayLeadCall : styles.todayIconButton}>
              <AppIcon name="call" size={15} color={COLORS.forest} />
              {card.lead ? <Text style={styles.todayLeadCallText}>Call</Text> : null}
            </TouchableOpacity>
            <TouchableOpacity accessibilityLabel={`Text — ${card.title}`} onPress={() => cardContactAction(card, 'text')} style={styles.todayIconButton}>
              <AppIcon name="chatbubble" size={14} color={COLORS.forest} />
            </TouchableOpacity>
            {card.caseId || card.partnerId ? (
              <TouchableOpacity accessibilityLabel={`Draft a follow-up — ${card.title}`} onPress={() => openOutreachForCard(card)} style={styles.todayIconButton}>
                <AppIcon name="sparkles" size={15} color={COLORS.forest} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity accessibilityLabel={`Done — ${card.title}`} onPress={() => openDoneSheet(card)} style={styles.todayDoneButton}>
              <Text style={styles.todayDoneButtonText}>Done</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityLabel={`More actions — ${card.title}`} onPress={() => setSnoozeCard(card)} style={styles.todayIconButton}>
              <AppIcon name="ellipsis-horizontal" size={16} color={COLORS.inkSoft} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  // Placement Request on Today: one card while a request is open, and for
  // answers that arrived since the practitioner last looked.
  function PlacementTodaySection() {
    const placementToday = placementAvailable
      ? placementTodayItems({ requests: placement.state.requests, seen: placement.seen, now: new Date(), userId: activeUserId, scope: todayScope, labelFor: placementLabelFor })
      : [];
    return placementToday.length ? (
      <View style={styles.todaySection}>
        <Text style={styles.todaySectionHeader}>🛏️ PLACEMENT REQUESTS</Text>
        <View style={styles.credentialWatchCard}>
          {placementToday.map((item, index) => (
            <TouchableOpacity
              key={item.requestId}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${item.detail}. Open the answers.`}
              onPress={() => openPlacementCompare(item.requestId)}
              style={[styles.credentialWatchRow, index === 0 && styles.placementTodayFirstRow]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.credentialWatchName}>{item.title}</Text>
                <Text style={item.newAnswers ? styles.placementTodayNew : styles.credentialWatchLine}>{item.detail}</Text>
              </View>
              <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    ) : null;
  }

  // Today Command Center — the prioritized daily operating list. The old
  // home told you what happened; this one tells you WHAT TO DO NEXT.
  function HomeScreen() {
    const loadLine = todayCounts.actions === 0
      ? 'Nothing on the list — enjoy the quiet, or add something below.'
      : `${todayCounts.actions} ${todayCounts.actions === 1 ? 'action' : 'actions'}${todayCounts.overdueCount > 0 ? ` · ${todayCounts.overdueCount} overdue` : ''}`;
    // Recent partner activity, newest referral first. No tallies of who owes
    // whom: placement follows fit, and relationships run on their cadence.
    const recentPartners = partners
      .filter((partner) => lastReferralByPartner[partner.id])
      .sort((a, b) => lastReferralByPartner[b.id].localeCompare(lastReferralByPartner[a.id]))
      .slice(0, 3);
    const openCases = cases.filter(isOpenCase).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return (
      <View style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} refreshControl={renderRefreshControl()}>
          {renderHeader()}
          {renderRefreshNotice()}
          <View style={styles.welcomeRow}>
            <Text style={styles.eyebrow}>{currentDateLabel()}</Text>
            <View style={styles.heroRow}>
              <Text style={[styles.heroTitle, styles.heroTitleGrow]}>Today</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="New lead" style={styles.addButton} onPress={openNewLeadSheet}>
                <AppIcon name="call" size={18} color={COLORS.white} />
                <Text style={styles.addButtonText}>New lead</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.heroSubtitle}>{loadLine}</Text>
          </View>
          {teamWorkspace ? (
            <View style={styles.todayScopeBlock}>
              <View style={styles.segmented}>
                {(['mine', 'everyone'] as TodayScope[]).map((scope) => (
                  <TouchableOpacity key={scope} accessibilityRole="button" accessibilityState={{ selected: todayScope === scope }} onPress={() => setTodayScopeChoice(scope)} style={[styles.segment, todayScope === scope && styles.segmentActive]}>
                    <Text style={[styles.segmentText, todayScope === scope && styles.segmentTextActive]}>{scope === 'mine' ? 'Mine' : 'Everyone'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {todayScope === 'mine' ? <Text style={styles.todayRowMeta}>Mine shows what is assigned to you and anything nobody has taken yet.</Text> : null}
            </View>
          ) : null}

          {leadRetries.length ? (
            <View style={styles.todaySection}>
              <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderOverdue]}>⏳ LEADS NOT SAVED YET</Text>
              {leadRetries.map((lead) => (
                <View key={lead.ids.caseId} style={[styles.todayRow, styles.todayRowOverdue]}>
                  <View style={[styles.todayKindIcon, styles.todayKindIconOverdue]}>
                    <AppIcon name="cloud-offline-outline" size={16} color={COLORS.coral} />
                  </View>
                  <View style={styles.todayRowBody}>
                    <Text numberOfLines={2} style={styles.todayRowTitle}>{pendingLeadLabel(lead)}</Text>
                    <Text style={styles.todayRowMeta}>{lead.message}</Text>
                    <View style={styles.todayActionRow}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Open the unsaved lead — ${pendingLeadLabel(lead)}`}
                        onPress={() => { setLeadSheetRetry(lead); setShowNewLead(true); }}
                        style={styles.todayDoneButton}
                      >
                        <Text style={styles.todayDoneButtonText}>{lead.retryable ? 'Retry now' : 'Fix and save'}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {todaySections.newLeads.length ? (
            <View style={styles.todaySection}>
              <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderLead]}>⚡ NEW LEADS</Text>
              {todaySections.newLeads.map((card) => <React.Fragment key={card.id}>{TodayCardRow({ card })}</React.Fragment>)}
            </View>
          ) : null}

          {todaySections.overdue.length ? (
            <View style={styles.todaySection}>
              <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderOverdue]}>🔴 OVERDUE</Text>
              {todaySections.overdue.slice(0, todayRowLimits.overdue).map((card) => <React.Fragment key={card.id}>{TodayCardRow({ card, overdue: true })}</React.Fragment>)}
              {TodayShowMore('overdue', todaySections.overdue.length)}
            </View>
          ) : null}

          {todaySections.needsNextStep.length ? (
            <View style={styles.todaySection}>
              <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderOverdue]}>🧭 NEEDS A NEXT STEP</Text>
              <Text style={styles.todayRowMeta}>Open, with nothing scheduled. Set what comes next, or close the case.</Text>
              {todaySections.needsNextStep.slice(0, todayRowLimits.needsNextStep).map((card) => <React.Fragment key={card.id}>{NoNextStepRow({ card })}</React.Fragment>)}
              {TodayShowMore('needsNextStep', todaySections.needsNextStep.length)}
            </View>
          ) : null}

          {aiKeysSupported && fieldyWaiting > 0 ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`From your day: ${waitingLine} to review`}
              style={[styles.globalDirectoryBanner, styles.fieldyBanner]}
              onPress={() => { setDayReviewRecorder(waitingRecorder); setShowDayReview(true); }}
            >
              <AppIcon name="mic-outline" size={20} color={COLORS.forest} />
              <View style={styles.globalDirectoryCopy}>
                <Text style={styles.globalDirectoryTitle}>From your day</Text>
                <Text style={styles.globalDirectorySubtitle}>
                  {waitingLine} to review. Tap to read {fieldyWaiting === 1 ? 'it' : 'them'}; you approve what is saved.
                </Text>
              </View>
              <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
            </TouchableOpacity>
          ) : null}
          {aiKeysSupported ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Review notes from your day"
              style={styles.globalDirectoryBanner}
              onPress={() => { setDayReviewRecorder(null); setShowDayReview(true); }}
            >
              <AppIcon name="reader-outline" size={20} color={COLORS.forest} />
              <View style={styles.globalDirectoryCopy}>
                <Text style={styles.globalDirectoryTitle}>Review notes</Text>
                <Text style={styles.globalDirectorySubtitle}>{IS_WEB
                  ? (recorderOnWeb(FIELDY) === 'ready'
                    ? 'Read your Fieldy conversations, or paste your call notes; approve the leads, notes and follow-ups it finds'
                    : 'Paste your call notes or a recorder’s summary; approve the leads, notes and follow-ups it finds')
                  : 'Read your Fieldy or Plaud recordings, or paste your call notes; approve the leads, notes and follow-ups it finds'}</Text>
              </View>
              <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
            </TouchableOpacity>
          ) : null}

          {todaySections.today.length ? (
            <View style={styles.todaySection}>
              <Text style={styles.todaySectionHeader}>📞 TODAY</Text>
              {todaySections.today.slice(0, todayRowLimits.today).map((card) => <React.Fragment key={card.id}>{TodayCardRow({ card })}</React.Fragment>)}
              {TodayShowMore('today', todaySections.today.length)}
            </View>
          ) : null}

          {todaySections.partnersDue.length ? (
            <View style={styles.todaySection}>
              <Text style={styles.todaySectionHeader}>🤝 PARTNERS DUE</Text>
              {todaySections.partnersDue.slice(0, todayRowLimits.partnersDue).map((card) => <React.Fragment key={card.id}>{TodayCardRow({ card })}</React.Fragment>)}
              {TodayShowMore('partnersDue', todaySections.partnersDue.length)}
            </View>
          ) : null}

          {PlacementTodaySection()}

          {credentialWatch.length ? (
            <View style={styles.todaySection}>
              <Text style={styles.todaySectionHeader}>🛡️ CREDENTIALS TO CHECK</Text>
              <View style={styles.credentialWatchCard}>
                <Text style={styles.credentialWatchIntro}>{credentialWatchSubtitle(credentialWatch)}</Text>
                {credentialWatch.map((item) => (
                  <TouchableOpacity
                    key={item.partnerId}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}: ${item.lines.join(', ')}. Open the profile.`}
                    onPress={() => { const partner = partnerById.get(item.partnerId); if (partner) setSelectedPartner(partner); }}
                    style={styles.credentialWatchRow}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.credentialWatchName}>{item.name}</Text>
                      <Text style={item.worst === 'expired' ? styles.credentialWatchLineExpired : styles.credentialWatchLine}>{item.lines.join(' · ')}</Text>
                    </View>
                    <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}

          {todayCounts.actions === 0 && !todaySections.needsNextStep.length && !leadRetries.length ? (
            <EmptyState icon="checkmark-circle-outline" title="List is clear" body="No actions due and no partners past cadence. Log a touch, or capture the next thing with + below." />
          ) : teamWorkspace && todayScope === 'mine' && !todaySections.newLeads.length && !todaySections.overdue.length && !todaySections.needsNextStep.length && !todaySections.today.length && !todaySections.partnersDue.length ? (
            <EmptyState icon="checkmark-circle-outline" title="Nothing of yours is due" body="Everything due today belongs to a teammate. Switch to Everyone to see the whole practice." />
          ) : null}

          {/* The old home content lives down here, collapsed. */}
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="More network snapshot and recent activity" accessibilityState={{ expanded: showHomeMore }} style={styles.closedToggle} onPress={() => setShowHomeMore((current) => !current)}>
            <AppIcon name={showHomeMore ? 'chevron-down' : 'chevron-forward'} size={16} color={COLORS.gray} />
            <Text style={styles.closedToggleText}>More — network snapshot & recent activity</Text>
          </TouchableOpacity>
          {showHomeMore ? (
            <View>
              <View style={styles.statRow}>
                <View style={styles.statCard}>
                  <Text style={styles.statNumber}>{partners.length}</Text>
                  <Text style={styles.statLabel}>Network partners</Text>
                  <View style={styles.statDetail}><AppIcon name="people" size={13} color={COLORS.forest} /><Text style={styles.statDetailText}>{partnerTypes.length} categories</Text></View>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statNumber}>{totals.inbound}</Text>
                  <Text style={styles.statLabel}>Inbound referrals</Text>
                  <View style={styles.statDetail}><AppIcon name="trending-up" size={13} color={COLORS.coral} /><Text style={styles.statDetailText}>Across your network</Text></View>
                </View>
              </View>

              {openCases.length ? (
                <>
                  <SectionTitle title="Active cases" action="View all" onPress={() => setTab('cases')} />
                  <View style={styles.followUpCard}>
                    {openCases.slice(0, 3).map((record, index) => {
                      const colors = CASE_STATUS_COLORS[record.status];
                      return (
                        <TouchableOpacity key={record.id} onPress={() => openCase(record.id)} style={[styles.followUpRow, index === Math.min(openCases.length, 3) - 1 && { borderBottomWidth: 0 }]}>
                          <View style={[styles.followUpIcon, { backgroundColor: colors.bg }]}><AppIcon name="folder" size={16} color={colors.fg} /></View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.followUpTitle} numberOfLines={1}>{record.title}</Text>
                            <Text style={styles.followUpMeta}>{record.status} · active {relativeActivity(record.updatedAt)}</Text>
                          </View>
                          <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              ) : null}

              <SectionTitle title="Partner activity" action="View all" onPress={() => setTab('referrals')} />
              <View style={styles.returnCard}>
                <View style={styles.returnIntro}>
                  <View style={styles.returnIcon}><AppIcon name="people" size={20} color={COLORS.forest} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.returnTitle}>{totals.active} {totals.active === 1 ? 'partner has' : 'partners have'} referral activity</Text>
                    <Text style={styles.returnBody}>Stay in touch on the cadence you set. Every placement follows the client's fit.</Text>
                  </View>
                </View>
                {recentPartners.map((partner, index) => (
                  <TouchableOpacity key={partner.id} onPress={() => setSelectedPartner(partner)} style={[styles.returnPartner, index === recentPartners.length - 1 && { borderBottomWidth: 0 }]}>
                    <Initials name={partner.organization} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.returnPartnerName}>{partner.organization}</Text>
                      <Text numberOfLines={1} style={styles.returnPartnerType}>{partnerActivityLine(partner, lastReferralByPartner[partner.id])}</Text>
                    </View>
                    <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
                  </TouchableOpacity>
                ))}
              </View>

              <SectionTitle title="Recent activity" action="Log referral" onPress={() => openReferral('Inbound')} />
              <View style={styles.activityCard}>
                {recentReferrals.length ? recentReferrals.slice(0, 3).map((referral, index) => {
                  const partner = partners.find((item) => item.id === referral.partnerId);
                  if (!partner) return null;
                  return (
                    <View key={referral.id} style={[styles.activityRow, index === 2 && { borderBottomWidth: 0 }]}>
                      <View style={[styles.directionIcon, referral.direction === 'Inbound' ? styles.inboundIcon : styles.outboundIcon]}>
                        <AppIcon name={referral.direction === 'Inbound' ? 'arrow-down' : 'arrow-up'} size={16} color={referral.direction === 'Inbound' ? COLORS.forest : COLORS.blue} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.activityTitle}>{referral.direction} · {referral.clientLabel}</Text>
                        <Text style={styles.activityBody} numberOfLines={1}>{partner.organization}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.activityDate}>{shortDate(referral.date)}</Text>
                        <Text style={styles.activityOutcome}>{referral.outcome}</Text>
                      </View>
                    </View>
                  );
                }) : <EmptyState icon="swap-horizontal-outline" title="No referrals yet" body="Your inbound and outbound activity will appear here." />}
              </View>
            </View>
          ) : null}
        </ScrollView>
        <TouchableOpacity accessibilityLabel="Quick add — I need to" onPress={() => setShowQuickAdd(true)} style={styles.fab}>
          <AppIcon name="add" size={26} color={COLORS.white} />
        </TouchableOpacity>
      </View>
    );
  }

  function MatchScreen() {
    const activeMatch = activeReferralMatches.find((item) => item.id === selectedMatchId);
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {renderHeader('Placement match')}
        <View style={styles.screenIntro}>
          <Text style={styles.screenTitle}>Who fits this client?</Text>
          <Text style={styles.screenSubtitle}>Clinical and financial fit come first. Relationship history is used only when fit is equal.</Text>
        </View>

        <View style={styles.savedMatchesSection}>
          <View style={styles.savedMatchesHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Active referral matches</Text>
              <Text style={styles.savedMatchesSubtitle}>Assigned referrals move to the Referrals tab.</Text>
            </View>
            <TouchableOpacity style={styles.newMatchButton} onPress={startNewReferralMatch}>
              <AppIcon name="add" size={18} color={COLORS.white} />
              <Text style={styles.newMatchButtonText}>New</Text>
            </TouchableOpacity>
          </View>
          {activeReferralMatches.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedMatchList}>
              {activeReferralMatches.map((item) => {
                const assignedPartner = partners.find((partner) => partner.id === item.assignedPartnerId);
                const selected = item.id === selectedMatchId;
                return (
                  <View key={item.id} style={[styles.savedMatchCard, selected && styles.savedMatchCardActive]}>
                    <TouchableOpacity
                      accessibilityLabel={`Select referral match for ${item.clientLabel}`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      onPress={() => loadReferralMatch(item)}
                      style={styles.savedMatchSelectButton}
                    >
                      <View style={styles.savedMatchTop}>
                        <View style={[styles.savedMatchIcon, item.status === 'Referred' && styles.savedMatchIconComplete]}><AppIcon name={item.status === 'Referred' ? 'checkmark' : 'person-outline'} size={16} color={item.status === 'Referred' ? COLORS.white : COLORS.forest} /></View>
                        <Text numberOfLines={1} style={styles.savedMatchName}>{item.clientLabel}</Text>
                      </View>
                      <Text numberOfLines={1} style={styles.savedMatchMeta}>{item.levelOfCare === 'Any type' ? 'Any level' : item.levelOfCare} · {item.state === 'ANY' ? 'Any location' : item.state}</Text>
                      <Text style={[styles.savedMatchStatus, item.status === 'Referred' && styles.savedMatchStatusComplete]}>{assignedPartner ? `Referred to ${assignedPartner.organization}` : 'Matching in progress'}</Text>
                    </TouchableOpacity>
                    {(() => {
                      // Placement Request: the newest request for this match and how many answered.
                      const asked = placementAvailable ? latestRequestForMatch(placement.state.requests, item.id) : null;
                      if (!asked) return null;
                      const progress = requestProgress(asked, new Date());
                      return (
                        <TouchableOpacity accessibilityLabel={`Program answers for ${item.clientLabel}: ${progress.label}`} accessibilityRole="button" style={styles.savedMatchAnswersButton} onPress={() => openPlacementCompare(asked.request.id)}>
                          <AppIcon name="chatbubbles-outline" size={13} color={COLORS.forest} />
                          <Text style={styles.savedMatchPacketButtonText}>Program answers {progress.answered}/{progress.total}</Text>
                        </TouchableOpacity>
                      );
                    })()}
                    <View style={styles.savedMatchActions}>
                      {item.status === 'Referred' && assignedPartner ? (
                        <TouchableOpacity accessibilityLabel={`Send packet for ${item.clientLabel}`} accessibilityRole="button" style={styles.savedMatchPacketButton} onPress={() => openPacketForAssigned(item)}>
                          <AppIcon name="paper-plane-outline" size={13} color={COLORS.forest} />
                          <Text style={styles.savedMatchPacketButtonText}>Send packet</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity accessibilityLabel={`Remove ${item.clientLabel} from active referral matches`} accessibilityRole="button" style={styles.savedMatchRemoveButton} onPress={() => removeReferralMatch(item)}>
                        <AppIcon name="close-circle-outline" size={14} color={COLORS.coral} />
                        <Text style={styles.savedMatchRemoveButtonText}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          ) : <Text style={styles.noSavedMatches}>No active matches. Create and save a client match now; add partners whenever you are ready.</Text>}
        </View>

        {/* "See matches from these answers": what the family's assessment filled in, and what to check (src/lib/assessment-match.ts). */}
        {matchFromAnswers && matchCaseId === matchFromAnswers.caseId ? (
          <View style={styles.infoCard} accessibilityLiveRegion="polite">
            <View style={styles.caseSectionHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.infoTitle}>Filled in from the family’s assessment</Text>
                <Text style={styles.caseSectionHint}>Check each field below, then save the match.</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Hide this note" onPress={() => setMatchFromAnswers(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <AppIcon name="close" size={18} color={COLORS.gray} />
              </TouchableOpacity>
            </View>
            {matchFromAnswers.used.map((line) => <Text key={`u-${line}`} style={styles.caseSectionHint}>✓ {line}</Text>)}
            {matchFromAnswers.toCheck.map((line) => <Text key={`c-${line}`} style={styles.caseSectionHint}>To check: {line}</Text>)}
            {matches.length ? (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Draft the explanation for the family" onPress={() => setShowMatchExplanation(true)} style={styles.askProgramsButton}>
                <AppIcon name="chatbubbles-outline" size={18} color={COLORS.forest} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.askProgramsTitle}>Draft for the family</Text>
                  <Text style={styles.askProgramsBody}>Why the top programs fit, in this order, ready to send.</Text>
                </View>
                <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
              </TouchableOpacity>
            ) : <Text style={styles.caseSectionHint}>No program fits these answers yet. Loosen a field or add partners.</Text>}
          </View>
        ) : null}

        <View style={styles.filterCard}>
          <View style={styles.matchEditorHeader}>
            <View>
              <Text style={styles.matchEditorTitle}>{activeMatch ? 'Edit referral match' : 'New referral match'}</Text>
              <Text style={styles.matchEditorStatus}>{activeMatch?.status === 'Referred' ? 'Referred · update or reuse these criteria' : 'Matching criteria'}</Text>
            </View>
            <TouchableOpacity style={styles.saveMatchButton} onPress={saveCurrentReferralMatch}>
              <AppIcon name="bookmark" size={15} color={COLORS.forest} />
              <Text style={styles.saveMatchButtonText}>Save match</Text>
            </TouchableOpacity>
          </View>
          <FormField inputRef={matchClientLabelRef} label="CLIENT / FAMILY LABEL *" value={matchClientLabel} onChangeText={setMatchClientLabel} placeholder="Use initials or a private label" />
          <Text style={styles.privacyHint}><AppIcon name="lock-closed" size={13} color={COLORS.gray} /> Keep this de-identified; avoid protected health information.</Text>

          <DropdownField
            label="LEVEL OF CARE / PROVIDER"
            value={matchType}
            icon="business-outline"
            onChange={setMatchType}
            options={[{ label: 'Any level of care', value: 'Any type' }, ...partnerTypes.map((type) => ({ label: type, value: type }))]}
          />
          {/* Level-of-care assessment of the match's case: still editable; a gentle note if moved away. */}
          <AssessedLevelNote assessment={matchAssessment} matchLevel={matchType as ReferralMatch['levelOfCare']} />

          <DropdownField
            label="GEOGRAPHY"
            value={matchState}
            icon="location-outline"
            onChange={(state) => { setMatchState(state); setMatchInsurance('Cash pay'); }}
            options={[{ label: 'Any Location', value: 'ANY' }, ...stateOptions.map((state) => ({ label: state.name, value: state.code }))]}
          />

          <Text style={styles.fieldLabel}>INSURANCE NETWORK</Text>
          <View style={styles.networkPreferenceRow}>
            {(['In-network', 'Out-of-network'] as InsuranceNetworkPreference[]).map((preference) => {
              const selected = matchNetworkPreferences.includes(preference);
              return (
                <TouchableOpacity
                  key={preference}
                  accessibilityLabel={`${preference}: ${selected ? 'selected' : 'not selected'}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  activeOpacity={0.78}
                  onPress={() => toggleMatchNetworkPreference(preference)}
                  style={[styles.networkPreferenceOption, selected && styles.networkPreferenceOptionSelected]}
                >
                  <AppIcon name={selected ? 'checkbox' : 'square-outline'} size={21} color={selected ? COLORS.forest : COLORS.gray} />
                  <Text style={[styles.networkPreferenceText, selected && styles.networkPreferenceTextSelected]}>{preference}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.networkPreferenceHint}>{matchInsurance === 'Cash pay'
            ? 'This preference applies after you select an insurance provider.'
            : matchNetworkPreferences.length === 2
              ? 'Showing both contracted and out-of-network options. Verify benefits before placement.'
              : `Showing ${matchNetworkPreferences[0].toLowerCase()} options for ${matchInsurance}. Verify benefits before placement.`}</Text>

          <DropdownField
            label="PAYMENT / INSURANCE"
            value={matchInsurance}
            icon="card-outline"
            onChange={setMatchInsurance}
            options={insuranceDropdownOptions}
          />
          <Text style={styles.insuranceHint}>{matchState === 'ANY' ? 'Showing cash pay and major national providers.' : `Medicaid and regional ${stateOptions.find((state) => state.code === matchState)?.name} plans are listed first. Verify benefits and network status.`}</Text>
          {matchInsurance === 'Cash pay' ? (
            <View style={styles.budgetRow}>
              <View style={styles.budgetIcon}><AppIcon name="wallet-outline" size={18} color={COLORS.forest} /></View>
              <View style={{ flex: 1 }}><Text style={styles.inputCaption}>Maximum cash budget, per month</Text><TextInput value={matchBudget} onChangeText={setMatchBudget} keyboardType="number-pad" placeholder="Optional" style={styles.inlineInput} /></View>
              <Text style={styles.budgetValue}>{!matchBudget.trim() ? 'Any budget' : parseWholeDollars(matchBudget) === undefined ? 'Check the amount' : formatMoney(parseWholeDollars(matchBudget) || 0)}</Text>
            </View>
          ) : null}

          <Text style={styles.fieldLabel}>CLIENT</Text>
          <View style={styles.wrapPills}>
            {clientPopulations.map((population) => <Pill key={population} label={population === 'Any' ? 'Any adult or teen' : population} active={matchPopulation === population} onPress={() => setMatchPopulation(population)} />)}
          </View>
          <Text style={styles.matchFieldHint}>A requirement, not a preference: a client marked Women never sees a men-only program, and an adolescent never sees an adult-only one.</Text>

          <Text style={styles.fieldLabel}>HAS A BED FOR</Text>
          <View style={styles.wrapPills}>
            <Pill
              label={bedFilterOn ? 'Required' : 'Not required'}
              active={bedFilterOn}
              icon={bedFilterOn ? 'checkmark-circle' : undefined}
              onPress={() => {
                if (!bedFilterOn) setBedFor(bedForFromPopulation(matchPopulation));
                setBedFilterOn(!bedFilterOn);
              }}
            />
            {bedFilterOn ? (['men', 'women', 'any'] as BedFor[]).map((option) => (
              <Pill key={option} label={option === 'men' ? 'Men' : option === 'women' ? 'Women' : 'Anyone'} active={bedFor === option} onPress={() => setBedFor(option)} />
            )) : null}
          </View>
          <Text style={styles.matchFieldHint}>{bedFilterOn
            ? 'A program whose directory listing confirmed no bed today is hidden. A program that has not said stays, and sorts below confirmed openings among equal fit.'
            : 'Turn on to hide programs that confirmed they are full today. The client above pre-selects men or women; counts come live from the directory.'}</Text>

          <Text style={styles.fieldLabel}>LOCATION PREFERENCE</Text>
          <View style={styles.wrapPills}>
            {locationPreferences.map((preference) => <Pill key={preference} label={preference} active={matchLocationPreference === preference} onPress={() => setMatchLocationPreference(preference)} />)}
          </View>
          <Text style={styles.matchFieldHint}>{matchState === 'ANY' ? 'Choose a state above to score close-to-family or away-from-home.' : 'Away from home searches every state and ranks programs outside this one first; the other choices keep the search to this state plus nationwide programs.'}</Text>

          <MultiSelectDropdown
            label="THERAPEUTIC NEEDS"
            values={matchTherapies}
            options={therapyOptions}
            onChange={updateMatchTherapies}
            icon="medkit-outline"
          />
          {matchTherapies.length ? (
            <View style={styles.mustHaveBlock}>
              <Text style={styles.inputCaption}>Tap a need to make it a must-have. Must-haves hide programs that lack them; the rest shape the score.</Text>
              <View style={[styles.wrapPills, { marginTop: 8 }]}>
                {matchTherapies.map((need) => {
                  const required = isPopulationNeed(need) || matchMustHave.includes(need);
                  return (
                    <Pill
                      key={need}
                      label={required ? `${need} · must have` : need}
                      active={required}
                      disabled={isPopulationNeed(need)}
                      icon={required ? 'lock-closed' : undefined}
                      onPress={() => toggleMustHave(need)}
                    />
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>

        <View style={styles.resultsHeading}>
          <View>
            <Text style={styles.sectionTitle}>Recommended matches</Text>
            <Text style={styles.resultsCount}>{matches.length} eligible {matches.length === 1 ? 'option' : 'options'}</Text>
          </View>
          <View style={styles.rankBadge}><AppIcon name="shield-checkmark" size={14} color={COLORS.forest} /><Text style={styles.rankBadgeText}>Fit ranked</Text></View>
        </View>

        {/* Placement Request: ask several of these programs at once. Hidden on a server without the feature. */}
        {placementAvailable && matches.length ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Ask programs about beds, fit and cost" onPress={() => { void openPlacementSheet(); }} style={styles.askProgramsButton}>
            <AppIcon name="paper-plane-outline" size={18} color={COLORS.forest} />
            <View style={{ flex: 1 }}>
              <Text style={styles.askProgramsTitle}>Ask programs</Text>
              <Text style={styles.askProgramsBody}>One de-identified request to up to 8 of these programs. Compare their answers side by side.</Text>
            </View>
            <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
          </TouchableOpacity>
        ) : null}

        {/* Why these programs: the ranking in plain words for the family. Explains the order, never changes it. */}
        {matches.length ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Explain these programs to the family" onPress={() => setShowMatchExplanation(true)} style={styles.askProgramsButton}>
            <AppIcon name="chatbubbles-outline" size={18} color={COLORS.forest} />
            <View style={{ flex: 1 }}>
              <Text style={styles.askProgramsTitle}>Explain to the family</Text>
              <Text style={styles.askProgramsBody}>Why these programs, in plain words and in this order, ready to send by text or email.</Text>
            </View>
            <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
          </TouchableOpacity>
        ) : null}

        {matches.length ? matches.slice(0, 8).map((match, index) => (
          <View key={match.partner.id} style={[styles.matchCard, index === 0 && styles.bestMatchCard]}>
            <TouchableOpacity onPress={() => setSelectedPartner(match.partner)} activeOpacity={0.85} style={styles.matchCardContent}>
              <View style={styles.matchRank}><Text style={[styles.matchRankText, index === 0 && { color: COLORS.white }]}>{index + 1}</Text></View>
              <View style={styles.matchMain}>
                <View style={styles.matchTopLine}>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={2} style={styles.matchOrg}>{match.partner.organization}</Text>
                    <Text numberOfLines={1} style={styles.matchLocation}>{partnerTypeLabel(match.partner)} · {match.partner.city}, {match.partner.state}</Text>
                  </View>
                  <View style={styles.scoreBlock}><Text style={styles.scoreNumber}>{Math.round(match.total)}</Text><Text style={styles.scoreLabel}>FIT / 100</Text></View>
                </View>
                <View style={styles.matchReason}>
                  <AppIcon name="checkmark-circle" size={17} color={COLORS.forest} />
                  <Text style={styles.matchReasonText}>{[
                    match.requiredNeeds.length ? `Required: ${match.requiredNeeds.join(', ')}` : '',
                    match.matchedNeeds.length ? `Offers ${match.matchedNeeds.join(', ')}` : '',
                    match.missingNeeds.length ? `Not listed: ${match.missingNeeds.join(', ')}` : '',
                  ].filter(Boolean).join(' · ') || 'Meets every requirement'}</Text>
                </View>
                <View style={styles.matchDetails}>
                  <Text numberOfLines={1} style={[styles.matchDetailText, styles.matchInsuranceText]}>{matchInsurance === 'Cash pay'
                    ? match.partner.insurance.slice(0, 2).join(' · ') || 'Cash pay'
                    : `${match.networkStatus} · ${matchInsurance}`}</Text>
                  <Text numberOfLines={1} style={styles.matchPriceText}>{knownMonthlyCostForPartner(match.partner) == null ? 'Cost not on file' : `${formatMoney(monthlyCostForPartner(match.partner))}/month`}</Text>
                </View>
                {bedLineForPartner(match.partner) ? (
                  <Text numberOfLines={1} style={bedLineForPartner(match.partner).endsWith('Unconfirmed') ? styles.bedLineUnconfirmed : styles.bedLineOpen}>{bedLineForPartner(match.partner)}</Text>
                ) : null}
                {matchInsurance !== 'Cash pay' ? (() => {
                  // Honest label: the directory's network status is what the
                  // program reports ("per program"); a VOB answer on the linked
                  // case is what the carrier said, for that family only.
                  const line = planStatusLine(planNetworkStatusForPartner(match.partner, matchInsurance), matchCaseVobs, match.partner.id);
                  return <Text numberOfLines={1} style={line.confirmed ? styles.bedLineOpen : styles.bedLineUnconfirmed}>{line.text}</Text>;
                })() : null}
                {(() => {
                  // What the family would pay, from the linked case's benefits.
                  // Shown only; the score and the order above never read it.
                  const cost = familyCostFor(matchCaseId, matchInsurance, match.partner, match.networkStatus);
                  return cost ? <Text numberOfLines={2} style={cost.known ? styles.familyCostLine : styles.bedLineUnconfirmed}>{familyCostCardLine(cost)}{cost.known && cost.balanceBilling ? ' · balance billing possible' : ''}</Text> : null;
                })()}
                {/* Credentials on file (Program Integrity Watch). Shown only; the score and the order never read it. */}
                {integrityByPartner.has(match.partner.id) ? <View style={styles.credentialChipRow}><ShieldChip integrity={integrityByPartner.get(match.partner.id)} /></View> : null}
                {match.verifyBenefits || match.disclosure || matchInsurance !== 'Cash pay' ? (
                  <View style={styles.matchFlags}>
                    {match.verifyBenefits ? <View style={styles.verifyBadge}><AppIcon name="alert-circle-outline" size={12} color={COLORS.inkSoft} /><Text style={styles.verifyBadgeText}>Verify benefits</Text></View> : null}
                    {matchInsurance !== 'Cash pay' ? (
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Request a verification of benefits from ${match.partner.organization}`} onPress={() => quickRequestVob(match.partner, matchCaseId || undefined)} style={styles.verifyBadge}>
                        <AppIcon name="shield-checkmark-outline" size={12} color={COLORS.forest} /><Text style={[styles.verifyBadgeText, { color: COLORS.forest }]}>Request VOB</Text>
                      </TouchableOpacity>
                    ) : null}
                    {match.disclosure ? <View style={styles.disclosureBadge}><AppIcon name="information-circle-outline" size={12} color={COLORS.coral} /><Text style={styles.disclosureBadgeText}>Disclosed relationship · {financialRelationshipLabel(match.partner.financialRelationship)}</Text></View> : null}
                  </View>
                ) : null}
              </View>
            </TouchableOpacity>
            <View style={styles.matchActionRow}>
              <TouchableOpacity style={styles.packetButton} onPress={() => openPacketComposer(match.partner, match)}>
                <AppIcon name="document-text" size={16} color={COLORS.forest} />
                <Text style={styles.packetButtonText}>Send packet</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Assign and refer ${matchClientLabel.trim() || 'this client'} to ${match.partner.organization}`}
                style={[styles.assignReferralButton, styles.matchActionFlex]}
                onPress={() => openMatchedReferral(match.partner.id)}
              >
                <AppIcon name="paper-plane" size={16} color={COLORS.white} />
                <Text style={styles.assignReferralButtonText} numberOfLines={1}>Assign & refer {matchClientLabel.trim() || 'this client'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )) : <EmptyState icon="search-outline" title="No eligible matches yet" body="Broaden one of the filters or add another partner to the directory." />}
      </ScrollView>
    );
  }

  // Case list row shared by the main list and search results. The primary
  // contact shown on the card comes from the workspace-wide contact list
  // loaded with the cases, so it shows without opening the file.
  function CaseRow({ record, lastInGroup }: { record: CaseRecord; lastInGroup?: boolean }) {
    const colors = CASE_STATUS_COLORS[record.status];
    const primary = primaryContactByCase.get(record.id);
    return (
      <TouchableOpacity onPress={() => openCase(record.id)} style={[styles.caseRow, lastInGroup && { borderBottomWidth: 0 }]}>
        <View style={[styles.caseRowIcon, { backgroundColor: colors.bg }]}><AppIcon name="folder" size={17} color={colors.fg} /></View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={styles.caseRowTitle}>{record.title}</Text>
          <View style={styles.caseRowMetaLine}>
            <View style={[styles.caseChip, { backgroundColor: colors.bg }]}><Text style={[styles.caseChipText, { color: colors.fg }]}>{record.status}</Text></View>
            <View style={[styles.caseChip, { backgroundColor: COLORS.mintPale }]}><Text style={[styles.caseChipText, { color: COLORS.forest }]}>{record.paidAmount > 0 ? `${formatMoney(record.paidAmount)} paid` : record.paymentStatus === 'none' ? 'no payment' : record.paymentStatus}</Text></View>
          </View>
          <Text numberOfLines={1} style={styles.caseRowMeta}>
            {primary ? `${primary.name}${primary.phone ? ` · ${primary.phone}` : ''} · ` : ''}active {relativeActivity(record.updatedAt)}
          </Text>
        </View>
        <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
      </TouchableOpacity>
    );
  }

  function CasesScreen() {
    const openCases = cases.filter(isOpenCase).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const closedCases = cases.filter((item) => !isOpenCase(item)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const totalRevenue = cases.reduce((sum, record) => sum + record.paidAmount, 0);
    const openBalance = openCases.reduce((sum, record) => sum + Math.max((record.quotedAmount ?? record.paidAmount) - record.paidAmount, 0), 0);
    const searching = caseSearch.trim().length > 0;
    const resultCases = searching && caseSearchResults
      ? caseSearchResults.map((result) => cases.find((item) => item.id === result.caseId)).filter((item): item is CaseRecord => Boolean(item))
      : [];
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" refreshControl={renderRefreshControl()}>
        {renderHeader('Cases')}
        {renderRefreshNotice()}
        {renderSavedCopyNotice(caseListSource, 'case list')}
        <View style={styles.directoryTitleRow}>
          <View style={styles.directoryTitleCopy}><Text style={styles.screenTitle}>Case files</Text><Text style={styles.screenSubtitle}>One family, one place — contacts, notes, documents, and the timeline.</Text></View>
          <View style={styles.caseHeaderActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open business dashboard"
              style={styles.businessButton}
              onPress={() => {
                // Nothing is sold in the app: no plan names or upgrade language here.
                if (!entitlements.loadedAt) {
                  Alert.alert('Business dashboard unavailable', 'Reconnect and try again to open the business dashboard.');
                  return;
                }
                if (!entitlements.entitlements.pro) {
                  Alert.alert('Business dashboard not enabled', 'The business dashboard is not turned on for this workspace. Contact ReferralFit if you expected to see it.');
                  return;
                }
                setShowBusinessDashboard(true);
                void refreshBusiness();
              }}
            >
              <AppIcon name="bar-chart-outline" size={18} color={COLORS.forest} />
              <Text style={styles.businessButtonText}>Business</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.addButton} onPress={openNewCaseForm}><AppIcon name="add" size={22} color={COLORS.white} /><Text style={styles.addButtonText}>New case</Text></TouchableOpacity>
          </View>
        </View>
        <View style={styles.caseRevenueCard}>
          <View style={styles.caseRevenueMetric}>
            <Text style={styles.caseRevenueLabel}>TOTAL PAID REVENUE</Text>
            <Text style={styles.caseRevenueValue}>{formatMoney(totalRevenue)}</Text>
          </View>
          <View style={styles.caseRevenueDivider} />
          <View style={styles.caseRevenueMetric}>
            <Text style={styles.caseRevenueLabel}>OPEN QUOTED BALANCE</Text>
            <Text style={styles.caseRevenueValue}>{formatMoney(openBalance)}</Text>
          </View>
        </View>
        <View style={styles.searchBox}>
          <AppIcon name="search" size={19} color={COLORS.gray} />
          <TextInput
            value={caseSearch}
            onChangeText={setCaseSearch}
            placeholder="Case title, contact name, or phone number"
            placeholderTextColor="#91A09B"
            style={styles.searchInput}
          />
          {caseSearch ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear case search" style={styles.searchClearButton} onPress={() => setCaseSearch('')}><AppIcon name="close-circle" size={18} color={COLORS.gray} /></TouchableOpacity> : null}
        </View>

        {searching ? (
          <View style={[styles.followUpCard, { marginTop: 14 }]}>
            {caseSearching ? <Text style={styles.caseSearchHint}>Searching…</Text> : null}
            {!caseSearching && resultCases.length === 0 ? (
              <Text style={styles.caseSearchHint}>No cases match "{caseSearch.trim()}". Phone search matches on the last digits, so a local number still finds a +1 contact.</Text>
            ) : null}
            {resultCases.map((record, index) => (
              <TouchableOpacity key={record.id} onPress={() => openCase(record.id)} style={[styles.caseRow, index === resultCases.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={[styles.caseRowIcon, { backgroundColor: CASE_STATUS_COLORS[record.status].bg }]}><AppIcon name="folder" size={17} color={CASE_STATUS_COLORS[record.status].fg} /></View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.caseRowTitle}>{record.title}</Text>
                  <Text numberOfLines={1} style={styles.caseRowMeta}>{record.status} · last activity {relativeActivity(record.updatedAt)}</Text>
                </View>
                <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <>
            <Text style={styles.directoryCount}>{openCases.length} OPEN {openCases.length === 1 ? 'CASE' : 'CASES'}</Text>
            {openCases.length ? (
              <View style={styles.followUpCard}>
                {openCases.map((record, index) => <React.Fragment key={record.id}>{CaseRow({ record, lastInGroup: index === openCases.length - 1 })}</React.Fragment>)}
              </View>
            ) : (
              <EmptyState icon="folder-open-outline" title="No cases yet" body="A case file keeps one family's contacts, notes, documents, and timeline in a single place. Start one from the first call." />
            )}
            {closedCases.length ? (
              <View style={{ marginTop: 18 }}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${showClosedCases ? 'Collapse' : 'Expand'} closed cases`} accessibilityState={{ expanded: showClosedCases }} style={styles.closedToggle} onPress={() => setShowClosedCases((current) => !current)}>
                  <AppIcon name={showClosedCases ? 'chevron-down' : 'chevron-forward'} size={16} color={COLORS.gray} />
                  <Text style={styles.closedToggleText}>Closed ({closedCases.length})</Text>
                </TouchableOpacity>
                {showClosedCases ? (
                  <>
                    <View style={styles.followUpCard}>
                      {closedCases.slice(0, closedCaseLimit).map((record, index, shown) => <React.Fragment key={record.id}>{CaseRow({ record, lastInGroup: index === shown.length - 1 })}</React.Fragment>)}
                    </View>
                    {closedCases.length > closedCaseLimit ? ShowMoreButton(closedCases.length - closedCaseLimit, 'closed cases', () => setClosedCaseLimit((limit) => limit + LIST_ROWS_SHOWN)) : null}
                  </>
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    );
  }

  // A FlatList, not a ScrollView of cards: a large network renders only the
  // cards on screen (a few thousand partners was tens of thousands of views
  // re-rendered on every keystroke). Everything above the cards is its header.
  function DirectoryScreen() {
    const header = (
      <>
        {renderHeader('Directory')}
        {renderRefreshNotice()}
        <View style={styles.directoryTitleRow}>
          <View style={styles.directoryTitleCopy}><Text style={styles.screenTitle}>Your network</Text><Text style={styles.screenSubtitle}>{partners.length} people and programs</Text></View>
          <TouchableOpacity style={styles.addButton} onPress={openNewPartner}><AppIcon name="add" size={22} color={COLORS.white} /><Text style={styles.addButtonText}>Add</Text></TouchableOpacity>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Browse the ReferralFit directory"
          style={styles.globalDirectoryBanner}
          onPress={() => setShowGlobalDirectory(true)}
        >
          <AppIcon name="globe-outline" size={20} color={COLORS.blue} />
          <View style={styles.globalDirectoryCopy}>
            <Text style={styles.globalDirectoryTitle}>ReferralFit Directory</Text>
            <Text style={styles.globalDirectorySubtitle}>Verified programs and professionals, ready to add to your network</Text>
          </View>
          <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
        </TouchableOpacity>
        {deviceContactsAvailable() || contactFilesAvailable() ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={deviceContactsAvailable() ? 'Import partners from your contacts' : 'Import partners from a contacts file'}
            style={styles.globalDirectoryBanner}
            onPress={() => setShowPartnerImport(true)}
          >
            <AppIcon name="person-add-outline" size={20} color={COLORS.forest} />
            <View style={styles.globalDirectoryCopy}>
              <Text style={styles.globalDirectoryTitle}>Import partners</Text>
              <Text style={styles.globalDirectorySubtitle}>
                {deviceContactsAvailable()
                  ? 'Pick the contacts you refer with; ReferralFit sees only the ones you pick'
                  : 'From a spreadsheet (.csv) or a contacts file (.vcf), reviewed before anything is saved'}
              </Text>
            </View>
            <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
          </TouchableOpacity>
        ) : null}
        <View style={styles.searchBox}>
          <AppIcon name="search" size={19} color={COLORS.gray} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Name, program, location, specialty" placeholderTextColor="#91A09B" style={styles.searchInput} />
          {search ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear directory search" style={styles.searchClearButton} onPress={() => setSearch('')}><AppIcon name="close-circle" size={18} color={COLORS.gray} /></TouchableOpacity> : null}
        </View>
        <View style={styles.directoryDropdown}>
          <DropdownField
            label="CATEGORY"
            value={directoryType}
            icon="layers-outline"
            onChange={setDirectoryType}
            options={[{ label: 'All categories', value: 'All' }, ...partnerTypes.map((type) => ({ label: type, value: type }))]}
          />
        </View>
        <View style={styles.directoryDropdown}>
          <DropdownField
            label="TAKES PLAN"
            value={directoryPlan}
            icon="shield-checkmark-outline"
            onChange={setDirectoryPlan}
            options={[{ label: 'Any plan', value: '' }, ...insuranceProvidersForState('ANY').filter((plan) => plan !== 'Cash pay').map((plan) => ({ label: plan, value: plan }))]}
          />
        </View>
        {directoryPlan ? (
          <View style={[styles.wrapPills, { marginBottom: 10 }]}>
            <Pill label={`Takes ${directoryPlan} · per program`} active icon="close" onPress={() => setDirectoryPlan('')} />
            <Text style={styles.inputCaption}>{directoryPlanStatuses ? 'In-network as each program reports it, from your partner records and linked directory listings. Confirm with a VOB before placement.' : 'Checking the directory…'}</Text>
          </View>
        ) : null}
        <View style={styles.directoryCountRow}><Text style={styles.directoryCount}>{directoryPartners.length} RESULTS</Text><AppIcon name="options-outline" size={18} color={COLORS.gray} /></View>
      </>
    );
    return (
      <FlatList
        data={directoryPartners}
        keyExtractor={(partner) => partner.id}
        renderItem={({ item: partner }) => <PartnerCard partner={partner} lastReferralOn={lastReferralByPartner[partner.id]} integrity={directoryChipFor(partner)} onPress={() => setSelectedPartner(partner)} onShare={() => sharePartner(partner)} />}
        ListHeaderComponent={header}
        ListEmptyComponent={<EmptyState icon="people-outline" title={directoryPlan ? `Nobody lists ${directoryPlan} in-network` : 'No partners found'} body={directoryPlan ? 'Programs report their own networks and lists are often incomplete. Clear the plan filter, or request a VOB from the case to find out for sure.' : 'Try another search or add a new relationship.'} />}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={renderRefreshControl()}
      />
    );
  }

  function TodayShowMore(section: TodayListSection, total: number) {
    const remaining = total - todayRowLimits[section];
    if (remaining <= 0) return null;
    return ShowMoreButton(remaining, 'cards', () => setTodayRowLimits((limits) => ({ ...limits, [section]: limits[section] + TODAY_ROWS_SHOWN })), TODAY_ROWS_SHOWN);
  }

  function ShowMoreButton(remaining: number, what: string, onPress: () => void, step = LIST_ROWS_SHOWN) {
    const next = Math.min(remaining, step);
    return (
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Show ${next} more ${what}, ${remaining} not shown`} style={styles.showMoreButton} onPress={onPress}>
        <Text style={styles.showMoreText}>Show {next} more · {remaining} not shown</Text>
      </TouchableOpacity>
    );
  }

  function ReferralsScreen() {
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} refreshControl={renderRefreshControl()}>
        {renderHeader('Referral ledger')}
        {renderRefreshNotice()}
        <View style={styles.directoryTitleRow}>
          <View><Text style={styles.screenTitle}>Referrals</Text><Text style={styles.screenSubtitle}>Referral history at a glance</Text></View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add inbound referral" style={styles.roundAdd} onPress={() => openReferral('Inbound')}><AppIcon name="add" size={24} color={COLORS.white} /></TouchableOpacity>
        </View>

        <View style={styles.ledgerSummary}>
          <View style={styles.ledgerMetric}>
            <View style={[styles.ledgerIcon, { backgroundColor: COLORS.mint }]}><AppIcon name="arrow-down" size={18} color={COLORS.forest} /></View>
            <Text style={styles.ledgerNumber}>{totals.inbound}</Text><Text style={styles.ledgerLabel}>Inbound</Text>
          </View>
          <View style={styles.ledgerDivider} />
          <View style={styles.ledgerMetric}>
            <View style={[styles.ledgerIcon, { backgroundColor: '#E2EBEE' }]}><AppIcon name="arrow-up" size={18} color={COLORS.blue} /></View>
            <Text style={styles.ledgerNumber}>{totals.outbound}</Text><Text style={styles.ledgerLabel}>Outbound</Text>
          </View>
          <View style={styles.ledgerDivider} />
          <View style={styles.ledgerMetric}>
            <View style={[styles.ledgerIcon, { backgroundColor: COLORS.coralPale }]}><AppIcon name="people" size={18} color={COLORS.coral} /></View>
            <Text style={styles.ledgerNumber}>{totals.active}</Text><Text style={styles.ledgerLabel}>Active partners</Text>
          </View>
        </View>

        <View style={styles.quickLogRow}>
          <TouchableOpacity style={styles.quickLogButton} onPress={() => openReferral('Inbound')}><AppIcon name="arrow-down-circle" size={20} color={COLORS.forest} /><Text style={styles.quickLogText}>Log inbound</Text></TouchableOpacity>
          <TouchableOpacity style={styles.quickLogButton} onPress={() => openReferral('Outbound')}><AppIcon name="arrow-up-circle" size={20} color={COLORS.blue} /><Text style={styles.quickLogText}>Log outbound</Text></TouchableOpacity>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Handoffs: send a program a private link to report each step"
          style={styles.globalDirectoryBanner}
          onPress={() => setShowHandoffs(true)}
        >
          <AppIcon name="paper-plane-outline" size={20} color={COLORS.blue} />
          <View style={styles.globalDirectoryCopy}>
            <Text style={styles.globalDirectoryTitle}>Handoffs</Text>
            <Text style={styles.globalDirectorySubtitle}>Send the program a private link; they mark each step and your reminder follows</Text>
          </View>
          <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
        </TouchableOpacity>

        <SectionTitle title="Referral history" />
        <View style={styles.searchBox}>
          <AppIcon name="search" size={19} color={COLORS.gray} />
          <TextInput
            value={referralSearch}
            onChangeText={setReferralSearch}
            placeholder="Client label, partner, outcome, or note"
            placeholderTextColor="#91A09B"
            style={styles.searchInput}
          />
          {referralSearch ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear referral search" style={styles.searchClearButton} onPress={() => setReferralSearch('')}><AppIcon name="close-circle" size={18} color={COLORS.gray} /></TouchableOpacity> : null}
        </View>
        <View style={styles.referralFilterRow}>
          {(['All', 'Inbound', 'Outbound'] as const).map((direction) => (
            <TouchableOpacity
              key={direction}
              accessibilityRole="button"
              accessibilityState={{ selected: referralDirectionFilter === direction }}
              onPress={() => setReferralDirectionFilter(direction)}
              style={[styles.referralFilterButton, referralDirectionFilter === direction && styles.referralFilterButtonActive]}
            >
              <Text style={[styles.referralFilterText, referralDirectionFilter === direction && styles.referralFilterTextActive]}>{direction}</Text>
            </TouchableOpacity>
          ))}
          <Text style={styles.referralFilterCount}>{filteredReferrals.length} records</Text>
        </View>
        {filteredReferrals.length ? <View style={styles.referralList}>
          {filteredReferrals.slice(0, referralRowLimit).map((referral, index, shown) => {
            const partner = partnerById.get(referral.partnerId);
            if (!partner) return null;
            return (
              <TouchableOpacity key={referral.id} onPress={() => setSelectedPartner(partner)} style={[styles.referralRow, index === shown.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={[styles.referralDirectionLine, { backgroundColor: referral.direction === 'Inbound' ? COLORS.forest : COLORS.blue }]} />
                <View style={{ flex: 1 }}>
                  <View style={styles.referralTop}><Text style={styles.referralClient}>{referral.clientLabel}</Text><Text style={styles.referralDate}>{shortDate(referral.date)}</Text></View>
                  <Text style={styles.referralPartner}>{referral.direction === 'Inbound' ? 'From' : 'To'} {partner.organization}</Text>
                  <View style={styles.referralOutcome}><Text style={styles.referralOutcomeText}>{referral.outcome}</Text></View>
                </View>
              </TouchableOpacity>
            );
          })}
        </View> : <EmptyState icon="swap-horizontal-outline" title="No matching referrals" body={referrals.length ? 'Try another search or direction filter.' : 'Add a partner, then log your first inbound or outbound referral.'} />}
        {filteredReferrals.length > referralRowLimit ? ShowMoreButton(filteredReferrals.length - referralRowLimit, 'referrals', () => setReferralRowLimit((limit) => limit + LIST_ROWS_SHOWN)) : null}

        <SectionTitle title="Partner activity" />
        {partners.length ? recentPartnerActivity.map((partner) => (
          <TouchableOpacity key={partner.id} onPress={() => setSelectedPartner(partner)} style={styles.balanceRow}>
            <View style={styles.balanceNameRow}><Text style={styles.balanceName} numberOfLines={1}>{partner.organization}</Text></View>
            <Text style={styles.balanceNumbers}>{partnerActivityLine(partner, lastReferralByPartner[partner.id])}</Text>
          </TouchableOpacity>
        )) : <EmptyState icon="people-outline" title="No partners yet" body="Referral activity will appear here after you add referral partners." />}
      </ScrollView>
    );
  }

  const NAV_ITEMS: { key: Tab; label: string; icon: IconName; activeIcon: IconName }[] = [
    { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
    { key: 'match', label: 'Match', icon: 'sparkles-outline', activeIcon: 'sparkles' },
    { key: 'cases', label: 'Cases', icon: 'folder-outline', activeIcon: 'folder' },
    { key: 'directory', label: 'Directory', icon: 'people-outline', activeIcon: 'people' },
    { key: 'referrals', label: 'Referrals', icon: 'swap-horizontal-outline', activeIcon: 'swap-horizontal' },
  ];

  function BottomNav() {
    const items = NAV_ITEMS;
    return (
      <View style={styles.bottomNav}>
        {items.map((item) => {
          const active = tab === item.key;
          return (
            <TouchableOpacity key={item.key} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={`${item.label} tab`} onPress={() => setTab(item.key)} style={styles.navItem}>
              <View style={[styles.navIconWrap, active && styles.navIconActive]}><AppIcon name={active ? item.activeIcon : item.icon} size={21} color={active ? COLORS.white : COLORS.gray} /></View>
              <Text style={[styles.navLabel, active && styles.navLabelActive]}>{item.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  // A wide browser window: the same tabs down the left, with Settings.
  function SideNav() {
    return (
      <View style={styles.sideNav} accessibilityRole="tablist">
        <View style={styles.sideBrand}>
          <Image accessibilityLabel="ReferralFit partner network logo" source={require('./assets/icon-referent-symbiosis.png')} style={styles.brandMark} />
          <Text style={styles.brandName}>ReferralFit</Text>
        </View>
        {NAV_ITEMS.map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={item.label}
              onPress={() => setTab(item.key)}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.sideItem, active ? styles.sideItemActive : hovered ? styles.sideItemHover : null]}
            >
              <AppIcon name={active ? item.activeIcon : item.icon} size={19} color={active ? COLORS.forest : COLORS.gray} />
              <Text style={[styles.sideLabel, active && styles.sideLabelActive]}>{item.label}</Text>
            </Pressable>
          );
        })}
        <View style={{ flex: 1 }} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Workspace and settings"
          onPress={() => setShowWorkspace(true)}
          style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.sideItem, hovered && styles.sideItemHover]}
        >
          <AppIcon name="settings-outline" size={19} color={COLORS.gray} />
          <Text style={styles.sideLabel}>Settings</Text>
        </Pressable>
      </View>
    );
  }

  // ─── Case file modals ────────────────────────────────────────────────────

  // The file itself: header (status + payment), contacts with one-tap
  // actions, the timeline, documents, and linked business objects.
  function CaseDetailModal() {
    if (!activeCase) return null;
    // iOS cannot reliably present a second sibling React Native <Modal> while
    // the case pageSheet is already on screen. Keep one native modal mounted
    // and swap its contents for every case-specific editor/sheet.
    if (caseEditForm) return EditCaseModal();
    if (caseBusinessForm) return CaseBusinessDetailsModal();
    if (casePaymentForm) return AddCasePaymentModal();
    if (caseNextStepCaseId === activeCase.id) return CaseNextStepModal(activeCase);
    if (caseContactForm) return CaseContactModal();
    if (quickNoteContact) return QuickNoteModal();
    if (docView) return DocViewModal();
    if (benefitsForm) return CaseBenefitsModal(activeCase);
    if (vobForm) return VobRequestModal(activeCase);
    if (vobAnswerForm) return VobAnswerModal(activeCase);
    if (assessmentCaseId === activeCase.id) return LevelOfCareModal(activeCase);
    if (familyAssessmentCaseId === activeCase.id) return FamilyAssessmentModal(activeCase);
    const record = activeCase;
    const colors = CASE_STATUS_COLORS[record.status];
    const linkedMatch = referralMatches.find((item) => item.id === record.matchProfileId)
      || referralMatches.find((item) => item.caseId === record.id)
      || null;
    const linkedReferrals = referrals.filter((item) => item.caseId === record.id || (linkedMatch ? item.matchProfileId === linkedMatch.id : false));
    const linkedFollowUps = followUps
      .filter((item) => item.caseId === record.id && item.status === 'open')
      .sort((a, b) => `${a.dueOn} ${a.dueTime || ''}`.localeCompare(`${b.dueOn} ${b.dueTime || ''}`));
    const pastOutreach = outreachTimeline(caseTarget(record), [], caseEvents, [], 3)
      .filter((entry): entry is Extract<typeof entry, { kind: 'past' }> => entry.kind === 'past');
    const timeline = caseEvents.slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={closeCase}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close case file" onPress={closeCase} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Case file</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Edit case name and summary"
                style={styles.modalHeaderAction}
                onPress={() => {
                  const typed = pendingCaseFieldsRef.current?.caseId === record.id ? pendingCaseFieldsRef.current.summary : undefined;
                  flushPendingCaseFields();
                  setCaseEditForm({ title: record.title, summary: typed ?? record.summary });
                }}
              >
                <Text style={styles.saveText}>Edit</Text>
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">

              {/* Header: title, status picker chip, payment row, summary */}
              <View style={styles.profileHero}>
                <Text style={styles.profileOrg}>{record.title}</Text>
                <View style={styles.profileMeta}>
                  <TouchableOpacity
                    accessibilityLabel={`Status: ${record.status}. Tap to change.`}
                    onPress={() => Alert.alert('Case status', 'Every change is written to the timeline.', [...CASE_STATUSES.map((status): { text: string; onPress: () => void } => ({ text: status, onPress: () => changeCaseStatus(record, status) })), { text: 'Cancel', style: 'cancel' }])}
                    style={[styles.caseChip, styles.caseChipLarge, { backgroundColor: colors.bg }]}
                  >
                    <Text style={[styles.caseChipText, styles.caseChipLargeText, { color: colors.fg }]}>{record.status}</Text>
                    <AppIcon name="chevron-down" size={12} color={colors.fg} />
                  </TouchableOpacity>
                  {teamWorkspace ? (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Assigned to ${record.assignedTo ? memberDisplayName(members, record.assignedTo) : 'nobody'}. Tap to change.`}
                      onPress={() => pickCaseAssignee(record)}
                      style={[styles.caseChip, styles.caseChipLarge, { backgroundColor: COLORS.mintPale }]}
                    >
                      <AppIcon name="person-outline" size={12} color={COLORS.forest} />
                      <Text style={[styles.caseChipText, styles.caseChipLargeText, { color: COLORS.forest }]}>{record.assignedTo ? (record.assignedTo === activeUserId.toLowerCase() ? 'Yours' : memberDisplayName(members, record.assignedTo)) : 'Unassigned'}</Text>
                      <AppIcon name="chevron-down" size={12} color={COLORS.forest} />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <Text style={styles.profileName}>Opened {shortDate(localDayOf(record.createdAt))} · active {relativeActivity(record.updatedAt)}</Text>
              </View>
              {renderSavedCopyNotice(caseFileSource, 'case file')}

              {/* Referred by a treatment program: the practice's switch for sharing progress */}
              <ProgramReferralCard
                key={record.id}
                caseId={record.id}
                onLedgerChanged={refreshAfterServerChange}
              />

              <View style={styles.infoCard}>
                <View style={styles.caseSectionHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoTitle}>Follow-up timeline</Text>
                    <Text style={styles.caseSectionHint}>Scheduled here also appears on Today when it is due. A text, email, or call sent from Follow up sets the next step {OUTREACH_INTERVAL_HOURS} hours out.</Text>
                  </View>
                  <View style={styles.caseSectionActions}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Draft a follow-up for ${record.title}`}
                      onPress={() => openOutreachForCase(record, 'case')}
                      style={styles.caseSectionAction}
                    >
                      <AppIcon name="sparkles" size={15} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Follow up</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Schedule a next step for ${record.title}`}
                      onPress={() => openCaseNextStep(record)}
                      style={styles.caseSectionAction}
                    >
                      <AppIcon name="calendar-outline" size={15} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Schedule</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                {pastOutreach.map((entry) => (
                  <View key={entry.id} style={styles.caseNextStepRow}>
                    <View style={[styles.followUpIcon, { width: 30, height: 30 }]}><AppIcon name={entry.channel === 'call' ? 'call-outline' : entry.channel === 'text' ? 'chatbubble-outline' : 'mail-outline'} size={14} color={COLORS.forest} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.touchLogTitle} numberOfLines={1}>{entry.label}</Text>
                      <Text style={styles.touchLogNote}>{relativeActivity(entry.at) || shortDate(localDayOf(entry.at))}</Text>
                    </View>
                  </View>
                ))}
                {linkedFollowUps.length ? linkedFollowUps.map((followUp) => (
                  <View key={followUp.id} style={styles.caseNextStepRow}>
                    <View style={[styles.followUpIcon, { width: 30, height: 30 }]}><AppIcon name="arrow-forward-circle-outline" size={15} color={COLORS.coral} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.touchLogTitle}>{followUp.title}</Text>
                      <Text style={styles.touchLogNote}>Due {describeDue(followUp.dueOn, followUp.dueTime, new Date())}{followUp.waitingOn ? ` · Waiting on ${followUp.waitingOn}` : ''}</Text>
                    </View>
                    {teamWorkspace ? (
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Assigned to: ${followUpAssigneeLabel(followUp, record)}. Tap to change.`} onPress={() => pickFollowUpAssignee(followUp)} style={[styles.caseChip, { backgroundColor: COLORS.mintPale }]}>
                        <Text style={[styles.caseChipText, { color: COLORS.forest }]}>{followUpAssigneeLabel(followUp, record)}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                )) : <Text style={styles.caseEmptyNote}>No next step scheduled. Add one so this case does not fall through the cracks.</Text>}
              </View>

              <View style={styles.infoCard}>
                <View style={styles.caseSectionHeader}>
                  <Text style={styles.infoTitle}>Attribution</Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setCaseBusinessForm({
                      leadSource: record.leadSource,
                      leadSourceDetail: record.leadSourceDetail,
                      lostReason: record.lostReason,
                    })}
                    style={styles.caseSectionAction}
                  >
                    <AppIcon name="create-outline" size={14} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Edit</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.businessDetailRow}>
                  <View style={styles.businessDetailMetric}>
                    <Text style={styles.infoLabel}>LEAD SOURCE</Text>
                    <Text style={styles.businessDetailValue}>{record.leadSource || 'Unspecified'}</Text>
                  </View>
                  <View style={styles.businessDetailMetric}>
                    <Text style={styles.infoLabel}>SOURCE DETAIL</Text>
                    <Text style={styles.businessDetailValue}>{record.leadSourceDetail || '—'}</Text>
                  </View>
                </View>
                {record.lostReason ? <Text style={styles.businessLostReason}>Lost reason: {record.lostReason}</Text> : null}
              </View>

              <View style={styles.infoCard}>
                <View style={styles.caseSectionHeader}>
                  <Text style={styles.infoTitle}>Payments</Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Add another payment"
                    onPress={() => { flushPendingCaseFields(); setCasePaymentForm({ eventId: makeId('evt'), amount: '', note: '' }); }}
                    style={styles.caseSectionAction}
                  >
                    <AppIcon name="add" size={15} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Add payment</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.casePaymentRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoLabel}>Status</Text>
                    <TouchableOpacity
                      onPress={() => Alert.alert('Payment status', undefined, [...PAYMENT_STATUSES.map((status): { text: string; onPress: () => void } => ({ text: status, onPress: () => selectCasePaymentStatus(record, status) })), { text: 'Cancel', style: 'cancel' }])}
                      style={styles.casePaymentPicker}
                    >
                      <Text style={styles.casePaymentPickerText}>{record.paymentStatus}</Text>
                      <AppIcon name="chevron-down" size={14} color={COLORS.gray} />
                    </TouchableOpacity>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoLabel}>Quoted</Text>
                    <TextInput
                      key={`quoted-${record.quotedAmount ?? 'none'}`}
                      defaultValue={record.quotedAmount != null ? String(record.quotedAmount) : ''}
                      onChangeText={(text) => notePendingCaseField(record.id, 'quoted', text)}
                      onEndEditing={() => {
                        const text = takePendingCaseField(record.id, 'quoted');
                        if (text !== undefined) commitCaseQuoted(record, text);
                      }}
                      keyboardType="number-pad"
                      placeholder="$0"
                      placeholderTextColor="#99A6A1"
                      style={styles.caseAmountInput}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoLabel}>Paid</Text>
                    <TextInput
                      key={`paid-${record.paidAmount}`}
                      defaultValue={record.paidAmount ? String(record.paidAmount) : ''}
                      onChangeText={(text) => notePendingCaseField(record.id, 'paid', text)}
                      onEndEditing={() => {
                        const text = takePendingCaseField(record.id, 'paid');
                        if (text !== undefined) commitCasePaid(record, text);
                      }}
                      keyboardType="number-pad"
                      placeholder="$0"
                      placeholderTextColor="#99A6A1"
                      style={styles.caseAmountInput}
                    />
                  </View>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  style={styles.caseAddPaymentButton}
                  onPress={() => { flushPendingCaseFields(); setCasePaymentForm({ eventId: makeId('evt'), amount: '', note: '' }); }}
                >
                  <AppIcon name="card" size={17} color={COLORS.white} />
                  <Text style={styles.caseAddPaymentButtonText}>Record another payment</Text>
                </TouchableOpacity>
                <Text style={styles.casePaymentHint}>Enter a quote to mark the case quoted automatically. Use “Record another payment” for each coaching session or installment. Every change lands on the timeline.</Text>
              </View>

              {/* Level of care: the current assessment, chosen level, and "Find placement" at it */}
              <LevelOfCareCard
                entry={caseAssessments.entryFor(record.id)}
                nameFor={(userId) => (userId && userId === activeUserId.toLowerCase() ? 'you' : memberDisplayName(members, userId))}
                onStart={() => { flushPendingCaseFields(); setLevelOfCareSeed(null); setAssessmentCaseId(record.id); }}
                onFindPlacement={(level) => startMatchForCase(record, level)}
              />

              {/* Family assessment: a private, branded intake link for the family (src/lib/FamilyAssessmentSheet.tsx) */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Family assessment: send the family a private intake link, or read their answers"
                onPress={() => { flushPendingCaseFields(); setFamilyAssessmentCaseId(record.id); }}
                style={styles.infoCard}
              >
                <View style={styles.caseSectionHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoTitle}>Family assessment</Text>
                    <Text style={styles.caseSectionHint}>A private link for the family: a full intake in your practice’s name, with one consent to share with other ethical providers. Their answers come back here.</Text>
                  </View>
                  <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
                </View>
              </TouchableOpacity>

              {/* Benefits: the family's plan and the VOB requests */}
              {(() => {
                const plan = benefitsByCase[record.id] ?? null;
                const requests = (vobsByCase[record.id] || []).slice().sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
                const loaded = benefitsLoadedFor[record.id];
                const linkedMatch = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
                return (
                  <View style={styles.infoCard}>
                    <View style={styles.caseSectionHeader}>
                      <View>
                        <Text style={styles.infoTitle}>Benefits</Text>
                        <Text style={styles.caseSectionHint}>Carrier, plan, the last four of the member id{benefitCostsAvailable ? ', and the plan’s cost sharing' : ''}. Nothing more is kept.</Text>
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={plan ? 'Edit the insurance plan' : 'Add the insurance plan'}
                        onPress={() => openBenefitsEditor(record)}
                        style={styles.caseSectionAction}
                      >
                        <AppIcon name={plan ? 'create-outline' : 'add'} size={14} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>{plan ? 'Edit' : 'Add plan'}</Text>
                      </TouchableOpacity>
                    </View>
                    {loaded === 'unavailable' ? (
                      <Text style={styles.caseEmptyNote}>Benefits need a connection. Pull to refresh once you are back online.</Text>
                    ) : !loaded ? (
                      <Text style={styles.caseEmptyNote}>Benefits are still loading.</Text>
                    ) : null}
                    {plan && (plan.carrier || plan.planName || plan.memberIdLast4) ? (
                      <View style={styles.businessDetailRow}>
                        <View style={styles.businessDetailMetric}>
                          <Text style={styles.infoLabel}>PLAN</Text>
                          <Text style={styles.businessDetailValue}>{planLabel(plan) || 'Not set'}</Text>
                        </View>
                        <View style={styles.businessDetailMetric}>
                          <Text style={styles.infoLabel}>MEMBER ID</Text>
                          <Text style={styles.businessDetailValue}>{plan.memberIdLast4 ? `ending ${plan.memberIdLast4}` : '—'}</Text>
                        </View>
                        <View style={styles.businessDetailMetric}>
                          <Text style={styles.infoLabel}>SUBSCRIBER</Text>
                          <Text style={styles.businessDetailValue}>{subscriberRelationshipLabel(plan.subscriberRelationship)}</Text>
                        </View>
                      </View>
                    ) : loaded === 'remote' ? (
                      <Text style={styles.caseEmptyNote}>No plan on file yet. Add the carrier and plan so VOB requests go out with the right details.</Text>
                    ) : null}
                    <View style={[styles.caseSectionHeader, { marginTop: 12 }]}>
                      <Text style={styles.infoLabel}>VOB REQUESTS</Text>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Request a verification of benefits for ${record.title}`}
                        onPress={() => openVobRequest(record)}
                        style={styles.caseSectionAction}
                      >
                        <AppIcon name="shield-checkmark-outline" size={14} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Request VOB</Text>
                      </TouchableOpacity>
                    </View>
                    {requests.length ? requests.map((request) => {
                      const tone = request.status === 'in_network' ? { bg: COLORS.mintPale, fg: COLORS.forest }
                        : request.status === 'out_of_network' ? { bg: '#FFF3E8', fg: COLORS.coral }
                          : request.status === 'not_accepted' ? { bg: '#F3F3EF', fg: COLORS.inkSoft }
                            : { bg: '#EEF3FB', fg: COLORS.blue };
                      const meta = [
                        `asked ${shortDate(localDayOf(request.requestedAt))}`,
                        request.answeredAt ? `answered ${shortDate(localDayOf(request.answeredAt))}${request.answeredBy ? ` by ${request.answeredBy}` : ''}` : '',
                        request.quotedOutOfPocket != null ? `about ${formatMoney(request.quotedOutOfPocket)} out of pocket` : '',
                      ].filter(Boolean).join(' · ');
                      return (
                        <TouchableOpacity key={request.id} accessibilityRole="button" accessibilityLabel={`${request.programName}: ${vobStatusLabel(request.status)}. Tap to record the answer.`} onPress={() => openVobAnswer(request)} style={styles.caseNextStepRow}>
                          <View style={[styles.followUpIcon, { width: 30, height: 30 }]}><AppIcon name="shield-checkmark-outline" size={15} color={tone.fg} /></View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.touchLogTitle}>{request.programName}</Text>
                            <Text style={styles.touchLogNote}>{meta}</Text>
                            {request.note ? <Text numberOfLines={2} style={styles.touchLogNote}>{request.note}</Text> : null}
                          </View>
                          <View style={[styles.caseChip, { backgroundColor: tone.bg }]}><Text style={[styles.caseChipText, { color: tone.fg }]}>{vobStatusLabel(request.status)}</Text></View>
                        </TouchableOpacity>
                      );
                    }) : loaded === 'remote' ? (
                      <Text style={styles.caseEmptyNote}>No VOB requested yet. One tap asks a program and puts a reminder on Today for the next business day.</Text>
                    ) : null}
                    {loaded === 'remote' ? (
                      <FamilyCostPanel
                        plan={plan}
                        requests={requests}
                        partners={partners}
                        insurance={linkedMatch?.insurance || plan?.carrier || ''}
                        assignedPartnerId={linkedMatch?.assignedPartnerId}
                        days={costDaysByCase[record.id] ?? DEFAULT_STAY_DAYS}
                        onDaysChange={(days) => setCostDaysByCase((current) => ({ ...current, [record.id]: days }))}
                        costsAvailable={benefitCostsAvailable}
                      />
                    ) : null}
                    <Text style={styles.casePaymentHint}>Network status on partners and match results is what each program reports about itself. An answer recorded here is what the carrier said for this family only; it never changes the partner's listing.</Text>
                  </View>
                );
              })()}

              <CaseIntegrationPanel record={record} integrations={businessData.integrations} onChanged={refreshBusiness} />

              <View style={[styles.infoCard, { marginTop: 12 }]}>
                <Text style={styles.infoTitle}>Summary</Text>
                <TextInput
                  key={`${record.id}:${record.summary}`}
                  defaultValue={record.summary}
                  onChangeText={(text) => notePendingCaseField(record.id, 'summary', text)}
                  onEndEditing={() => {
                    const text = takePendingCaseField(record.id, 'summary');
                    if (text !== undefined) commitCaseSummary(record, text);
                  }}
                  placeholder="The situation in a few lines — who, what, where things stand."
                  placeholderTextColor="#99A6A1"
                  multiline
                  style={[styles.formInput, styles.multilineInput, { minHeight: 70 }]}
                />
              </View>

              {/* Contacts */}
              <View style={styles.caseSectionHeader}>
                <View>
                  <Text style={styles.infoTitleStandalone}>Contacts</Text>
                  <Text style={styles.caseSectionHint}>Tap a contact or Edit to change name, phone, or email.</Text>
                </View>
                <TouchableOpacity onPress={() => setCaseContactForm(makeEmptyCaseContactForm())} style={styles.caseSectionAction}>
                  <AppIcon name="add" size={15} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Add</Text>
                </TouchableOpacity>
              </View>
              {caseContacts.length ? (
                <View style={styles.followUpCard}>
                  {caseContacts.map((contact, index) => (
                    <View key={contact.id} style={[styles.caseContactRow, index === caseContacts.length - 1 && { borderBottomWidth: 0 }]}>
                      <View style={{ flex: 1 }}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Edit contact information for ${contact.name}`}
                          onPress={() => setCaseContactForm({ id: contact.id, name: contact.name, relationship: contact.relationship, phone: contact.phone, email: contact.email, note: contact.note, isPrimary: contact.isPrimary })}
                          style={styles.caseContactEditTarget}
                        >
                          <View style={styles.caseContactNameLine}>
                            <Text style={styles.caseContactName}>{contact.name}</Text>
                            {contact.isPrimary ? <View style={[styles.caseChip, { backgroundColor: COLORS.mint }]}><Text style={[styles.caseChipText, { color: COLORS.forest }]}>primary</Text></View> : null}
                            <AppIcon name="create-outline" size={15} color={COLORS.gray} />
                          </View>
                          <Text style={styles.caseContactMeta}>{[contact.relationship, contact.phone, contact.email].filter(Boolean).join(' · ') || 'No details yet'}</Text>
                        </TouchableOpacity>
                        <View style={styles.caseContactActions}>
                          <TouchableOpacity accessibilityLabel={`Call ${contact.name}`} onPress={() => contactAction(contact, 'call')} style={styles.caseContactAction}><AppIcon name="call" size={15} color={COLORS.forest} /><Text style={styles.caseContactActionText}>Call</Text></TouchableOpacity>
                          <TouchableOpacity accessibilityLabel={`Text ${contact.name}`} onPress={() => contactAction(contact, 'text')} style={styles.caseContactAction}><AppIcon name="chatbubble" size={14} color={COLORS.forest} /><Text style={styles.caseContactActionText}>Text</Text></TouchableOpacity>
                          <TouchableOpacity accessibilityLabel={`Email ${contact.name}`} onPress={() => contactAction(contact, 'email')} style={styles.caseContactAction}><AppIcon name="mail" size={15} color={COLORS.forest} /><Text style={styles.caseContactActionText}>Email</Text></TouchableOpacity>
                          <TouchableOpacity accessibilityLabel={`Draft a follow-up to ${contact.name}`} onPress={() => openOutreachForCase(record, 'case', undefined, contact.id)} style={styles.caseContactAction}><AppIcon name="sparkles" size={14} color={COLORS.forest} /><Text style={styles.caseContactActionText}>Follow up</Text></TouchableOpacity>
                          <TouchableOpacity accessibilityLabel={`Edit ${contact.name}`} onPress={() => setCaseContactForm({ id: contact.id, name: contact.name, relationship: contact.relationship, phone: contact.phone, email: contact.email, note: contact.note, isPrimary: contact.isPrimary })} style={styles.caseContactAction}><AppIcon name="create" size={14} color={COLORS.gray} /><Text style={[styles.caseContactActionText, { color: COLORS.gray }]}>Edit</Text></TouchableOpacity>
                          <TouchableOpacity accessibilityLabel={`Remove ${contact.name}`} onPress={() => removeCaseContact(contact)} style={styles.caseContactAction}><AppIcon name="trash" size={14} color={COLORS.coral} /></TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              ) : <Text style={styles.caseEmptyNote}>No contacts yet — add the mother, the stepdad, the referent. Calls, texts, and emails from here log straight to the timeline.</Text>}

              {/* Timeline */}
              <Text style={styles.infoTitleStandalone}>Timeline</Text>
              <View style={styles.caseComposer}>
                <View style={styles.caseComposerKinds}>
                  {(['note', 'call', 'text', 'email', 'meeting'] as CaseEventKind[]).map((kind) => (
                    <TouchableOpacity key={kind} accessibilityRole="button" accessibilityState={{ selected: timelineKind === kind }} onPress={() => setTimelineKind(kind)} style={[styles.caseKindPill, timelineKind === kind && styles.caseKindPillActive]}>
                      <AppIcon name={caseEventIcon(kind)} size={12} color={timelineKind === kind ? COLORS.white : COLORS.inkSoft} />
                      <Text style={[styles.caseKindPillText, timelineKind === kind && styles.caseKindPillTextActive]}>{kind}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={styles.caseComposerRow}>
                  <TextInput
                    value={timelineDraft}
                    onChangeText={setTimelineDraft}
                    placeholder="Quick note about this case…"
                    placeholderTextColor="#99A6A1"
                    style={[styles.formInput, { flex: 1, minHeight: 44 }]}
                  />
                  <TouchableOpacity accessibilityLabel="Add timeline entry" onPress={addTimelineEntry} style={[styles.caseComposerSend, !timelineDraft.trim() && { opacity: 0.45 }]} disabled={!timelineDraft.trim()}>
                    <AppIcon name="arrow-up" size={18} color={COLORS.white} />
                  </TouchableOpacity>
                </View>
              </View>
              {timeline.length ? (
                <View style={styles.followUpCard}>
                  {timeline.map((event, index) => {
                    const contact = event.contactId ? caseContacts.find((item) => item.id === event.contactId) : undefined;
                    return (
                      <View key={event.id} style={[styles.followUpRow, index === timeline.length - 1 && { borderBottomWidth: 0 }]}>
                        <View style={styles.touchLogIcon}><AppIcon name={caseEventIcon(event.kind)} size={14} color={COLORS.forest} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.touchLogTitle}>{event.body || event.kind.replace('_', ' ')}</Text>
                          <Text style={styles.touchLogNote}>{timelineMetaLine(event, contact?.name)}</Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : <Text style={styles.caseEmptyNote}>Nothing on the timeline yet — notes, calls, status changes, payments, documents, and referrals all land here automatically.</Text>}

              {/* Documents */}
              <View style={styles.caseSectionHeader}>
                <Text style={styles.infoTitleStandalone}>Documents</Text>
              </View>
              <View style={styles.caseDocAddRow}>
                <TextInput
                  value={docLabel}
                  onChangeText={setDocLabel}
                  placeholder="Label (e.g. Insurance card front)"
                  placeholderTextColor="#99A6A1"
                  style={[styles.formInput, { flex: 1, minHeight: 44 }]}
                />
                <TouchableOpacity accessibilityLabel="Add document from photos" onPress={pickCaseDocument} disabled={docUploading} style={[styles.caseComposerSend, docUploading && { opacity: 0.45 }]}>
                  <AppIcon name={docUploading ? 'hourglass' : 'image'} size={17} color={COLORS.white} />
                </TouchableOpacity>
              </View>
              <Text style={styles.casePaymentHint}>Photos only in v1 — stored in the private case-documents bucket, viewed through 60-second signed links. Never a public URL.</Text>
              {caseDocuments.length ? (
                <View style={styles.caseDocGrid}>
                  {caseDocuments.map((document) => (
                    <View key={document.id} style={styles.caseDocTile}>
                      <TouchableOpacity onPress={() => viewCaseDocument(document)} style={styles.caseDocTileBody}>
                        <AppIcon name={documentIcon(document.mimeType)} size={22} color={COLORS.forest} />
                        <Text numberOfLines={2} style={styles.caseDocLabel}>{document.label}</Text>
                        {document.sizeBytes ? <Text style={styles.caseDocSize}>{Math.max(1, Math.round(document.sizeBytes / 1024))} KB</Text> : null}
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityLabel={`Delete ${document.label}`} onPress={() => removeCaseDocument(document)} style={styles.caseDocDelete}>
                        <AppIcon name="trash" size={13} color={COLORS.coral} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : <Text style={styles.caseEmptyNote}>No documents yet — a photo of the insurance card is usually the first one.</Text>}

              {/* Linked business objects */}
              <Text style={styles.infoTitleStandalone}>Placement & referrals</Text>
              <View style={styles.followUpCard}>
                {linkedMatch ? (
                  <TouchableOpacity onPress={() => { loadReferralMatch(linkedMatch); setTab('match'); closeCase(); }} style={styles.caseLinkedRow}>
                    <View style={styles.touchLogIcon}><AppIcon name="sparkles" size={14} color={COLORS.forest} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.touchLogTitle}>Match profile: {linkedMatch.clientLabel}</Text>
                      <Text style={styles.touchLogNote}>{linkedMatch.status}{linkedMatch.assignedPartnerId ? ` · ${partners.find((item) => item.id === linkedMatch.assignedPartnerId)?.organization || ''}` : ''}</Text>
                    </View>
                    <Text style={styles.caseOpenInMatch}>Open in Match</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity onPress={() => startMatchForCase(record)} style={styles.caseLinkedRow}>
                    <View style={styles.touchLogIcon}><AppIcon name="sparkles-outline" size={14} color={COLORS.forest} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.touchLogTitle}>Find placement</Text>
                      <Text style={styles.touchLogNote}>Start a match profile pre-filled from this case — packet sends will link back here.</Text>
                    </View>
                    <AppIcon name="chevron-forward" size={15} color={COLORS.gray} />
                  </TouchableOpacity>
                )}
                {linkedReferrals.map((referral) => {
                  const partner = partners.find((item) => item.id === referral.partnerId);
                  return (
                    <View key={referral.id} style={styles.caseLinkedRow}>
                      <View style={styles.touchLogIcon}><AppIcon name="paper-plane" size={14} color={COLORS.blue} /></View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.touchLogTitle}>{referral.direction} referral · {referral.clientLabel}</Text>
                        <Text style={styles.touchLogNote}>{partner ? `${partner.organization} · ` : ''}{referral.outcome} · {shortDate(referral.date)}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
          {outreach?.origin === 'case' ? OutreachSheetView() : null}
        </SafeAreaView>
      </Modal>
    );
  }

  function NewCaseModal() {
    return (
      <Modal visible={showNewCase} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeNewCaseForm}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close new case form" onPress={closeNewCaseForm} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>New case</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={caseFormRetry?.retryable ? 'Retry saving case' : 'Save case'} style={styles.modalHeaderAction} onPress={saveNewCase}><Text style={styles.saveText}>{caseFormRetry?.retryable ? 'Retry' : 'Save'}</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              {caseFormRetry ? (
                <View accessibilityRole="alert" style={[styles.refreshNotice, styles.rejectedNotice]}>
                  <AppIcon name="alert-circle-outline" size={15} color={COLORS.coral} />
                  <Text style={styles.refreshNoticeText}>{caseFormRetry.message}</Text>
                </View>
              ) : null}
              <Text style={styles.formIntro}>One family, one file. Everything else — more contacts, notes, documents, payments — gets added from the case file itself.</Text>
              <FormField label="CASE TITLE *" value={caseForm.title} onChangeText={(title) => setCaseForm((current) => ({ ...current, title }))} placeholder="Henderson family — son Jake, 24" />
              <DropdownField
                label="STATUS"
                value={caseForm.status}
                icon="flag-outline"
                onChange={(status) => setCaseForm((current) => ({ ...current, status: status as CaseStatus }))}
                options={CASE_STATUSES.map((status) => ({ label: status, value: status }))}
              />
              <DropdownField
                label="LEAD SOURCE"
                value={caseForm.leadSource}
                icon="trending-up-outline"
                onChange={(leadSource) => setCaseForm((current) => ({ ...current, leadSource }))}
                options={LEAD_SOURCES.map((source) => ({ label: source, value: source }))}
              />
              <FormField label="SOURCE DETAIL (OPTIONAL)" value={caseForm.leadSourceDetail} onChangeText={(leadSourceDetail) => setCaseForm((current) => ({ ...current, leadSourceDetail }))} placeholder="Person, organization, campaign, or event" />
              <FormField label="SUMMARY (OPTIONAL)" value={caseForm.summary} onChangeText={(summary) => setCaseForm((current) => ({ ...current, summary }))} placeholder="The situation in a few lines" multiline />
              <Text style={styles.fieldLabel}>PRIMARY CONTACT</Text>
              <FormField label="NAME" value={caseForm.contactName} onChangeText={(contactName) => setCaseForm((current) => ({ ...current, contactName }))} placeholder="Mom, dad, referent…" />
              <FormField label="RELATIONSHIP" value={caseForm.contactRelationship} onChangeText={(contactRelationship) => setCaseForm((current) => ({ ...current, contactRelationship }))} placeholder="mother, stepdad, referent" />
              <FormField label="PHONE" value={caseForm.contactPhone} onChangeText={(contactPhone) => setCaseForm((current) => ({ ...current, contactPhone }))} placeholder="(541) 555-0142" keyboardType="phone-pad" />
              <FormField label="EMAIL" value={caseForm.contactEmail} onChangeText={(contactEmail) => setCaseForm((current) => ({ ...current, contactEmail }))} placeholder="name@email.com" keyboardType="email-address" />
              <TouchableOpacity style={styles.primaryButton} onPress={saveNewCase}><Text style={styles.primaryButtonText}>{caseFormRetry?.retryable ? 'Retry creating case file' : 'Create case file'}</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function EditCaseModal() {
    if (!caseEditForm || !activeCase) return null;
    const close = () => setCaseEditForm(null);
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close edit case form" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Edit case</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={saveCaseDetails}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>Update the case name or summary. Contact names, phones, and emails can be edited from the Contacts section.</Text>
              <FormField label="CASE NAME *" value={caseEditForm.title} onChangeText={(title) => setCaseEditForm((current) => (current ? { ...current, title } : current))} placeholder="Henderson family — son Jake, 24" />
              <FormField label="SUMMARY" value={caseEditForm.summary} onChangeText={(summary) => setCaseEditForm((current) => (current ? { ...current, summary } : current))} placeholder="The situation in a few lines" multiline />
              <TouchableOpacity style={styles.primaryButton} onPress={saveCaseDetails}><Text style={styles.primaryButtonText}>Save case changes</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function CaseBusinessDetailsModal() {
    if (!caseBusinessForm || !activeCase) return null;
    const close = () => setCaseBusinessForm(null);
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close business details form" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Business details</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={saveCaseBusinessDetails}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>Attribution and loss reasons feed the Business dashboard. Keep PHI out of these reporting fields.</Text>
              <DropdownField
                label="LEAD SOURCE"
                value={caseBusinessForm.leadSource}
                icon="trending-up-outline"
                onChange={(leadSource) => setCaseBusinessForm((current) => current ? { ...current, leadSource } : current)}
                options={LEAD_SOURCES.map((source) => ({ label: source, value: source }))}
              />
              <FormField label="SOURCE DETAIL" value={caseBusinessForm.leadSourceDetail} onChangeText={(leadSourceDetail) => setCaseBusinessForm((current) => current ? { ...current, leadSourceDetail } : current)} placeholder="Specific person, organization, campaign, or event" />
              <FormField label="LOST REASON" value={caseBusinessForm.lostReason} onChangeText={(lostReason) => setCaseBusinessForm((current) => current ? { ...current, lostReason } : current)} placeholder="No response, price, chose another provider…" multiline />
              <TouchableOpacity style={styles.primaryButton} onPress={saveCaseBusinessDetails}><Text style={styles.primaryButtonText}>Save business details</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function AddCasePaymentModal() {
    if (!casePaymentForm || !activeCase) return null;
    const close = () => setCasePaymentForm(null);
    const amount = parseWholeDollars(casePaymentForm.amount) || 0;
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close payment form" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Add payment</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={addCasePayment}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>Record each new coaching session or installment separately so the case timeline and total revenue stay current.</Text>
              <View style={styles.paymentTotalCard}>
                <Text style={styles.infoLabel}>CURRENTLY PAID</Text>
                <Text style={styles.paymentTotalValue}>{formatMoney(activeCase.paidAmount)}</Text>
                {amount > 0 ? <Text style={styles.paymentTotalPreview}>New total: {formatMoney(activeCase.paidAmount + amount)}</Text> : null}
              </View>
              <FormField label="PAYMENT AMOUNT *" value={casePaymentForm.amount} onChangeText={(amountText) => setCasePaymentForm((current) => (current ? { ...current, amount: amountText.replace(/[^\d.,$]/g, '') } : current))} placeholder="$150" keyboardType="number-pad" />
              <FormField label="WHAT WAS THIS FOR? (OPTIONAL)" value={casePaymentForm.note} onChangeText={(note) => setCasePaymentForm((current) => (current ? { ...current, note } : current))} placeholder="Coaching session 2, second installment…" />
              <TouchableOpacity style={styles.primaryButton} onPress={addCasePayment}><Text style={styles.primaryButtonText}>Add {amount > 0 ? formatMoney(amount) : 'payment'}</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function CaseContactModal() {
    if (!caseContactForm) return null;
    const isEditing = Boolean(caseContactForm.id);
    const close = () => setCaseContactForm(null);
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close contact form" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>{isEditing ? 'Edit contact' : 'Add contact'}</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={saveCaseContact}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <FormField label="NAME *" value={caseContactForm.name} onChangeText={(name) => setCaseContactForm((current) => (current ? { ...current, name } : current))} placeholder="Contact name" />
              <FormField label="RELATIONSHIP" value={caseContactForm.relationship} onChangeText={(relationship) => setCaseContactForm((current) => (current ? { ...current, relationship } : current))} placeholder="mother, stepdad, subject, referent" />
              <FormField label="PHONE" value={caseContactForm.phone} onChangeText={(phone) => setCaseContactForm((current) => (current ? { ...current, phone } : current))} placeholder="(541) 555-0142" keyboardType="phone-pad" />
              <FormField label="EMAIL" value={caseContactForm.email} onChangeText={(email) => setCaseContactForm((current) => (current ? { ...current, email } : current))} placeholder="name@email.com" keyboardType="email-address" />
              <FormField label="NOTE (OPTIONAL)" value={caseContactForm.note} onChangeText={(note) => setCaseContactForm((current) => (current ? { ...current, note } : current))} placeholder="Best times to call, who to loop in…" multiline />
              <TouchableOpacity
                accessibilityRole="checkbox"
                accessibilityState={{ checked: caseContactForm.isPrimary }}
                onPress={() => setCaseContactForm((current) => (current ? { ...current, isPrimary: !current.isPrimary } : current))}
                style={[styles.networkPreferenceOption, caseContactForm.isPrimary && styles.networkPreferenceOptionSelected, { marginBottom: 18 }]}
              >
                <AppIcon name={caseContactForm.isPrimary ? 'checkbox' : 'square-outline'} size={21} color={caseContactForm.isPrimary ? COLORS.forest : COLORS.gray} />
                <Text style={[styles.networkPreferenceText, caseContactForm.isPrimary && styles.networkPreferenceTextSelected]}>Primary contact — replaces any current primary</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryButton} onPress={saveCaseContact}><Text style={styles.primaryButtonText}>{isEditing ? 'Update contact' : 'Save contact'}</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  // Skippable quick note after a one-tap call/text/email action.
  function QuickNoteModal() {
    if (!quickNoteContact) return null;
    const { contact, kind } = quickNoteContact;
    const skip = () => { setQuickNoteContact(null); setQuickNoteText(''); };
    return (
      <Modal visible transparent animationType="fade" onRequestClose={skip}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.dropdownOverlay} onPress={skip}>
            <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
              <View style={styles.dropdownSheetHandle} />
              <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
                <View style={styles.prePromptIcon}><AppIcon name={caseEventIcon(kind)} size={24} color={COLORS.forest} /></View>
                <Text style={styles.prePromptTitle}>Add a note about this {kind}?</Text>
                <TextInput
                  value={quickNoteText}
                  onChangeText={setQuickNoteText}
                  placeholder={`What came out of the ${kind} with ${contact.name}?`}
                  placeholderTextColor="#99A6A1"
                  multiline
                  style={[styles.formInput, styles.multilineInput, { minHeight: 80 }]}
                />
                <TouchableOpacity style={styles.primaryButton} onPress={saveQuickNote}><Text style={styles.primaryButtonText}>Save note</Text></TouchableOpacity>
                <TouchableOpacity onPress={skip} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Skip</Text></TouchableOpacity>
              </ScrollView>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  // In-app viewer for image documents (signed URL, 60s expiry).
  function DocViewModal() {
    if (!docView) return null;
    return (
      <Modal visible transparent animationType="fade" onRequestClose={() => setDocView(null)}>
        <Pressable style={styles.docViewOverlay} onPress={() => setDocView(null)}>
          <View style={styles.docViewHeader}>
            <Text style={styles.docViewTitle} numberOfLines={1}>{docView.label}</Text>
            <TouchableOpacity accessibilityLabel="Close document" onPress={() => setDocView(null)} style={styles.closeButton}><AppIcon name="close" size={24} color={COLORS.white} /></TouchableOpacity>
          </View>
          <Image source={{ uri: docView.url }} style={styles.docViewImage} resizeMode="contain" />
        </Pressable>
      </Modal>
    );
  }

  function PartnerDetailModal() {
    if (!selectedPartner) return null;
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSelectedPartner(null)}>
        <SafeAreaView style={styles.modalPage}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close partner profile" onPress={() => setSelectedPartner(null)} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Partner profile</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={selectedPartner.favorite ? 'Remove partner from favorites' : 'Add partner to favorites'} accessibilityState={{ selected: selectedPartner.favorite }} onPress={() => toggleFavorite(selectedPartner.id)} style={styles.closeButton}><AppIcon name={selectedPartner.favorite ? 'heart' : 'heart-outline'} size={21} color={selectedPartner.favorite ? COLORS.coral : COLORS.ink} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <View style={styles.profileHero}>
              <Initials name={selectedPartner.organization} size={68} />
              <Text style={styles.profileOrg}>{selectedPartner.organization}</Text>
              <Text style={styles.profileName}>{selectedPartner.name}</Text>
              <View style={styles.profileMeta}><View style={[styles.typeBadge, styles.partnerTypeBadge]}><Text numberOfLines={2} style={styles.typeBadgeText}>{partnerTypeLabel(selectedPartner)}</Text></View><Text style={styles.metaText}>{selectedPartner.city}, {selectedPartner.state}</Text></View>
            </View>

            <View style={styles.profileActions}>
              <TouchableOpacity style={styles.profileAction} onPress={() => { if (!selectedPartner.phone) Alert.alert('No phone on file', 'Add a phone number in Edit.'); else if (IS_WEB) Alert.alert(`Call ${selectedPartner.organization}`, `${selectedPartner.phone}\n\nA browser can't place calls. Use your phone.`); else Linking.openURL(`tel:${selectedPartner.phone.replace(/[^\d+]/g, '')}`).catch(() => Alert.alert('Unable to call', 'This device cannot place calls.')); }}><AppIcon name="call" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Call</Text></TouchableOpacity>
              <TouchableOpacity style={styles.profileAction} onPress={() => { if (selectedPartner.email) Linking.openURL(`mailto:${selectedPartner.email}`).catch(() => Alert.alert('Unable to email', 'Set up a mail account on this device to send email.')); else Alert.alert('No email on file', 'Add an email address in Edit.'); }}><AppIcon name="mail" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Email</Text></TouchableOpacity>
              <TouchableOpacity style={styles.profileAction} onPress={() => openReferral('Outbound', selectedPartner.id)}><AppIcon name="paper-plane" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Refer</Text></TouchableOpacity>
              <TouchableOpacity accessibilityLabel={`Draft a follow-up to ${selectedPartner.organization || selectedPartner.name}`} style={styles.profileAction} onPress={() => openOutreachForPartner(selectedPartner, 'partner')}><AppIcon name="sparkles" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Follow up</Text></TouchableOpacity>
              <TouchableOpacity style={styles.profileAction} onPress={() => openTouchLogger(selectedPartner)}><AppIcon name="chatbox-ellipses" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Log touch</Text></TouchableOpacity>
              <TouchableOpacity style={styles.profileAction} onPress={() => sharePartner(selectedPartner)}><AppIcon name="share-social" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Share</Text></TouchableOpacity>
              <TouchableOpacity style={styles.profileAction} onPress={() => openEditPartner(selectedPartner)}><AppIcon name="create" size={20} color={COLORS.forest} /><Text style={styles.profileActionText}>Edit</Text></TouchableOpacity>
            </View>

            <View style={styles.profileBalanceCard}>
              <View><Text style={styles.fieldLabel}>REFERRAL ACTIVITY</Text><Text style={styles.profileBalanceTitle}>{lastReferralByPartner[selectedPartner.id] ? `Last referral ${shortDate(lastReferralByPartner[selectedPartner.id])}` : 'No referrals yet'}</Text></View>
              <View style={styles.profileCounts}><Text style={styles.profileCount}><Text style={{ color: COLORS.forest }}>{selectedPartner.inbound}</Text> received</Text><Text style={styles.profileCount}><Text style={{ color: COLORS.blue }}>{selectedPartner.outbound}</Text> sent</Text></View>
            </View>
            {hasFinancialRelationship(selectedPartner) ? (
              <View style={[styles.infoCard, { marginBottom: 12 }]}>
                <Text style={styles.infoTitle}>Disclosed relationship</Text>
                <View style={[styles.infoLine, { borderBottomWidth: 0 }]}>
                  <AppIcon name="information-circle-outline" size={18} color={COLORS.coral} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.infoValue}>{financialRelationshipLabel(selectedPartner.financialRelationship)}{selectedPartner.financialRelationshipNote ? ` · ${selectedPartner.financialRelationshipNote}` : ''}</Text>
                    <Text style={styles.infoLabel}>Shown to families in every packet. Never part of the ranking.</Text>
                  </View>
                </View>
              </View>
            ) : null}

            {(() => {
              // Live from the linked directory listing; programs only.
              const status = selectedPartner.globalPartnerId ? listingBeds[selectedPartner.globalPartnerId] : undefined;
              if (!status?.program) return null;
              const line = bedsLine(status);
              const cadence = bedsCadenceLine(status);
              const contact = [status.admissionsContactName, status.admissionsContactPhone].filter(Boolean).join(' · ');
              return (
                <View style={[styles.infoCard, { marginBottom: 12 }]}>
                  <Text style={styles.infoTitle}>Beds today</Text>
                  <View style={[styles.infoLine, { borderBottomWidth: 0 }]}>
                    <AppIcon name="information-circle-outline" size={18} color={COLORS.gray} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.infoValue}>{line ? line.replace('Beds today: ', '') : 'Not confirmed yet'}</Text>
                      {cadence ? <Text style={styles.infoLabel}>{cadence}</Text> : null}
                      {contact ? <Text style={styles.infoLabel}>Admissions: {contact}</Text> : null}
                      <Text style={styles.infoLabel}>Confirmed by the program in its directory listing. A count older than seven days reads as Unconfirmed.</Text>
                    </View>
                  </View>
                </View>
              );
            })()}
            <CredentialsCard
              key={selectedPartner.id}
              program={credentialProgramForPartner(selectedPartner)}
              state={credentialIndex.state}
              today={todayStamp}
              whoLabel={(userId) => (!userId ? '' : userId === activeUserId.toLowerCase() ? 'you' : memberDisplayName(members, userId))}
              onChanged={credentialIndex.reload}
              canEditListing={credentialIndex.isPlatformAdmin}
            />
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Staying in touch</Text>
              <View style={styles.infoLine}><AppIcon name="calendar-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Cadence</Text><Text style={styles.infoValue}>{selectedPartner.touchCadenceDays ? `Every ${selectedPartner.touchCadenceDays} days` : 'No cadence set'}</Text></View></View>
              <View style={styles.infoLine}><AppIcon name="time-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Last contact</Text><Text style={styles.infoValue}>{selectedPartner.lastContact ? shortDate(selectedPartner.lastContact) : 'Not recorded'}</Text></View></View>
              {(() => {
                const nextStep = outreachTimeline(partnerTarget(selectedPartner), followUps, [], [])
                  .find((entry): entry is Extract<typeof entry, { kind: 'next' }> => entry.kind === 'next');
                return (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={nextStep ? `Next follow-up ${describeDue(nextStep.followUp.dueOn, nextStep.followUp.dueTime, new Date())}. Draft it now.` : 'No follow-up scheduled. Draft one now.'}
                    onPress={() => openOutreachForPartner(selectedPartner, 'partner')}
                    style={[styles.infoLine, { borderBottomWidth: 0 }]}
                  >
                    <AppIcon name="sparkles-outline" size={18} color={COLORS.gray} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.infoLabel}>Next follow-up</Text>
                      <Text style={styles.infoValue}>{nextStep ? describeDue(nextStep.followUp.dueOn, nextStep.followUp.dueTime, new Date()) : 'None scheduled'}</Text>
                    </View>
                    <AppIcon name="chevron-forward" size={15} color={COLORS.gray} />
                  </TouchableOpacity>
                );
              })()}
            </View>
            {(() => {
              // Track record from the partner_scorecard view — hidden until
              // the partner has actually received at least one referral.
              const scorecard = scorecards[selectedPartner.id];
              if (!scorecard || scorecard.referralsSent === 0) return null;
              // Outcomes loop: what the check-ins have recorded for this
              // program. Plain counts and rates for this workspace only —
              // never a ranking, never per person.
              const outOfNetwork = billsOutOfNetwork(selectedPartner);
              const details = [
                scorecard.decidedPlacements ? `${formatRate(scorecard.completionRate ?? null)} completed the program (${scorecard.completed ?? 0} of ${scorecard.decidedPlacements} decided)` : null,
                scorecard.medianDaysToAdmit != null ? `Typically ${formatDays(scorecard.medianDaysToAdmit)} from referral to admission` : null,
                scorecard.stillEnrolled ? `${scorecard.stillEnrolled} still enrolled` : null,
                outOfNetwork ? 'Bills some carriers out-of-network (from the directory listing)' : null,
              ].filter((line): line is string => Boolean(line));
              return (
                <View style={[styles.infoCard, { marginTop: 12 }]}>
                  <Text style={styles.infoTitle}>Track record</Text>
                  <View style={[styles.infoLine, { borderBottomWidth: 0 }]}>
                    <AppIcon name="ribbon-outline" size={18} color={COLORS.gray} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.infoValue}>
                        {scorecard.referralsSent} sent · {scorecard.admits} admitted{scorecard.avgFamilyExperience != null ? ` · ${scorecard.avgFamilyExperience}★ family experience` : ''}
                      </Text>
                      {details.map((line) => <Text key={line} style={styles.todayRowMeta}>{line}</Text>)}
                    </View>
                  </View>
                </View>
              );
            })()}
            {(() => {
              const partnerTouches = touches.filter((touch) => touch.partnerId === selectedPartner.id).slice(0, 5);
              return partnerTouches.length ? (
                <View style={styles.touchLogList}>
                  {partnerTouches.map((touch) => (
                    <View key={touch.id} style={styles.touchLogRow}>
                      <View style={styles.touchLogIcon}><AppIcon name={touch.kind === 'call' ? 'call' : touch.kind === 'text' ? 'chatbubble' : touch.kind === 'email' ? 'mail' : touch.kind === 'meeting' ? 'people' : 'ellipsis-horizontal'} size={14} color={COLORS.forest} /></View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.touchLogTitle}>{touch.kind.charAt(0).toUpperCase() + touch.kind.slice(1)}</Text>
                        {touch.note ? <Text numberOfLines={1} style={styles.touchLogNote}>{touch.note}</Text> : null}
                      </View>
                      <Text style={styles.touchLogDate}>{shortDate(localDayOf(touch.occurredAt))}</Text>
                    </View>
                  ))}
                </View>
              ) : null;
            })()}

            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Placement details</Text>
              <View style={styles.infoLine}><AppIcon name="wallet-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>{directoryCostLabel(typesForPartner(selectedPartner))}</Text><Text style={styles.infoValue}>{knownMonthlyCostForPartner(selectedPartner) == null ? 'Not on file' : formatMoney(monthlyCostForPartner(selectedPartner))}</Text></View></View>
              <View style={styles.infoLine}><AppIcon name="shield-checkmark-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Insurance (per program)</Text><Text style={styles.infoValue}>{selectedPartner.insurance.filter((plan) => plan !== PRIVATE_PAY_ONLY).map((plan) => `${plan} (${networkCapabilitiesForPartner(selectedPartner, plan).map((status) => status === 'In-network' ? 'IN' : 'OON').join(' + ')})`).join(' · ') || (selectedPartner.insurance.includes(PRIVATE_PAY_ONLY) ? 'Private pay only' : 'Not recorded')}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel={`Request a verification of benefits from ${selectedPartner.organization}`} onPress={() => quickRequestVob(selectedPartner, activeCaseId || undefined)} style={[styles.caseSectionAction, { alignSelf: 'flex-start', marginTop: 6 }]}><AppIcon name="shield-checkmark-outline" size={14} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Request VOB</Text></TouchableOpacity></View></View>
              <View style={styles.infoLine}><AppIcon name="location-outline" size={18} color={COLORS.gray} /><View style={{ flex: 1 }}><Text style={styles.infoLabel}>Service area</Text><Text style={styles.infoValue}>{selectedPartner.regions.join(' · ')}</Text></View></View>
            </View>

            <Text style={styles.infoTitleStandalone}>Therapeutic specialties</Text>
            <View style={styles.tagRow}>{selectedPartner.therapies.map((therapy) => <View key={therapy} style={styles.specialtyTag}><Text style={styles.specialtyText}>{therapy}</Text></View>)}</View>

            <Text style={styles.infoTitleStandalone}>Relationship notes</Text>
            <View style={styles.noteCard}><Text style={styles.noteText}>{selectedPartner.note || 'No notes yet.'}</Text></View>

            <Text style={styles.infoTitleStandalone}>Shared directory</Text>
            {(() => {
              // Linked to a listing: imported, already approved, or waiting for review.
              if (selectedPartner.globalPartnerId) {
                const status = selectedPartner.globalListingStatus;
                return (
                  <View style={styles.noteCard}>
                    <View style={styles.directoryStatusRow}>
                      <View style={styles.typeBadge}><Text style={styles.typeBadgeText}>{status === 'pending' ? 'Pending review' : status === 'archived' ? 'Not currently listed' : 'In the shared directory'}</Text></View>
                    </View>
                    <Text style={styles.noteText}>
                      {status === 'pending'
                        ? 'ReferralFit is reviewing this listing. It will appear in the shared directory once it is approved, and it stays in your list either way.'
                        : status === 'archived'
                          ? 'This directory listing is not active right now. It stays in your list.'
                          : 'Other practices can find this listing in the Directory.'}
                    </Text>
                  </View>
                );
              }
              // The server checks the row's own types, so an untyped partner is not ready.
              const missing = directoryMissingFields({
                organization: selectedPartner.organization,
                name: selectedPartner.name,
                types: selectedPartner.types || [],
                city: selectedPartner.city,
                state: selectedPartner.state,
                phone: selectedPartner.phone,
                email: selectedPartner.email,
                website: selectedPartner.website,
                monthlyCost: monthlyCostForPartner(selectedPartner),
                insurance: selectedPartner.insurance,
                insuranceNetworks: selectedPartner.insuranceNetworks,
              });
              const declined = Boolean(selectedPartner.directoryRejectedAt);
              return (
                <View style={styles.noteCard}>
                  {declined ? (
                    <>
                      <View style={styles.directoryStatusRow}>
                        <View style={[styles.typeBadge, styles.directoryDeclinedBadge]}><Text style={[styles.typeBadgeText, styles.directoryDeclinedText]}>Not added to the directory</Text></View>
                      </View>
                      {selectedPartner.directoryReviewNote ? (
                        <Text style={styles.noteText}>Note from ReferralFit: {selectedPartner.directoryReviewNote}</Text>
                      ) : null}
                      <Text style={[styles.noteText, styles.directoryHint]}>It is still saved to your list. You can update it and submit it again. Your relationship notes stay private.</Text>
                    </>
                  ) : null}
                  {missing.length === 0 ? (
                    <>
                      {!declined ? <Text style={styles.noteText}>Saved to your list. ReferralFit reviews each submission before it appears in the shared directory. Your relationship notes stay private.</Text> : null}
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={declined ? 'Submit to directory again' : 'Submit to directory'}
                        accessibilityState={{ disabled: directorySubmitBusy, busy: directorySubmitBusy }}
                        disabled={directorySubmitBusy}
                        style={[styles.primaryButton, directorySubmitBusy && styles.directoryButtonBusy]}
                        onPress={() => { void submitPartnerForDirectory(selectedPartner); }}
                      >
                        {directorySubmitBusy ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.primaryButtonText}>{declined ? 'Submit again' : 'Submit to directory'}</Text>}
                      </TouchableOpacity>
                    </>
                  ) : (
                    <>
                      {!declined ? (
                        <View style={styles.directoryStatusRow}>
                          <View style={styles.typeBadge}><Text style={styles.typeBadgeText}>Saved to your list only</Text></View>
                        </View>
                      ) : null}
                      <Text style={[styles.noteText, declined && styles.directoryHint]}>
                        {directoryMissingFieldsMessage(missing)}
                      </Text>
                    </>
                  )}
                </View>
              );
            })()}

            <View style={styles.contactCard}>
              <View style={styles.contactLine}><AppIcon name="call-outline" size={17} color={COLORS.gray} /><Text style={styles.contactText}>{selectedPartner.phone || 'No phone recorded'}</Text></View>
              <View style={styles.contactLine}><AppIcon name="mail-outline" size={17} color={COLORS.gray} /><Text style={styles.contactText}>{selectedPartner.email || 'No email recorded'}</Text></View>
              <View style={styles.contactLine}><AppIcon name="globe-outline" size={17} color={COLORS.gray} /><Text style={styles.contactText}>{selectedPartner.website || 'No website recorded'}</Text></View>
            </View>
          </ScrollView>
          {outreach?.origin === 'partner' ? OutreachSheetView() : null}
          {/* Log touch opens over the profile (nested) so iOS can present it. */}
          {LogTouchModal()}
        </SafeAreaView>
      </Modal>
    );
  }

  // ─── Workspace directory profile ──────────────────────────────────────────

  async function openOrgProfileForm() {
    const userId = activeUserIdRef.current;
    // Same account in another workspace is a different listing.
    const generation = authGenerationRef.current;
    const workspaceVisit = workspaceVisitRef.current;
    const stillInWorkspace = () => activeUserIdRef.current === userId
      && authGenerationRef.current === generation && workspaceVisitRef.current === workspaceVisit;
    let existing: OrgDirectoryProfile | null = null;
    try {
      existing = (await fetchOrgDirectoryProfile()).profile;
    } catch (error) {
      if (stillInWorkspace()) Alert.alert('Could not load your profile', describeError(error));
      return;
    }
    if (!stillInWorkspace()) return;
    setOrgProfileExisting(existing);
    setOrgProfileForm(existing ? orgProfileFormFromListing(existing) : makeEmptyOrgProfileForm());
    setShowWorkspace(false);
    afterSheetCloses(() => setShowOrgProfile(true));
  }

  function closeOrgProfileForm() {
    setShowOrgProfile(false);
    afterSheetCloses(() => setShowWorkspace(true));
  }

  async function saveOrgProfile() {
    if (orgProfileSaving) return;
    if (parseWholeDollars(orgProfileForm.monthlyCost) === undefined) {
      Alert.alert('Check the cost', WHOLE_DOLLARS_HINT);
      return;
    }
    if (!orgProfileForm.name.trim() || !orgProfileForm.organization.trim()) {
      Alert.alert('A little more detail', 'Add a contact name and your practice or program name first.');
      return;
    }
    if (!orgProfileForm.types.length) {
      Alert.alert('Choose a listing type', 'Select at least one level of care or provider type.');
      return;
    }
    const unclassifiedInsurance = orgProfileForm.insurance.find((plan) => !orgProfileForm.insuranceNetworks[plan]?.length);
    if (unclassifiedInsurance) {
      Alert.alert('Choose IN or OON', `Mark ${unclassifiedInsurance} as in-network, out-of-network, or both.`);
      return;
    }
    const userId = activeUserIdRef.current;
    setOrgProfileSaving(true);
    try {
      const result = await upsertOrgDirectoryProfile({
        name: orgProfileForm.name,
        organization: orgProfileForm.organization,
        types: orgProfileForm.types,
        city: orgProfileForm.city,
        state: orgProfileForm.state,
        regions: orgProfileExisting?.regions ?? [],
        phone: orgProfileForm.phone,
        email: orgProfileForm.email,
        website: orgProfileForm.website,
        monthlyCost: parseWholeDollars(orgProfileForm.monthlyCost) || 0,
        insurance: orgProfileForm.insurance,
        insuranceNetworks: orgProfileForm.insuranceNetworks,
        therapies: orgProfileForm.therapies,
        populations: orgProfileExisting?.populations?.length ? orgProfileExisting.populations : ['Adults'],
        levels: orgProfileForm.types,
        description: orgProfileForm.description,
      });
      if (activeUserIdRef.current !== userId) return;
      closeOrgProfileForm();
      // The alert waits for the form to finish closing, so iOS can show it.
      const say = (title: string, body: string) => afterSheetCloses(() => Alert.alert(title, body), { ifScreenBusy: 'ignore' });
      if (result.status === 'claim_requested') {
        say('We found an existing listing', result.message || 'A directory listing already matches your phone number or website. ReferralFit will review your request to manage it; nothing changes until then.');
      } else if (result.status === 'merged') {
        say('Profile merged', result.message || 'ReferralFit merged this profile into another directory listing. Contact ReferralFit to manage the combined listing.');
      } else if (result.status === 'conflict' || result.status === 'resubmitted_for_review') {
        say('Saved for review', result.message || 'Your profile is saved and waits for ReferralFit to review it before it appears in the directory.');
      } else if (result.status === 'updated_pending_review') {
        say('Saved — part of it is in review', result.message || 'Your other changes are live. The new name, phone number, or website matches another directory listing, so ReferralFit will review it first.');
      } else if (result.status === 'claimed') {
        say('Profile published', 'An existing listing for your practice is now yours. It is live, verified, and updated with what you entered.');
      } else {
        say('Profile published', result.status === 'created'
          ? 'Your verified profile is live in the Directory. Other practices can now find you and add you to their network.'
          : 'Your changes are live and your listing stays verified.');
      }
    } catch (error) {
      if (activeUserIdRef.current === userId) Alert.alert('Could not publish your profile', describeError(error));
    } finally {
      if (activeUserIdRef.current === userId) setOrgProfileSaving(false);
    }
  }

  function OrgProfileModal() {
    const isEditing = Boolean(orgProfileExisting);
    return (
      <Modal visible={showOrgProfile} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeOrgProfileForm}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close directory profile form" onPress={closeOrgProfileForm} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>{isEditing ? 'Edit your profile' : 'Your directory profile'}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: orgProfileSaving, busy: orgProfileSaving }} disabled={orgProfileSaving} style={styles.modalHeaderAction} onPress={() => { void saveOrgProfile(); }}><Text style={styles.saveText}>{isEditing ? 'Update' : 'Publish'}</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>{isEditing ? 'Your edits publish immediately and keep your listing verified.' : 'This is what other practices see in the Directory. It is public, verified, and yours to keep current.'}</Text>
              <FormField label="CONTACT NAME *" value={orgProfileForm.name} onChangeText={(name) => setOrgProfileForm((current) => ({ ...current, name }))} placeholder="Who should practices ask for?" />
              <FormField label="PRACTICE OR PROGRAM *" value={orgProfileForm.organization} onChangeText={(organization) => setOrgProfileForm((current) => ({ ...current, organization }))} placeholder="Program or practice" />
              <MultiSelectDropdown
                label="LISTING TYPES *"
                values={orgProfileForm.types}
                options={partnerTypes}
                icon="layers-outline"
                onChange={(types) => setOrgProfileForm((current) => ({ ...current, types: types as Partner['type'][] }))}
                emptyLabel="Select listing types"
                selectedNoun="types"
              />
              <View style={styles.formRow}><View style={{ flex: 2 }}><FormField label="CITY" value={orgProfileForm.city} onChangeText={(city) => setOrgProfileForm((current) => ({ ...current, city }))} placeholder="City" /></View><View style={{ flex: 1 }}><FormField label="STATE" value={orgProfileForm.state} onChangeText={(state) => setOrgProfileForm((current) => ({ ...current, state }))} placeholder="CA" /></View></View>
              <FormField label="PHONE" value={orgProfileForm.phone} onChangeText={(phone) => setOrgProfileForm((current) => ({ ...current, phone }))} placeholder="Phone number" keyboardType="phone-pad" />
              <FormField label="EMAIL" value={orgProfileForm.email} onChangeText={(email) => setOrgProfileForm((current) => ({ ...current, email }))} placeholder="name@practice.com" keyboardType="email-address" />
              <FormField label="WEBSITE" value={orgProfileForm.website} onChangeText={(website) => setOrgProfileForm((current) => ({ ...current, website }))} placeholder="https://practice.com" keyboardType="url" />
              <FormField label={directoryCostLabel(orgProfileForm.types).toUpperCase()} value={orgProfileForm.monthlyCost} onChangeText={(monthlyCost) => setOrgProfileForm((current) => ({ ...current, monthlyCost }))} placeholder={isIndividualProfessional(orgProfileForm.types) ? '$0' : '$0 per month'} keyboardType="number-pad" />
              <MultiSelectDropdown
                label="INSURANCES ACCEPTED"
                values={orgProfileForm.insurance}
                options={orgProfileInsuranceOptions}
                onChange={(insurance) => setOrgProfileForm((current) => ({
                  ...current,
                  insurance,
                  insuranceNetworks: Object.fromEntries(insurance.map((plan) => [plan, current.insuranceNetworks[plan]?.length ? current.insuranceNetworks[plan] : ['In-network']])),
                }))}
                icon="shield-checkmark-outline"
                emptyLabel="Select accepted insurance plans"
                selectedNoun="plans"
              />
              {orgProfileForm.insurance.map((plan) => (
                <View key={plan} style={styles.networkPlanRow}>
                  <Text style={styles.networkPlanName}>{plan}</Text>
                  {(['In-network', 'Out-of-network'] as InsuranceNetworkPreference[]).map((status) => {
                    const checked = orgProfileForm.insuranceNetworks[plan]?.includes(status) ?? false;
                    return (
                      <TouchableOpacity
                        key={status}
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${plan} ${status}`}
                        accessibilityState={{ checked }}
                        style={[styles.networkCheck, checked && styles.networkCheckActive]}
                        onPress={() => setOrgProfileForm((current) => {
                          const statuses = current.insuranceNetworks[plan] || [];
                          const nextStatuses = statuses.includes(status) ? statuses.filter((item) => item !== status) : [...statuses, status];
                          return { ...current, insuranceNetworks: { ...current.insuranceNetworks, [plan]: nextStatuses } };
                        })}
                      >
                        <AppIcon name={checked ? 'checkbox' : 'square-outline'} size={18} color={checked ? COLORS.forest : COLORS.gray} />
                        <Text style={[styles.networkCheckText, checked && styles.networkCheckTextActive]}>{status === 'In-network' ? 'IN' : 'OON'}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
              <MultiSelectDropdown
                label="THERAPEUTIC NEEDS SERVED"
                values={orgProfileForm.therapies}
                options={therapyOptions}
                onChange={(therapies) => setOrgProfileForm((current) => ({ ...current, therapies }))}
                icon="medkit-outline"
                emptyLabel="Select therapeutic needs"
              />
              <FormField label="PUBLIC DESCRIPTION" value={orgProfileForm.description} onChangeText={(description) => setOrgProfileForm((current) => ({ ...current, description }))} placeholder="Who you serve, how you work, and what makes a good referral" multiline />
              <Text style={styles.privacyHint}><AppIcon name="lock-closed" size={13} color={COLORS.gray} /> Everything here is public. Keep client details out of it.</Text>
              <TouchableOpacity style={styles.primaryButton} disabled={orgProfileSaving} onPress={() => { void saveOrgProfile(); }}>
                {orgProfileSaving ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.primaryButtonText}>{isEditing ? 'Update profile' : 'Publish verified profile'}</Text>}
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function AddPartnerModal() {
    const isEditing = Boolean(editingPartnerId);
    return (
      <Modal visible={showAddPartner} animationType="slide" presentationStyle="pageSheet" onRequestClose={closePartnerForm}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close partner form" onPress={closePartnerForm} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>{isEditing ? 'Edit partner' : 'Add a partner'}</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={savePartner}><Text style={styles.saveText}>{isEditing ? 'Update' : 'Save'}</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>{isEditing ? 'Update this record so future searches use the latest program details.' : 'Build a useful relationship record now. You can fill in more details as you learn them.'}</Text>
              <FormField label="CONTACT NAME *" value={partnerForm.name} onChangeText={(name) => setPartnerForm((current) => ({ ...current, name }))} placeholder="Contact name" />
              <FormField label="ORGANIZATION *" value={partnerForm.organization} onChangeText={(organization) => setPartnerForm((current) => ({ ...current, organization }))} placeholder="Program or practice" />
              <MultiSelectDropdown
                label="PARTNER TYPES *"
                values={partnerForm.types}
                options={partnerTypes}
                icon="layers-outline"
                onChange={(types) => setPartnerForm((current) => ({ ...current, types: types as Partner['type'][] }))}
                emptyLabel="Select partner types"
                selectedNoun="types"
              />
              <View style={styles.formRow}><View style={{ flex: 2 }}><FormField label="CITY" value={partnerForm.city} onChangeText={(city) => setPartnerForm((current) => ({ ...current, city }))} placeholder="City" /></View><View style={{ flex: 1 }}><FormField label="STATE" value={partnerForm.state} onChangeText={(state) => setPartnerForm((current) => ({ ...current, state }))} placeholder="CA" /></View></View>
              <FormField label="PHONE" value={partnerForm.phone} onChangeText={(phone) => setPartnerForm((current) => ({ ...current, phone }))} placeholder="Phone number" keyboardType="phone-pad" />
              <FormField label="EMAIL" value={partnerForm.email} onChangeText={(email) => setPartnerForm((current) => ({ ...current, email }))} placeholder="name@program.com" keyboardType="email-address" />
              <FormField label="WEBSITE" value={partnerForm.website} onChangeText={(website) => setPartnerForm((current) => ({ ...current, website }))} placeholder="https://program.com" keyboardType="url" />
              <FormField label={directoryCostLabel(partnerForm.types).toUpperCase()} value={partnerForm.monthlyCost} onChangeText={(monthlyCost) => setPartnerForm((current) => ({ ...current, monthlyCost }))} placeholder={isIndividualProfessional(partnerForm.types) ? '$0' : '$0 per month'} keyboardType="number-pad" />
              <MultiSelectDropdown
                label="INSURANCES ACCEPTED"
                values={partnerForm.insurance}
                options={partnerInsuranceOptions}
                onChange={(insurance) => setPartnerForm((current) => ({
                  ...current,
                  insurance,
                  insuranceNetworks: Object.fromEntries(insurance.map((plan) => [plan, current.insuranceNetworks[plan]?.length ? current.insuranceNetworks[plan] : ['In-network']])),
                  privatePayOnly: insurance.length ? false : current.privatePayOnly,
                }))}
                icon="shield-checkmark-outline"
                emptyLabel="Select accepted insurance plans"
                selectedNoun="plans"
              />
              {partnerForm.insurance.map((plan) => (
                <View key={plan} style={styles.networkPlanRow}>
                  <Text style={styles.networkPlanName}>{plan}</Text>
                  {(['In-network', 'Out-of-network'] as InsuranceNetworkPreference[]).map((status) => {
                    const checked = partnerForm.insuranceNetworks[plan]?.includes(status) ?? false;
                    return (
                      <TouchableOpacity
                        key={status}
                        accessibilityRole="checkbox"
                        accessibilityLabel={`${plan} ${status}`}
                        accessibilityState={{ checked }}
                        style={[styles.networkCheck, checked && styles.networkCheckActive]}
                        onPress={() => setPartnerForm((current) => {
                          const statuses = current.insuranceNetworks[plan] || [];
                          const nextStatuses = statuses.includes(status) ? statuses.filter((item) => item !== status) : [...statuses, status];
                          return { ...current, insuranceNetworks: { ...current.insuranceNetworks, [plan]: nextStatuses } };
                        })}
                      >
                        <AppIcon name={checked ? 'checkbox' : 'square-outline'} size={18} color={checked ? COLORS.forest : COLORS.gray} />
                        <Text style={[styles.networkCheckText, checked && styles.networkCheckTextActive]}>{status === 'In-network' ? 'IN' : 'OON'}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
              {partnerForm.insurance.length === 0 ? (
                <TouchableOpacity
                  accessibilityRole="checkbox"
                  accessibilityLabel="Private pay only, no insurance accepted"
                  accessibilityState={{ checked: partnerForm.privatePayOnly }}
                  style={styles.networkPlanRow}
                  onPress={() => setPartnerForm((current) => ({ ...current, privatePayOnly: !current.privatePayOnly }))}
                >
                  <AppIcon name={partnerForm.privatePayOnly ? 'checkbox' : 'square-outline'} size={18} color={partnerForm.privatePayOnly ? COLORS.forest : COLORS.gray} />
                  <Text style={styles.networkPlanName}>Private pay only — no insurance accepted</Text>
                </TouchableOpacity>
              ) : null}
              <MultiSelectDropdown
                label="THERAPEUTIC NEEDS"
                values={partnerForm.therapies}
                options={therapyOptions}
                onChange={(therapies) => setPartnerForm((current) => ({ ...current, therapies }))}
                icon="medkit-outline"
                emptyLabel="Select therapeutic needs"
              />
              <FormField label="NOTES" value={partnerForm.note} onChangeText={(note) => setPartnerForm((current) => ({ ...current, note }))} placeholder="Relationship and program notes" multiline />
              <Text style={styles.fieldLabel}>FINANCIAL RELATIONSHIP</Text>
              <View style={[styles.wrapPills, { marginBottom: 8 }]}>
                {financialRelationshipOptions.map((option) => (
                  <Pill key={option.value} label={option.label} active={partnerForm.financialRelationship === option.value} onPress={() => setPartnerForm((current) => ({ ...current, financialRelationship: option.value }))} />
                ))}
              </View>
              <Text style={styles.matchFieldHint}>Any money that moves between your practice and this program. It is disclosed on cards and in every family packet, stays private to your workspace, and never changes a match.</Text>
              {partnerForm.financialRelationship !== 'none' ? (
                <FormField label="DISCLOSURE NOTE (OPTIONAL)" value={partnerForm.financialRelationshipNote} onChangeText={(financialRelationshipNote) => setPartnerForm((current) => ({ ...current, financialRelationshipNote }))} placeholder="A few words families will see" />
              ) : null}
              <Text style={styles.fieldLabel}>STAY IN TOUCH EVERY ___ DAYS</Text>
              <View style={styles.cadenceRow}>
                {['7', '30', '60', '90'].map((preset) => (
                  <Pill key={preset} label={preset} active={partnerForm.touchCadence === preset} onPress={() => setPartnerForm((current) => ({ ...current, touchCadence: preset }))} />
                ))}
                <Pill label="None" active={partnerForm.touchCadence === ''} onPress={() => setPartnerForm((current) => ({ ...current, touchCadence: '' }))} />
              </View>
              <TextInput
                value={partnerForm.touchCadence}
                onChangeText={(touchCadence) => setPartnerForm((current) => ({ ...current, touchCadence: touchCadence.replace(/[^\d]/g, '').slice(0, 3) }))}
                keyboardType="number-pad"
                placeholder="Custom days (optional)"
                placeholderTextColor="#99A6A1"
                style={[styles.formInput, { marginBottom: 15 }]}
              />
              <TouchableOpacity style={styles.primaryButton} onPress={savePartner}><Text style={styles.primaryButtonText}>{isEditing ? 'Update partner' : 'Save partner'}</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function AddReferralModal() {
    const matchedReferral = referralMatches.find((item) => item.id === activeReferralMatchId);
    const closeReferralModal = () => {
      setShowAddReferral(false);
      setActiveReferralMatchId(null);
    };
    return (
      <Modal visible={showAddReferral} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeReferralModal}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close referral form" onPress={closeReferralModal} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>{matchedReferral ? 'Assign referral' : 'Log a referral'}</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => addReferral()}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              {matchedReferral ? (
                <View style={styles.matchedReferralBanner}>
                  <View style={styles.matchedReferralIcon}><AppIcon name="paper-plane" size={18} color={COLORS.forest} /></View>
                  <View style={{ flex: 1 }}><Text style={styles.matchedReferralTitle}>Outbound referral for {matchedReferral.clientLabel}</Text><Text style={styles.matchedReferralBody}>Choose the referent receiving this client, then save it to the Referrals tab.</Text></View>
                </View>
              ) : (
                <>
                  <Text style={styles.fieldLabel}>DIRECTION</Text>
                  <View style={styles.segmented}>
                    {(['Inbound', 'Outbound'] as ReferralDirection[]).map((direction) => <TouchableOpacity key={direction} accessibilityRole="button" accessibilityState={{ selected: referralForm.direction === direction }} onPress={() => setReferralForm({ ...referralForm, direction })} style={[styles.segment, referralForm.direction === direction && styles.segmentActive]}><AppIcon name={direction === 'Inbound' ? 'arrow-down' : 'arrow-up'} size={16} color={referralForm.direction === direction ? COLORS.white : COLORS.inkSoft} /><Text style={[styles.segmentText, referralForm.direction === direction && styles.segmentTextActive]}>{direction}</Text></TouchableOpacity>)}
                  </View>
                  <Text style={styles.directionExplainer}>{referralForm.direction === 'Inbound' ? 'A professional or program sent a family to you.' : 'You sent a client or family to a professional or program.'}</Text>
                </>
              )}
              <Text style={styles.fieldLabel}>{matchedReferral ? 'ASSIGN REFERENT' : 'PARTNER'}</Text>
              {/* Virtualized: a large network is thousands of picks. */}
              <FlatList
                horizontal
                data={partners.slice().sort((a, b) => Number(b.id === referralForm.partnerId) - Number(a.id === referralForm.partnerId))}
                keyExtractor={(partner) => partner.id}
                renderItem={({ item: partner }) => <TouchableOpacity onPress={() => setReferralForm({ ...referralForm, partnerId: partner.id })} style={[styles.partnerPick, referralForm.partnerId === partner.id && styles.partnerPickActive]}><Initials name={partner.organization} size={34} /><Text numberOfLines={2} style={[styles.partnerPickText, referralForm.partnerId === partner.id && styles.partnerPickTextActive]}>{partner.organization}</Text></TouchableOpacity>}
                initialNumToRender={8}
                maxToRenderPerBatch={8}
                windowSize={5}
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.partnerPicker}
              />
              {matchedReferral && referralForm.partnerId ? (() => {
                const chosen = partners.find((item) => item.id === referralForm.partnerId);
                const rank = placementRankFor(matchedReferral.id, referralForm.partnerId);
                return (
                  <>
                    {chosen && hasFinancialRelationship(chosen) ? (
                      <View style={[styles.disclosureBadge, { alignSelf: 'flex-start', marginBottom: 12 }]}><AppIcon name="information-circle-outline" size={12} color={COLORS.coral} /><Text style={styles.disclosureBadgeText}>Disclosed relationship · {financialRelationshipLabel(chosen.financialRelationship)} · one more confirmation on save</Text></View>
                    ) : null}
                    {rank > 1 ? (
                      <View style={styles.placementReasonBlock}>
                        <Text style={styles.fieldLabel}>WHY THIS PROGRAM?</Text>
                        <Text style={styles.placementReasonHint}>{rank <= (pendingPlacement?.rankedIds.length ?? 0) ? `It ranked #${rank} on the match.` : 'It was not on the match list.'} The reason goes on the placement record, not to the family.</Text>
                        <View style={styles.wrapPills}>{placementReasonOptions.map((option) => <Pill key={option.value} label={option.label} active={placementReason === option.value} onPress={() => setPlacementReason(option.value)} />)}</View>
                        {placementReason === 'other' ? (
                          <TextInput value={placementReasonNote} onChangeText={setPlacementReasonNote} placeholder="A few words" placeholderTextColor="#99A6A1" style={[styles.formInput, { marginTop: 10 }]} />
                        ) : null}
                      </View>
                    ) : null}
                  </>
                );
              })() : null}
              <FormField label="CLIENT / FAMILY LABEL *" value={referralForm.clientLabel} onChangeText={(clientLabel) => setReferralForm({ ...referralForm, clientLabel })} placeholder="Use initials or a private label" />
              <Text style={styles.privacyHint}><AppIcon name="lock-closed" size={13} color={COLORS.gray} /> Keep this de-identified; avoid clinical details or protected health information.</Text>
              <Text style={styles.fieldLabel}>OUTCOME</Text>
              {/* Assigning from a match: admission is recorded by the admit check on Today, not here. */}
              <View style={styles.wrapPills}>{(matchedReferral ? ASSIGN_REFERRAL_OUTCOMES : LOG_REFERRAL_OUTCOMES).map((outcome) => <Pill key={outcome} label={outcome} active={referralForm.outcome === outcome} onPress={() => setReferralForm({ ...referralForm, outcome })} />)}</View>
              {matchedReferral ? <Text style={styles.privacyHint}>A check-in goes on Today in 3 days to record whether they admitted.</Text> : null}
              <FormField label="NOTE" value={referralForm.note} onChangeText={(note) => setReferralForm({ ...referralForm, note })} placeholder="Optional relationship note" multiline />
              <TouchableOpacity style={styles.primaryButton} onPress={() => addReferral()}><Text style={styles.primaryButtonText}>{matchedReferral ? 'Save to referrals' : 'Save referral'}</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function LogTouchModal() {
    if (!touchPartner) return null;
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setTouchPartner(null)}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close touch logger" onPress={() => setTouchPartner(null)} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Log a touch</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={saveTouch}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>Record contact with {touchPartner.name} at {touchPartner.organization}. This updates their last-contact date and resets the cadence clock.</Text>
              <Text style={styles.fieldLabel}>KIND</Text>
              <View style={styles.cadenceRow}>
                {(['call', 'text', 'email', 'meeting'] as TouchKind[]).map((kind) => (
                  <Pill key={kind} label={kind.charAt(0).toUpperCase() + kind.slice(1)} active={touchKind === kind} onPress={() => setTouchKind(kind)} />
                ))}
              </View>
              <FormField label="NOTE (OPTIONAL)" value={touchNote} onChangeText={setTouchNote} placeholder="Quick note about the conversation" multiline />
              <TouchableOpacity style={styles.primaryButton} onPress={saveTouch}><Text style={styles.primaryButtonText}>Save touch</Text></TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function WelcomeModal() {
    if (!welcomeVisible || !session) return null;
    const userId = session.user.id;
    const generation = authGenerationRef.current;
    const accountIsCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    const dismiss = async () => {
      setWelcomeVisible(false);
      if (!accountIsCurrent()) return;
      try {
        await AsyncStorage.setItem(welcomeKey(userId), 'seen');
      } catch {
        // Best effort: the welcome simply shows again next launch.
      }
    };
    return (
      <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
        <Pressable style={styles.dropdownOverlay} onPress={dismiss}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
              <View style={styles.prePromptIcon}><AppIcon name="lock-closed-outline" size={24} color={COLORS.forest} /></View>
              <Text style={styles.prePromptTitle}>Welcome to your private workspace</Text>
              <Text style={styles.prePromptText}>
                Cases, contacts, and notes stay in your practice’s workspace. You choose what to share with a program.
                You can manage your practice’s shared directory profile in Workspace.
              </Text>
              <TouchableOpacity style={styles.primaryButton} onPress={dismiss}><Text style={styles.primaryButtonText}>Got it</Text></TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  function NotifPrePromptModal() {
    if (!notifPrePromptVisible || !session) return null;
    const userId = session.user.id;
    const generation = authGenerationRef.current;
    const accountIsCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    const dismiss = async () => {
      setNotifPrePromptVisible(false);
      try {
        if (!accountIsCurrent()) return;
        await AsyncStorage.setItem(notificationPromptKey(userId), 'dismissed');
        if (!accountIsCurrent()) return;
      } catch (error) {
        if (accountIsCurrent()) Alert.alert('Preference not saved', `Notification preference could not be saved: ${describeError(error)}`);
      }
    };
    const enable = async () => {
      setNotifPrePromptVisible(false);
      if (!accountIsCurrent()) return;
      const granted = await requestNotificationPermission();
      if (!accountIsCurrent()) return;
      if (!granted) {
        const permission = await getNotificationPermissionState();
        if (!accountIsCurrent()) return;
        if (permission === 'blocked') {
          Alert.alert('Notifications are off', 'You can enable ReferralFit notifications in your device settings.', [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open Settings', onPress: () => Linking.openSettings().catch((error) => Alert.alert('Settings unavailable', describeError(error))) },
          ]);
        }
        return;
      }
      try {
        if (!accountIsCurrent()) return;
        await AsyncStorage.setItem(notificationScheduleKey(userId), 'enabled');
        if (!accountIsCurrent()) return;
        await rescheduleNotifications({ partners, referrals, referralMatches, followUps, cases }, userId);
        if (!accountIsCurrent()) return;
      } catch (error) {
        if (accountIsCurrent()) Alert.alert('Notifications not scheduled', describeError(error));
      }
    };
    return (
      <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
        <Pressable style={styles.dropdownOverlay} onPress={dismiss}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
              <View style={styles.prePromptIcon}><AppIcon name="notifications-outline" size={24} color={COLORS.forest} /></View>
              <Text style={styles.prePromptTitle}>Stay ahead of cold relationships</Text>
              <Text style={styles.prePromptText}>ReferralFit can send a 7 AM briefing, a nudge when a partner passes their stay-in-touch cadence, and an alert when a new lead or a program's answer comes in. Alerts never show a client's name or case details.</Text>
              <TouchableOpacity style={styles.primaryButton} onPress={enable}><Text style={styles.primaryButtonText}>Enable notifications</Text></TouchableOpacity>
              <TouchableOpacity onPress={dismiss} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Not now</Text></TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  function PacketComposeModal() {
    if (!packetTarget) return null;
    const labelWarning = labelLooksLikeFullName(packetTarget.match.clientLabel);
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={closePacketComposer}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close match packet" onPress={closePacketComposer} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Match packet</Text>
              <View style={styles.closeButton} />
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>
                A de-identified recommendation for {packetTarget.partner.organization}. Sending logs the referral, updates last contact, and sets a check-in follow-up.
              </Text>
              <Text style={styles.fieldLabel}>SENDING TO</Text>
              <View style={styles.segmented}>
                {(['family', 'partner'] as PacketAudience[]).map((audience) => (
                  <TouchableOpacity key={audience} disabled={packetBriefBusy} onPress={() => switchPacketAudience(audience)} style={[styles.segment, packetAudience === audience && styles.segmentActive]}>
                    <AppIcon name={audience === 'family' ? 'people' : 'business'} size={16} color={packetAudience === audience ? COLORS.white : COLORS.inkSoft} />
                    <Text style={[styles.segmentText, packetAudience === audience && styles.segmentTextActive]}>{audience === 'family' ? 'Sending to family' : 'Sending to partner'}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {labelWarning ? (
                <Text style={styles.packetReminder}><AppIcon name="lock-closed" size={13} color={COLORS.coral} /> Reminder: keep labels de-identified</Text>
              ) : null}
              <Text style={styles.fieldLabel}>PACKET TEXT</Text>
              <TextInput
                value={packetText}
                onChangeText={setPacketText}
                multiline
                placeholderTextColor="#99A6A1"
                style={[styles.formInput, styles.packetEditor]}
              />
              {packetAudience === 'partner' && packetTarget.match.caseId ? (
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: packetBriefBusy }} disabled={packetBriefBusy} onPress={() => { void addCaseBriefToPacket(); }} style={styles.sheetSecondaryButton}>
                  {packetBriefBusy ? <ActivityIndicator color={COLORS.forest} accessibilityLabel="Reading the assessment" /> : <Text style={styles.sheetSecondaryButtonText}>Add the case brief</Text>}
                </TouchableOpacity>
              ) : null}
              {packetDisclosureRestored ? (
                <Text accessibilityRole="alert" style={styles.packetReminder}><AppIcon name="information-circle-outline" size={13} color={COLORS.coral} /> The financial-relationship disclosure was missing, so it was added back to the end of the packet. Every packet for this program carries it.</Text>
              ) : null}
              <TouchableOpacity style={styles.primaryButton} onPress={sharePacketText}>
                <Text style={styles.primaryButtonText}>Share packet…</Text>
              </TouchableOpacity>
              <Text style={styles.packetShareHint}>Opens the native share sheet — Messages, Mail, or anything else. After it closes we'll confirm it went out, then log everything.</Text>
            </ScrollView>
          </KeyboardAvoidingView>
          {/* Shown over the composer (nested) so iOS can present it. */}
          {PacketSendConfirmModal()}
        </SafeAreaView>
      </Modal>
    );
  }

  // One-tap confirm shown after the share sheet closes. iOS's share sheet
  // can't reliably tell us whether the user actually sent, so we ask instead
  // of logging phantom referrals.
  function PacketSendConfirmModal() {
    if (!packetSendConfirm || !packetTarget) return null;
    return (
      <Modal visible transparent animationType="fade" onRequestClose={() => setPacketSendConfirm(false)}>
        {/* The "Other" reason field and the Sent button sit at the bottom:
            keep them above the keyboard, as the other bottom sheets do. */}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.dropdownOverlay} onPress={() => setPacketSendConfirm(false)}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
              <View style={styles.prePromptIcon}><AppIcon name="paper-plane" size={24} color={COLORS.forest} /></View>
              <Text style={styles.prePromptTitle}>Did you send it?</Text>
              <Text style={styles.prePromptText}>iOS can't always tell us whether the packet actually went out. Confirming logs the referral, records the touch, and sets the check-in follow-up.</Text>
              {packetDisclosureRestored ? (
                <Text style={styles.prePromptText}>The financial-relationship disclosure was added back to the end of what you shared.</Text>
              ) : null}
              {packetTarget.assignOnSend && placementRankFor(packetTarget.match.id, packetTarget.partner.id) > 1 ? (
                <View style={styles.placementReasonBlock}>
                  <Text style={styles.fieldLabel}>WHY THIS PROGRAM?</Text>
                  <Text style={styles.placementReasonHint}>It was not the top match. The reason goes on the placement record, not to the family.</Text>
                  <View style={styles.wrapPills}>{placementReasonOptions.map((option) => <Pill key={option.value} label={option.label} active={placementReason === option.value} onPress={() => setPlacementReason(option.value)} />)}</View>
                  {placementReason === 'other' ? (
                    <TextInput value={placementReasonNote} onChangeText={setPlacementReasonNote} placeholder="A few words" placeholderTextColor="#99A6A1" style={[styles.formInput, { marginTop: 10 }]} />
                  ) : null}
                </View>
              ) : null}
              <TouchableOpacity style={styles.primaryButton} onPress={() => finalizePacketSend()}><Text style={styles.primaryButtonText}>Sent — log it</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => setPacketSendConfirm(false)} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel — don't log</Text></TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  function OutcomeCaptureModal() {
    if (!outcomeFollowUp) return null;
    const referral = referrals.find((item) => item.id === outcomeFollowUp.referralId);
    const checkIn = outcomeFollowUp.kind === 'check_in';
    if (checkIn) {
      const partnerName = partners.find((item) => item.id === (referral?.partnerId || outcomeFollowUp.partnerId))?.organization;
      const intro = [referral?.clientLabel, partnerName ? `at ${partnerName}` : '', referral?.admittedOn ? `· admitted ${shortDate(referral.admittedOn)}` : '']
        .filter(Boolean).join(' ');
      const statusOptions: { value: 'enrolled' | 'completed' | 'left'; label: string }[] = [
        { value: 'enrolled', label: 'Still enrolled' },
        { value: 'completed', label: 'Completed the program' },
        { value: 'left', label: 'Left before completing' },
      ];
      return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={closeOutcomeSheet}>
          <SafeAreaView style={styles.modalPage}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <View style={styles.modalHandle} />
              <View style={styles.modalHeader}>
                <TouchableOpacity accessibilityLabel="Close check-in" onPress={closeOutcomeSheet} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
                <Text style={styles.modalHeaderTitle}>{outcomeFollowUp.checkInDays ? `${outcomeFollowUp.checkInDays}-day check-in` : 'Check-in'}</Text>
                <View style={styles.closeButton} />
              </View>
              <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
                <Text style={styles.formIntro}>{intro || outcomeFollowUp.title}</Text>
                <Text style={styles.fieldLabel}>HOW IS IT GOING?</Text>
                <View style={styles.wrapPills}>
                  {statusOptions.map((option) => (
                    <Pill key={option.value} label={option.label} active={outcomeStatus === option.value} onPress={() => setOutcomeStatus(option.value)} />
                  ))}
                </View>
                <TouchableOpacity onPress={outcomeNotYet} style={styles.outcomeNotYet}>
                  <AppIcon name="time-outline" size={15} color={COLORS.blue} />
                  <Text style={styles.outcomeNotYetText}>Haven't reached them — snooze this check-in 4 days</Text>
                </TouchableOpacity>
                <Text style={styles.fieldLabel}>HOW HAS THE FAMILY'S EXPERIENCE BEEN? (OPTIONAL)</Text>
                <View style={styles.starRow}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <TouchableOpacity key={star} accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`} onPress={() => setOutcomeStars(star === outcomeStars ? 0 : star)} style={styles.starButton}>
                      <AppIcon name={star <= outcomeStars ? 'star' : 'star-outline'} size={30} color={star <= outcomeStars ? COLORS.gold : COLORS.gray} />
                    </TouchableOpacity>
                  ))}
                </View>
                <FormField label="NOTE (OPTIONAL)" value={outcomeNote} onChangeText={setOutcomeNote} placeholder="What the family told you, in a line" multiline />
                <TouchableOpacity style={[styles.primaryButton, !outcomeStatus && { opacity: 0.45 }]} disabled={!outcomeStatus} onPress={saveOutcome}>
                  <Text style={styles.primaryButtonText}>Save check-in</Text>
                </TouchableOpacity>
              </ScrollView>
            </KeyboardAvoidingView>
          </SafeAreaView>
        </Modal>
      );
    }
    const upcomingCheckIns = outcomeAnswer === 'yes' ? checkInSchedule(outcomeAdmittedOn || localDateStamp(), localDateStamp()) : [];
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={closeOutcomeSheet}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityLabel="Close outcome capture" onPress={closeOutcomeSheet} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Outcome check-in</Text>
              <View style={styles.closeButton} />
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>
                {outcomeFollowUp.title}{referral ? ` — ${referral.clientLabel}` : ''}
              </Text>
              <Text style={styles.fieldLabel}>DID THEY ADMIT?</Text>
              <View style={styles.segmented}>
                {([['yes', 'Yes'], ['no', 'No']] as const).map(([answer, label]) => (
                  <TouchableOpacity key={answer} accessibilityRole="radio" accessibilityLabel={`${label}, admitted`} accessibilityState={{ selected: outcomeAnswer === answer, checked: outcomeAnswer === answer }} onPress={() => setOutcomeAnswer(answer)} style={[styles.segment, outcomeAnswer === answer && styles.segmentActive]}>
                    <AppIcon name={answer === 'yes' ? 'checkmark-circle' : 'close-circle'} size={16} color={outcomeAnswer === answer ? COLORS.white : COLORS.inkSoft} />
                    <Text style={[styles.segmentText, outcomeAnswer === answer && styles.segmentTextActive]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity onPress={outcomeNotYet} style={styles.outcomeNotYet}>
                <AppIcon name="time-outline" size={15} color={COLORS.blue} />
                <Text style={styles.outcomeNotYetText}>Not yet — snooze this check-in 4 days</Text>
              </TouchableOpacity>

              {outcomeAnswer === 'yes' ? (
                <>
                  <DropdownField
                    label="ADMITTED ON"
                    value={outcomeAdmittedOn}
                    icon="calendar-outline"
                    onChange={setOutcomeAdmittedOn}
                    options={Array.from({ length: 15 }, (_, index) => {
                      const date = new Date();
                      date.setDate(date.getDate() - index);
                      const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                      return { label: index === 0 ? `Today (${shortDate(stamp)})` : shortDate(stamp), value: stamp };
                    })}
                  />
                  {upcomingCheckIns.length ? (
                    <Text style={styles.todayRowMeta}>
                      Check-ins will land on Today {upcomingCheckIns.map((item) => `${shortDate(item.dueOn)} (${item.days} days)`).join(', ')}.
                    </Text>
                  ) : null}
                  <Text style={styles.fieldLabel}>HOW WAS THE FAMILY'S EXPERIENCE SO FAR? (OPTIONAL)</Text>
                  <View style={styles.starRow}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <TouchableOpacity key={star} accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`} onPress={() => setOutcomeStars(star === outcomeStars ? 0 : star)} style={styles.starButton}>
                        <AppIcon name={star <= outcomeStars ? 'star' : 'star-outline'} size={30} color={star <= outcomeStars ? COLORS.gold : COLORS.gray} />
                      </TouchableOpacity>
                    ))}
                  </View>
                  <FormField label="NOTE (OPTIONAL)" value={outcomeNote} onChangeText={setOutcomeNote} placeholder="Anything worth remembering for next time" multiline />
                </>
              ) : null}
              {outcomeAnswer === 'no' ? (
                <FormField label="NOTE (OPTIONAL)" value={outcomeNote} onChangeText={setOutcomeNote} placeholder="What happened instead?" multiline />
              ) : null}

              <TouchableOpacity style={[styles.primaryButton, !outcomeAnswer && { opacity: 0.45 }]} disabled={!outcomeAnswer} onPress={saveOutcome}>
                <Text style={styles.primaryButtonText}>Save outcome</Text>
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  // ─── Today Command Center sheets ─────────────────────────────────────────

  const WHEN_OPTIONS: { label: string; value: WhenChoice }[] = [
    { label: 'Today', value: 'today' },
    { label: 'Tomorrow', value: 'tomorrow' },
    { label: 'In 3 days', value: 'in3days' },
    { label: 'Next week', value: 'nextweek' },
    { label: 'Pick a date', value: 'custom' },
  ];
  const STEP_KIND_OPTIONS: { label: string; value: FollowUpKind; hint: string }[] = [
    { label: 'Call them back', value: 'promised_call', hint: 'You owe them a call' },
    { label: 'Consult', value: 'consult', hint: 'A scheduled sit-down — set a time' },
    { label: 'Waiting on them', value: 'waiting_on', hint: 'The ball is in their court' },
    { label: 'Follow up', value: 'follow_up', hint: 'General check-in' },
    { label: 'Partner touch', value: 'touch', hint: 'Keep the relationship warm' },
  ];
  // "Pick a date" without a calendar dependency: the next 21 days.
  const customDateOptions = Array.from({ length: 21 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() + index + 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { label: shortDate(value), value };
  });

  // Kind + when + (waiting-on text / consult time) + optional note. Shared by
  // Done → "Next step…" (completes current, creates next) and Set Next Step
  // (reschedules/retypes current without completing).
  function StepFormFields() {
    return (
      <>
        <Text style={styles.fieldLabel}>WHAT'S THE NEXT STEP?</Text>
        <View style={styles.dropdownOptions}>
          {STEP_KIND_OPTIONS.map((option) => {
            const active = stepForm.kind === option.value;
            return (
              <TouchableOpacity key={option.value} onPress={() => setStepForm((current) => ({ ...current, kind: option.value }))} style={[styles.dropdownOption, active && styles.dropdownOptionActive]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive]}>{option.label}</Text>
                  <Text style={styles.dropdownOptionDetail}>{option.hint}</Text>
                </View>
                {active ? <AppIcon name="checkmark-circle" size={20} color={COLORS.forest} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>
        {stepForm.kind === 'waiting_on' ? (
          <FormField label="WAITING ON" value={stepForm.waitingOn} onChangeText={(waitingOn) => setStepForm((current) => ({ ...current, waitingOn }))} placeholder="insurance verification, the wife's answer…" />
        ) : null}
        <Text style={styles.fieldLabel}>WHEN</Text>
        <View style={styles.cadenceRow}>
          {WHEN_OPTIONS.map((option) => (
            <Pill key={option.value} label={option.label} active={stepForm.when === option.value} onPress={() => setStepForm((current) => ({ ...current, when: option.value }))} />
          ))}
        </View>
        {stepForm.when === 'custom' ? (
          <DropdownField label="DATE" value={stepForm.customDate || customDateOptions[0]?.value || ''} icon="calendar-outline" onChange={(customDate) => setStepForm((current) => ({ ...current, customDate }))} options={customDateOptions} />
        ) : null}
        {stepForm.kind === 'consult' ? (
          <View style={styles.timeEntryRow}>
            <View style={styles.timeInputField}>
              <FormField label="TIME (OPTIONAL)" value={stepForm.time} onChangeText={(time) => setStepForm((current) => ({ ...current, time: formatTwelveHourInput(time) }))} placeholder="9:00" keyboardType="number-pad" />
            </View>
            <View style={styles.timePeriodField}>
              <Text style={styles.fieldLabel}>AM OR PM</Text>
              <View style={styles.timePeriodRow}>
                {(['AM', 'PM'] as TimePeriod[]).map((period) => (
                  <Pill key={period} label={period} active={stepForm.timePeriod === period} onPress={() => setStepForm((current) => ({ ...current, timePeriod: period }))} />
                ))}
              </View>
            </View>
          </View>
        ) : null}
        <FormField label="NOTE (OPTIONAL)" value={stepForm.note} onChangeText={(note) => setStepForm((current) => ({ ...current, note }))} placeholder="Anything to remember when this comes due" multiline />
      </>
    );
  }

  // ─── Insurance workflow editors (swapped inside the case sheet) ──────────

  // Level-of-care assessment (src/lib/LevelOfCareSheet.tsx), inside the case
  // file's own native Modal: CaseDetailModal swaps the contents, so nothing
  // is ever presented over the case sheet. "Find placement with this level"
  // closes the case file and opens the match through startMatchForCase.
  function LevelOfCareModal(record: CaseRecord) {
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => assessmentBackRef.current()}>
        <LevelOfCareSheet
          caseId={record.id}
          seed={levelOfCareSeed}
          names={reasonNames({ caseTitle: record.title, contactNames: caseContactNames(record.id) })}
          previous={caseAssessments.currentFor(record.id)}
          backRef={assessmentBackRef}
          onClose={() => { setAssessmentCaseId(null); setLevelOfCareSeed(null); }}
          onSaved={(saved) => {
            setLevelOfCareSeed(null);
            caseAssessments.saved(saved.assessment);
            // The server wrote the timeline entry under the assessment's id.
            applyCaseEvent({ id: saved.assessment.id, caseId: record.id, kind: 'system', body: saved.eventBody, occurredAt: saved.assessment.assessedAt, actorId: activeUserId.toLowerCase() });
          }}
          onFindPlacement={(level) => startMatchForCase(record, level)}
        />
      </Modal>
    );
  }

  function CaseBenefitsModal(record: CaseRecord) {
    if (!benefitsForm) return null;
    const close = () => setBenefitsForm(null);
    const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
    const carriers = insuranceProvidersForState(linked?.state || 'ANY').filter((plan) => plan !== 'Cash pay');
    const carrierOptions = [
      { label: 'Not set', value: '' },
      ...(benefitsForm.carrier && !carriers.includes(benefitsForm.carrier) ? [{ label: benefitsForm.carrier, value: benefitsForm.carrier }] : []),
      ...carriers.map((plan) => ({ label: plan, value: plan })),
    ];
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Insurance plan</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => saveBenefits(record)}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>Just enough to ask a program for a VOB{benefitCostsAvailable ? ', and the plan’s numbers for an estimate of what the family would pay' : ''}. Only the last four of the member id are kept; no date of birth, no SSN. Keep the card photo under Documents.</Text>
              {benefitsForm.fromCard ? (
                <View style={styles.cardReadNotice} accessibilityRole="summary">
                  <Text style={styles.cardReadTitle}>Read from the card: check each field before saving.</Text>
                  <Text style={styles.cardReadText}>
                    {benefitsForm.fromCard.filled.length
                      ? `Filled in: ${benefitsForm.fromCard.filled.join(', ')}.`
                      : benefitsForm.fromCard.differences.length
                        ? 'Nothing was filled in: these fields already had something.'
                        : benefitsForm.fromCard.cardCarrier && benefitsForm.fromCard.cardCarrier !== benefitsForm.carrier
                          ? 'Nothing was filled in: the card’s insurer is not one of the app’s carrier names. Choose the carrier below.'
                          : 'The card matches what this case already has.'}
                  </Text>
                  {benefitsForm.fromCard.cardCarrier && benefitsForm.fromCard.cardCarrier !== benefitsForm.carrier && !benefitsForm.fromCard.differences.some((item) => item.read === benefitsForm.fromCard?.cardCarrier) ? (
                    <Text style={styles.cardReadText}>The card says “{benefitsForm.fromCard.cardCarrier}”.</Text>
                  ) : null}
                  {benefitsForm.fromCard.differences.map((difference) => (
                    <View key={difference.field} style={styles.cardReadDifference}>
                      <Text style={styles.cardReadText}>{difference.label}: you have “{difference.current}”; the card reads “{difference.read}”.</Text>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Use the card's ${difference.label.toLowerCase()}`} onPress={() => takeCardReading(difference)} style={styles.cardReadButton}>
                        <Text style={styles.cardReadButtonText}>Use the card’s</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                  {benefitsForm.fromCard.note ? <Text style={styles.cardReadText}>Unclear: {benefitsForm.fromCard.note}</Text> : null}
                </View>
              ) : null}
              <DropdownField label="CARRIER" value={benefitsForm.carrier} icon="shield-checkmark-outline" onChange={(carrier) => setBenefitsForm((current) => (current ? { ...current, carrier } : current))} options={carrierOptions} />
              <FormField label="PLAN NAME (OPTIONAL)" value={benefitsForm.planName} onChangeText={(planName) => setBenefitsForm((current) => (current ? { ...current, planName } : current))} placeholder="PPO Choice, HMO, Medicaid plan name" />
              <FormField label="MEMBER ID, LAST FOUR ONLY" value={benefitsForm.memberIdLast4} onChangeText={(value) => setBenefitsForm((current) => (current ? { ...current, memberIdLast4: memberIdLast4(value) } : current))} placeholder="1234" />
              <DropdownField label="SUBSCRIBER" value={benefitsForm.subscriberRelationship} icon="person-outline" onChange={(value) => setBenefitsForm((current) => (current ? { ...current, subscriberRelationship: value as SubscriberRelationship } : current))} options={SUBSCRIBER_RELATIONSHIPS.map((item) => ({ label: item.label, value: item.value }))} />
              {benefitCostsAvailable ? (
                <>
                  {/* True cost to the family: the plan's cost sharing (family-cost-form.ts). */}
                  <Text style={styles.infoTitleStandalone}>In-network benefits</Text>
                  <Text style={[styles.casePaymentHint, { marginBottom: 12 }]}>Whole dollars, from the VOB or the plan documents. Leave anything you do not know blank: the estimate says unknown instead of guessing.</Text>
                  {NETWORK_BENEFIT_FIELDS.map((field) => (
                    <FormField key={`in-${field.key}`} label={field.label} value={benefitsForm.costs.inNetwork[field.key]} onChangeText={(value) => setBenefitsCost('inNetwork', field.key, value)} placeholder={field.placeholder} keyboardType="number-pad" />
                  ))}
                  <Text style={styles.infoTitleStandalone}>Out-of-network benefits</Text>
                  <Text style={[styles.fieldLabel, { marginTop: 10 }]}>DOES THE PLAN PAY ANYTHING OUT-OF-NETWORK?</Text>
                  <View style={[styles.wrapPills, { marginBottom: 14 }]}>
                    {TRISTATE_OPTIONS.map((option) => (
                      <Pill key={option.label} label={option.label} active={benefitsForm.costs.oonBenefits === option.value} onPress={() => setBenefitsForm((current) => (current ? { ...current, costs: { ...current.costs, oonBenefits: option.value } } : current))} />
                    ))}
                  </View>
                  {benefitsForm.costs.oonBenefits === false ? (
                    <Text style={[styles.casePaymentHint, { marginBottom: 14 }]}>Then an out-of-network program costs the family its full price. The out-of-network amounts are cleared when you save.</Text>
                  ) : NETWORK_BENEFIT_FIELDS.map((field) => (
                    <FormField key={`oon-${field.key}`} label={field.label} value={benefitsForm.costs.outOfNetwork[field.key]} onChangeText={(value) => setBenefitsCost('outOfNetwork', field.key, value)} placeholder={field.placeholder} keyboardType="number-pad" />
                  ))}
                </>
              ) : null}
              <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} onPress={() => saveBenefits(record)}>
                <Text style={styles.primaryButtonText}>Save plan</Text>
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  // The family assessment, inside the case file's own native Modal like the
  // level-of-care sheet. Rating the level of care from it opens that sheet
  // with the family's answers (and an AI suggestion, when asked); closing it
  // comes back here.
  function FamilyAssessmentModal(record: CaseRecord) {
    const primary = primaryContactByCase.get(record.id);
    // The Benefits form's carrier list for this case, for reading the card.
    const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
    const carriers = insuranceProvidersForState(linked?.state || 'ANY').filter((plan) => plan !== 'Cash pay');
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setFamilyAssessmentCaseId(null)}>
        <FamilyAssessmentSheet
          caseId={record.id}
          userId={activeUserId}
          recipient={{ name: primary?.name || '', email: primary?.email || '' }}
          onClose={() => setFamilyAssessmentCaseId(null)}
          onRateLevel={(seed) => { setLevelOfCareSeed(seed); setAssessmentCaseId(record.id); }}
          onMatch={(answers) => startMatchFromAssessment(record, answers)}
          planCarrier={benefitsByCase[record.id]?.carrier || ''}
          rated={(() => {
            const rating = caseAssessments.currentFor(record.id);
            return rating ? { chosenLevel: rating.chosenLevel, recommended: pathLabel(rating.recommendation) } : null;
          })()}
          caseNames={handoffCaseNames(record.id)}
          carriers={carriers}
          benefitsBlock={benefitsEditorBlock(record.id)}
          onCardRead={(caseId, reading) => cardReadRef.current(caseId, reading)}
        />
      </Modal>
    );
  }

  function VobRequestModal(record: CaseRecord) {
    if (!vobForm) return null;
    const close = () => setVobForm(null);
    const plan = benefitsByCase[record.id] ?? null;
    const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
    const state = linked?.state || 'ANY';
    const requests = vobsByCase[record.id] || [];
    const suggestions = plan?.carrier
      ? sortPlanStatuses(partners.map((partner) => planStatusFor(partner, plan.carrier, state)))
      : partners.slice().sort((a, b) => a.organization.localeCompare(b.organization)).map((partner): PartnerPlanStatus => ({ partnerId: partner.id, organization: partner.organization, networkStatus: 'unknown', source: 'none', sameState: null }));
    const serverAnswered = Boolean(plan?.carrier && planStatuses[`${plan.carrier}|${state}`]);
    // The first rows (in-network first), plus the chosen one wherever it is.
    const shownSuggestions = suggestions.filter((item, index) => index < vobRowLimit || item.partnerId === vobForm.partnerId);
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Request VOB</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => submitVobRequest(vobForm)}><Text style={styles.saveText}>Request</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>
                {plan?.carrier
                  ? `Partners that report taking ${plan.carrier} are listed first. The label is what each program says about itself${serverAnswered ? '' : ' (checking the directory)'}; the VOB is how you find out for sure.`
                  : 'Add the family’s plan on the Benefits card to see which partners report taking it. You can still ask any program now.'}
              </Text>
              <Text style={styles.fieldLabel}>WHICH PROGRAM</Text>
              <View style={styles.followUpCard}>
                {shownSuggestions.map((item, index) => {
                  const selected = vobForm.partnerId === item.partnerId;
                  const partner = partnerById.get(item.partnerId);
                  const line = plan?.carrier ? planStatusLine(item.networkStatus, requests, item.partnerId) : null;
                  const open = requests.find((request) => request.partnerId === item.partnerId && !isVobAnswered(request.status));
                  return (
                    <TouchableOpacity
                      key={item.partnerId}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setVobForm((current) => (current ? { ...current, partnerId: selected ? null : item.partnerId, programName: '' } : current))}
                      style={[styles.caseNextStepRow, index === shownSuggestions.length - 1 && { borderBottomWidth: 0 }]}
                    >
                      <View style={[styles.followUpIcon, { width: 30, height: 30 }]}><AppIcon name={selected ? 'radio-button-on' : 'radio-button-off'} size={17} color={selected ? COLORS.forest : COLORS.gray} /></View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.touchLogTitle}>{item.organization}</Text>
                        <Text style={styles.touchLogNote}>
                          {[partner ? `${partner.city}, ${partner.state}` : '', line ? line.text : '', open ? 'VOB already open' : ''].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {!suggestions.length ? <Text style={styles.caseEmptyNote}>No partners in your network yet. Type the program below.</Text> : null}
              </View>
              {suggestions.length > shownSuggestions.length ? ShowMoreButton(suggestions.length - shownSuggestions.length, 'programs', () => setVobRowLimit((limit) => limit + LIST_ROWS_SHOWN)) : null}
              <FormField label="OR A PROGRAM BY NAME" value={vobForm.programName} onChangeText={(programName) => setVobForm((current) => (current ? { ...current, programName, partnerId: programName.trim() ? null : current.partnerId } : current))} placeholder="A program outside your network" />
              <FormField label="NOTE (OPTIONAL)" value={vobForm.note} onChangeText={(note) => setVobForm((current) => (current ? { ...current, note } : current))} placeholder="Who you spoke with, fax or portal used, what they need from you" multiline />
              <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} onPress={() => submitVobRequest(vobForm)}>
                <Text style={styles.primaryButtonText}>Request VOB</Text>
              </TouchableOpacity>
              <Text style={styles.casePaymentHint}>A reminder to check on it lands on your Today list the next business day. The request is logged on the timeline.</Text>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function VobAnswerModal(record: CaseRecord) {
    if (!vobAnswerForm) return null;
    const close = () => setVobAnswerForm(null);
    const request = (vobsByCase[record.id] || []).find((item) => item.id === vobAnswerForm.requestId);
    if (!request) return null;
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>VOB answer</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => saveVobAnswer(record)} disabled={vobSaving}><Text style={[styles.saveText, vobSaving && { opacity: 0.45 }]}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>{request.programName}, asked {shortDate(localDayOf(request.requestedAt))}. What did they say?</Text>
              <Text style={styles.fieldLabel}>STATUS</Text>
              <View style={[styles.wrapPills, { marginBottom: 14 }]}>
                {VOB_STATUSES.map((status) => (
                  <Pill key={status} label={vobStatusLabel(status)} active={vobAnswerForm.status === status} onPress={() => setVobAnswerForm((current) => (current ? { ...current, status } : current))} />
                ))}
              </View>
              <FormField label="WHO ANSWERED (OPTIONAL)" value={vobAnswerForm.answeredBy} onChangeText={(answeredBy) => setVobAnswerForm((current) => (current ? { ...current, answeredBy } : current))} placeholder="Maria in admissions" />
              <FormField label="QUOTED OUT OF POCKET, DOLLARS (OPTIONAL)" value={vobAnswerForm.quoted} onChangeText={(quoted) => setVobAnswerForm((current) => (current ? { ...current, quoted } : current))} placeholder="500" keyboardType="number-pad" />
              {benefitCostsAvailable ? (
                <>
                  {/* The program's rates feed the family's cost estimate (family-cost.ts). */}
                  {VOB_COST_FIELDS.map((field) => (
                    <FormField key={field.key} label={field.label} value={vobAnswerForm.costs[field.key]} onChangeText={(value) => setVobAnswerForm((current) => (current ? { ...current, costs: { ...current.costs, [field.key]: value } } : current))} placeholder={field.placeholder} keyboardType="number-pad" />
                  ))}
                  <Text style={styles.fieldLabel}>PRE-AUTHORIZATION REQUIRED?</Text>
                  <View style={[styles.wrapPills, { marginBottom: 14 }]}>
                    {TRISTATE_OPTIONS.map((option) => (
                      <Pill key={option.label} label={option.label} active={vobAnswerForm.costs.precertRequired === option.value} onPress={() => setVobAnswerForm((current) => (current ? { ...current, costs: { ...current.costs, precertRequired: option.value } } : current))} />
                    ))}
                  </View>
                </>
              ) : null}
              <FormField label="NOTES" value={vobAnswerForm.note} onChangeText={(note) => setVobAnswerForm((current) => (current ? { ...current, note } : current))} placeholder={benefitCostsAvailable ? 'What the family was told, anything the fields above do not cover' : 'Deductible, coinsurance, authorization needed, what the family was told'} multiline />
              <TouchableOpacity accessibilityRole="button" style={[styles.primaryButton, vobSaving && { opacity: 0.45 }]} onPress={() => saveVobAnswer(record)} disabled={vobSaving}>
                <Text style={styles.primaryButtonText}>{vobSaving ? 'Saving…' : 'Save answer'}</Text>
              </TouchableOpacity>
              <Text style={styles.casePaymentHint}>A status change is written to the timeline with your name. An answer also closes the reminder to check on it. This applies to this family only and never changes the partner's own network listing.{benefitCostsAvailable ? ' The daily rates feed the family’s cost estimate on this case only; the program never sees it.' : ''}</Text>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  function CaseNextStepModal(record: CaseRecord) {
    const close = () => setCaseNextStepCaseId(null);
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modalPage}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
              <Text style={styles.modalHeaderTitle}>Schedule next step</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => saveCaseNextStep(record)}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.formIntro}>Set the next action for {record.title}. It will appear on Today when due.</Text>
              {StepFormFields()}
              <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} onPress={() => saveCaseNextStep(record)}>
                <Text style={styles.primaryButtonText}>Schedule next step</Text>
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    );
  }

  // "Done — what's next?" — completing anything forces a decision:
  // (a) Next step… / (b) Close the loop. No bare done for linked items.
  function DoneSheet() {
    if (!doneCard) return null;
    const close = () => {
      if (caseCloseLoopSaving) return;
      setNextStepCard(null);
      setDoneCard(null);
      setDoneStatusPicker(false);
    };
    const referralAwaiting = Boolean(doneCard.referralId && doneCard.context.referralAwaitingAnswer);
    const linkedCase = doneCard.caseId ? cases.find((item) => item.id === doneCard.caseId) : undefined;
    const showingDoneNextStep = nextStepCard?.id === doneCard.id;
    // The case's last open step: only a next step or a close completes it.
    const lastOpenStep = Boolean(linkedCase && doneCard.followUp && openStepCount(followUps, linkedCase.id, doneCard.followUp.id) === 0);
    const pickerStatuses = lastOpenStep ? CASE_STATUSES.filter((status) => status === 'closed' || status === 'lost') : CASE_STATUSES;
    return (
      <Modal visible transparent animationType="fade" onRequestClose={close}>
        {/* Next step's note and time fields sit low in the sheet: keep them,
            and the save button, above the keyboard. */}
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.dropdownOverlay} onPress={close}>
          <Pressable style={[styles.dropdownSheet, showingDoneNextStep && styles.stepFormSheet]} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView
              style={[styles.keyboardSheetScroll, showingDoneNextStep && styles.stepFormScroll]}
              contentContainerStyle={[styles.prePromptBody, showingDoneNextStep && styles.stepFormContent]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={showingDoneNextStep}
            >
              {showingDoneNextStep ? (
                <>
                  <Text style={styles.prePromptTitle}>Done — set the next step</Text>
                  <Text style={styles.prePromptText}>{doneCard.title} — completing this and creating what comes after.</Text>
                  <Text style={styles.stepFormScrollHint}>Choose the next step, then scroll to set when it should happen and save.</Text>
                  {StepFormFields()}
                  <TouchableOpacity style={styles.primaryButton} onPress={confirmDoneNextStep}>
                    <Text style={styles.primaryButtonText}>Complete & schedule next</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setNextStepCard(null)} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Back</Text></TouchableOpacity>
                </>
              ) : doneStatusPicker && linkedCase ? (
                <>
                <Text style={styles.prePromptTitle}>Close the loop — {linkedCase.title}</Text>
                <Text style={styles.prePromptText}>
                  {lastOpenStep
                    ? `This is the last open step on this case. Set what comes next, or close the case. An open case with nothing scheduled would drop off Today.`
                    : `Complete this item${doneCard.title ? ` (“${doneCard.title}”)` : ''} and set the case status. The change lands on the case timeline.`}
                </Text>
                {lastOpenStep ? (
                  <TouchableOpacity accessibilityRole="button" disabled={caseCloseLoopSaving} style={[styles.primaryButton, caseCloseLoopSaving && { opacity: 0.55 }]} onPress={() => { setDoneStatusPicker(false); openDoneNextStepFlow(doneCard); }}>
                    <Text style={styles.primaryButtonText}>Set the next step</Text>
                  </TouchableOpacity>
                ) : null}
                {lastOpenStep ? <Text style={[styles.prePromptText, { marginTop: 8 }]}>Or close the case:</Text> : null}
                <View style={[styles.cadenceRow, caseCloseLoopSaving && { opacity: 0.55 }]}>
                  {pickerStatuses.map((status) => (
                    <Pill key={status} label={status} active={status === linkedCase.status} disabled={caseCloseLoopSaving} onPress={() => closeLoopWithStatus(status)} />
                  ))}
                </View>
                {lastOpenStep && caseCloseLoopSaving ? <Text accessibilityLiveRegion="polite" style={[styles.prePromptText, { textAlign: 'center', marginTop: 8 }]}>Saving…</Text> : null}
                {lastOpenStep ? null : (
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: caseCloseLoopSaving, busy: caseCloseLoopSaving }} disabled={caseCloseLoopSaving} style={[styles.modalHeaderAction, caseCloseLoopSaving && { opacity: 0.55 }]} onPress={() => closeLoopWithStatus('keep')}>
                  <Text style={styles.saveText}>{caseCloseLoopSaving ? 'Saving…' : `Just complete — keep “${linkedCase.status}”`}</Text>
                </TouchableOpacity>
                )}
                {caseCloseLoopSaving ? <Text accessibilityLiveRegion="polite" style={[styles.prePromptText, { textAlign: 'center', marginTop: 8 }]}>Saving the follow-up and case status…</Text> : null}
                </>
              ) : (
                <>
              <View style={styles.prePromptIcon}><AppIcon name="checkmark-done" size={24} color={COLORS.forest} /></View>
              <Text style={styles.prePromptTitle}>Done — what's next?</Text>
              <Text style={styles.prePromptText}>{doneCard.title}{doneCard.context.caseTitle ? ` — ${doneCard.context.caseTitle}` : doneCard.context.partnerName ? ` — ${doneCard.context.partnerName}` : ''}</Text>
              <TouchableOpacity style={styles.primaryButton} onPress={() => openDoneNextStepFlow(doneCard)}>
                <Text style={styles.primaryButtonText}>Next step…</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.sheetSecondaryButton} onPress={confirmDoneCloseLoop}>
                <Text style={styles.sheetSecondaryButtonText}>{doneCard.kind === 'check_in' && doneCard.referralId ? 'Close the loop — record the check-in' : referralAwaiting ? 'Close the loop — record the outcome' : doneCard.caseId ? 'Close the loop — complete & set case status' : 'Close the loop — just complete'}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Not yet</Text></TouchableOpacity>
                </>
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  // Set Next Step — reschedule/retype WITHOUT completing the current item.
  // Done → Next step is rendered inside DoneSheet so iOS never has to present
  // this native Modal over another native Modal.
  function NextStepSheet() {
    if (!nextStepCard || doneCard) return null;
    const close = () => setNextStepCard(null);
    return (
      <Modal visible transparent animationType="fade" onRequestClose={close}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.dropdownOverlay} onPress={close}>
            <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.prePromptTitle}>Set next step</Text>
              <Text style={styles.prePromptText}>{nextStepCard.title} — rescheduling without completing it.</Text>
              {StepFormFields()}
              <TouchableOpacity style={styles.primaryButton} onPress={confirmNextStep}>
                <Text style={styles.primaryButtonText}>Save next step</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
            </ScrollView>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  // The ⋯ overflow: Snooze (+1/+2/next week) and Set Next Step.
  function SnoozeSheet() {
    if (!snoozeCard) return null;
    const close = () => setSnoozeCard(null);
    return (
      <Modal visible transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.dropdownOverlay} onPress={close}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.prePromptTitle}>{snoozeCard.title}</Text>
              <Text style={styles.prePromptText}>{snoozeCard.virtual ? 'Partner cadence — snoozing only affects this device; logging a touch resets it everywhere.' : 'Snooze hides it from Today until then.'}</Text>
              <View style={styles.cadenceRow}>
                <Pill label="+1 day" onPress={() => confirmSnooze('plus1')} />
                <Pill label="+2 days" onPress={() => confirmSnooze('plus2')} />
                <Pill label="Next week" onPress={() => confirmSnooze('nextweek')} />
              </View>
              {teamWorkspace && snoozeCard.followUp ? (
                <TouchableOpacity style={styles.sheetSecondaryButton} onPress={() => { const followUp = snoozeCard.followUp as FollowUp; setSnoozeCard(null); afterSheetCloses(() => pickFollowUpAssignee(followUp)); }}>
                  <Text style={styles.sheetSecondaryButtonText}>Assign to…</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={styles.sheetSecondaryButton} onPress={() => { const card = snoozeCard; setSnoozeCard(null); afterSheetCloses(() => openNextStepSheet(card)); }}>
                <Text style={styles.sheetSecondaryButtonText}>Set next step…</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  // "I need to…" — the 5-second capture.
  function QuickAddSheet() {
    if (!showQuickAdd) return null;
    const close = () => setShowQuickAdd(false);
    const needle = quickAddForm.targetSearch.trim().toLowerCase();
    const caseOptions = cases.filter(isOpenCase).filter((record) => !needle || record.title.toLowerCase().includes(needle)).slice(0, 4);
    const partnerOptions = partners.filter((partner) => !needle || `${partner.organization} ${partner.name}`.toLowerCase().includes(needle)).slice(0, 4);
    return (
      <Modal visible transparent animationType="fade" onRequestClose={close}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.dropdownOverlay} onPress={close}>
            <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
              <Text style={styles.prePromptTitle}>I need to…</Text>
              <FormField label="WHAT *" value={quickAddForm.title} onChangeText={(title) => setQuickAddForm((current) => ({ ...current, title }))} placeholder="I promised Sarah I'd call Thursday" />
              <Text style={styles.fieldLabel}>KIND</Text>
              <View style={styles.cadenceRow}>
                {STEP_KIND_OPTIONS.map((option) => (
                  <Pill key={option.value} label={option.label} active={quickAddForm.kind === option.value} onPress={() => setQuickAddForm((current) => ({ ...current, kind: option.value }))} />
                ))}
              </View>
              {quickAddForm.kind === 'waiting_on' ? (
                <FormField label="WAITING ON" value={quickAddForm.waitingOn} onChangeText={(waitingOn) => setQuickAddForm((current) => ({ ...current, waitingOn }))} placeholder="insurance verification…" />
              ) : null}
              <Text style={styles.fieldLabel}>WHO (OPTIONAL)</Text>
              <View style={styles.cadenceRow}>
                {(['none', 'case', 'partner'] as const).map((targetType) => (
                  <Pill key={targetType} label={targetType === 'none' ? 'No one' : targetType === 'case' ? 'A case' : 'A partner'} active={quickAddForm.targetType === targetType} onPress={() => setQuickAddForm((current) => ({ ...current, targetType, targetId: '', targetSearch: '' }))} />
                ))}
              </View>
              {quickAddForm.targetType !== 'none' ? (
                <>
                  <View style={styles.searchBox}>
                    <AppIcon name="search" size={17} color={COLORS.gray} />
                    <TextInput value={quickAddForm.targetSearch} onChangeText={(targetSearch) => setQuickAddForm((current) => ({ ...current, targetSearch }))} placeholder={quickAddForm.targetType === 'case' ? 'Search cases' : 'Search partners'} placeholderTextColor="#91A09B" style={styles.searchInput} />
                  </View>
                  <View style={{ marginTop: 8, marginBottom: 8 }}>
                    {(quickAddForm.targetType === 'case' ? caseOptions : partnerOptions).map((option) => {
                      const id = (option as CaseRecord).id;
                      const label = quickAddForm.targetType === 'case' ? (option as CaseRecord).title : `${(option as Partner).organization} — ${(option as Partner).name}`;
                      const active = quickAddForm.targetId === id;
                      return (
                        <TouchableOpacity key={id} onPress={() => setQuickAddForm((current) => ({ ...current, targetId: id }))} style={[styles.dropdownOption, active && styles.dropdownOptionActive]}>
                          <Text numberOfLines={1} style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive, { flex: 1 }]}>{label}</Text>
                          {active ? <AppIcon name="checkmark-circle" size={18} color={COLORS.forest} /> : null}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              ) : null}
              <Text style={styles.fieldLabel}>WHEN</Text>
              <View style={styles.cadenceRow}>
                {WHEN_OPTIONS.map((option) => (
                  <Pill key={option.value} label={option.label} active={quickAddForm.when === option.value} onPress={() => setQuickAddForm((current) => ({ ...current, when: option.value }))} />
                ))}
              </View>
              {quickAddForm.when === 'custom' ? (
                <DropdownField label="DATE" value={quickAddForm.customDate || customDateOptions[0]?.value || ''} icon="calendar-outline" onChange={(customDate) => setQuickAddForm((current) => ({ ...current, customDate }))} options={customDateOptions} />
              ) : null}
              {quickAddForm.kind === 'consult' ? (
                <View style={styles.timeEntryRow}>
                  <View style={styles.timeInputField}>
                    <FormField label="TIME (OPTIONAL)" value={quickAddForm.time} onChangeText={(time) => setQuickAddForm((current) => ({ ...current, time: formatTwelveHourInput(time) }))} placeholder="9:00" keyboardType="number-pad" />
                  </View>
                  <View style={styles.timePeriodField}>
                    <Text style={styles.fieldLabel}>AM OR PM</Text>
                    <View style={styles.timePeriodRow}>
                      {(['AM', 'PM'] as TimePeriod[]).map((period) => (
                        <Pill key={period} label={period} active={quickAddForm.timePeriod === period} onPress={() => setQuickAddForm((current) => ({ ...current, timePeriod: period }))} />
                      ))}
                    </View>
                  </View>
                </View>
              ) : null}
              <TouchableOpacity style={styles.primaryButton} onPress={saveQuickAdd}><Text style={styles.primaryButtonText}>Add to the list</Text></TouchableOpacity>
              <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
            </ScrollView>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  // Several contacts have numbers — pick who to reach.
  function ContactPickSheet() {
    if (!contactPick) return null;
    const close = () => setContactPick(null);
    return (
      <Modal visible transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.dropdownOverlay} onPress={close}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.prePromptTitle}>{contactPick.action === 'call' ? 'Call' : 'Text'} who?</Text>
              {contactPick.contacts.map((contact) => (
                <TouchableOpacity key={contact.id} style={styles.contactPickRow} onPress={async () => {
                  const pick = contactPick;
                  setContactPick(null);
                  const opened = await openCallOrText(pick.action, contact.phone, contact.name);
                  if (opened === 'done') logCardContactRef.current(pick.card, pick.action, contact, { deferNoteSheet: true });
                  else if (opened === 'failed') Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
                }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.contactPickName}>{contact.name}{contact.isPrimary ? ' · primary' : ''}</Text>
                    <Text style={styles.contactPickMeta}>{[contact.relationship, contact.phone].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <AppIcon name={contactPick.action === 'call' ? 'call' : 'chatbubble'} size={18} color={COLORS.forest} />
                </TouchableOpacity>
              ))}
              <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  // Same skippable quick-note the case file offers after a call/text.
  function TodayQuickNoteSheet() {
    if (!todayQuickNote) return null;
    const close = () => { setTodayQuickNote(null); setQuickNoteText(''); };
    return (
      <Modal visible transparent animationType="fade" onRequestClose={close}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.dropdownOverlay} onPress={close}>
            <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
              <View style={styles.dropdownSheetHandle} />
              <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
                <View style={styles.prePromptIcon}><AppIcon name={todayQuickNote.action === 'call' ? 'call' : 'chatbubble'} size={24} color={COLORS.forest} /></View>
                <Text style={styles.prePromptTitle}>Add a note about this {todayQuickNote.action}?</Text>
                <TextInput
                  value={quickNoteText}
                  onChangeText={setQuickNoteText}
                  placeholder={`What came out of it?${todayQuickNote.contact ? ` (${todayQuickNote.contact.name})` : ''}`}
                  placeholderTextColor="#99A6A1"
                  multiline
                  style={[styles.formInput, styles.multilineInput, { minHeight: 80 }]}
                />
                <TouchableOpacity style={styles.primaryButton} onPress={saveTodayQuickNote}><Text style={styles.primaryButtonText}>Save note</Text></TouchableOpacity>
                <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Skip</Text></TouchableOpacity>
              </ScrollView>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    );
  }

  if (!loaded) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
      </SafeAreaView>
    );
  }

  if (!session) {
    return (
      <>
        <StatusBar style="dark" />
        <LoginScreen onSignedIn={() => {}} />
      </>
    );
  }

  if (passwordRecovery) {
    return (
      <>
        <StatusBar style="dark" />
        <ResetPasswordScreen email={session.user?.email ?? null} onDone={() => setPasswordRecovery(false)} />
      </>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={wideWeb ? styles.desktopShell : styles.appShell}>
        {wideWeb ? SideNav() : null}
        <View style={wideWeb ? styles.desktopMain : styles.screen}>
          <View style={wideWeb ? styles.desktopScreen : styles.screen}>{tab === 'home' ? HomeScreen() : tab === 'match' ? MatchScreen() : tab === 'cases' ? CasesScreen() : tab === 'directory' ? DirectoryScreen() : ReferralsScreen()}</View>
        </View>
        {wideWeb ? null : BottomNav()}
      </View>
      {PartnerDetailModal()}
      {AddPartnerModal()}
      {OrgProfileModal()}
      {AddReferralModal()}
      {selectedPartner ? null : LogTouchModal()}
      {WelcomeModal()}
      {NotifPrePromptModal()}
      {PacketComposeModal()}
      {OutcomeCaptureModal()}
      {CaseDetailModal()}
      {NewCaseModal()}
      <NewLeadSheet
        visible={showNewLead}
        targetMinutes={leadSettings.leadResponseTargetMinutes}
        initialDraft={leadSheetRetry?.draft ?? null}
        notice={leadSheetRetry?.message}
        retry={Boolean(leadSheetRetry?.retryable)}
        onClose={closeNewLeadSheet}
        onSave={saveNewLead}
      />
      <BusinessDashboard
        visible={showBusinessDashboard}
        cases={cases}
        referrals={referrals}
        data={businessData}
        loading={businessLoading}
        error={businessError}
        benchmarksEntitled={entitlements.entitlements.benchmarks}
        leadResponseTargetMinutes={leadSettings.leadResponseTargetMinutes}
        onClose={() => setShowBusinessDashboard(false)}
        onRefresh={() => { void refreshBusiness(); }}
        onOpenCase={(caseId) => {
          setShowBusinessDashboard(false);
          afterSheetCloses(() => openCase(caseId));
        }}
      />
      <MatchExplanationSheet
        visible={showMatchExplanation}
        userId={activeUserId}
        profile={draftMatchProfile}
        ranked={matches}
        onClose={() => setShowMatchExplanation(false)}
      />
      <DayReviewSheet
        visible={showDayReview}
        userId={activeUserId}
        cases={cases}
        contacts={allCaseContacts}
        partners={partners}
        followUps={followUps}
        referrals={referrals}
        directoryEntitled={entitlements.entitlements.directory}
        leadResponseMinutes={leadSettings.leadResponseTargetMinutes}
        licenseConcernFor={(partnerId) => integrityByPartner.get(partnerId)?.licenseConcern ?? null}
        onClose={() => { setShowDayReview(false); setDayReviewRecorder(null); }}
        onSaved={() => refreshAfterServerChange()}
        startWithRecorder={dayReviewRecorder}
        incomingShare={pendingShare && pendingShare.userId !== null && pendingShare.userId !== activeUserId ? null : pendingShare}
        onIncomingShareTaken={(id) => {
          setPendingShares((current) => current.filter((share) => share.id !== id));
          // Taken: the same text shared again on purpose opens again; only
          // iOS's own double delivery, seconds apart, is still dropped.
          const taken = pendingShares.find((share) => share.id === id);
          if (taken && lastShareRef.current && lastShareRef.current.key === taken.key) lastShareRef.current = { ...lastShareRef.current, at: Math.min(lastShareRef.current.at, Date.now() - 55_000) };
        }}
        onRecordersChanged={(reviewed) => {
          if (reviewed) lowerRecordingsWaiting(reviewed.recorder, reviewed.count);
          void refreshFieldyWaiting(true);
        }}
      />
      <PartnerImportSheet
        visible={showPartnerImport}
        userId={activeUserId}
        partners={partners}
        directoryEntitled={entitlements.entitlements.directory}
        onClose={() => setShowPartnerImport(false)}
        onImported={(result) => {
          // The new partners come in with the next read of the network.
          if (result.added || result.linked) refreshAfterServerChange();
        }}
      />
      <GlobalDirectoryScreen
        visible={showGlobalDirectory}
        entitled={entitlements.entitlements.directory}
        entitlementKnown={Boolean(entitlements.loadedAt)}
        userId={activeUserId}
        importedGlobalIds={new Set(partners.map((partner) => partner.globalPartnerId).filter((id): id is string => Boolean(id)))}
        onClose={() => setShowGlobalDirectory(false)}
        onImported={(importedPartner, _globalId, initiatingUserId) => {
          if (activeUserIdRef.current !== initiatingUserId) return;
          const serialBeforeRead = localChangeSerialRef.current;
          void refreshSnapshot(initiatingUserId)
            .then((snapshot) => {
              if (!snapshot || activeUserIdRef.current !== initiatingUserId) return;
              // A change saved while this read was in flight wins; the next
              // refresh brings the imported program in instead.
              if (localChangeSerialRef.current === serialBeforeRead && !mutationActiveRef.current) applySnapshot(snapshot, false);
              else setPartners((current) => current.some((item) => item.id === importedPartner.id) ? current : [importedPartner, ...current]);
              // Follow-up timeline: an imported program gets its first step too
              // (it waits until the program is on screen).
              if (snapshot.partners.some((item) => item.id === importedPartner.id)) scheduleFirstPartnerFollowUp(importedPartner.id);
            })
            .catch((error) => {
              if (activeUserIdRef.current === initiatingUserId) {
                Alert.alert('Program added; refresh needed', describeError(error));
              }
            });
        }}
      />
      <WorkspaceScreen
        visible={showWorkspace}
        userId={activeUserId}
        entitlements={entitlements}
        onClose={() => setShowWorkspace(false)}
        onSignOut={confirmSignOut}
        onWorkspaceChanged={() => {
          setShowWorkspace(false);
          setWorkspaceEpoch((epoch) => epoch + 1);
        }}
        onEditDirectoryProfile={() => { void openOrgProfileForm(); }}
        onLeadSettingsChanged={() => { void reloadLeadSettings(); }}
        onAccountDeleted={() => {
          setShowWorkspace(false);
          cancelReferralFitNotifications().catch(() => undefined);
          resetAccountState();
        }}
      />
      <PlacementRequestSheet
        request={placementSheet}
        senderName={senderName}
        onClose={() => setPlacementSheet(null)}
        onSent={placement.replace}
        onOpenAnswers={(requestId) => {
          setPlacementSheet(null);
          afterSheetCloses(() => setPlacementCompareId(requestId));
        }}
      />
      <HandoffsSheet
        visible={showHandoffs}
        referrals={referrals}
        partnersById={partnerById}
        caseNamesFor={handoffCaseNames}
        onClose={() => setShowHandoffs(false)}
        onChanged={() => { void refreshFromServer('pull').catch(() => undefined); }}
      />
      <PlacementCompare
        requestId={placementCompareId}
        placement={placement}
        partnersById={partnerById}
        senderName={senderName}
        labelFor={placementLabelFor}
        integrityFor={(partnerId) => integrityByPartner.get(partnerId)}
        familyCostLineFor={placementCostLine}
        canChoose={placementMatchSaved}
        onClose={() => setPlacementCompareId(null)}
        onSwitch={setPlacementCompareId}
        onChoose={choosePlacementProgram}
      />
      {DoneSheet()}
      {outreach?.origin === 'root' ? OutreachSheetView() : null}
      {NextStepSheet()}
      {SnoozeSheet()}
      {QuickAddSheet()}
      {ContactPickSheet()}
      {TodayQuickNoteSheet()}
      {RejectedWritesSheet()}
    </SafeAreaView>
  );
}

function FormField({ label, value, onChangeText, placeholder, keyboardType, multiline, inputRef }: { label: string; value: string; onChangeText: (value: string) => void; placeholder: string; keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'number-pad' | 'url'; multiline?: boolean; inputRef?: React.Ref<TextInput> }) {
  return (
    <View style={styles.formField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#99A6A1"
        keyboardType={keyboardType}
        multiline={multiline}
        autoCapitalize={keyboardType === 'email-address' || keyboardType === 'url' ? 'none' : 'sentences'}
        style={[styles.formInput, multiline && styles.multilineInput]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.cream },
  appShell: { flex: 1, alignSelf: 'center', width: '100%', maxWidth: 520, backgroundColor: COLORS.cream, overflow: 'hidden' },
  screen: { flex: 1 },
  desktopShell: { flex: 1, flexDirection: 'row', backgroundColor: COLORS.cream },
  desktopMain: { flex: 1, alignItems: 'center' },
  desktopScreen: { flex: 1, width: '100%', maxWidth: 860 },
  sideNav: { width: 228, backgroundColor: COLORS.white, borderRightWidth: 1, borderRightColor: COLORS.line, paddingTop: 18, paddingBottom: 16, paddingHorizontal: 12, gap: 2 },
  sideBrand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, marginBottom: 18 },
  sideItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10 },
  sideItemActive: { backgroundColor: COLORS.mint },
  sideItemHover: { backgroundColor: COLORS.mintPale },
  sideLabel: { color: COLORS.inkSoft, fontSize: 15, fontWeight: '600' },
  sideLabelActive: { color: COLORS.forest, fontWeight: '800' },
  scrollContent: { paddingHorizontal: 16, paddingTop: Platform.OS === 'android' ? 18 : 8, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 10, marginBottom: 22 },
  headerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexShrink: 1 },
  headerIconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  brandRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 36, height: 36, borderRadius: 12 },
  brandName: { fontSize: 19, fontWeight: '800', color: COLORS.ink, letterSpacing: -0.4 },
  welcomeRow: { marginBottom: 22 },
  eyebrow: { color: COLORS.gray, fontSize: 11, fontWeight: '800', letterSpacing: 1.25, marginBottom: 7 },
  heroTitle: { fontSize: 29, lineHeight: 35, color: COLORS.ink, fontWeight: '800', letterSpacing: -0.9 },
  heroSubtitle: { fontSize: 15, color: COLORS.gray, marginTop: 5 },
  statRow: { flexDirection: 'row', gap: 12, marginBottom: 28 },
  statCard: { flex: 1, backgroundColor: COLORS.white, borderRadius: 20, padding: 17, borderWidth: 1, borderColor: '#E6E9E4' },
  statNumber: { fontSize: 28, fontWeight: '800', color: COLORS.ink, letterSpacing: -0.8 },
  statLabel: { fontSize: 12, color: COLORS.inkSoft, fontWeight: '700', marginTop: 1 },
  statDetail: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 11 },
  statDetailText: { fontSize: 10, color: COLORS.gray, fontWeight: '600' },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, marginTop: 2 },
  sectionTitle: { color: COLORS.ink, fontSize: 18, fontWeight: '800', letterSpacing: -0.35 },
  textAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 },
  textActionLabel: { color: COLORS.forest, fontSize: 12, fontWeight: '800' },
  returnCard: { backgroundColor: COLORS.white, borderRadius: 22, padding: 16, borderWidth: 1, borderColor: '#E5E8E3', marginBottom: 27 },
  returnIntro: { flexDirection: 'row', gap: 12, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  returnIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: COLORS.coralPale, alignItems: 'center', justifyContent: 'center' },
  returnTitle: { color: COLORS.ink, fontSize: 13, lineHeight: 18, fontWeight: '800' },
  returnBody: { color: COLORS.gray, fontSize: 11, lineHeight: 16, marginTop: 4 },
  returnPartner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  returnPartnerName: { color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  returnPartnerType: { color: COLORS.gray, fontSize: 11, marginTop: 2 },
  activityCard: { backgroundColor: COLORS.white, borderRadius: 22, paddingHorizontal: 16, borderWidth: 1, borderColor: '#E5E8E3' },
  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  directionIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  inboundIcon: { backgroundColor: COLORS.mint },
  outboundIcon: { backgroundColor: '#E2EBEE' },
  activityTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  activityBody: { color: COLORS.gray, fontSize: 11, marginTop: 3 },
  activityDate: { color: COLORS.gray, fontSize: 10 },
  activityOutcome: { color: COLORS.forest, fontSize: 10, fontWeight: '800', marginTop: 4 },
  screenIntro: { marginBottom: 20 },
  screenTitle: { color: COLORS.ink, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.8 },
  screenSubtitle: { color: COLORS.gray, fontSize: 14, lineHeight: 20, marginTop: 5, maxWidth: 390 },
  savedMatchesSection: { marginBottom: 18 },
  savedMatchesHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  savedMatchesSubtitle: { color: COLORS.gray, fontSize: 10, lineHeight: 14, marginTop: 3 },
  newMatchButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.forest, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 9 },
  newMatchButtonText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  savedMatchList: { gap: 9, paddingRight: 20 },
  savedMatchCard: { width: 225, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.line, borderRadius: 17, padding: 12 },
  savedMatchCardActive: { borderColor: COLORS.forest, borderWidth: 2, backgroundColor: COLORS.mintPale },
  savedMatchSelectButton: { minHeight: 72 },
  savedMatchTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  savedMatchIcon: { width: 28, height: 28, borderRadius: 9, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center' },
  savedMatchIconComplete: { backgroundColor: COLORS.forest },
  savedMatchName: { flex: 1, color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  savedMatchMeta: { color: COLORS.gray, fontSize: 10, marginTop: 9 },
  savedMatchStatus: { minHeight: 28, color: COLORS.coral, fontSize: 10, lineHeight: 14, fontWeight: '700', marginTop: 5 },
  savedMatchStatusComplete: { color: COLORS.forest },
  savedMatchActions: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  savedMatchRemoveButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 7 },
  savedMatchRemoveButtonText: { color: COLORS.coral, fontSize: 10, fontWeight: '800' },
  noSavedMatches: { color: COLORS.gray, fontSize: 11, lineHeight: 16, backgroundColor: COLORS.white, borderRadius: 15, borderWidth: 1, borderColor: COLORS.line, padding: 13 },
  filterCard: { backgroundColor: COLORS.white, borderRadius: 24, padding: 18, borderWidth: 1, borderColor: '#E5E8E3', marginBottom: 26 },
  matchEditorHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  matchEditorTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  matchEditorStatus: { color: COLORS.gray, fontSize: 10, marginTop: 3 },
  saveMatchButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: COLORS.mint, borderRadius: 13, paddingHorizontal: 11, paddingVertical: 9 },
  saveMatchButtonText: { color: COLORS.forest, fontSize: 10, fontWeight: '800' },
  fieldLabel: { color: COLORS.gray, fontSize: 10, fontWeight: '800', letterSpacing: 1.05, marginBottom: 9, marginTop: 5 },
  dropdownField: { marginBottom: 15 },
  dropdownButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: COLORS.mintPale, borderWidth: 1, borderColor: COLORS.line, borderRadius: 15, paddingHorizontal: 12 },
  dropdownLeading: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  dropdownValue: { flex: 1, flexShrink: 1, color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  dropdownOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(11, 32, 27, 0.42)', paddingBottom: Platform.OS === 'ios' ? 16 : 0, ...WEB_SHEET_OVERLAY },
  dropdownSheet: { maxHeight: '82%', backgroundColor: COLORS.cream, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingBottom: Platform.OS === 'ios' ? 26 : 22, shadowColor: COLORS.ink, shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: -5 }, elevation: 12, ...WEB_SHEET },
  dropdownSheetHandle: { width: 42, height: 5, borderRadius: 3, backgroundColor: '#C4CEC9', alignSelf: 'center', marginTop: 9 },
  dropdownSheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  dropdownSheetEyebrow: { color: COLORS.gray, fontSize: 9, fontWeight: '800', letterSpacing: 1.1, marginBottom: 3 },
  dropdownSheetTitle: { color: COLORS.ink, fontSize: 18, fontWeight: '800' },
  dropdownOptions: { padding: 12, paddingBottom: 28 },
  dropdownOption: { minHeight: 50, flexDirection: 'row', alignItems: 'center', borderRadius: 13, paddingHorizontal: 13, paddingVertical: 9, marginBottom: 4 },
  dropdownOptionActive: { backgroundColor: COLORS.mint },
  dropdownOptionText: { color: COLORS.inkSoft, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  dropdownOptionTextActive: { color: COLORS.forest, fontWeight: '800' },
  dropdownOptionDetail: { color: COLORS.gray, fontSize: 9, marginTop: 2 },
  multiSelectCount: { minWidth: 23, height: 23, borderRadius: 12, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  multiSelectCountText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  multiSelectDone: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.forest, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 8 },
  multiSelectDoneText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  multiSelectActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 13 },
  multiSelectSelectionText: { color: COLORS.gray, fontSize: 10, fontWeight: '700' },
  multiSelectClearButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -12 },
  multiSelectClear: { color: COLORS.coral, fontSize: 10, fontWeight: '800' },
  multiSelectOptionText: { flex: 1 },
  insuranceHint: { color: COLORS.gray, fontSize: 10, lineHeight: 15, marginTop: -8, marginBottom: 14, paddingHorizontal: 2 },
  networkPreferenceRow: { flexDirection: 'row', gap: 9, marginBottom: 7 },
  networkPreferenceOption: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.mintPale, paddingHorizontal: 12 },
  networkPreferenceOptionSelected: { borderColor: COLORS.sage, backgroundColor: COLORS.mint },
  networkPreferenceText: { flex: 1, color: COLORS.inkSoft, fontSize: 11, fontWeight: '700' },
  networkPreferenceTextSelected: { color: COLORS.forest, fontWeight: '800' },
  networkPreferenceHint: { color: COLORS.gray, fontSize: 10, lineHeight: 15, marginBottom: 14, paddingHorizontal: 2 },
  wrapPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: COLORS.mintPale, borderWidth: 1, borderColor: COLORS.line },
  pillActive: { backgroundColor: COLORS.forest, borderColor: COLORS.forest },
  pillText: { color: COLORS.inkSoft, fontSize: 12, fontWeight: '700' },
  pillTextActive: { color: COLORS.white },
  budgetRow: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: COLORS.mintPale, borderRadius: 15, padding: 12, marginBottom: 18 },
  budgetIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  inputCaption: { color: COLORS.gray, fontSize: 10, fontWeight: '700' },
  inlineInput: { color: COLORS.ink, fontSize: 14, fontWeight: '700', paddingVertical: 2 },
  budgetValue: { color: COLORS.forest, fontSize: 14, fontWeight: '800' },
  resultsHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  resultsCount: { color: COLORS.gray, fontSize: 11, marginTop: 2 },
  rankBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: COLORS.mint, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 14 },
  rankBadgeText: { color: COLORS.forest, fontSize: 10, fontWeight: '800' },
  matchCard: { backgroundColor: COLORS.white, borderRadius: 22, padding: 15, marginBottom: 12, borderWidth: 1, borderColor: '#E2E7E3' },
  bestMatchCard: { borderColor: COLORS.sage, borderWidth: 1.5 },
  matchCardContent: { flexDirection: 'row' },
  matchRank: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.forest, marginRight: 11 },
  matchRankText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  matchMain: { flex: 1 },
  matchTopLine: { flexDirection: 'row', alignItems: 'flex-start' },
  matchOrg: { color: COLORS.ink, fontSize: 15, fontWeight: '800' },
  matchLocation: { color: COLORS.gray, fontSize: 11, marginTop: 3 },
  scoreBlock: { alignItems: 'flex-end', marginLeft: 7 },
  scoreNumber: { color: COLORS.forest, fontSize: 18, fontWeight: '900' },
  scoreLabel: { color: COLORS.gray, fontSize: 8, fontWeight: '800', letterSpacing: 0.8 },
  matchReason: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: 12, backgroundColor: COLORS.mintPale, borderRadius: 11, padding: 9 },
  matchReasonText: { flex: 1, color: COLORS.inkSoft, fontSize: 11, lineHeight: 15, fontWeight: '600' },
  matchDetails: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  matchDetailText: { color: COLORS.gray, fontSize: 10, fontWeight: '600' },
  matchInsuranceText: { flex: 1, flexShrink: 1, marginRight: 8 },
  matchPriceText: { flexShrink: 0, color: COLORS.gray, fontSize: 10, fontWeight: '600', textAlign: 'right' },
  matchFlags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  credentialChipRow: { flexDirection: 'row', marginTop: 7 },
  askProgramsButton: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: COLORS.white, borderRadius: 18, borderWidth: 1, borderColor: COLORS.forest, padding: 14, marginBottom: 14 },
  askProgramsTitle: { color: COLORS.forest, fontSize: 14, fontWeight: '800' },
  askProgramsBody: { color: COLORS.inkSoft, fontSize: 12, lineHeight: 17, marginTop: 2 },
  placementTodayFirstRow: { borderTopWidth: 0 },
  placementTodayNew: { color: COLORS.forest, fontSize: 12, fontWeight: '800', marginTop: 2 },
  credentialWatchCard: { backgroundColor: COLORS.white, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, padding: 14, gap: 4 },
  credentialWatchIntro: { color: COLORS.inkSoft, fontSize: 12, lineHeight: 17, marginBottom: 4 },
  credentialWatchRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#EEF0EE' },
  credentialWatchName: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  credentialWatchLine: { color: COLORS.inkSoft, fontSize: 12, marginTop: 2 },
  credentialWatchLineExpired: { color: COLORS.coral, fontSize: 12, fontWeight: '700', marginTop: 2 },
  bedLineOpen: { color: COLORS.forest, fontSize: 11, fontWeight: '700', marginTop: 7 },
  bedLineUnconfirmed: { color: COLORS.gray, fontSize: 11, fontWeight: '700', marginTop: 7 },
  familyCostLine: { color: COLORS.inkSoft, fontSize: 11, fontWeight: '700', marginTop: 7 },
  verifyBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F3F3EF', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 5 },
  verifyBadgeText: { color: COLORS.inkSoft, fontSize: 9, fontWeight: '800' },
  disclosureBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.coralPale, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 5, flexShrink: 1 },
  disclosureBadgeText: { color: COLORS.coral, fontSize: 9, fontWeight: '800', flexShrink: 1 },
  matchFieldHint: { color: COLORS.gray, fontSize: 10, lineHeight: 15, marginTop: 8, marginBottom: 14, paddingHorizontal: 2 },
  mustHaveBlock: { marginTop: -4, marginBottom: 12 },
  placementReasonBlock: { marginTop: 4, marginBottom: 16 },
  placementReasonHint: { color: COLORS.gray, fontSize: 11, lineHeight: 16, marginTop: -4, marginBottom: 10 },
  assignReferralButton: { minHeight: 44, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: COLORS.forest, borderRadius: 13, marginTop: 13, paddingHorizontal: 12, overflow: 'hidden' },
  // The client's name can be long: shrink and end with an ellipsis inside the button.
  assignReferralButtonText: { color: COLORS.white, fontSize: 11, fontWeight: '800', flexShrink: 1, minWidth: 0 },
  directoryTitleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 18 },
  globalDirectoryBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#EFF4FF', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 16 },
  fieldyBanner: { backgroundColor: '#EDF4EF', borderWidth: 1, borderColor: '#BFD8C8' },
  globalDirectoryCopy: { flex: 1 },
  globalDirectoryTitle: { fontSize: 15, fontWeight: '700', color: '#175CD3' },
  globalDirectorySubtitle: { fontSize: 12.5, color: '#667085', marginTop: 1 },
  directoryTitleCopy: { flex: 1, minWidth: 0 },
  addButton: { minHeight: 44, flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.forest, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 10 },
  addButtonText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  caseHeaderActions: { flexShrink: 0, alignItems: 'stretch', gap: 6 },
  businessButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, paddingHorizontal: 10 },
  businessButtonText: { color: COLORS.forest, fontSize: 10, fontWeight: '800' },
  roundAdd: { width: 44, height: 44, borderRadius: 15, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: COLORS.white, borderRadius: 16, paddingHorizontal: 14, height: 50, borderWidth: 1, borderColor: COLORS.line },
  searchInput: { flex: 1, color: COLORS.ink, fontSize: 13, outlineStyle: 'none' } as any,
  searchClearButton: { width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  directoryDropdown: { marginTop: 14 },
  directoryCountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9, paddingHorizontal: 2 },
  directoryCount: { color: COLORS.gray, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  partnerCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 15, marginBottom: 12, borderWidth: 1, borderColor: '#E3E7E3' },
  partnerCardCompact: { padding: 12 },
  partnerCardTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  partnerCardIdentity: { flex: 1 },
  partnerOrg: { color: COLORS.ink, fontSize: 15, fontWeight: '800' },
  partnerName: { color: COLORS.gray, fontSize: 11, marginTop: 3 },
  initials: { backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center' },
  initialsText: { color: COLORS.forest, fontWeight: '900', letterSpacing: -0.5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 12 },
  typeBadge: { backgroundColor: COLORS.mintPale, borderRadius: 9, paddingHorizontal: 8, paddingVertical: 5 },
  partnerTypeBadge: { flexShrink: 1, maxWidth: '74%' },
  typeBadgeText: { color: COLORS.forest, fontSize: 10, fontWeight: '800' },
  metaText: { color: COLORS.gray, fontSize: 11 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  miniTag: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 4, backgroundColor: '#F3F3EF' },
  miniTagText: { color: COLORS.inkSoft, fontSize: 9, fontWeight: '600' },
  moreTags: { color: COLORS.gray, fontSize: 10, alignSelf: 'center', fontWeight: '700' },
  partnerFooter: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#EFF1EF' },
  partnerFooterText: { flex: 1, flexShrink: 1, color: COLORS.gray, fontSize: 10, fontWeight: '600' },
  cardShareButton: { width: 44, height: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.mint },
  emptyState: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 28 },
  emptyIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  emptyBody: { color: COLORS.gray, fontSize: 12, textAlign: 'center', lineHeight: 18, marginTop: 6 },
  ledgerSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: COLORS.white, borderRadius: 22, paddingVertical: 19, borderWidth: 1, borderColor: COLORS.line, marginBottom: 12 },
  ledgerMetric: { flex: 1, alignItems: 'center' },
  ledgerIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  ledgerNumber: { color: COLORS.ink, fontSize: 22, fontWeight: '800' },
  ledgerLabel: { color: COLORS.gray, fontSize: 10, fontWeight: '600', marginTop: 2 },
  ledgerDivider: { width: 1, height: 52, backgroundColor: COLORS.line },
  quickLogRow: { flexDirection: 'row', gap: 10, marginBottom: 26 },
  quickLogButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 15, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.line, paddingVertical: 12 },
  quickLogText: { color: COLORS.inkSoft, fontSize: 12, fontWeight: '700' },
  referralFilterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 10, marginBottom: 10 },
  referralFilterButton: { minHeight: 38, justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, paddingHorizontal: 11 },
  referralFilterButtonActive: { backgroundColor: COLORS.forest, borderColor: COLORS.forest },
  referralFilterText: { color: COLORS.inkSoft, fontSize: 10, fontWeight: '800' },
  referralFilterTextActive: { color: COLORS.white },
  referralFilterCount: { flex: 1, minWidth: 70, color: COLORS.gray, fontSize: 9, textAlign: 'right', paddingRight: 2 },
  referralList: { backgroundColor: COLORS.white, borderRadius: 22, paddingHorizontal: 15, borderWidth: 1, borderColor: COLORS.line, marginBottom: 27 },
  referralRow: { flexDirection: 'row', gap: 11, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  referralDirectionLine: { width: 3, borderRadius: 2 },
  referralTop: { flexDirection: 'row', justifyContent: 'space-between' },
  referralClient: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  referralDate: { color: COLORS.gray, fontSize: 10 },
  referralPartner: { color: COLORS.gray, fontSize: 11, marginTop: 4 },
  referralOutcome: { alignSelf: 'flex-start', backgroundColor: COLORS.mintPale, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 4, marginTop: 8 },
  referralOutcomeText: { color: COLORS.forest, fontSize: 9, fontWeight: '800' },
  balanceRow: { marginBottom: 16 },
  balanceNameRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 7 },
  balanceName: { flex: 1, color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  balanceNumbers: { color: COLORS.gray, fontSize: 10 },
  bottomNav: { flexDirection: 'row', paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 7 : 10, backgroundColor: COLORS.white, borderTopWidth: 1, borderTopColor: COLORS.line, shadowColor: COLORS.ink, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: -4 } },
  navItem: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3 },
  navIconWrap: { width: 40, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  navIconActive: { backgroundColor: COLORS.forest },
  navLabel: { color: COLORS.gray, fontSize: 9, fontWeight: '600' },
  navLabelActive: { color: COLORS.forest, fontWeight: '800' },
  modalPage: { flex: 1, backgroundColor: COLORS.cream, ...WEB_PAGE },
  modalHandle: { width: 42, height: 5, borderRadius: 3, backgroundColor: '#C8D0CC', alignSelf: 'center', marginTop: 8 },
  modalHeader: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 14, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  modalHeaderTitle: { flex: 1, flexShrink: 1, textAlign: 'center', color: COLORS.ink, fontSize: 15, fontWeight: '800' },
  closeButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  modalHeaderAction: { minWidth: 44, minHeight: 44, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: COLORS.forest, fontSize: 14, fontWeight: '800' },
  modalContent: { paddingHorizontal: 20, paddingBottom: 34 },
  profileHero: { alignItems: 'center', paddingVertical: 24 },
  profileOrg: { color: COLORS.ink, fontSize: 22, fontWeight: '800', letterSpacing: -0.5, marginTop: 12 },
  profileName: { color: COLORS.gray, fontSize: 13, marginTop: 4 },
  profileMeta: { flexDirection: 'row', gap: 9, alignItems: 'center', marginTop: 11 },
  profileActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  profileAction: { flexGrow: 1, flexBasis: '30%', minWidth: 80, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: COLORS.white, borderRadius: 16, paddingHorizontal: 6, paddingVertical: 10, borderWidth: 1, borderColor: COLORS.line },
  profileActionText: { color: COLORS.inkSoft, fontSize: 11, lineHeight: 15, textAlign: 'center', fontWeight: '700' },
  profileBalanceCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: COLORS.coralPale, borderRadius: 18, padding: 16, marginBottom: 18 },
  profileBalanceTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  profileCounts: { alignItems: 'flex-end', gap: 3 },
  profileCount: { color: COLORS.gray, fontSize: 11, fontWeight: '700' },
  infoCard: { backgroundColor: COLORS.white, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: COLORS.line },
  infoTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '800', marginBottom: 4 },
  infoLine: { flexDirection: 'row', gap: 11, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#EEF0EE' },
  infoLabel: { color: COLORS.gray, fontSize: 10, marginBottom: 3 },
  infoValue: { color: COLORS.inkSoft, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  infoTitleStandalone: { color: COLORS.ink, fontSize: 14, fontWeight: '800', marginTop: 21 },
  specialtyTag: { backgroundColor: COLORS.mint, borderRadius: 11, paddingHorizontal: 10, paddingVertical: 7 },
  specialtyText: { color: COLORS.forest, fontSize: 10, fontWeight: '700' },
  noteCard: { backgroundColor: COLORS.white, borderRadius: 17, padding: 15, marginTop: 9, borderWidth: 1, borderColor: COLORS.line },
  noteText: { color: COLORS.inkSoft, fontSize: 12, lineHeight: 19 },
  directoryStatusRow: { flexDirection: 'row', marginBottom: 9 },
  directoryDeclinedBadge: { backgroundColor: COLORS.coralPale },
  directoryDeclinedText: { color: COLORS.ink },
  directoryHint: { marginTop: 8 },
  directoryButtonBusy: { opacity: 0.7 },
  contactCard: { marginTop: 18, backgroundColor: COLORS.white, borderRadius: 17, padding: 14, gap: 11, borderWidth: 1, borderColor: COLORS.line },
  contactLine: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  contactText: { color: COLORS.inkSoft, fontSize: 12 },
  formContent: { padding: 20, paddingBottom: 42 },
  formIntro: { color: COLORS.gray, fontSize: 13, lineHeight: 19, marginBottom: 20 },
  formField: { marginBottom: 15 },
  formInput: { backgroundColor: COLORS.white, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 14, color: COLORS.ink, fontSize: 13, outlineStyle: 'none' } as any,
  timeEntryRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  timeInputField: { flex: 1, minWidth: 0 },
  timePeriodField: { width: 132 },
  timePeriodRow: { flexDirection: 'row', gap: 6 },
  multilineInput: { minHeight: 94, paddingTop: 13, textAlignVertical: 'top' },
  formRow: { flexDirection: 'row', gap: 10 },
  networkPlanRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.mintPale, borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, paddingHorizontal: 12, marginTop: -7, marginBottom: 15 },
  networkPlanName: { flex: 1, color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  networkCheck: { minWidth: 54, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 11, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, paddingHorizontal: 8 },
  networkCheckActive: { borderColor: COLORS.forest, backgroundColor: COLORS.mint },
  networkCheckText: { color: COLORS.gray, fontSize: 11, fontWeight: '800' },
  networkCheckTextActive: { color: COLORS.forest },
  primaryButton: { backgroundColor: COLORS.forest, borderRadius: 16, minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  primaryButtonText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  matchedReferralBanner: { flexDirection: 'row', gap: 11, alignItems: 'center', backgroundColor: COLORS.mint, borderRadius: 17, padding: 14, marginBottom: 20 },
  matchedReferralIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: COLORS.white, alignItems: 'center', justifyContent: 'center' },
  matchedReferralTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  matchedReferralBody: { color: COLORS.gray, fontSize: 10, lineHeight: 15, marginTop: 3 },
  segmented: { flexDirection: 'row', backgroundColor: COLORS.mintPale, borderRadius: 15, padding: 4, marginBottom: 9 },
  segment: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: 12 },
  segmentActive: { backgroundColor: COLORS.forest },
  segmentText: { color: COLORS.inkSoft, fontSize: 12, fontWeight: '700' },
  segmentTextActive: { color: COLORS.white },
  directionExplainer: { color: COLORS.gray, fontSize: 11, lineHeight: 16, marginBottom: 20 },
  partnerPicker: { gap: 9, paddingBottom: 20 },
  partnerPick: { width: 102, minHeight: 88, backgroundColor: COLORS.white, borderRadius: 16, alignItems: 'center', justifyContent: 'center', padding: 9, borderWidth: 1, borderColor: COLORS.line },
  partnerPickActive: { borderColor: COLORS.forest, borderWidth: 2, backgroundColor: COLORS.mintPale },
  partnerPickText: { color: COLORS.inkSoft, fontSize: 9, lineHeight: 12, textAlign: 'center', fontWeight: '600', marginTop: 6 },
  partnerPickTextActive: { color: COLORS.forest, fontWeight: '800' },
  privacyHint: { color: COLORS.gray, fontSize: 10, lineHeight: 15, marginTop: -6, marginBottom: 18 },
  offlineBadge: { maxWidth: '58%', flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.mintPale, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5, borderWidth: 1, borderColor: COLORS.line },
  offlineBadgeText: { flexShrink: 1, color: COLORS.gray, fontSize: 9, lineHeight: 12, fontWeight: '700' },
  rejectedNotice: { backgroundColor: '#F7E7E1', borderColor: '#E9C5B8' },
  cardReadNotice: { backgroundColor: COLORS.mintPale, borderRadius: 12, borderWidth: 1, borderColor: COLORS.sage, padding: 12, gap: 6, marginBottom: 16 },
  cardReadTitle: { color: COLORS.forest, fontSize: 14, lineHeight: 19, fontWeight: '800' },
  cardReadText: { color: COLORS.inkSoft, fontSize: 13, lineHeight: 18 },
  cardReadDifference: { borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 6, gap: 4 },
  cardReadButton: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: COLORS.forest },
  cardReadButtonText: { color: COLORS.forest, fontSize: 13, fontWeight: '800' },
  textButtonCenter: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  refreshNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.mintPale, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 12 },
  refreshNoticeText: { flex: 1, color: COLORS.gray, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  cadenceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  touchLogList: { marginTop: 12, backgroundColor: COLORS.white, borderRadius: 17, paddingHorizontal: 14, borderWidth: 1, borderColor: COLORS.line },
  touchLogRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#EEF0EE' },
  touchLogIcon: { width: 28, height: 28, borderRadius: 9, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center' },
  touchLogTitle: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  touchLogNote: { color: COLORS.gray, fontSize: 10, marginTop: 2 },
  touchLogDate: { color: COLORS.gray, fontSize: 10 },
  prePromptBody: { padding: 20, paddingBottom: 26 },
  keyboardSheetScroll: { flexShrink: 1 },
  stepFormSheet: { height: '92%', maxHeight: '92%' },
  stepFormScroll: { flex: 1 },
  stepFormContent: { paddingBottom: 44 },
  stepFormScrollHint: { color: COLORS.forest, fontSize: 12, fontWeight: '700', lineHeight: 18, marginTop: -8, marginBottom: 12 },
  prePromptIcon: { width: 52, height: 52, borderRadius: 18, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  prePromptTitle: { color: COLORS.ink, fontSize: 18, fontWeight: '800', letterSpacing: -0.35, marginBottom: 8 },
  prePromptText: { color: COLORS.gray, fontSize: 13, lineHeight: 19, marginBottom: 20 },
  prePromptNotNow: { alignItems: 'center', paddingVertical: 12 },
  prePromptNotNowText: { color: COLORS.gray, fontSize: 12, fontWeight: '700' },
  // Match Packet
  matchActionRow: { flexDirection: 'row', gap: 8, marginTop: 13 },
  matchActionFlex: { flex: 1, marginTop: 0 },
  packetButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.mint, borderRadius: 13, paddingHorizontal: 13, flexShrink: 0 },
  packetButtonText: { color: COLORS.forest, fontSize: 11, fontWeight: '800' },
  savedMatchPacketButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 9, backgroundColor: COLORS.mint, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6, alignSelf: 'flex-start' },
  savedMatchPacketButtonText: { color: COLORS.forest, fontSize: 10, fontWeight: '800' },
  savedMatchAnswersButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6, backgroundColor: COLORS.mint, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6, alignSelf: 'flex-start' },
  packetReminder: { color: COLORS.coral, fontSize: 10, lineHeight: 15, marginTop: -4, marginBottom: 14, fontWeight: '700' },
  packetEditor: { minHeight: 260, paddingTop: 13, textAlignVertical: 'top', lineHeight: 19 },
  packetShareHint: { color: COLORS.gray, fontSize: 10, lineHeight: 15, marginTop: 12, textAlign: 'center' },
  // Follow-ups
  followUpCard: { backgroundColor: COLORS.white, borderRadius: 22, paddingHorizontal: 16, borderWidth: 1, borderColor: '#E5E8E3', marginBottom: 27 },
  followUpRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  followUpIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: COLORS.coralPale, alignItems: 'center', justifyContent: 'center' },
  followUpTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  followUpMeta: { color: COLORS.gray, fontSize: 11, marginTop: 3 },
  followUpActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 9 },
  followUpActionDone: { minHeight: 44, justifyContent: 'center', backgroundColor: COLORS.forest, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
  followUpActionDoneText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  followUpAction: { minHeight: 44, justifyContent: 'center', backgroundColor: COLORS.mintPale, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: COLORS.line },
  followUpActionText: { color: COLORS.inkSoft, fontSize: 10, fontWeight: '700' },
  // Outcome capture
  outcomeNotYet: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, marginBottom: 10 },
  outcomeNotYetText: { color: COLORS.blue, fontSize: 12, fontWeight: '700' },
  starRow: { flexDirection: 'row', gap: 8, marginBottom: 18 },
  starButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', padding: 4 },
  // Case files
  caseRevenueCard: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: COLORS.white, borderRadius: 17, borderWidth: 1, borderColor: COLORS.line, marginBottom: 14, paddingVertical: 14, paddingHorizontal: 12 },
  caseRevenueMetric: { flex: 1, minWidth: 0, paddingHorizontal: 6 },
  caseRevenueLabel: { color: COLORS.gray, fontSize: 8, lineHeight: 11, fontWeight: '800', letterSpacing: 0.4 },
  caseRevenueValue: { color: COLORS.forest, fontSize: 20, fontWeight: '900', marginTop: 4 },
  caseRevenueDivider: { width: 1, backgroundColor: COLORS.line, marginHorizontal: 8 },
  businessDetailRow: { flexDirection: 'row', gap: 12, marginTop: 6 },
  businessDetailMetric: { flex: 1, minWidth: 0 },
  businessDetailValue: { color: COLORS.inkSoft, fontSize: 11, lineHeight: 16, fontWeight: '700' },
  businessLostReason: { color: COLORS.coral, fontSize: 10, lineHeight: 15, marginTop: 11 },
  caseRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  caseRowIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  caseRowTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '700' },
  caseRowMetaLine: { flexDirection: 'row', gap: 6, marginTop: 5 },
  caseRowMeta: { color: COLORS.gray, fontSize: 10, marginTop: 5 },
  caseChip: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 4, alignSelf: 'flex-start' },
  caseChipText: { fontSize: 9, fontWeight: '800' },
  caseChipLarge: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, justifyContent: 'center' },
  caseChipLargeText: { fontSize: 12, textTransform: 'capitalize' },
  caseSearchHint: { color: COLORS.gray, fontSize: 12, lineHeight: 18, padding: 14 },
  closedToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 2, marginBottom: 8 },
  closedToggleText: { color: COLORS.gray, fontSize: 12, fontWeight: '800' },
  showMoreButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, marginBottom: 14 },
  showMoreText: { color: COLORS.forest, fontSize: 14, fontWeight: '700' },
  caseSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  caseSectionAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 6 },
  caseSectionActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  caseSectionActionText: { color: COLORS.forest, fontSize: 12, fontWeight: '800' },
  caseSectionHint: { color: COLORS.gray, fontSize: 9, lineHeight: 13, marginTop: 2, maxWidth: 250 },
  caseNextStepRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  caseEmptyNote: { color: COLORS.gray, fontSize: 11, lineHeight: 17, backgroundColor: COLORS.white, borderRadius: 15, borderWidth: 1, borderColor: COLORS.line, padding: 13, marginTop: 9 },
  caseContactRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  caseContactEditTarget: { minHeight: 44, justifyContent: 'center' },
  caseContactNameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  caseContactName: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  caseContactMeta: { color: COLORS.gray, fontSize: 10, marginTop: 3 },
  caseContactActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 9 },
  caseContactAction: { minWidth: 44, minHeight: 44, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  caseContactActionText: { color: COLORS.forest, fontSize: 10, fontWeight: '800' },
  caseComposer: { backgroundColor: COLORS.white, borderRadius: 17, padding: 10, borderWidth: 1, borderColor: COLORS.line, marginTop: 9, marginBottom: 4 },
  caseComposerKinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 9 },
  caseKindPill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: COLORS.mintPale, borderWidth: 1, borderColor: COLORS.line },
  caseKindPillActive: { backgroundColor: COLORS.forest, borderColor: COLORS.forest },
  caseKindPillText: { color: COLORS.inkSoft, fontSize: 10, fontWeight: '700' },
  caseKindPillTextActive: { color: COLORS.white },
  caseComposerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  caseComposerSend: { width: 44, height: 44, borderRadius: 14, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center' },
  casePaymentRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  casePaymentPicker: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COLORS.mintPale, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 10, minHeight: 44, marginTop: 4 },
  casePaymentPickerText: { color: COLORS.ink, fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  caseAmountInput: { backgroundColor: COLORS.mintPale, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 10, minHeight: 44, marginTop: 4, color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  caseAddPaymentButton: { minHeight: 46, borderRadius: 13, backgroundColor: COLORS.forest, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 12 },
  caseAddPaymentButtonText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  casePaymentHint: { color: COLORS.gray, fontSize: 9, lineHeight: 14, marginTop: 9 },
  paymentTotalCard: { backgroundColor: COLORS.mintPale, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, padding: 16, marginBottom: 18 },
  paymentTotalValue: { color: COLORS.forest, fontSize: 28, fontWeight: '900', marginTop: 4 },
  paymentTotalPreview: { color: COLORS.inkSoft, fontSize: 12, fontWeight: '700', marginTop: 6 },
  caseDocAddRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  caseDocGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 11 },
  caseDocTile: { width: '31%', backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 10 },
  caseDocTileBody: { alignItems: 'center', gap: 6, minHeight: 74 },
  caseDocLabel: { color: COLORS.ink, fontSize: 10, fontWeight: '700', textAlign: 'center' },
  caseDocSize: { color: COLORS.gray, fontSize: 9 },
  caseDocDelete: { position: 'absolute', top: -8, right: -8, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  caseLinkedRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EDF0ED' },
  caseOpenInMatch: { color: COLORS.forest, fontSize: 11, fontWeight: '800' },
  docViewOverlay: { flex: 1, backgroundColor: 'rgba(11, 32, 27, 0.94)' },
  docViewHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 54, paddingBottom: 10 },
  docViewTitle: { flex: 1, color: COLORS.white, fontSize: 15, fontWeight: '800' },
  docViewImage: { flex: 1, marginBottom: 30 },
  // Today Command Center
  todaySection: { marginBottom: 16 },
  todayScopeBlock: { marginBottom: 10 },
  todaySectionHeader: { color: COLORS.gray, fontSize: 11, fontWeight: '800', letterSpacing: 1.1, marginBottom: 7, marginTop: 2 },
  todaySectionHeaderOverdue: { color: COLORS.coral },
  todayRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: COLORS.white, borderRadius: 15, padding: 11, marginBottom: 7, borderWidth: 1, borderColor: '#E5E8E3' },
  todayRowOverdue: { borderLeftWidth: 3, borderLeftColor: COLORS.coral },
  todayKindIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center' },
  todayKindIconOverdue: { backgroundColor: COLORS.coralPale },
  todayRowBody: { flex: 1 },
  todayRowTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '700', lineHeight: 17 },
  todayRowMeta: { color: COLORS.gray, fontSize: 10, marginTop: 2 },
  todayOverdueBadge: { color: COLORS.coral, fontSize: 10, fontWeight: '800', marginTop: 3 },
  todayLeadBadgeRow: { marginTop: 4, gap: 2 },
  todayLeadClock: { color: COLORS.forest, fontSize: 11, fontWeight: '800' },
  todayLeadClockLate: { color: COLORS.coral },
  todayLeadDanger: { color: COLORS.coral, fontSize: 11, fontWeight: '800' },
  todaySectionHeaderLead: { color: COLORS.forest },
  heroRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  heroTitleGrow: { flex: 1 },
  todayLeadCall: { minHeight: 44, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: COLORS.mintPale, borderRadius: 12 },
  todayLeadCallText: { fontSize: 14, fontWeight: '700', color: COLORS.forest },
  todayActionRow: { flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  todayIconButton: { width: 44, height: 44, borderRadius: 12, backgroundColor: COLORS.mintPale, borderWidth: 1, borderColor: COLORS.line, alignItems: 'center', justifyContent: 'center' },
  todayTakeButton: { marginTop: 8, flex: 0 },
  todayDoneButton: { flex: 1, minHeight: 44, borderRadius: 12, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center' },
  todayDoneButtonText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  fab: { position: 'absolute', right: 18, bottom: 18, width: 54, height: 54, borderRadius: 19, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center', shadowColor: COLORS.ink, shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  sheetSecondaryButton: { minHeight: 46, borderRadius: 14, backgroundColor: COLORS.mint, alignItems: 'center', justifyContent: 'center', marginTop: 10, paddingHorizontal: 12 },
  sheetSecondaryButtonText: { color: COLORS.forest, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  contactPickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: COLORS.white, borderRadius: 13, borderWidth: 1, borderColor: COLORS.line, padding: 12, marginBottom: 7 },
  contactPickName: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  contactPickMeta: { color: COLORS.gray, fontSize: 10, marginTop: 2 },
});
