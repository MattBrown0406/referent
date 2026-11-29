# Sample workspace

Approved by Matt Brown, 2026-11-28. Migration
`supabase/migrations/20261128140000_sample_workspace.sql`; pgTAP
`supabase/tests/sample_workspace_test.sql` (87 tests); node
`scripts/sample-workspace-test.mjs` (in `npm test`).

A practice that signs up in a build with this feature opens to a few fictional cases, partner
programs, follow-ups, a referral with an outcome, a saved match and one
family's benefits, each marked **Sample**, so the app is seen working in the
first minute. One tap, **Remove sample data**, removes them all. Sample data
counts in no statistic, never reaches the shared Directory, another
workspace, an email or a push, and cannot be sent to a real program or
family.

The database half goes live when this merges to main, which is before the
new iPhone build reaches anyone. That is safe: **seeding is opt-in by the
client** (see Who is seeded), so builds already out (1.2, 1.4.0) keep
getting an empty workspace.

The UI pieces exist as standalone components and are **not yet on any
screen**: `App.tsx` was being split into modules while this was built, so
the last step is the WIRING section below. **The WIRING has to be in the
same build as the sign-up marker**, and the marker is already in the Create
account form on this branch (`signUpMetadata`, `src/lib/auth-flows.ts`). Do
not cut an iPhone build or redeploy the web app from this code until the
WIRING is done, or new practices get sample rows with no badge and no Remove
button.

## What a new practice sees

| What | Sample content |
| --- | --- |
| 8 programs, in 8 states | Pine Hollow Recovery (OR, inpatient + detox), Tidewater Men's Center (CA, inpatient), Mesa Verde IOP (AZ), Larkspur House Sober Living (CO), Stonebridge Family Counseling (TX, therapist), Northfield Intervention Services (ID, interventionist), Gulfview Recovery (FL, inpatient + detox), Blue Heron Adolescent Program (NC). Every name ends in "(sample)". |
| 5 cases, at 5 stages | Whitaker (inquiry), Tran (consult), Bell (deciding), Rivera (intervention), Okafor (placed). Each has a contact and a short timeline. |
| 7 follow-ups | 2 due today, 1 overdue, 4 ahead (one is a 30-day outcome check-in, one belongs to a program and no case). |
| 4 referrals | One placed, with its outcome (admitted, family experience 5), one pending, two inbound. |
| 1 saved match | The Tran case. It ranks two sample programs: one in network, one out of network. |
| Benefits | The Tran family's plan and two programs' answers about it. |
| Stay in touch | Two programs are past their rhythm, so Today lists them. |

Every phone number is a 555-01xx number, every email and website is at
example.com, and no real program, person or plan member is named. Dates are
counted from the day of sign-up (US Mountain time), so Today has something
due, something overdue and something ahead.

## The marker

`is_sample boolean NOT NULL DEFAULT false` on the five **root** tables:
`partners`, `cases`, `referrals`, `match_profiles`, `follow_ups`.

Everything else is a **child** of one of those and is sample when its parent
is. No column was added to any child table.

| Child | Its parent |
| --- | --- |
| `touches`, `program_credentials`, `user_favorites` (a program) | `partners` |
| `case_contacts`, `case_events`, `case_stage_history`, `case_benefits`, `vob_requests`, `case_assessments` | `cases` |
| `placement_decisions` | `match_profiles` |

`orgs.sample_seeded_at` and `orgs.sample_removed_at` record when a workspace
got its samples and when they went. Clients can read them, not write them.

Rules the database keeps, whatever the app sends (triggers
`<table>_sample_marker` on the five root tables, function
`sample_marker_guard`):

1. Only `seed_sample_workspace` makes a sample row that has no sample parent.
   A client that sends `is_sample = true` is refused.
2. A row made under a sample parent is sample too, even if the client did not
   say so: a follow-up on a sample case, a referral to a sample program.
3. `is_sample` never changes after insert. Real cannot become sample. Sample
   cannot become real. This holds for every role, the database owner included.
4. A sample row and a real row are never linked. A real case cannot be
   referred to a sample program, a sample match cannot be assigned a real
   program, a real follow-up cannot be moved onto a sample case, and a real
   family's benefits cannot be checked with a sample program (trigger
   `vob_requests_sample_kind`).
5. A sample program is never linked to a Directory listing.
6. A sample row never changes workspace.

Because of rule 4, deleting a sample row can never take a real row with it.

## Who is seeded

Seeding is **opt-in by the client**. `handle_new_user()` (the sign-up
trigger that creates the workspace) calls `seed_sample_workspace(org, user)`
only when the sign-up data carries **both**:

- `sample_workspace: 1` (the marker), and
- a practice name.

The Create account form sends both through `signUpMetadata(practice, name)`
in `src/lib/auth-flows.ts` (`src/lib/LoginScreen.tsx` is the one sign-up
form, used on the phone and on the web). Builds from before this feature
send the two names alone.

| Sign-up | Sends | Seeded? |
| --- | --- | --- |
| Create account in a build with this feature (phone or web) | names + marker | Yes |
| Create account in an older build (1.2 live, 1.4.0 in review) | names, no marker | **No.** An empty workspace, as today. |
| A user made in the Supabase dashboard, such as the App Review demo account | nothing | No |
| A program's Center Portal sign-up | nothing | No |
| The marker with no practice name, or a marker that is not 1 | | No |
| Every workspace that exists today | | No. The migration seeds nothing. |
| A member removed from a team (gets a new empty workspace) | | No |

Why a marker and not the app version: an older build has no Sample badge and
no Remove sample data button, so seeding it would leave fictional rows the
practice cannot tell from real ones or remove in one tap. The marker says
"this client can show and remove them".

**The marker and the UI travel together.**

- On the phone the marker is in the same JavaScript bundle as the badge, the
  banner and the guards. A bundle is installed whole (from the App Store or
  as an over-the-air update), so a phone cannot have the marker from one
  bundle and screens from an older one.
- The web app (app.referralfit.com) is one deploy of that same bundle. Until
  it is redeployed it sends no marker and its sign-ups open empty. From the
  redeploy on it sends the marker and has the UI.
- So the one way to break this is to ship the marker without the WIRING. See
  the note at the top and the Deploy section.

Anyone can type the marker into a hand-made sign-up request. All that gets
them is sample rows in their own new workspace.

`seed_sample_workspace` also refuses a workspace that was seeded before (even
after its samples were removed), one that already holds any program, case,
referral, match or follow-up, the workspace that publishes the Directory, and
a user who is not a member. No client can call it. If seeding fails for any
reason the sign-up still succeeds: the failure is logged as a warning and the
practice starts empty.

**The App Review demo account** is made in the dashboard, so it is not
seeded. If it were ever made through the app instead, the demo script
(`supabase/preflight/app_review_demo_account.sql`) wipes the workspace before
it writes its own rows, sample rows included. Checked both ways: 9 programs
and no sample row afterwards.

## Remove sample data

`remove_sample_data()` removes every sample row in the caller's workspace in
one transaction and returns how many of each went
(`{"cases", "partners", "follow_ups", "referrals", "matches"}`). Children go
with their parents. Rows the practice made on sample rows go too.

**Any member may run it**, not only the owner. The workspace has two roles,
owner and member, and the workspace tables are open to every member: any
member can already delete a case or a program. A second call finds nothing
and removes nothing. A workspace is never seeded a second time.

In the app, `removeSampleData(userId)` (`src/lib/sample-data.ts`) needs the
server and is never queued:

- changes waiting on the device are sent first, so an edit to a sample row is
  not left behind to fail after the row is gone;
- if they cannot be sent: "Some changes on this device have not reached the
  server yet. Connect, let them send, then remove the sample data.";
- if the server cannot be reached: "You are offline. Connect to remove the
  sample data.";
- a refusal is shown in the server's own words.

Nothing is removed in any of those cases, and pressing the button again is
safe.

## Exclusions, and where each is enforced

"Test" is the section of `sample_workspace_test.sql`, or "node" for
`sample-workspace-test.mjs`.

| What | Where it is enforced | Test |
| --- | --- | --- |
| Business dashboard (funnel, revenue, sources, outcomes, benefits turnaround) | `computeBusinessDashboard` in `src/lib/business.ts` drops sample cases and referrals, and with them their stage history, linked records and benefits checks | node |
| Speed to lead | `lead_capture_metrics()` (`NOT c.is_sample`), and the dashboard above. No sample case is a captured lead to begin with. | G, node |
| Benchmarks, own column | `benchmark_workspace_values()` | G |
| Benchmarks, network cohort | `fetch_benchmarks()` leaves sample rows out, and `org_is_established()` no longer counts them, so sample rows never make a workspace part of the cohort | G |
| Network statistics on Directory listings (`global_partner_stats`) | Two ways: a sample program is never linked to a listing (rule 5), and `org_is_established()` ignores sample rows | D, G |
| Shared Directory: submit, publish, link, import count | Rule 5 on `partners`. `suggest_global_listing` on a sample program fails and leaves no listing behind. | D |
| Other workspaces | Rule 6, and `org_move_workspace_rows()` deletes the samples before it moves a personal workspace into a practice (accepting an invite) | H, I |
| Placement requests ("Ask programs") and answer links | Triggers `placement_requests_no_sample` (sample match or case) and `placement_request_recipients_no_sample` (sample program). No request, so no answer link. | E |
| Handoff links | Trigger `referral_handoffs_no_sample` | E |
| Family assessment invites | Trigger `family_assessments_no_sample`. No invite row, so no email and no card photo. | E |
| Program referrals | Trigger `program_referrals_no_sample`. A program's referral always creates a real case. | E |
| Intake link | Makes real cases only: a case with no sample parent is real (rule 1) | C |
| Files and voice recordings on a case | Trigger `case_documents_no_sample`, so no file is left in storage when the samples go | E |
| Contracts and payments (Square, PandaDoc) | Trigger `case_integrations_no_sample` | E |
| Packets | A packet for a sample match can only name sample programs. Its referral, contact note and follow-up are sample (rule 2), so "sent" counts in no statistic. The app also blocks it (guard, WIRING 4). | C, node |
| Morning summary email | `email_daily_summary_counts()` (`NOT f.is_sample`, `NOT c.is_sample`). With only sample steps due, no email is sent. | F |
| Overdue push (9 AM) | `notify_overdue_follow_ups()` | F |
| New lead, first-call and assigned-to-me pushes, and any email that names a case or follow-up | Triggers `notification_outbox_skip_sample` and `email_outbox_skip_sample`: a message whose data names a sample case or follow-up is never queued | F |
| Reminders on the phone (follow-up due, consult, first call, stay in touch) | `reminderFollowUps` and the schedule in `src/lib/notifications.ts` | node |
| Outcome check-ins | A check-in on a sample referral is a sample follow-up (rule 2): on Today with the badge, no push, no reminder, no email | C, F |
| Matching | `rankPrograms` in `src/lib/matching.ts`: a real match never ranks a sample program, a sample match ranks only sample programs. `trackRecordPrior` leaves sample programs' outcomes out of every real program's score. | node |
| Day review | `DayReviewSheet` never offers a sample case, program, follow-up or referral as a target | node |
| Account deletion | `delete_own_account()` deletes the workspace, samples included. Nothing blocks it. | I |
| Export | There is no data export in the app. | - |

### The Day review rule

Sample rows are **never** offered as targets in Day review, from the first
day. Not "once real data exists": what was said about a real family must not
be saved on a sample case, where "Remove sample data" would delete it. A new
practice trying Day review uses **New case** on a row, as for any family not
in ReferralFit yet.

### Checked and left as they are

- `partner_scorecard`, `partner_balances`, `partners_going_cold`,
  `today_actions`: one workspace's own views. A sample program shows its
  sample referrals and nothing else (rule 4). Sample steps are meant to be
  on Today.
- `global_partner_stats`, `center_listing_import_count`,
  `notify_bed_followers`, `propagate_global_partner_changes`,
  `org_merge_linked_partner_copies`, `fetch_listing_credentials`,
  `program_referral_stats` / `list_program_referrals` /
  `program_referral_milestones`: all read programs linked to a listing, or
  cases a program referral made. Neither is ever sample.
- Follow-up outreach (AI draft, text, email, call) works on a sample row. It
  goes to a 555 number or an example.com address, and what it logs is
  sample. See Decisions.
- Benefits checks (`request_vob`) on a sample case with a sample program are
  a log inside the workspace. Nothing is sent. A real case with a sample
  program is refused (rule 4).
- Edge Functions (`intake`, `push-dispatch`, `email-dispatch`,
  `draft-follow-up`, `day-review`, `ai-assist`, `family-assessment-upload`,
  the three webhooks): none reads cases, programs or follow-ups by itself.
  No change. Nothing to deploy.
- The first-call pass (`notify_missed_first_calls`) still walks a sample case
  if one were ever a lead. The outbox refuses the push, so its count is of
  attempts.

### Existing functions this migration re-creates

Each is its latest version with one change. **A later migration that
re-creates one of them must keep the change.** The pgTAP test fails if it is
lost.

| Function | Last defined in | The change |
| --- | --- | --- |
| `handle_new_user()` | 20260929174333 | calls `seed_sample_workspace` for a named practice |
| `org_move_workspace_rows(uuid, uuid)` | 20261108170000 | first line: `PERFORM public.sample_delete_rows(p_from)` |
| `org_is_established(uuid)` | 20261024120000 | sample cases, referrals and contact history not counted |
| `benchmark_workspace_values(uuid)` | 20261024120000 | `AND NOT is_sample` |
| `fetch_benchmarks()` | 20261024120000 | `NOT r.is_sample`, `NOT c.is_sample` in the cohort |
| `lead_capture_metrics(timestamptz)` | 20261001120000 | `AND NOT c.is_sample` |
| `email_daily_summary_counts(uuid, date)` | 20261108120000 | `NOT f.is_sample`, `NOT c.is_sample` |
| `notify_overdue_follow_ups()` | 20261126120000 | `AND NOT f.is_sample` |

`org_move_workspace_rows` is the one most often re-created (each feature that
adds a table adds a line to it). If its first line is lost, accepting an
invite fails for someone who still has samples ("Sample records stay in the
workspace they were made for") instead of moving them: loud, not silent.

## The app

`isSample` is read on `Partner`, `Referral`, `ReferralMatch` (`src/data.ts`),
`FollowUp` and `PartnerScorecard` (`src/lib/store.ts`) and `CaseRecord`
(`src/lib/cases.ts`). The lists load every column, so it arrives with them,
is cached with them and survives a pending offline edit. Only a sample row
carries the key. **No function that builds a row to send includes it**, so
the offline queue is unchanged, for sample rows and real ones.

`src/lib/sample-data.ts`:

| Export | Use |
| --- | --- |
| `sampleIndex(sources)` | the ids of every sample row, including a row that hangs on a sample row and that the server has not marked yet |
| `caseIsSample`, `partnerIsSample`, `referralIsSample`, `matchIsSample`, `followUpIsSample`, `todayCardIsSample`, `touchIsSample`, `contactIsSample` | one row's answer, for the badge |
| `hasSampleData(sources)`, `sampleCounts(sources)` | is anything sample, and how many |
| `withoutSamples(sources)` | the same lists without their sample rows |
| `partnersForMatch(partners, sampleMatch)` | the programs a match may rank |
| `sampleSendBlock(action, target, index)` | why this cannot be sent, or null |
| `removeSampleData(userId)` | the remove call, with its offline handling |

Components, each standalone:

| File | What it is |
| --- | --- |
| `src/lib/SampleBadge.tsx` | the small "Sample" mark. Renders nothing for a real row. |
| `src/lib/SampleBanner.tsx` | the Home banner: "These are sample cases so you can look around." and **Remove sample data**, with a confirm, a busy state and the error in plain words |
| `src/lib/SampleGuardNotice.tsx` | `blockedForSample(action, target, index)` for a handler (shows the alert, returns true), and a card with the same sentence for use in place of a button |

## WIRING

`App.tsx` was not edited (it was being split). Everything below names the
function or component in `App.tsx` as it stood on `feat/build-1.5`, not a
line number. All imports are from `./src/lib/...`.

**0. One index for the screen.** Next to the other memos in the root
component:

```ts
const sampleIdx = useMemo(
  () => sampleIndex({ partners, cases, referrals, referralMatches, followUps }),
  [partners, cases, referrals, referralMatches, followUps],
);
const showSampleBanner = sampleIdx.cases.size + sampleIdx.partners.size + sampleIdx.followUps.size
  + sampleIdx.referrals.size + sampleIdx.matches.size > 0;
```

**1. The Home banner.** In `HomeScreen()`, above the Today sections (under
`renderRefreshNotice()`):

```tsx
<SampleBanner visible={showSampleBanner} userId={activeUserId} onRemoved={afterSamplesRemoved} />
```

and beside `pullToRefresh()`:

```ts
async function afterSamplesRemoved() {
  countUse('sample_removed'); // src/lib/usage.ts
  // Off the screen at once, then the server copy.
  const real = withoutSamples({ partners, cases, referrals, referralMatches, followUps, touches });
  setPartners(real.partners ?? []);
  setCases(real.cases ?? []);
  setReferrals(real.referrals ?? []);
  setReferralMatches(real.referralMatches ?? []);
  setFollowUps(real.followUps ?? []);
  setTouches(real.touches ?? []);
  if (activeCase && sampleIdx.cases.has(activeCase.id.toLowerCase())) closeCase();
  await refreshFromServer('pull').catch(() => undefined);
}
```

Case contacts are held per case: drop the entries of the removed cases too
(the state `setCaseContacts` writes to). If a sample match is open in
`MatchScreen()`, call `startNewReferralMatch()`.

**2. The badge.** `<SampleBadge sample={...} />` next to the title in:

| Component | Row | `sample=` |
| --- | --- | --- |
| `CaseRow` | a case in `CasesScreen()` and on Home | `caseIsSample(record, sampleIdx)` |
| `CaseDetailModal()` | the case header | `caseIsSample(activeCase, sampleIdx)` |
| `PartnerCard` (top-level component) | a program in `DirectoryScreen()` | add a `sample` prop, pass `partnerIsSample(partner, sampleIdx)` |
| `PartnerDetailModal()` | the program header | `partnerIsSample(partner, sampleIdx)` |
| `TodayCardRow` and `NoNextStepRow` | a Today card (a follow-up, a stay-in-touch card, a case with no next step) | `todayCardIsSample(card, sampleIdx)` |
| `ReferralsScreen()` | a referral row | `referralIsSample(referral, sampleIdx)` |
| `MatchScreen()` | a saved match in the list, and the open match's header | `matchIsSample(match, sampleIdx)` |

**3. Matching.** In the `draftMatchProfile` memo add

```ts
isSample: Boolean(selectedMatchId && sampleIdx.matches.has(selectedMatchId.toLowerCase()))
  || Boolean(matchCaseId && sampleIdx.cases.has(matchCaseId.toLowerCase())),
```

(move the memo below `matchCaseId`, or compute the case id inline).
`rankPrograms(draftMatchProfile, partners, scorecards, bedOptions)` then does
the rest: a real match never lists a sample program. The three direct calls
`trackRecordPrior(scorecards)` (in the handler that opens the packet from a
result, in `placementCostLine`, in `fitInputForMatch`) take the match's
answer as a second argument: `trackRecordPrior(scorecards, match.isSample === true)`.
Left as they are, they are right for every real match.

**4. Guards.** First line of each handler:

| Handler | Line |
| --- | --- |
| `openPlacementSheet()` (Ask programs), after `currentOrSavedMatch()` | `if (blockedForSample('ask_programs', { match: saved, case: saved.caseId ? caseById.get(saved.caseId) : null, partners: matches.map((score) => score.partner) }, sampleIdx)) return;` |
| `openPacketComposer(partner, ...)` and `openPacketForAssigned(matchProfile, ...)` (Send packet) | `if (blockedForSample('send_packet', { partner, match: matchProfile }, sampleIdx)) return;` |
| the Family assessment row in `CaseDetailModal()` (its `onPress` sets `setFamilyAssessmentCaseId`) | `if (blockedForSample('family_assessment', { case: record }, sampleIdx)) return;` |
| `<HandoffsSheet referrals={...}>` | pass `referrals.filter((item) => !referralIsSample(item, sampleIdx))`, so a sample referral cannot start a handoff |
| `submitPartnerForDirectory(partner)` | `if (blockedForSample('directory', { partner }, sampleIdx)) return;` |
| `pickCaseDocument()`, and wherever a voice recording is saved as a case file | `if (blockedForSample('document', { case: activeCase }, sampleIdx)) return;` |
| `<CaseIntegrationPanel record={record}>` in `CaseDetailModal()` | for a sample case render `<SampleGuardNotice message={sampleSendBlock('contract', { case: record }, sampleIdx)} />` in its place |

Each guard is a courtesy: the server refuses every one of these with the
same sentence if a guard is missed.

One list to narrow: the program picker of a benefits check
(`openVobRequest(record, partnerId)` and its `VobRequestModal(record)`)
offers `partnersForMatch(partners, caseIsSample(record, sampleIdx))`, so a
real family is not offered a sample program there either. The server
refuses that pair in any case.

**5. Nothing to wire** for the Business dashboard, reminders, Day review and
the scorecards: those read `isSample` inside `src/lib`.

## Deploy

1. **Database.** The migration is applied when the branch merges to main.
   It is one `BEGIN ... COMMIT`, ASCII only, no backslashes, every statement
   under 3,700 characters, safe to run twice. It adds five columns, two
   workspace dates and the functions and triggers above. It changes no
   existing row and seeds no workspace. It is safe to go live before the new
   build: until a client sends the marker, every sign-up opens empty exactly
   as before.
2. If it is ever pasted into the SQL editor by hand instead, record it:

   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name)
   VALUES ('20261128140000', 'sample_workspace');
   ```

3. Verify:

   ```sql
   -- Five marker columns, and nothing marked yet.
   SELECT (SELECT count(*) FROM information_schema.columns
            WHERE table_schema = 'public' AND column_name = 'is_sample') AS marker_columns,
          (SELECT count(*) FROM public.partners WHERE is_sample)
          + (SELECT count(*) FROM public.cases WHERE is_sample) AS sample_rows,
          (SELECT count(*) FROM public.orgs WHERE sample_seeded_at IS NOT NULL) AS seeded_workspaces;
   -- expected: 5, 0, 0

   -- Only signed-in members can remove, and nobody can seed.
   SELECT has_function_privilege('authenticated', 'public.remove_sample_data()', 'EXECUTE') AS member_can_remove,
          has_function_privilege('anon', 'public.remove_sample_data()', 'EXECUTE') AS anon_can_remove,
          has_function_privilege('authenticated', 'public.seed_sample_workspace(uuid, uuid)', 'EXECUTE') AS client_can_seed;
   -- expected: true, false, false
   ```

4. **No Edge Function changes.** Nothing to deploy there.
5. **The app.** Order does not matter for the database: older builds send
   no marker and are not seeded. What matters is inside the app: **finish
   the WIRING before the next iPhone build and before the web app is
   redeployed**, because this code already sends the marker. If a build has
   to go out before the WIRING is done, take `sample_workspace` out of
   `signUpMetadata` for that build (one line) and put it back with the UI.
6. After the migration is live, with a build already in the store: create a
   throwaway account. Expect an **empty** workspace (no marker). Delete it.
7. With the new build: create a throwaway account. Expect 5 cases, 8
   programs and Today with two due and one overdue, each with the Sample
   badge. Tap Remove sample data. Expect an empty workspace. Then delete
   the account.

## Decisions for Matt

1. **Who is seeded.** Only a sign-up from a build that has this feature
   (it sends a marker). Older builds and every practice that exists today
   stay as they are.
2. **Who can remove.** Any member of the workspace, not only the owner.
3. **No way back.** Once removed, the samples do not return. There is no
   "show the samples again".
4. **"(sample)" in each program's name**, as well as the badge. A fictional
   program could be mistaken for a real one in a search or a list where the
   badge is not shown. Case titles carry the badge only.
5. **Day review never offers sample rows**, from day one.
6. **Files, voice recordings and contract links are refused on a sample
   case**, so nothing real is lost when the samples go.
7. **Outreach works on sample rows** (AI draft, then text or email to a 555
   number or an example.com address). It was not on the list of sends to
   block. Say so if it should be blocked too.
8. **A new match with no real program yet shows no results.** A real family
   is never shown a sample program. The saved sample match on the Tran case
   is where matching is seen working.
9. **A teammate who joins a practice leaves their own samples behind.** They
   are deleted when the invite is accepted.

## Not covered

- The badge, banner and guards are not on a screen yet (WIRING), while the
  Create account form already sends the marker. The two must ship together.
- The Center Portal and the website do not show sample rows at all.
- A saved copy of a removed sample case's timeline stays in the device's
  storage until the account's caches are next cleared. Nothing shows it.
- `countUse('sample_removed')` is in `src/lib/usage.ts`, which another
  branch adds. It is named in WIRING and not imported here.
