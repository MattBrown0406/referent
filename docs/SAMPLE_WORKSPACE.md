# Sample workspace

Approved by Matt Brown, 2026-11-28. Migration
`supabase/migrations/20261128140000_sample_workspace.sql`; pgTAP
`supabase/tests/sample_workspace_test.sql` (128 tests); node
`scripts/sample-workspace-test.mjs` (in `npm test`).

A practice that signs up in a build with this feature opens to a few fictional cases, partner
programs, follow-ups, a referral with an outcome, a saved match and one
family's benefits, each marked **Sample**, so the app is seen working in the
first minute. One tap, **Remove sample data**, removes them all. Sample data
counts in no statistic, never reaches the shared Directory, another
workspace, an email or a push, and cannot be sent to a real program or
family.

The database half goes live when this merges to main, which is before the
new iPhone build reaches anyone. That is safe twice over:

- **seeding is opt-in by the client** (see Who is seeded), so a sign-up in a
  build already out (1.2, 1.4.0) keeps getting an empty workspace;
- **sample rows are given only to a client that says it can show them** (see
  Who sees the samples), so a seeded account opened in one of those builds,
  by its owner or by a teammate, has no sample rows there at all.

The badge, the banner and the guards are on the screens as of
`feat/wire-1.5` (build 1.5.0): see the WIRING section below. **The WIRING
has to be in the same build as the sign-up marker** (`signUpMetadata`,
`src/lib/auth-flows.ts`), and from 1.5.0 it is. Never cut an iPhone build or
redeploy the web app from code that sends the marker without the WIRING, or
new practices get sample rows with no badge and no Remove button.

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

Rule 4 also covers the record of why a program was chosen from a match
(`placement_decisions`, trigger `placement_decisions_sample_kind`): the
match, its case and referral, the program chosen and every program on the
list it was chosen from (`candidates[].partnerId`) are the same kind. A real
match's decision cannot name a sample program, and the other way round.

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
- So the one way to break this is to ship the marker without the WIRING. From
  build 1.5.0 both are in the bundle. See the note at the top and the Deploy
  section.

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

## Who sees the samples

Two things have to be true: the workspace was seeded (above), **and the
client says it can show sample rows**. Seeding happens once, at sign-up. The
second is asked on every request, because the same account can be opened
later in another client.

The client says so with a request header, `x-referralfit-samples: 1`
(`SAMPLE_ROWS_HEADER` in `src/lib/supabase.ts`, set once in the Supabase
client's `global.headers`, so phone and web send it with every database
request). To a request without the header a sample row is not there: it is
not read, not changed and not deleted, and a row that would be sample (a
follow-up on a sample case) cannot be added.

| Who opens a seeded workspace | Sends the header | Sees |
| --- | --- | --- |
| A build with this feature, phone or web | Yes | Sample rows, each with the badge, and the Home banner |
| An older build (1.2 live, 1.4.0 in review), the owner or a teammate | No | **No sample row.** An empty workspace until they add their own. Nothing fictional in the lists, the Business dashboard, reminders or search. |
| The web app before it is redeployed | No | No sample row |
| The Center Portal, the website | No | No sample row |
| An Edge Function | No (see below) | None of them reads cases, programs or follow-ups |
| The database's own work: senders, statistics, `remove_sample_data()`, account deletion, joining a practice | Not a request | Everything, as before. The exclusions below are what keep sample rows out of emails, pushes and numbers. |

How the database does it (migration section 8):

- `sample_rows_visible()` reads the header from `request.headers`, the
  setting PostgREST fills for each request. No setting, an empty one, one
  that is not JSON, or any value but `1` all mean no, and none of them is
  an error.
- A RESTRICTIVE row-level rule named `<table>: sample rows on request`, for
  every command and for the client roles only (`TO anon, authenticated`:
  the service role skips row-level security, and any other role is not
  granted the two functions a rule calls, so a rule reaching it would make
  every read fail with "permission denied for function"), on the five root
  tables: `NOT is_sample OR (SELECT
  sample_rows_visible())`. The sub-select makes it one read of the header a
  statement, not one a row.
- The same on the six child tables a client loads whole (not one case or
  program at a time): `case_contacts`, `case_stage_history`, `vob_requests`
  (children of a case), `touches`, `program_credentials`, `user_favorites`
  (children of a program). A child of a hidden parent is hidden. With the
  header nothing more is worked out. Without it, the workspace's sample case
  or program ids are read once a statement (`sample_parent_ids`, a handful of
  ids through the small index on sample rows) and each row is compared with
  that short list.
- The other child tables (`case_events`, `case_benefits`, `case_assessments`,
  `placement_decisions`) carry no rule. A client reads them for one case or
  match it already holds, and it cannot hold a hidden one.
- The four views the app reads (`partner_scorecard`, `partner_balances`,
  `today_actions`, `partners_going_cold`) run with the reader's own rules, so
  they follow without a change.

RESTRICTIVE means the rule can only take rows away from what the workspace
rules already allow. Sending the header shows nobody a row of another
workspace: it un-hides the sender's own samples and nothing else. It is not
a secret and not a permission. Anyone can type it. All that gets them is
their own sample rows.

Functions that run with the database's own rights are not bound by the rule.
`remove_sample_data()` works with or without the header, and so do account
deletion and joining a practice. A function of that kind that is handed one
row's id (assign a case, save a family's benefits) does not ask about the
header either. That is safe because a build without the header is never
given a hidden row's id, so it has none to hand over.

**The header is sent to the database only.** supabase-js adds its global
headers to sign-in, storage and Edge Function requests too. A browser asks
a server which headers it may send before it sends any, and our Edge
Functions answer with a fixed list that this header is not on, so on the web
app every function call would be refused. `sampleHeaderOnDatabaseOnly` in
`src/lib/supabase.ts` keeps the header on `/rest/v1/` requests and takes it
off the rest. No Edge Function needs it: none of them reads a case, a
program or a follow-up.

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
| A build without the sample UI (1.2, 1.4.0), for the owner or a teammate | The row-level rules `<table>: sample rows on request` on eleven tables (see Who sees the samples). Reads, edits, deletes and adds. | A, J |
| A real match's record of why a program was chosen | Trigger `placement_decisions_sample_kind` (rule 4) | C |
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
  No change. Nothing to deploy. The sample header is never sent to them.
- `import_partners` checks new contacts against every program in the
  workspace, hidden samples included. A contact would be skipped as a
  duplicate only if it carried a sample program's 555-01xx number,
  example.com address or "(sample)" name.
- `vob_turnaround_stats()` counts sample benefits checks for a caller with
  the header. No client calls it (the Business dashboard works the figure
  out itself and leaves samples out).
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
| `org_move_workspace_rows(uuid, uuid)` | 20261108170000 | first line: `PERFORM public.sample_delete_rows(p_from)`. Last lines: the three tables added since, see below. |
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

Three tables were added after its last version and were not in it, so their
rows were deleted with the personal workspace when its owner joined a
practice. They are moved now:

| Table | From | What happens on joining |
| --- | --- | --- |
| `program_invites` | 20261128130000 | Moved. The limits (30 invitations a day, 10 emails a day, one email to a listing every so many days) are counted from these rows by workspace, so the joiner's recent invitations count toward the practice's limits. That migration has no other table kept by workspace. |
| `usage_counts` | 20261128120000 | Added to the practice's counts for the same day and feature, up to the same ceiling of 5,000 that `usage_add` keeps. |
| `lead_first_call_nudges` | 20261126120000 | Moved, so a lead whose first-call push was already sent does not get it a second time. |

The pgTAP test (section I) now fails for any table that hangs on a workspace
and is neither moved by this function nor on its short list of tables
handled elsewhere, so the next new table cannot be forgotten quietly.

## The app

`src/lib/supabase.ts` sends `x-referralfit-samples: 1` with every database
request (see Who sees the samples). The node test pins the header name and
value against the migration, and that it is on `/rest/v1/` requests only.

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
| `sampleSendBlock(action, target, index)` | why this cannot be sent, or null (actions: `ask_programs`, `send_packet`, `family_assessment`, `handoff`, `directory`, `document`, `contract`, `benefits_check`) |
| `removeSampleData(userId)` | the remove call, with its offline handling |

Components, each standalone:

| File | What it is |
| --- | --- |
| `src/lib/SampleBadge.tsx` | the small "Sample" mark. Renders nothing for a real row. |
| `src/lib/SampleBanner.tsx` | the Home banner: "These are sample cases so you can look around." and **Remove sample data**, with a confirm, a busy state and the error in plain words |
| `src/lib/SampleGuardNotice.tsx` | `blockedForSample(action, target, index)` for a handler (shows the alert, returns true), and a card with the same sentence for use in place of a button |

## WIRING

**As wired, 2026-11-28, on `feat/wire-1.5` (build 1.5.0).** `App.tsx` has
since been split, and the tabs are now Home, Cases, Directory, Referrals
(`CASE_HUB.md`): the handlers live in `src/app/model/*.ts`, the screens in
`src/app/screens/` and the sheets in `src/app/sheets/`. Everything below is
where each piece is now. `scripts/sample-workspace-test.mjs` pins all of it:
the banner, every badge, every guard.

**0. One index for every screen.** `src/app/model/samples.ts`,
`useSampleState` (called from `src/app/useAppModel.ts`, so every screen and
handler reads it as `sampleIdx`):

```ts
const sampleIdx = useMemo(
  () => sampleIndex({ partners, cases, referrals, referralMatches, followUps }),
  [partners, cases, referrals, referralMatches, followUps],
);
const showSampleBanner = sampleIdx.cases.size + sampleIdx.partners.size + sampleIdx.followUps.size
  + sampleIdx.referrals.size + sampleIdx.matches.size > 0;
```

It is worked out from the lists, with no state of its own, so an account
switch (which empties the lists) empties it too.

**1. The Home banner.** `src/app/screens/HomeScreen.tsx`, `HomeScreen()`,
under `renderRefreshNotice()` and above Today:

```tsx
<SampleBanner key={activeUserId} visible={showSampleBanner} userId={activeUserId}
  onRemoved={() => afterSamplesRemoved(activeUserId)} style={styles.sampleBanner} />
```

`afterSamplesRemoved(initiatingUserId)` is in `src/app/model/samples.ts`
(`useSampleActions`). The banner asks first ("Remove sample data?") and
calls it only after the server has removed the rows. It then:

- stops if another account is signed in by now;
- counts `countUse('sample_removed')` (`src/lib/usage.ts`);
- drops the sample rows from the screen at once: programs, cases, referrals,
  matches, follow-ups, contact history, case contacts and the sample
  programs' scorecards (each list is filtered as it stands then, so a change
  made while the removal ran is kept);
- closes what was open on a sample row: the case file, the partner page, and
  the match form (cleared with `applyMatchToForm(null)`, not
  `startNewReferralMatch()`, so no match start is counted; the Match screen
  goes back to the tab it was opened over);
- bumps `localChangeSerialRef`, so a refresh that read the server before the
  removal cannot paint the samples back, and calls
  `refreshAfterServerChange()` to read the server's copy. With no sample row
  left the banner goes.

**2. The badge.** `<SampleBadge sample={...} />` under the title (or beside
it in a row) in:

| File | Row | `sample=` |
| --- | --- | --- |
| `screens/CasesScreen.tsx` | `CaseRow` (open and closed cases), and a case in the search results | `caseIsSample(record, sampleIdx)` |
| `sheets/CaseDetailModal.tsx` | the case file header | `sampleCase` (`caseIsSample(record, sampleIdx)`) |
| `sheets/CasePlacementSection.tsx` | the case's saved match, and each of its referrals | `matchIsSample(placement.match, sampleIdx)`, `referralIsSample(referral, sampleIdx)` |
| `components/PartnerCard.tsx` | a program in `DirectoryScreen()` (new `sample` prop) | `partnerIsSample(partner, sampleIdx)` |
| `sheets/PartnerDetailModal.tsx` | the partner page header | `samplePartner` (`partnerIsSample(selectedPartner, sampleIdx)`) |
| `screens/HomeScreen.tsx` | `TodayCardRow` and `NoNextStepRow` (a follow-up, a stay-in-touch card, a case with no next step) | `todayCardIsSample(card, sampleIdx)` |
| `screens/HomeScreen.tsx` | Placements in progress | `caseIsSample({ id: row.caseId }, sampleIdx)` |
| `screens/HomeScreen.tsx` | Matches without a case | `matchIsSample(item, sampleIdx)` |
| `screens/HomeScreen.tsx` | Credentials to check | `partnerIsSample({ id: item.partnerId }, sampleIdx)` |
| `screens/HomeScreen.tsx` | "More": Active cases, Partner activity, Recent activity | `caseIsSample`, `partnerIsSample`, `referralIsSample` |
| `screens/ReferralsScreen.tsx` | a referral row, and Partner activity | `referralIsSample(referral, sampleIdx)`, `partnerIsSample(partner, sampleIdx)` |
| `screens/MatchScreen.tsx` | the open match (under "Programs for ..."), and each ranked program | `matchFormIsSample`, `partnerIsSample(match.partner, sampleIdx)` |
| `sheets/QuickAddSheet.tsx` | a case or program picked for a new step | `caseIsSample` / `partnerIsSample` |
| `sheets/AddReferralModal.tsx`, `sheets/VobRequestModal.tsx` | a program in the picker | `partnerIsSample(partner, sampleIdx)` |

All under `src/app/`. The saved-match strip of the old Match tab is gone
(`CASE_HUB.md`): a saved match now shows on its case's Placement card, in
Placements in progress on Home, and at the top of its Match screen, and each
of those has the badge.

An edited sample program keeps its mark on screen: `savePartner`
(`model/directory.ts`) carries `isSample` over to the local copy. It is not
sent (`store.ts` writes named columns only).

**3. Matching.** `src/app/model/live.ts`:

```ts
const matchFormIsSample = Boolean(selectedMatchId && sampleIdx.matches.has(selectedMatchId.toLowerCase()))
  || Boolean(matchCaseId && sampleIdx.cases.has(matchCaseId.toLowerCase()));
```

(the `draftMatchProfile` memo moved below `matchCaseId`) and the draft
carries `isSample` only when that is true.
`rankPrograms(draftMatchProfile, partners, scorecards, bedOptions)`
(`model/lookups.ts`, unchanged) then does the rest: a real match, a Quick
match included, never lists a sample program, and nothing in the app
filters a second time. The three direct `trackRecordPrior(scorecards)`
calls now pass the match's kind:
`trackRecordPrior(scorecards, matchIsSample(match, sampleIdx))` in
`placementCostLine` (`model/match.ts`), in `fitInputForMatch` and in the
effect that opens the packet for a program chosen on the answers screen
(`model/packets.ts`).

With only sample programs on file, a real match's list is empty (Decision
8). The Match screen says why: "No programs of your own yet. Sample programs
are not shown for a real family..."

**4. Guards.** Each shows the reason (`blockedForSample`, an alert) or
`<SampleGuardNotice>` in place of the control, before anything is sent:

| Action | Where | Line |
| --- | --- | --- |
| Ask programs | `openPlacementSheet()`, `model/match.ts`, after the match is saved and the screen is clear (a test pins the lines before it) | `blockedForSample('ask_programs', { match: saved, case: ..., partners: matches.map((score) => score.partner) }, sampleIdx)` |
| Send packet | `openPacketComposer(partner, ...)`, `model/packets.ts`, right after the case check and before the match is saved | `blockedForSample('send_packet', { ...formSampleTarget, partner }, sampleIdx)` (`formSampleTarget` is the form's saved match and its case) |
| Send packet, match already referred | `openPacketForAssigned(matchProfile, ...)`, `model/packets.ts` | `blockedForSample('send_packet', { partner, match: matchProfile, case: ... }, sampleIdx)` |
| Assign & refer | `openMatchedReferral(partnerId)`, `model/match.ts`, right after the case check and before the match is saved | `blockedForSample('send_packet', { ...formSampleTarget, partner }, sampleIdx)` |
| Assign & refer, program changed on the form | `addReferral()`, `model/referrals.ts`, when it is an assignment | the same, with the program chosen on the form. The form's picker (`sheets/AddReferralModal.tsx`) also offers `partnersForMatch(...)`: programs of the match's own kind only. |
| Family assessment | the Family assessment row in `sheets/CaseDetailModal.tsx` (the only place that sheet opens) | `blockedForSample('family_assessment', { case: record }, sampleIdx)` |
| Handoff link | `<HandoffsSheet referrals={handoffReferrals}>` in `App.tsx` | `handoffReferrals` (`model/samples.ts`): the referrals without the sample ones |
| Submit to directory | `submitPartnerForDirectory(partner)`, `model/directory.ts`, first line; and the Shared directory section of `sheets/PartnerDetailModal.tsx` | `blockedForSample('directory', { partner }, sampleIdx)`; on the page, `<SampleGuardNotice>` in place of the button |
| Add a document | `pickCaseDocument()`, `model/cases.ts`, before the photo picker opens; and a `<SampleGuardNotice>` above the add row in the case file | `blockedForSample('document', { case: activeCase }, sampleIdx)` |
| Contract and payment links | `sheets/CaseDetailModal.tsx` | for a sample case, `<SampleGuardNotice message={sampleSendBlock('contract', { case: record }, sampleIdx)} />` in place of `<CaseIntegrationPanel>` |
| Benefits check | `submitVobRequest()` and `quickRequestVob()`, `model/benefits.ts`, through `vobBlockedForSample(record, partner)` | stops only when the case and the program are not the same kind (`'benefits_check'`, a new action in `sample-data.ts`: "This is sample data: use a real case and a real program for a benefits check") |
| "Which case is this for?" | `casesToAttach()` in `src/lib/case-hub.ts`; and `attachMatchToCase()`, `model/match.ts` | a sample case is never listed; the write refuses a sample case with a real match (or the reverse) however the case was picked |

Each guard is a courtesy: the server refuses every one of these with the
same sentence if a guard is missed. Assign & refer and a packet between two
sample rows are not refused by the server (their rows would be sample too):
the app stops them anyway, so nothing looks sent (Decision 10).

Lists narrowed so the two kinds never meet:

- the program picker of a benefits check (`sheets/VobRequestModal.tsx`):
  `partnersForMatch(allPartners, caseIsSample(record, sampleIdx))`;
- "Which family?" on Request VOB from a program (`quickRequestVob`): open
  cases of the program's own kind;
- the family cost panel on a case file: `partnersForMatch(partners, sampleCase)`.

There is no place yet where a voice recording is saved as a case file
(`uploadCaseFile` has one caller, `pickCaseDocument`). If one is added, it
needs the `'document'` guard.

Left as they are, on purpose: logging a touch, a follow-up, an outcome or a
referral by hand on a sample row (what it logs is sample), the level-of-care
rating on a sample case, and follow-up outreach (Decision 7).

**5. Nothing to wire** for the Business dashboard, reminders, Day review and
the scorecards: those read `isSample` inside `src/lib`.

## Deploy

Migrations apply by themselves when a branch merges to main, so the order
is: database first, clients after. Each step is safe with the steps after
it not yet done.

1. **Merge to main: the database.** The migration is one `BEGIN ... COMMIT`,
   ASCII only, no backslashes, every statement under 3,700 characters, safe
   to run twice. It adds five columns, two workspace dates, the functions and
   triggers above and eleven row-level rules. It changes no existing row and
   seeds no workspace. After it:
   - every sign-up still opens empty, because no client out there sends the
     marker;
   - the builds in the App Store read and write exactly what they did. The
     new rules hide sample rows only, and there are none yet.
2. Verify:

   ```sql
   -- Five marker columns, eleven rules, and nothing marked yet.
   SELECT (SELECT count(*) FROM information_schema.columns
            WHERE table_schema = 'public' AND column_name = 'is_sample') AS marker_columns,
          (SELECT count(*) FROM pg_policies
            WHERE schemaname = 'public' AND policyname LIKE '%: sample rows on request') AS rules,
          (SELECT count(*) FROM public.partners WHERE is_sample)
          + (SELECT count(*) FROM public.cases WHERE is_sample) AS sample_rows,
          (SELECT count(*) FROM public.orgs WHERE sample_seeded_at IS NOT NULL) AS seeded_workspaces;
   -- expected: 5, 11, 0, 0

   -- Only signed-in members can remove, and nobody can seed.
   SELECT has_function_privilege('authenticated', 'public.remove_sample_data()', 'EXECUTE') AS member_can_remove,
          has_function_privilege('anon', 'public.remove_sample_data()', 'EXECUTE') AS anon_can_remove,
          has_function_privilege('authenticated', 'public.seed_sample_workspace(uuid, uuid)', 'EXECUTE') AS client_can_seed;
   -- expected: true, false, false
   ```

   If the migration is ever pasted into the SQL editor by hand instead,
   record it:

   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name)
   VALUES ('20261128140000', 'sample_workspace');
   ```

3. **No Edge Function changes.** The merge deploys the functions as they
   are.
4. With a build already in the store: create a throwaway account. Expect an
   **empty** workspace (no marker). Delete it.
5. **Before the web app is redeployed, ask the live gateway whether a
   browser may send the new header.** A browser asks this itself before
   every kind of request it has not made before, and if the answer is no,
   the web app could not read anything. It answered yes on the local stack.
   This reads no data and needs no key:

   ```sh
   curl -s -o /dev/null -D - -X OPTIONS 'https://ovfafffvcpaahktvlsdm.supabase.co/rest/v1/partners' \
     -H 'Origin: https://app.referralfit.com' -H 'Access-Control-Request-Method: GET' \
     -H 'Access-Control-Request-Headers: apikey,authorization,x-client-info,x-referralfit-samples' \
     | grep -i '^access-control-allow-headers'
   ```

   Expect `x-referralfit-samples` (or `*`) in the answer. If it is not
   there, do not redeploy the web app from this code: say so first. The
   phone is not a browser and does not ask.
6. **The clients**: redeploy the web app, cut the iPhone build. Either
   order. The marker, the header and the WIRING go out together, and from
   build 1.5.0 (`feat/wire-1.5`) they do. If a client ever has to go out
   without the WIRING, take `sample_workspace` out of `signUpMetadata`
   **and** the header out of `global.headers` for that build (one line
   each) and put both back with the UI. The node test fails while the
   marker is sent and no screen under `src/app` mounts `SampleBanner`.
7. With the new client: create a throwaway account. Expect 5 cases, 8
   programs and Today with two due and one overdue, each with the Sample
   badge.
8. Sign in to that same account in a build from the store (1.2 or 1.4.0).
   Expect an **empty** workspace: no case, no program, nothing on Today, no
   reminder set. Add one real program there. Back in the new client it is
   listed beside the samples, without a badge.
9. In the new client tap Remove sample data. Expect only the real program
   left. Then delete the account.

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
10. **Send packet and Assign & refer are stopped for sample rows in the app**
    (added with the wiring), though the server would let a sample match be
    referred to a sample program. A referral logged by hand to a sample
    program still works, and is sample. **Decided 2026-11-28 (audit): it
    stays blocked**, between a sample case and a sample program too. One
    rule ("nothing is sent or assigned for a sample row") is simpler to
    explain and to keep than an exception for two sample rows.
11. **A sample case is never offered on "Which case is this for?"**, so a
    Quick match cannot be saved to one.
12. **An older build shows no sample rows at all**, for the owner and for
    teammates. Someone who signs up on the new web app and then opens the
    1.2 or 1.4.0 iPhone app sees an empty workspace there, and the samples
    again once the phone has the new build. The other choice was to show
    them unlabeled, which is what the audit found.
13. **A teammate's usage counts are added to the practice's when they
    join**, so the practice's days of use include the joiner's from before.
    The other choice was to drop them.
14. **A joiner's recent program invitations count toward the practice's
    daily limits** (they move with the joiner). The other choice was to
    leave them behind, which let the same program be emailed again at once.

## Not covered

- The badge, banner and guards were built and tested with the type check,
  the node tests and web and iOS exports, and tapped through once in a
  browser (wide layout) against a local Supabase stack, 2026-11-28: Create
  account seeded the workspace; the banner and the badges showed on Home,
  Cases, a case file, the Match screen, Directory and a partner page; Family
  assessment, Ask programs and Send packet stopped with the sample notice;
  a Quick match listed no sample program and "Which case is this for?" no
  sample case; Remove sample data emptied the workspace and the banner went.
  **Not** checked: an iPhone or a narrow phone layout, the Referrals
  screen, Handoffs, the benefits-check picker, Assign & refer and the
  document button. Do Deploy step 7 on a phone before the build goes out.
- The sample match on the Tran case is seeded with a monthly budget beside
  its insurance plan. The match form keeps a budget only for cash pay, so
  that match opened saying "Changes not saved yet". Fixed in the app
  (`savedMatchFields`, `src/lib/case-hub.ts`: a budget saved beside a plan
  is not an unsaved change). The seed itself is unchanged.
- Numbers drawn on the screens themselves used to include sample rows: the
  count of partners on Directory and Home, the inbound, outbound and active
  totals on Referrals, and total paid revenue and open balance on Cases.
  Fixed 2026-11-28 (audit): they count the practice's own rows only
  (`realPartners` and `realCases` in `model/samples.ts`, from
  `withoutSamples`). The sample rows stay listed with their badge, and
  Directory says "not counting samples" while there are any.
- Whether the live gateway lets a browser send the new header was checked on
  the local stack only, in a real browser (Deploy, step 5).
- A workspace seeded in the new client has no "these are hidden" notice in an
  older build. It is simply empty there.
- The Center Portal and the website do not show sample rows at all.
- A saved copy of a removed sample case's timeline stays in the device's
  storage until the account's caches are next cleared. Nothing shows it.
- "Which case is this for?" never lists a sample case, so a saved sample
  match with no case could not be attached. The one sample match is seeded on
  its case, so this does not come up.
