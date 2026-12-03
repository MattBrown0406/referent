import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { Partner, Referral, ReferralMatch } from '../data';
import type { CaseRecord } from './cases';
import type { FollowUp } from './store';
import { parsePendingLeads, pendingFirstCallFollowUps, pendingLeadsKey } from './pending-leads';

// ─── Behavior ───────────────────────────────────────────────────────────────

let handlerInstalled = false;
let scheduleGeneration = 0;
let scheduleOwnerId: string | null = null;
let scheduleChain: Promise<void> = Promise.resolve();
const handledResponseIds = new Set<string>();

export function ensureNotificationHandler(): void {
  if (handlerInstalled) return;
  handlerInstalled = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

// ─── Permission + channel ───────────────────────────────────────────────────

export type NotificationPermissionState = 'authorized' | 'askable' | 'blocked' | 'unsupported';

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('referralfit', {
    name: 'ReferralFit',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

export function permissionAllowsNotifications(status: Notifications.NotificationPermissionsStatus): boolean {
  if (status.granted) return true;
  const iosStatus = status.ios?.status;
  return iosStatus === Notifications.IosAuthorizationStatus.AUTHORIZED
    || iosStatus === Notifications.IosAuthorizationStatus.PROVISIONAL
    || iosStatus === Notifications.IosAuthorizationStatus.EPHEMERAL;
}

export async function getNotificationPermissionState(): Promise<NotificationPermissionState> {
  ensureNotificationHandler();
  if (Platform.OS === 'web') return 'unsupported';
  try {
    await ensureAndroidChannel();
    const current = await Notifications.getPermissionsAsync();
    if (permissionAllowsNotifications(current)) return 'authorized';
    return current.canAskAgain ? 'askable' : 'blocked';
  } catch {
    return 'unsupported';
  }
}

// Native permission requests are deliberately isolated to this user-initiated
// function. Background hydration/sync paths may inspect permission, but must
// never cause an OS prompt.
export async function requestNotificationPermission(): Promise<boolean> {
  ensureNotificationHandler();
  if (Platform.OS === 'web') return false;
  try {
    await ensureAndroidChannel();
    const current = await Notifications.getPermissionsAsync();
    if (permissionAllowsNotifications(current)) return true;
    if (!current.canAskAgain) return false;
    const requested = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    return permissionAllowsNotifications(requested);
  } catch {
    return false;
  }
}

// ─── Going-cold formula (mirrors the partners_going_cold view) ──────────────

function startOfToday(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function daysBetween(a: Date, b: Date): number {
  const aDay = startOfToday(a).getTime();
  const bDay = startOfToday(b).getTime();
  return Math.round((bDay - aDay) / 86400000);
}

// lastContact is a YYYY-MM-DD stamp: a LOCAL calendar day. new Date('2026-10-20')
// would be UTC midnight — the evening before in US time zones — and every
// cadence would count one day too many (mirrors partnerDaysSinceContact in
// today.ts, so reminders and Today agree).
function parseContactBasis(basis: string): Date {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(basis);
  return dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(basis);
}

function daysSinceContact(partner: Partner, now = new Date()): number {
  const basis = partner.lastContact || partner.createdAt || '';
  const parsed = parseContactBasis(basis);
  const basisDay = Number.isNaN(parsed.getTime()) ? startOfToday(now) : startOfToday(parsed);
  return Math.max(0, daysBetween(basisDay, now));
}

export type ColdPartner = { partner: Partner; daysSince: number; overdueBy: number };

export function partnersGoingCold(partners: Partner[], now = new Date()): ColdPartner[] {
  return partners
    .filter((partner) => partner.touchCadenceDays != null && partner.touchCadenceDays > 0)
    .map((partner) => {
      const daysSince = daysSinceContact(partner, now);
      const cadence = partner.touchCadenceDays as number;
      return { partner, daysSince, overdueBy: daysSince - cadence };
    })
    .filter((entry) => entry.overdueBy > 0)
    .sort((a, b) => b.overdueBy - a.overdueBy);
}

// ─── Scheduling ─────────────────────────────────────────────────────────────

const MAX_SCHEDULED = 50; // iOS hard limit is 64 — stay well under it.

// Lock-screen copy is generic on purpose. A reminder shows on a locked phone
// and in Notification Center, where anyone nearby can read it: no client,
// family, case, program, or partner name ever goes into a title or body.
// Counts and clock times are fine. The tap opens the app, which shows the item
// after unlock. (Server-sent pushes follow the same rule; docs/NOTIFICATIONS.md.)
export const GENERIC_FOLLOW_UP_BODY = 'A follow-up is due. Open ReferralFit to see it.';

function clockLabel(dueTime: string): string {
  const [hourRaw, minuteRaw] = dueTime.split(':');
  const hour24 = Number(hourRaw) || 0;
  const minute = String(minuteRaw || '00').padStart(2, '0').slice(0, 2);
  const hour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour}:${minute} ${hour24 >= 12 ? 'PM' : 'AM'}`;
}
const RENAG_DAYS = 2;
const RENAG_OCCURRENCES = 3;

// ─── First call on a new lead ───────────────────────────────────────────────
// A lead taken in the app has its first call due at the practice's target
// (15 minutes unless changed), on the clock: dueTime. The daily reminders
// below only look at the day, so on their own the first nudge for a lead
// taken at 2 PM was the next 9 AM. This is an alarm at the due time, and one
// more FIRST_CALL_RENAG_MINUTES later while the call is still not made.
// Logging a call or text to the lead (first touch), completing the step, or
// snoozing it ends the alarm: the schedule is rebuilt from what is open.
export const FIRST_CALL_RENAG_MINUTES = 15;
export const FIRST_CALL_ALARM_TITLE = 'New lead waiting';
export const FIRST_CALL_ALARM_BODY = 'A new lead is due a first call. Open ReferralFit to call back.';

export function firstCallAlarmTimes(followUp: FollowUp, now: Date, firstTouched: boolean): Date[] {
  if (followUp.status !== 'open' || followUp.kind !== 'first_call' || !followUp.dueTime) return [];
  if (firstTouched || followUp.snoozedUntil) return [];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(followUp.dueOn);
  const time = /^(\d{2}):(\d{2})/.exec(followUp.dueTime);
  if (!match || !time) return [];
  const due = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(time[1]), Number(time[2]), 0);
  if (Number.isNaN(due.getTime())) return [];
  const renag = new Date(due.getTime() + FIRST_CALL_RENAG_MINUTES * 60000);
  return [due, renag].filter((when) => when.getTime() > now.getTime());
}

function nextTime(hour: number, minute: number, now = new Date()): Date {
  const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0);
  if (candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1);
  return candidate;
}

function atTime(base: Date, hour: number, minute: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0);
}

export type NotificationInput = {
  partners: Partner[];
  referralMatches: ReferralMatch[];
  referrals: Referral[];
  followUps?: FollowUp[];
  cases?: CaseRecord[];
  // Whose reminders these are. Defaults to the schedule owner (the ownerId
  // passed to rescheduleNotifications, which App.tsx sets to the user id).
  userId?: string;
  // Who a case is assigned to; defaults to a lookup in `cases`.
  caseAssignee?: (caseId: string) => string | undefined;
  // 'mine' (default): follow-up reminders and consult alerts only for what is
  // assigned to this user, or to nobody (Today's Mine rule). 'everyone'
  // schedules every open follow-up in the workspace.
  scope?: 'mine' | 'everyone';
};

// Today's Mine rule (filterTodaySections / cardAssignee in today.ts): a
// follow-up is mine when it is assigned to me, or to nobody and its case is
// assigned to me or to nobody. Teammates' work never buzzes this phone.
export function followUpIsMine(
  followUp: FollowUp,
  userId: string,
  caseAssignee: (caseId: string) => string | undefined,
): boolean {
  const me = userId.toLowerCase();
  const assignee = followUp.assignedTo
    ? followUp.assignedTo.toLowerCase()
    : followUp.caseId ? caseAssignee(followUp.caseId)?.toLowerCase() : undefined;
  return !assignee || assignee === me;
}

// The follow-ups this device should remind about, per the input's scope.
// Closing a case (or losing a lead) skips the steps open on it then, here and
// on the server (skipFollowUpsOnCaseClose in today.ts), so they are no longer
// open. A step scheduled on the case after that is open and reminds like any
// other: the case's status is not a filter.
//
// A sample follow-up (docs/SAMPLE_WORKSPACE.md) never reminds: one the server
// marked, or one that hangs on a sample case, program or referral (a step
// added to a sample case before the server has marked it).
export function reminderFollowUps(input: NotificationInput, ownerId: string): FollowUp[] {
  const sampleIds = (items: { id: string; isSample?: boolean }[] | undefined) =>
    new Set((items || []).filter((item) => item.isSample === true).map((item) => item.id.toLowerCase()));
  const sampleCases = sampleIds(input.cases);
  const samplePartners = sampleIds(input.partners);
  const onSample = (set: Set<string>, id: string | undefined) => Boolean(id) && set.has((id as string).toLowerCase());
  const sampleReferrals = new Set((input.referrals || [])
    .filter((referral) => referral.isSample === true || onSample(samplePartners, referral.partnerId) || onSample(sampleCases, referral.caseId))
    .map((referral) => referral.id.toLowerCase()));
  const followUps = (input.followUps || [])
    .filter((followUp) => followUp.status === 'open')
    .filter((followUp) => followUp.isSample !== true && !onSample(sampleCases, followUp.caseId)
      && !onSample(samplePartners, followUp.partnerId) && !onSample(sampleReferrals, followUp.referralId));
  if (input.scope === 'everyone') return followUps;
  const userId = input.userId || ownerId;
  const assigneeByCase = new Map((input.cases || []).map((record) => [record.id, record.assignedTo]));
  const caseAssignee = input.caseAssignee ?? ((caseId: string) => assigneeByCase.get(caseId));
  return followUps.filter((followUp) => followUpIsMine(followUp, userId, caseAssignee));
}

function dateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function followUpsDue(followUps: FollowUp[], now = new Date()): FollowUp[] {
  const today = dateStamp(startOfToday(now));
  return followUps
    .filter((followUp) => followUp.status === 'open' && (followUp.snoozedUntil || followUp.dueOn) <= today)
    .sort((a, b) => (a.snoozedUntil || a.dueOn).localeCompare(b.snoozedUntil || b.dueOn));
}

export function todayLoad(followUps: FollowUp[], partners: Partner[], now = new Date()): { actions: number; overdueCount: number } {
  const today = dateStamp(startOfToday(now));
  const due = followUpsDue(followUps, now);
  // Once a snooze expires, overdue age follows the original due date just like
  // today_actions/buildTodaySections; the snooze controls visibility, not age.
  const overdueCount = due.filter((followUp) => followUp.dueOn < today).length;
  const cadenceDue = partners
    .filter((partner) => partner.touchCadenceDays != null && partner.touchCadenceDays > 0)
    .filter((partner) => daysSinceContact(partner, now) >= (partner.touchCadenceDays as number))
    .length;
  return { actions: due.length + cadenceDue, overdueCount };
}

function queueScheduleWork(work: () => Promise<void>): Promise<void> {
  const next = scheduleChain.catch(() => undefined).then(work);
  scheduleChain = next;
  return next;
}

async function scheduleIfCurrent(
  generation: number,
  ownerId: string,
  request: Notifications.NotificationRequestInput,
): Promise<boolean> {
  if (!isScheduleCurrent(generation, ownerId)) return false;
  await Notifications.scheduleNotificationAsync(request);
  return isScheduleCurrent(generation, ownerId);
}

function isScheduleCurrent(generation: number, ownerId: string): boolean {
  return generation === scheduleGeneration && ownerId === scheduleOwnerId;
}

// What replaceSchedule last put on the system, per account: identical plans
// are not re-applied. Forgotten whenever the system's copy is cleared.
let lastAppliedSchedule: { ownerId: string; signature: string } | null = null;

// New Fieldy or Plaud recordings waiting for the day review (src/lib/fieldy-api.ts
// countNewRecordings): one reminder at the time the user picked (6 PM unless
// changed, or none when turned off), only while some wait. Kept per account:
// a count or a time that arrives before the account's schedule is active is
// still there when it is, and one account's never shows for another.
const dayReviewWaiting = new Map<string, number>();
const dayReviewTimes = new Map<string, string>();
let lastInput: NotificationInput | null = null;

/** The day review reminder's time when the user has not picked one. */
export const DAY_REVIEW_DEFAULT_TIME = '18:00';
/** The stored value for "no reminder". */
export const DAY_REVIEW_REMINDER_OFF = 'off';
const DAY_REVIEW_STEP_MINUTES = 30;

/** A stored reminder time made safe: 'off', or HH:MM on a half hour; anything else is 6 PM. */
export function dayReviewReminderTime(value: unknown): string {
  if (value === DAY_REVIEW_REMINDER_OFF) return DAY_REVIEW_REMINDER_OFF;
  const match = typeof value === 'string' ? /^(\d{2}):(\d{2})$/.exec(value) : null;
  if (!match) return DAY_REVIEW_DEFAULT_TIME;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59 || minute % DAY_REVIEW_STEP_MINUTES !== 0) return DAY_REVIEW_DEFAULT_TIME;
  return value as string;
}

/** Half an hour earlier (-1) or later (+1), around the clock. */
export function stepDayReviewReminderTime(time: string, direction: 1 | -1): string {
  const safe = dayReviewReminderTime(time);
  const [hour, minute] = (safe === DAY_REVIEW_REMINDER_OFF ? DAY_REVIEW_DEFAULT_TIME : safe).split(':').map(Number);
  const day = 24 * 60;
  const next = (((hour * 60 + minute + direction * DAY_REVIEW_STEP_MINUTES) % day) + day) % day;
  return `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}`;
}

/** "6:00 PM" for a stored time; '' when the reminder is off. */
export function dayReviewReminderLabel(time: string): string {
  const safe = dayReviewReminderTime(time);
  return safe === DAY_REVIEW_REMINDER_OFF ? '' : clockLabel(safe);
}

function rescheduleFor(ownerId: string): Promise<void> {
  if (!lastInput || ownerId !== scheduleOwnerId) return Promise.resolve();
  const input = lastInput;
  const generation = ++scheduleGeneration;
  return queueScheduleWork(() => replaceSchedule(input, generation, ownerId));
}

/** How many recordings wait for review; the day review reminder follows it. */
export function setDayReviewWaiting(count: number, ownerId: string): Promise<void> {
  if (!ownerId) return Promise.resolve();
  const next = Math.max(0, Math.floor(count) || 0);
  if (next === (dayReviewWaiting.get(ownerId) ?? 0)) return Promise.resolve();
  dayReviewWaiting.set(ownerId, next);
  return rescheduleFor(ownerId);
}

/** The time this account picked for the day review reminder ('off' for none); the reminder moves at once. */
export function setDayReviewReminderTime(time: string, ownerId: string): Promise<void> {
  if (!ownerId) return Promise.resolve();
  const next = dayReviewReminderTime(time);
  if (next === (dayReviewTimes.get(ownerId) ?? DAY_REVIEW_DEFAULT_TIME)) return Promise.resolve();
  dayReviewTimes.set(ownerId, next);
  return rescheduleFor(ownerId);
}

/**
 * When the day review reminder is next due, or null (nothing waits, or it is
 * turned off): today at the chosen time, or tomorrow when that has passed.
 * Recordings are only counted while the app is open, so a time already past
 * today (a morning time, or the app opened in the evening) waits for its
 * next turn rather than never being sent.
 */
export function dayReviewReminderAt(waiting: number, now = new Date(), time = DAY_REVIEW_DEFAULT_TIME): Date | null {
  if (waiting <= 0) return null;
  const safe = dayReviewReminderTime(time);
  if (safe === DAY_REVIEW_REMINDER_OFF) return null;
  const [hour, minute] = safe.split(':').map(Number);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0);
  if (today.getTime() > now.getTime() + 60_000) return today;
  // The Date constructor keeps the wall-clock time across a clock change.
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, minute, 0);
}

async function replaceSchedule(input: NotificationInput, generation: number, ownerId: string): Promise<void> {
  const permission = await getNotificationPermissionState();
  if (!isScheduleCurrent(generation, ownerId)) return;
  if (permission !== 'authorized') {
    lastAppliedSchedule = null;
    if (permission !== 'unsupported') await Notifications.cancelAllScheduledNotificationsAsync();
    return;
  }

  // Planned first, then applied only when it differs from what this device
  // last scheduled: most saves leave the reminders exactly as they were, and
  // cancelling and re-adding up to MAX_SCHEDULED of them on every save held
  // the save lock for no change.
  const requests: Notifications.NotificationRequestInput[] = [];
  const plan = (request: Notifications.NotificationRequestInput): boolean => {
    requests.push(request);
    return true;
  };

  // No stay-in-touch reminder for a sample program.
  const partners = input.partners.filter((partner) => partner.isSample !== true);
  // The user's own follow-ups and consult alerts come before partner cadence
  // nags: with many partners past cadence the nags alone would use up the
  // MAX_SCHEDULED slots and the user's own reminders would never be set.
  const followUps = reminderFollowUps(input, ownerId);
  let remaining = MAX_SCHEDULED;
  const now = new Date();

  // Generic words on the lock screen: never a name or what was said.
  const reviewAt = dayReviewReminderAt(dayReviewWaiting.get(ownerId) ?? 0, now, dayReviewTimes.get(ownerId) ?? DAY_REVIEW_DEFAULT_TIME);
  if (reviewAt && remaining > 0 && plan({
    content: {
      title: 'ReferralFit',
      body: 'Your recorded conversations are ready to review.',
      data: { target: 'day_review', ownerId },
      ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: reviewAt,
      ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
    },
  })) remaining -= 1;

  // Static copy is intentional: a repeating notification cannot carry a live
  // count. The current count is shown after the user opens the app.
  if (remaining > 0 && plan({
    content: {
      title: 'ReferralFit briefing',
      body: "Open ReferralFit to review today's actions.",
      data: { target: 'home', ownerId },
      ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: 7,
      minute: 0,
      ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
    },
  })) remaining -= 1;

  // New leads' first calls before anything else that is timed: the
  // speed-to-lead target is minutes, not days.
  const firstTouched = new Set((input.cases || []).filter((record) => record.firstTouchAt).map((record) => record.id));
  // Leads kept on the phone because their save failed still ring.
  let waitingFirstCalls: FollowUp[] = [];
  try {
    waitingFirstCalls = pendingFirstCallFollowUps(parsePendingLeads(await AsyncStorage.getItem(pendingLeadsKey(ownerId))), input.followUps || []);
  } catch {
    waitingFirstCalls = [];
  }
  for (const followUp of [...followUps, ...waitingFirstCalls]) {
    if (remaining <= 0 || !isScheduleCurrent(generation, ownerId)) break;
    for (const when of firstCallAlarmTimes(followUp, now, Boolean(followUp.caseId && firstTouched.has(followUp.caseId)))) {
      if (remaining <= 0) break;
      if (plan({
        content: {
          title: FIRST_CALL_ALARM_TITLE,
          body: FIRST_CALL_ALARM_BODY,
          data: { target: 'home', ownerId },
          ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: when,
          ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
        },
      })) remaining -= 1;
    }
  }

  for (const followUp of followUps) {
    if (remaining <= 0 || !isScheduleCurrent(generation, ownerId)) break;
    if (followUp.status !== 'open' || followUp.kind !== 'consult' || !followUp.dueTime) continue;
    const effectiveDue = followUp.snoozedUntil || followUp.dueOn;
    const parsed = new Date(`${effectiveDue}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) continue;
    const [hour, minute] = followUp.dueTime.split(':').map(Number);
    const when = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), hour || 0, (minute || 0) - 30, 0);
    if (when.getTime() <= now.getTime()) continue;
    if (plan({
      content: {
        title: 'Consult in 30 minutes',
        body: `Consult at ${clockLabel(followUp.dueTime)}`,
        data: { target: 'home', ownerId },
        ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: when,
        ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
      },
    })) remaining -= 1;
  }

  const openFollowUps = followUps
    .filter((followUp) => followUp.status === 'open' && !(followUp.kind === 'consult' && followUp.dueTime))
    .sort((a, b) => (a.snoozedUntil || a.dueOn).localeCompare(b.snoozedUntil || b.dueOn));
  // Items whose 9:00 reminder time has already passed (overdue, or due today
  // after 9) would all fire at the next 9:00 at once — one summary instead.
  // Items due later each keep their own reminder on their day.
  const todayStamp = dateStamp(startOfToday(now));
  const pastDue: FollowUp[] = [];
  const upcoming: { followUp: FollowUp; when: Date }[] = [];
  for (const followUp of openFollowUps) {
    const effectiveDue = followUp.snoozedUntil || followUp.dueOn;
    const parsed = new Date(`${effectiveDue}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) continue;
    const when = atTime(new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()), 9, 0);
    if (when.getTime() <= now.getTime()) pastDue.push(followUp);
    else upcoming.push({ followUp, when });
  }
  if (pastDue.length && remaining > 0 && isScheduleCurrent(generation, ownerId)) {
    const allOverdue = pastDue.every((followUp) => (followUp.snoozedUntil || followUp.dueOn) < todayStamp);
    const body = pastDue.length === 1
      ? GENERIC_FOLLOW_UP_BODY
      : allOverdue ? `${pastDue.length} overdue follow-ups` : `${pastDue.length} follow-ups due or overdue`;
    if (plan({
      content: {
        title: pastDue.length === 1 ? 'Follow-up due' : 'Follow-ups due',
        body,
        data: { target: 'home', ownerId },
        ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: nextTime(9, 0, now),
        ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
      },
    })) remaining -= 1;
  }
  for (const { when } of upcoming) {
    if (remaining <= 0 || !isScheduleCurrent(generation, ownerId)) break;
    if (plan({
      content: {
        title: 'Follow-up due',
        body: GENERIC_FOLLOW_UP_BODY,
        data: { target: 'home', ownerId },
        ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: when,
        ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
      },
    })) remaining -= 1;
  }

  const candidates = partners
    .filter((partner) => partner.touchCadenceDays != null && partner.touchCadenceDays > 0)
    .map((partner) => {
      const daysSince = daysSinceContact(partner, now);
      const cadence = partner.touchCadenceDays as number;
      const overdueBy = daysSince - cadence;
      const due = startOfToday(now);
      due.setDate(due.getDate() + (cadence - daysSince));
      return { partner, daysSince, overdueBy, due };
    })
    .sort((a, b) => (b.overdueBy - a.overdueBy) || (a.daysSince - b.daysSince));

  for (const { partner, daysSince, overdueBy, due } of candidates) {
    if (remaining <= 0 || !isScheduleCurrent(generation, ownerId)) break;
    const dates: Date[] = [];
    if (overdueBy > 0) {
      const first = nextTime(9, 0, now);
      for (let occurrence = 0; occurrence < RENAG_OCCURRENCES; occurrence += 1) {
        const when = new Date(first);
        when.setDate(when.getDate() + occurrence * RENAG_DAYS);
        dates.push(when);
      }
    } else {
      let when = atTime(due, 9, 0);
      if (when.getTime() <= now.getTime()) when = nextTime(9, 0, now);
      dates.push(when);
    }
    for (const when of dates) {
      if (remaining <= 0 || !isScheduleCurrent(generation, ownerId)) break;
      const ageAtDelivery = daysSince + Math.max(0, daysBetween(now, when));
      if (plan({
        content: {
          title: 'ReferralFit',
          body: `Time to reach out to a referral partner — it's been ${ageAtDelivery} ${ageAtDelivery === 1 ? 'day' : 'days'}`,
          data: { target: 'directory', partnerId: partner.id, ownerId },
          ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: when,
          ...(Platform.OS === 'android' ? { channelId: 'referralfit' } : null),
        },
      })) remaining -= 1;
    }
  }

  if (!isScheduleCurrent(generation, ownerId)) return;
  const signature = JSON.stringify(requests);
  if (lastAppliedSchedule && lastAppliedSchedule.ownerId === ownerId && lastAppliedSchedule.signature === signature) return;
  lastAppliedSchedule = null;
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const request of requests) {
    if (!(await scheduleIfCurrent(generation, ownerId, request))) return;
  }
  lastAppliedSchedule = { ownerId, signature };
}
// Scheduled reminders, delivered ones, and the last tap, as the system holds
// them. A browser has none of these (the web app shows what is due on Today).
async function clearSystemNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  lastAppliedSchedule = null;
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.dismissAllNotificationsAsync();
  await Notifications.clearLastNotificationResponseAsync();
}

export function activateReferralFitNotificationOwner(ownerId: string): Promise<void> {
  if (scheduleOwnerId !== ownerId) {
    // Another account's schedule never carries over (counts are per account).
    lastInput = null;
  }
  scheduleOwnerId = ownerId;
  ++scheduleGeneration;
  // A tap that launched the app arrived before anyone was signed in: hand it
  // over now (for this account only) — the work below clears the OS copy.
  deliverHeldTaps();
  return queueScheduleWork(clearSystemNotifications);
}

export function rescheduleNotifications(input: NotificationInput, ownerId: string): Promise<void> {
  if (!ownerId || ownerId !== scheduleOwnerId) return Promise.resolve();
  lastInput = input;
  const generation = ++scheduleGeneration;
  return queueScheduleWork(() => replaceSchedule(input, generation, ownerId));
}

export function cancelReferralFitNotifications(): Promise<void> {
  scheduleOwnerId = null;
  dayReviewWaiting.clear();
  dayReviewTimes.clear();
  lastInput = null;
  ++scheduleGeneration;
  return queueScheduleWork(clearSystemNotifications);
}

// ─── Tap handling ───────────────────────────────────────────────────────────

// Local reminders carry { target, partnerId, ownerId }. Server-sent pushes
// (see docs/NOTIFICATIONS.md) carry { kind, user_id, case_id, ... } and
// nothing private: the app resolves the item after sign-in. Either way a tap
// is honored only for the account the notification was addressed to.
export type NotificationTarget = 'home' | 'directory' | 'case' | 'workspace' | 'placement' | 'day_review';

export type RemotePushData = {
  kind?: string;
  user_id?: string;
  case_id?: string;
  follow_up_id?: string;
  global_partner_id?: string;
  placement_request_id?: string;
};

const PUSH_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function remotePushTarget(data: RemotePushData): { target: NotificationTarget; caseId?: string; placementRequestId?: string } | null {
  switch (data.kind) {
    case 'new_lead':
    case 'assigned_to_me':
      return typeof data.case_id === 'string' && data.case_id ? { target: 'case', caseId: data.case_id } : { target: 'home' };
    case 'overdue_mine':
      return { target: 'home' };
    case 'directory_decision':
    case 'directory_submission':
      return { target: 'workspace' };
    case 'bed_opened':
      // The listing id is in data; the app opens the Directory, where the
      // live count shows. Nothing about the program is in the push itself.
      return { target: 'directory' };
    case 'placement_response':
      // The request's answers, side by side (PlacementCompare reads them
      // fresh); Today if the id is missing.
      return typeof data.placement_request_id === 'string' && PUSH_UUID_RE.test(data.placement_request_id)
        ? { target: 'placement', placementRequestId: data.placement_request_id.toLowerCase() }
        : { target: 'home' };
    default:
      return null;
  }
}

type TapListener = (target: NotificationTarget, partnerId?: string, caseId?: string, placementRequestId?: string) => void;
type Tap = { requestId: string; ownerId: string; target: NotificationTarget; partnerId?: string; caseId?: string; placementRequestId?: string };

const tapListeners = new Set<TapListener>();
// Taps that arrived while no account was active yet (the app was launched by
// the tap, before hydration reached activateReferralFitNotificationOwner) or
// before anything subscribed. Bounded; another account's taps are dropped.
const heldTaps: Tap[] = [];
const MAX_HELD_TAPS = 10;

function tapOf(response: Notifications.NotificationResponse | null): Tap | null {
  const requestId = response?.notification?.request?.identifier;
  if (!requestId) return null;
  const data = response.notification.request.content.data as ({ target?: string; partnerId?: string; ownerId?: string } & RemotePushData) | undefined;
  if (!data) return null;
  if (typeof data.kind === 'string') {
    if (typeof data.user_id !== 'string' || !data.user_id) return null;
    const remote = remotePushTarget(data);
    if (!remote) return null;
    return { requestId, ownerId: data.user_id.toLowerCase(), target: remote.target, caseId: remote.caseId, placementRequestId: remote.placementRequestId };
  }
  if (typeof data.ownerId !== 'string' || !data.ownerId) return null;
  if (data.target !== 'home' && data.target !== 'directory' && data.target !== 'day_review') return null;
  return { requestId, ownerId: data.ownerId.toLowerCase(), target: data.target, partnerId: typeof data.partnerId === 'string' ? data.partnerId : undefined };
}

// true when the tap is finished with (delivered, a duplicate, or another
// account's); false when it must wait for an owner or a subscriber.
function deliverTap(tap: Tap): boolean {
  if (handledResponseIds.has(tap.requestId)) return true;
  if (!scheduleOwnerId) return false;
  if (tap.ownerId !== scheduleOwnerId.toLowerCase()) return true;
  if (!tapListeners.size) return false;
  handledResponseIds.add(tap.requestId);
  for (const listener of Array.from(tapListeners)) listener(tap.target, tap.partnerId, tap.caseId, tap.placementRequestId);
  return true;
}

function receiveResponse(response: Notifications.NotificationResponse | null): void {
  const tap = tapOf(response);
  if (!tap || deliverTap(tap)) return;
  if (heldTaps.some((held) => held.requestId === tap.requestId)) return;
  heldTaps.push(tap);
  if (heldTaps.length > MAX_HELD_TAPS) heldTaps.shift();
}

function deliverHeldTaps(): void {
  const waiting = heldTaps.splice(0);
  for (const tap of waiting) if (!deliverTap(tap)) heldTaps.push(tap);
}

// The callback receives (target, partnerId, caseId, placementRequestId). A tap is delivered once,
// only while its account is the active notification owner; a tap that
// arrives before the owner is set (cold start) is held and delivered when
// activateReferralFitNotificationOwner names that same account.
export function subscribeToNotificationResponses(onTarget: TapListener): () => void {
  tapListeners.add(onTarget);
  if (Platform.OS === 'web') return () => { tapListeners.delete(onTarget); };
  const subscription = Notifications.addNotificationResponseReceivedListener(receiveResponse);
  deliverHeldTaps();
  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      // Held in memory if it cannot be delivered yet, so the OS copy can go.
      receiveResponse(response);
      if (response) return Notifications.clearLastNotificationResponseAsync();
      return undefined;
    })
    .catch(() => undefined);
  return () => {
    tapListeners.delete(onTarget);
    subscription.remove();
  };
}
