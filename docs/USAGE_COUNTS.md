# Usage counts

Approved by Matt on 2026-11-28. Built on `feat/usage-counts`; wired into
the app's screens on `feat/wire-1.5` (build 1.5.0).

ReferralFit counts how often each feature is used, per practice (workspace),
per day. Only ReferralFit staff can read the counts. The point is to learn
which features practices use and which practices have gone quiet.

The app's side is wired (see "Wiring"). The migration and the privacy policy
are separate steps and are not applied automatically (see "Deploy").

| | |
| --- | --- |
| Migration | `supabase/migrations/20261128120000_usage_counts.sql` |
| Database tests | `supabase/tests/usage_counts_test.sql` (46 checks) |
| Feature list | `src/lib/usage-features.ts` (the one place the keys live) |
| App module | `src/lib/usage.ts` (what screens call), `src/lib/usage-core.ts` (the rules) |
| Staff screen | `src/lib/UsagePanel.tsx`, `src/lib/usage-report.ts` |
| App tests | `scripts/usage-test.mjs` (in `npm test`) |

## What is counted

One row per practice, per day, per feature:

| Column | Example |
| --- | --- |
| `org_id` | the practice's workspace |
| `day` | `2026-11-28` |
| `feature` | `lead_created` |
| `count` | `3` |
| `updated_at` | when the row last changed |

That is the whole table. A feature is a key from a fixed list (below).

## What is never counted

- No names: not a client, a family member, a caller, a partner or a program.
- No ids of a case, a client, a contact, a partner, a program or a referral.
- No text anyone typed, spoke, pasted or shared.
- No user id. A row says a practice used a feature, not which person did.
- No device id, location, IP address or screen-by-screen trail.
- No times of day. Only the day.

This is enforced, not only promised:

- The table has no column that could hold any of these.
- The `feature` column can hold only a key from the list (a foreign key to
  `usage_features`), so text cannot be written into it by any route.
- The app's `countUse()` takes a key and a number. It has no parameter for
  anything else, and its one server call sends the account id (so the server
  can check who is asking) and the counts.

## Who sees it

Only ReferralFit staff: accounts in `platform_admins`, checked on the server
by `public.is_platform_admin()`, the same check the claim, credential and
directory review queues use.

- A practice cannot read the counts, not even its own. Clients have no grant
  and no policy on either table, and the two report functions refuse (42501)
  anyone who is not a platform admin.
- Staff read through **Workspace > Usage** (`UsagePanel`): each practice with
  the last day it was active and what it used most in the last 7 or 30 days,
  and the totals for all practices.

## How long it is kept

400 days. A daily job (`referralfit-usage-counts-prune-daily`, 03:55 UTC,
where pg_cron is on) deletes older rows. Deleting a workspace deletes its
counts at once (`ON DELETE CASCADE`), which covers account deletion from the
app when the person is the workspace's only member.

## How it works

**In the app.** A screen calls `countUse('lead_created')`. That adds one to a
number in memory and returns: it never waits, never throws and never shows
anything. The numbers are written to the device (one small key per account)
and sent in one batch at most every 30 seconds, when the app goes to the
background, and before sign-out.

- **Offline:** unsent counts stay on the device and go later. At most 500 per
  feature are kept.
- **Signed out:** nothing is counted.
- **Before the migration is applied:** the server says it has no `count_use`,
  the app drops the counts and asks again after ten minutes. Nothing breaks
  and nothing piles up.
- **Two accounts on one device:** each account's unsent counts wait under its
  own key and are sent only while that account is signed in. The server
  checks too: a batch names its account, and is refused if someone else is
  signed in by the time it arrives.
- **Sent at most once:** a batch leaves the device's copy before the request
  goes and comes back only if the request is known to have failed. If the
  app is closed mid-send, that batch may be lost. It is never sent twice.

**On the server.** `count_use(p_user, p_counts)` adds to the caller's own
workspace for today.

- The workspace is read on the server from the signed-in account. The app
  cannot name one.
- The day is the server's date in UTC. The app cannot name one. Counts kept
  offline land on the day they arrive, and a "day" starts at 4 or 5 PM
  Pacific.
- Keys not on the list are ignored, with no error.
- One call adds at most 500 to a feature, and a day holds at most 5,000 of a
  feature per practice. A broken or dishonest app cannot run the numbers up
  without limit.

`assessment_received` is counted by the database itself, when a family
finishes an assessment on the web page (no app is open then). The app is not
allowed to send that key.

The numbers are close, not exact. A person who joins another practice with
counts still unsent has those few counted for the new practice.

## The feature list

Kept in `src/lib/usage-features.ts`. The database's copy
(`public.usage_features`) and the database test's copy are checked against it
by `scripts/usage-test.mjs`, so the three cannot drift apart.

| Key | Plain words | Counted when |
| --- | --- | --- |
| `app_opened` | App opened | once per device per day, per account |
| `lead_created` | Leads taken | a new lead is saved |
| `case_created` | Cases opened | a new case is saved |
| `case_closed` | Cases closed | a case moves to closed or lost |
| `partner_added` | Partners added | a partner is added by hand or from the directory |
| `partners_imported` | Partner imports | an import from contacts or a file adds or links partners (once per import) |
| `match_started` | Matches started | a new match is started for a case with Find programs (opening its saved match again does not count), Quick match is opened on Home on a fresh form (coming back to the quick match being worked on does not count), or "Start over" is tapped on a quick match |
| `match_saved` | Matches saved | a match is saved |
| `match_from_assessment` | Matches from family answers | "See matches from these answers" fills the match form |
| `explain_opened` | Family explanations opened | the explanation for the family is opened |
| `explain_shared` | Family explanations shared | it is shared or copied |
| `placement_request_sent` | Placement requests sent | programs are asked about a placement |
| `placement_answer_logged` | Program answers logged by hand | a program's answer is logged by the practitioner |
| `packet_shared` | Packets shared | a packet is confirmed as sent |
| `referral_logged` | Referrals logged | a referral is saved |
| `outcome_logged` | Outcomes logged | an outcome or check-in answer is saved |
| `follow_up_sent` | Follow-ups sent | a follow-up text, email or call is logged |
| `ai_draft` | AI drafts | an AI draft, rewrite or level-of-care suggestion comes back |
| `day_review_run` | Day reviews run | Review notes reads a day's notes |
| `day_review_approved` | Day reviews approved | items from a review are approved and saved |
| `recorder_connected` | Recorders connected | Fieldy or Plaud is connected |
| `share_received` | Notes shared in | something is shared into ReferralFit from another app |
| `voice_note` | Voice notes | a voice note hears words |
| `conversation_file` | Transcripts and recordings read | a chosen or shared transcript or recording file is read into Review notes |
| `assessment_sent` | Family assessments sent | an assessment link is emailed or made |
| `assessment_received` | Family assessments finished | a family submits one (counted by the server) |
| `case_brief_shared` | Case briefs shared | a case brief is shared, copied or added to a packet |
| `card_read` | Insurance cards read | an insurance card photo is read |
| `level_of_care_rated` | Levels of care rated | a level-of-care rating is saved |
| `benefits_saved` | Insurance plans saved | a case's insurance plan is saved |
| `vob_requested` | Benefit checks requested | a benefits check is requested from a program |
| `handoff_sent` | Handoffs sent | a handoff link is made |
| `intake_link_shared` | Intake link shared | the practice's intake link is shared or copied |
| `directory_viewed` | Directory opened | the shared directory is opened |
| `directory_submitted` | Directory submissions | a partner or the practice's own profile is sent to the directory |
| `sample_removed` | Sample data removed | "Remove sample data" on Home is confirmed and the server has removed it |
| `program_invited` | Programs invited | a program is invited from its partner page, by email or as a link |

One name differs from the list Matt approved: `match_run` became
`match_started`. The app has no "run" step (the ranking updates as the form
changes), so the count is taken when a match is started.

To add a key later: add it to `src/lib/usage-features.ts` (list and label),
add a row to `public.usage_features` in a new migration, add it to the list
in `supabase/tests/usage_counts_test.sql`, and add it to this table and to
Wiring. `node scripts/usage-test.mjs` fails until all of them agree.

## Deploy

Do these in order. The app is safe at every step: without the migration it
drops its counts.

1. **Privacy policy first.** Add the paragraph under "Privacy policy" below
   to referralfit.com/privacy and publish it before a build that counts
   usage reaches practices. Check the App Privacy answers in App Store
   Connect too (see "Open questions").
2. **Apply the migration.** Either let CI apply it after the merge to main,
   or paste it by hand: Supabase > SQL Editor > paste the whole file > Run.
   It is one `BEGIN ... COMMIT`, ASCII only, has no backslashes, and every
   statement is under 3,700 characters. It is safe to run twice. It ends
   with a check that stops and changes nothing if a client role still holds
   a privilege on either table.
3. **If it was pasted,** record it so `supabase db push` and CI agree with
   production:

   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name)
   VALUES ('20261128120000', 'usage_counts');
   ```

4. **Verify** (read-only):

   ```sql
   -- 37 keys, one of them counted by the server.
   SELECT count(*) AS features, count(*) FILTER (WHERE source = 'server') AS server_only
     FROM public.usage_features;
   -- Clients hold nothing on the tables (expected: every value false).
   SELECT has_table_privilege('authenticated', 'public.usage_counts', 'SELECT') AS app_reads,
          has_table_privilege('authenticated', 'public.usage_counts', 'INSERT') AS app_writes,
          has_table_privilege('anon', 'public.usage_counts', 'SELECT') AS anon_reads;
   -- The app may call count_use; signed-out callers may not.
   SELECT has_function_privilege('authenticated', 'public.count_use(uuid, jsonb)', 'EXECUTE') AS app_counts,
          has_function_privilege('anon', 'public.count_use(uuid, jsonb)', 'EXECUTE') AS anon_counts;
   -- The daily clean-up is scheduled (one row, where pg_cron is on).
   SELECT jobname, schedule FROM cron.job WHERE jobname = 'referralfit-usage-counts-prune-daily';
   ```

5. **Ship the build.** The app is wired (next section) from build 1.5.0.
   Counts start the first day a practice opens that build.
6. **Check it** a day later: Workspace > Usage, signed in as a platform
   admin. Or in the SQL editor:

   ```sql
   SELECT o.name, u.day, u.feature, u.count
     FROM public.usage_counts u JOIN public.orgs o ON o.id = u.org_id
    ORDER BY u.day DESC, o.name, u.feature LIMIT 50;
   ```

To stop counting without a new build: `REVOKE EXECUTE ON FUNCTION
public.count_use(uuid, jsonb) FROM authenticated;`. The app treats the
refusal as "not now" and keeps at most 500 per feature on the device.

To remove it all: drop the trigger `family_assessments_usage_count`, the
functions `count_use`, `usage_by_practice`, `usage_totals`, `usage_range`,
`usage_add`, `usage_today`, `usage_counts_prune` and
`usage_count_assessment_received`, the cron job, and the tables
`usage_counts` then `usage_features`.

## Wiring

**As wired, 2026-11-28, on `feat/wire-1.5` (build 1.5.0).** `App.tsx` has
since been split: the handlers live in `src/app/model/*.ts` and the screens
in `src/app/screens/` and `src/app/sheets/`. The tables below name each call
where it is now. `scripts/usage-test.mjs` holds the same list and fails if a
call is added, removed, doubled or moved out of its success path.

Import: `import { countUse } from '../../lib/usage';` from a model file
(from a file in `src/lib`: `from './usage'`; from `App.tsx`:
`from './src/lib/usage'`).

Rule of thumb: count when the thing has happened (the save was accepted, the
share sheet came back saying it was sent), not when a button is tapped. A
share sheet also comes back when it is closed without sending: read its
result with `shareHappened` (`src/lib/share-result.ts`) and count only then.
A copy is counted when `copyForSure` (`src/lib/web-share.ts`) says it was
made. `settleOptimisticWrite`
resolves `true` when a write was accepted or safely queued: count on that.
Never on a render. No screen file (`src/app/screens/`) calls `countUse`.

### 1. Who is signed in (required; nothing counts without it)

`src/app/model/session.ts`, `useAuthSession`, the effect keyed on the
signed-in user (it starts `if (!authResolved) return undefined;`, bumps
`authGenerationRef`, reads `const userId = session?.user?.id;` and calls
`resetAccountState()`):

```ts
setUsageAccount(userId ?? null);
```

It sits after the reset and after the web clean-up block, just before
`if (!userId) {`, so it also runs with `null` on sign-out. (A test pins the
lines right after `resetAccountState()`, so it could not go on the very next
line.) This also counts `app_opened` and starts the background listener. It
is the only call in the app.

### 2. Sent before sign-out

`src/app/model/workspace.ts`, `confirmSignOut`, first line inside the `try`
of the "Sign out" button's `onPress` (the session is still good there):

```ts
await flushUsage(3000);
```

It waits at most three seconds and never throws. Anything not sent stays on
the device for that account's next sign-in.

### 3. Background

Nothing to wire. `usage.ts` listens to `AppState` itself once
`setUsageAccount` has been called: to the background it writes and sends
what is waiting; back in front it counts a new day's `app_opened`.

### 4. One call per feature

`model/` is `src/app/model/`.

| Key | File | Function | Where in it |
| --- | --- | --- | --- |
| `app_opened` | `src/lib/usage.ts` | (built in) | Nothing to add: counted by `setUsageAccount` and on return to the front. |
| `lead_created` | `model/leads.ts` | `saveNewLead` | In the final `.then((saved) => {`: `if (saved) countUse('lead_created');`. |
| | `model/leads.ts` | `retryPendingLeadsQuietly` | Right after `await createLead(pendingLeadInput(lead, localDateStamp()), userId);` passes its `stillCurrent()` check (beside `savedAny = true`). |
| `case_created` | `model/cases.ts` | `saveNewCase` | In the final `.then((saved) => {`, after `if (!saved) return;`. |
| `case_closed` | `model/cases.ts` | `changeCaseStatus` | In the `.then((saved) => {` after `settleOptimisticWrite`: `if (saved && inactive(status) && !inactive(record.status)) countUse('case_closed');`. |
| | `model/today.ts` | `closeLoopWithStatus` | The same test in its `.then`, after `if (!saved) return;` and the reopen line, when `status` is not `'keep'`. |
| `partner_added` | `model/directory.ts` | `savePartner` | In `.then((saved) => {`: inside `if (saved && !existing)`. |
| | `App.tsx` | `onImported` prop of `<GlobalDirectoryScreen>` | First line after the `activeUserIdRef.current !== initiatingUserId` check (a directory listing was added to the network). |
| `partners_imported` | `App.tsx` | `onImported` prop of `<PartnerImportSheet>` | `if (result.added \|\| result.linked) countUse('partners_imported');` (once per import, not per partner). |
| `match_started` | `model/match.ts` | `startMatchForCase` | In the new-match branch only, right before `applyMatchToForm(null); // nothing carried over from the previous family`: after the question about changes not saved (`keepOrDropEdits`), and after the early return that opens the case's saved match again (or a new one still being typed). Opening a saved match is not a match started. |
| | `model/match.ts` | `openQuickMatch` | After its `keepOrDropEdits(`...`)` line (Quick match on Home), for the same reason, and only for a fresh form: one cleared there, or a blank one not counted yet (`countedStartLoadRef` against `matchFormLoadsRef`). Opening Quick match again on the quick match being worked on is not another start. |
| | `model/match.ts` | `startNewReferralMatch` | First line. Its one caller is `clearQuickMatch`: "Start over" on a quick match. It marks the fresh form as counted, so Quick match coming back to it does not count it again. |
| `match_saved` | `model/match.ts` | `saveCurrentReferralMatch` | After `const saved = await settleOptimisticWrite(`...`)`: `if (saved) countUse('match_saved');`. Send packet, Assign & refer and Ask programs save the match first, so each of those counts one too. |
| `match_from_assessment` | `model/match.ts` | `startMatchFromAssessment` | First line of its inner `fill` function (so a cancelled "Update the saved match?" is not counted). `fill` goes on to `startMatchForCase`, so one `match_started` is counted with it when the case had no saved match. |
| `explain_opened` | `src/lib/MatchExplanationSheet.tsx` | the first `useEffect` (it bumps `openingRef.current`) | Right after the `!visible` return, behind `countedOpenRef`: once each time the sheet opens, not once per run of the effect. |
| `explain_shared` | `src/lib/MatchExplanationSheet.tsx` | `share` | After `const shared = await Share.share({ message: body });`, as `if (shareHappened(shared)) countUse(`...`)`: not when the share sheet was closed without sending. |
| | `src/lib/MatchExplanationSheet.tsx` | `copy` | After `if (!(await copyForSure(body))) throw`...: only when the copy was made (copying is how it is shared in a browser). |
| `placement_request_sent` | `src/lib/PlacementRequestSheet.tsx` | `send` | Right after `setSent(view);` / `setStage('sent');` (a test pins the two lines before them, so the count follows instead of leading). |
| `placement_answer_logged` | `src/lib/PlacementCompare.tsx` | `saveLog` | After `const saved = await logManualAnswer(`...`)`. |
| `packet_shared` | `model/packets.ts` | `finalizePacketSend` | In the final `.then((saved) => {`, after `if (!saved) return;`. |
| `referral_logged` | `model/referrals.ts` | `addReferral` | `.then((saved) => { if (saved) countUse('referral_logged'); })` on its `settleOptimisticWrite`. |
| | `model/packets.ts` | `finalizePacketSend` | In the same `.then` as `packet_shared`: `if (assignOnSend) countUse('referral_logged');`. Only a packet sent with "assign" makes a new referral; a packet sent again for a referral already logged counts `packet_shared` alone. |
| `outcome_logged` | `model/referrals.ts` | `saveOutcome` | First line of the `.then((saved) => {`: `if (saved) countUse('outcome_logged');`. |
| `follow_up_sent` | `model/outreach.ts` | `recordOutreach` | After `const saved = await settleOptimisticWrite(`...`)`: `if (saved) countUse('follow_up_sent');`. |
| `ai_draft` | `src/lib/OutreachSheet.tsx` | `draftWithAi` | After `await requestOutreachDraft(`...`)` resolves. |
| | `src/lib/MatchExplanationSheet.tsx` | `rewriteWarmer` | After `const result = await requestExplanationRewrite(facts, key);`. |
| | `src/lib/FamilyAssessmentSheet.tsx` | `runSuggestion` | After `const suggestion = await requestLevelSuggestion(`...`)` (the AI level-of-care suggestion). |
| `day_review_run` | `src/lib/DayReviewSheet.tsx` | `find` | Once, after the block that reads the notes: the first `requestDayReview` came back, or a narrowed retry did (never per retry). |
| `day_review_approved` | `src/lib/DayReviewSheet.tsx` | `approve` | Beside `if (any) onSaved();`: `if (any) countUse('day_review_approved');`. |
| `recorder_connected` | `src/lib/DayReviewSheet.tsx` | `connect` | After `const status = await connectRecorder(recorder, userId, options);` (the phone; in a browser this call never returns, see the next row). |
| | `model/session.ts` | the `finishWebConnect(userId).then((done) => {` callback | After its `if (!done \|\| generation !== authGenerationRef.current) return;` (a browser coming back from the recorder's sign-in). |
| `share_received` | `model/live.ts` | the `useIncomingShare((payload) => {` callback | Inside `readSharedNote(payload).then((note) => {`, after the `if (!note) {`...`return; }` block. |
| `voice_note` | `src/lib/voice-note.ts` | `finishSession` (in `useVoiceNote`) | After `const text = joinSpoken(`...`)`: `if (text) countUse('voice_note');`. |
| `conversation_file` | `src/lib/DayReviewSheet.tsx` | `importFile` | After `const { parts, left } = splitTranscript(text);`: `countUse('conversation_file');`. |
| `assessment_sent` | `src/lib/FamilyAssessmentSheet.tsx` | `send` | After `const sent = await sendFamilyAssessment(`...`)`. |
| `assessment_received` | (database) | trigger `family_assessments_usage_count` | Nothing to add. The app must not call `countUse` with it (the type does not allow it, and the server ignores it). |
| `case_brief_shared` | `src/lib/FamilyAssessmentSheet.tsx` | `shareBrief` | After `const shared = await Share.share({ message: body });`, as `if (shareHappened(shared)) countUse(`...`)`. |
| | `src/lib/FamilyAssessmentSheet.tsx` | `copyBrief` | After `if (!(await copyForSure(body))) throw`...: only when the copy was made. |
| | `model/packets.ts` | `addCaseBriefToPacket` | After the `setPacketText(`...`)` that adds the brief. |
| `card_read` | `src/lib/FamilyAssessmentSheet.tsx` | `runCardReading` | After `const reading = await requestCardReading(`...`)`. |
| `level_of_care_rated` | `src/lib/LevelOfCareSheet.tsx` | `save` | After `const result = await saveCaseAssessment(id, caseId, prepared.input);`. |
| `benefits_saved` | `model/benefits.ts` | `saveBenefits` | In `.then((ok) => {`, after `if (!ok \|\| !saved) return;`. |
| `vob_requested` | `model/benefits.ts` | `submitVobRequest` | In `.then((ok) => {`, after `if (!ok \|\| !saved) return;` (`quickRequestVob` goes through here too). |
| `handoff_sent` | `src/lib/HandoffsSheet.tsx` | `create` | After `const created = await createHandoff(`...`)`. |
| `intake_link_shared` | `src/lib/WorkspaceScreen.tsx` | `shareIntakeLink` | After its `const shared = await Share.share(`...`).catch(() => null);`, as `if (shareHappened(shared)) countUse(`...`)`: not when the sheet was closed without sending, and not when it could not open. |
| | `src/lib/WorkspaceScreen.tsx` | `copyIntakeLink` | After `if (!(await copyForSure(intakeUrl))) throw`...: only when the copy was made. |
| `directory_viewed` | `src/lib/GlobalDirectoryScreen.tsx` | the first `useEffect` keyed `[visible, entitled, userId]` (it loads the state pills and favorites) | Right after the `!visible \|\| !entitled` return, behind `countedOpenRef`: once each time the directory opens. |
| `directory_submitted` | `model/directory.ts` | `submitPartnerForDirectory` | After the submit call resolves, its `stillCurrent()` check and the `!result.linked` return, where `link` is built. |
| | `model/directory.ts` | `saveOrgProfile` | After the save resolves and its `activeUserIdRef.current !== userId` check, beside `closeOrgProfileForm();` (the practice's own profile). |
| `sample_removed` | `model/samples.ts` | `afterSamplesRemoved` | After its account check: the server has confirmed the removal (`SAMPLE_WORKSPACE.md`). |
| `program_invited` | `src/app/sheets/PartnerDetailModal.tsx` | `onInvited` prop of `<ProgramInviteCard>` | `onInvited={() => countUse('program_invited')}`: the card calls it once an invitation is made, by email or as a link (`PROGRAM_INVITES.md`). |

Not counted on purpose: leads that arrive through the public intake link
(no app is open), and anything the program portal does.

### 5. The staff screen

`src/lib/WorkspaceScreen.tsx`, beside the other three staff queues and
behind the same check (`fetchIsPlatformAdmin`).

```ts
import UsagePanel, { usageAvailable } from './UsagePanel';

// with the other queue state
const [usageShown, setUsageShown] = useState(false);
const [usageOpen, setUsageOpen] = useState(false);

// last line of load() (admin is already known there)
setUsageShown(admin ? await usageAvailable() : false);

// in the effect that closes the queues when the sheet hides
setUsageOpen(false);

// never carried over to another account
useEffect(() => { setUsageShown(false); setUsageOpen(false); }, [userId]);

// in the chain that picks which queue fills the sheet, after ClaimRequestQueue
) : usageOpen && usageShown ? (
  <UsagePanel onBack={() => setUsageOpen(false)} />
) : (
```

and a **Usage** card after "Program credentials" ("Which practices are
active and what they use. Counts only.", **See usage**, "Only ReferralFit
platform admins see this card.").

`usageAvailable()` is true only for a platform admin on a server that has the
migration, and never throws. The server decides who may read either way.

## Privacy policy

Proposed paragraph for referralfit.com/privacy (the website repo was not
edited). It fits under the section on what ReferralFit collects.

> **How the app is used.** We count how often each feature of ReferralFit is
> used by each practice, per day: for example, that a practice saved three
> leads and shared one packet on a given day. We use these counts to see
> which features are useful and to improve the app. The counts are numbers
> only. They do not include names, client or case details, anything you
> type, speak or share, or which person in your practice did what. Only
> ReferralFit staff can see them. We do not sell them or share them with
> anyone else, and we do not use them for advertising. We keep them for up
> to 400 days, and they are deleted when your workspace is deleted.

## Open questions for Matt

1. **App Store privacy answers.** These counts are usage data tied to a
   practice's account. App Store Connect > App Privacy likely needs "Usage
   Data > Product Interaction", used for "Analytics", marked as linked to
   the user and not used for tracking. Worth a look before the build that
   counts goes to App Review.
2. **`match_run` was renamed `match_started`** (see the feature list). Say so
   if the old name is wanted.
3. **AI level-of-care suggestions** (`runSuggestion` in
   `FamilyAssessmentSheet.tsx`) are counted under `ai_draft`, with the other
   AI drafts. Say so if they should have their own key.
4. **Quiet practices.** The staff screen lists practices that have at least
   one count on file. A practice that signed up and never opened a counting
   build does not appear. It could list every workspace instead.
5. **Practices cannot see their own counts.** That is as approved. Showing a
   practice its own numbers later would need a new, separate read function.

## Tests

- `node scripts/usage-test.mjs`: the feature list in its three places, the
  migration's shape (grants, caps, transit-safety), the counting rules over
  stand-ins (batching, offline, restart, two accounts, a server without the
  function, refusals, caps), `usage.ts` over a fake Supabase, the report
  mapping, the staff screen's states and labels, and the wiring: every call
  in the table above where the table says, each key once per action, none on
  a render, the account told once, the send before sign-out, and the staff
  card behind the platform-admin check.
- `supabase test db supabase/tests/usage_counts_test.sql`: own workspace
  only, the allow-list, the caps, the server-side count, staff-only reads,
  non-staff refused, the 400 days, and counts going with the workspace.
