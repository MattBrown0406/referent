# Case hub: start everything from the case

**Status: built 2026-11-28 on branch `feat/case-hub` (from `feat/build-1.5`).
Approved by Matt 2026-11-28. Not merged, not deployed, not in a build yet.**
No migration, no Edge Function, no new server code: the app's screens and
navigation changed, and saved data is read exactly as before.

## What changed

The bottom tabs (and the wide-web sidebar) are now **Home, Cases, Directory,
Referrals**. Match is still there, but it is a screen you open from a case,
not a tab of its own.

| | Before | Now |
| --- | --- | --- |
| Tabs | Home, Match, Cases, Directory, Referrals | Home, Cases, Directory, Referrals |
| Where a match starts | The Match tab, or "Find placement" at the bottom of a case | **Find programs** on the case file (the Placement card, under the follow-up timeline) |
| A match with no case | Allowed: saved on its own | Not saved. **Quick match** on Home looks things up; saving asks "Which case is this for?" |
| Saved matches at a glance | A strip of cards on the Match tab | A line on each case in Cases ("Matching" / "Referred to Cedar House"), and **Placements in progress** on Home |
| The case's placement work | A "Match profile" row and referral rows at the bottom of the file | One **Placement** card: Find programs, the saved match, programs asked (answers N of M), referrals with packet and admit state |

Everything on the Match screen itself is as it was: the criteria form, the
ranked results, Save match, Ask programs, Explain to the family, Send packet,
Assign & refer, Request VOB, the disclosure and license prompts, and the
ranking (`docs/MATCHING.md`). The screen now says which case it is for
("Programs for Henderson family") and has **Back to case** at the top left.

### What the practitioner sees

**A case with no match.** Open the case. The Placement card says "No match
saved for this case yet" under a green **Find programs** button. Tap it: the
case file closes and the Match screen opens, titled "Programs for <case>",
already filled in from the case (initials from its title as the label, the state named in
the case, the plan on Benefits or a cash budget in the summary). Check the
fields, tap **Save match** (or go straight to Ask programs / Send packet /
Assign & refer, which save first). **Back to case** reopens the case file.
"Find programs at this level" on the Level of care card and "See matches
from these answers" on a finished family assessment open the same screen
with the level or the answers filled in, as before.

**A case with a saved match and answers.** The Placement card shows, under
Find programs: the saved match ("Matching" or "Referred to <program>", then
level, payment, state), "Programs asked · Answers 2 of 5" (tap to open the
comparison; closing it brings the case file back), and each referral with
"Packet sent Nov 5 · Waiting on the admit answer". Find programs opens that
match. On the Match screen a card at the top shows the same status with
Program answers, Send packet (once referred) and Remove.

**Quick match.** On Home, **Quick match** opens the same screen with no case:
"Quick match", "Not for a case yet", Back to Home. Criteria and the ranked
list work as always. **Save to a case** opens "Which case is this for?": pick
an open case (the 40 most recently active are listed; with more than a few,
a search box finds any open case without a match by its name) and tap
**Attach to this case**, or **New case** (the usual New
case form, titled from the match; when it saves, the match is saved to it).
Send packet, Assign & refer and Ask programs open the same sheet first, with
the reason in plain words ("A packet goes out for a case, so the family's
file shows what was sent. Pick the case, then tap Send packet again.").
Once attached, the screen reads "Programs for <case>".

**An old match with no case.** Home shows a small **Matches without a case**
section (only when there are any): each one with **Attach to a case** (the
same sheet) and **Remove** (asks first; cases and referrals are not
deleted). Attached, it leaves the list and shows on its case. Nothing is
attached or removed automatically, and no migration touches these rows.

### Rules

- **A match is saved to a case, or not at all.** `saveCurrentReferralMatch`
  asks for the case before it writes anything, and the only write is
  `save_match_with_case` (the one a match started from a case always used).
- **A match never moves between cases**, and a case never gets a second
  match: attaching is refused when either already has one. The sheet lists
  open cases with no match.
- **Changes to a saved match are never dropped without asking.** With
  changes that were not saved, Back asks: Save, Don't save, or Cancel. So
  does every other way of putting a different match on the form: Quick
  match, Find programs on another case, a program chosen on another case's
  answers, "See matches from these answers" on another case
  (`keepOrDropEdits`). A program chosen for the match already on the form
  leaves the form as it is. A new match not saved yet, and a quick match,
  stay on the form as typed: coming in again from the same case (or Quick
  match) shows them again. With criteria typed (anything that differs from
  the form as it was first shown: blank, or the case's hints), every other
  way of replacing them asks "Discard the new match?" with Cancel or Don't
  save (no Save: a quick match has no case; Cancel, then save it on the
  Match screen). Leaving by a tab keeps changes too (the screen says
  "Changes not saved yet", with Undo changes).
- **"Changes not saved yet" means typed here.** The form remembers what it
  was loaded from or last saved as (its baseline) and is compared with
  that, not with the saved match as it is now. A refresh never overwrites
  a form that was typed in. When a refresh brings a match that a teammate
  or another device changed:
  - nothing typed here: the form loads the newer criteria (it used to keep
    the old ones, call them "changes not saved", and write them back over
    the newer ones on Send packet / Assign & refer / Ask programs);
  - typed here too: the form keeps what was typed, the screen says "This
    match was changed elsewhere since you opened it. Saving asks which one
    to keep." and any save (Save match, or a step that saves first) asks
    "This match was changed elsewhere since you opened it. Save your
    version over it?" with **Save mine**, **Use the newer one** and
    **Cancel**. Nothing is written until one is picked.
  Ticking a box off and on again (In-network, a need, a must-have) is not a
  change: the lists are compared as sets.
- **The form starts blank at sign-in and launch.** It used to load the first
  active match for the Match tab; now each way in loads its own.
- **After a packet or an assignment the form stays on that case's match**
  (now Referred). It used to jump to the next family's match. After Assign &
  refer the app is back on the case file, whose Placement card reads
  "Referred to <program>" (it used to land on the Referrals tab); a refused
  assignment closes the file again and brings the form back over the Match
  screen. After a packet the Match screen stays up.
- **The label a match starts with is initials, never the case's title.**
  The label is printed at the top of both packet copies and on referral
  rows. "Find programs" on "Marlow family — daughter Quinn, 27" starts the
  label as "M.F." (`matchLabelFromCaseTitle`: the words before the first
  dash, comma or bracket, at most three); a quick match saved to a case with
  no label typed gets the same. The practitioner can change it; a saved
  match keeps the label it has. If the label still carries a name from the
  case (its title or a contact's name) when the packet composer opens, the
  composer shows "Reminder: keep labels de-identified" as a notice naming
  the label (`labelCarriesCaseName`, `src/lib/identifying-text.ts`).
  **Matt has not seen this default yet**: he may prefer another.
- **With two referrals for one family**, each "did they admit?" row and the
  outcome sheet name the program. The case's placement line follows the
  referral still waiting for its answer, reads "Admitted at <program>" once
  one says the client admitted, and the case then leaves Placements in
  progress (`placementReferral`).
- **Removing the match on screen** clears the form and returns to the case.
- **Account switch:** the case being picked (with what was typed in its
  search box), a match waiting for a new case, the case to reopen after the
  answers, the form's baseline, and the tab Back returns to are all reset
  with the rest of the match state (`resetAccountState`).
- **A case made for a match takes that match only.** "New case" on "Which
  case is this for?" opens a blank form (titled from the match), never
  another family's draft that was waiting for its retry; the one draft it
  brings back is the one made for this same match. The match on the form
  is tied to the form as it was when the sheet was asked for: if another
  match has been loaded, or the form cleared, by the time the case saves,
  nothing is attached and an alert says the case was saved without a match.
- **A refused write puts the form back only if it is still that match's.**
  The rollbacks of Save match, Send packet, Assign & refer and Remove
  restore the lists always, and the form's fields only while the form is
  still on the match it was on when the write started. They put the Back
  target back with the screen (a refused Assign & refer no longer leaves
  Back pointing at Referrals).
- **Each screen has its own scroll view.** Home, Cases, Match and Referrals
  each start at the top when opened; a scroll position no longer carries
  from one to the next (`key={tab}` in `App.tsx`).
- **Placements in progress** lists open cases with a saved match and no
  "admitted" answer yet on any of the family's referrals. In a team's Mine view it keeps
  cases assigned to you and unassigned ones.

## Where each old entry point goes

Every place the code opened the Match tab (`setTab('match')`), and what it
does now.

| Old entry point | Now |
| --- | --- |
| The Match tab in the bar / sidebar | Gone. Cases → a case → Find programs, or Home → Quick match |
| Case file, "Find placement" row (`startMatchForCase`, new match) | The Placement card's **Find programs**. Same pre-fill; Match opens for that case; Back reopens the case |
| Case file, "Match profile … Open in Match" row | The same **Find programs** button (it opens the saved match) |
| Level of care card / sheet, "Find placement with this level" | Renamed **Find programs at this level**. Same: Match for the case with the level set |
| Family assessment, "See matches from these answers" (`startMatchFromAssessment`) | Unchanged: Match for the case, filled in from the answers, with the note above the form |
| Answers screen, "Choose this program" (`choosePlacementProgram`) | Match opens for the request's case and the usual Send packet / Assign & refer starts; Back goes to that case. A request whose match has no case (older data) asks to attach the case first |
| Notification tap on "a program answered", and Today → Placement requests | Unchanged: the answers screen opens over Home |
| A refused packet or referral putting the screen back (`setTab(previous…tab)`) | Unchanged: back to the Match screen it was sent from, same Back target |
| "New" on the saved-match strip (`startNewReferralMatch`) | Home → Quick match (or "Start over" on a quick match) |
| A saved-match card on the strip (select, Program answers, Send packet, Remove) | The case's Placement card (status, answers) and the card at the top of its Match screen (Program answers, Send packet, Remove) |
| Hardware back / Escape | On the Match screen with no sheet up: the same as Back (Android back button; Escape in a browser) |
| A match removed by a teammate while it is on screen | The form clears (it used to load the next family's active match) |

## Code

- `src/lib/case-hub.ts`: the plain logic (which match is a case's, matches
  without a case, the status and answers lines, placements in progress, the
  cases a match can be attached to, the reasons shown). No React, no server.
- `src/app/types.ts`: `Tab` is the four tabs; `Route` adds `'match'`.
- `src/app/model/shell.ts`: `setTab` records the tab Match was opened over
  (`matchOrigin`); `navTab` keeps that tab lit while Match is up.
- `src/app/model/match.ts`: `closeMatchScreen` (Back), `openQuickMatch`,
  `requireMatchCase`, `openAttachCase` / `attachMatchToCase`,
  `openCaseAnswers` / `closePlacementCompare`, and the case check in
  `saveCurrentReferralMatch`.
- `src/app/model/cases.ts`: `openNewCaseForAttach`; `saveNewCase` attaches
  the waiting match once the case has saved.
- The form against its saved match: `matchFormStanding`, `savedMatchFields`
  and `matchFieldsDiffer` in `src/lib/case-hub.ts` (clean, edited, follow,
  conflict); the baseline is `matchBaseline` in `src/app/model/match.ts`,
  set by `applyMatchToForm` and by a save.
- `src/app/sheets/CasePlacementSection.tsx` (the case's Placement card),
  `src/app/sheets/AttachCaseSheet.tsx` ("Which case is this for?"),
  `src/app/screens/MatchScreen.tsx`, `HomeScreen.tsx`, `CasesScreen.tsx`,
  `Navigation.tsx`.
- Tests: `scripts/case-hub-test.mjs` (in `npm test`).

Usage counts (wired on `feat/wire-1.5`, `docs/USAGE_COUNTS.md`): a match
start is counted in `startMatchForCase` (a NEW match for a case; opening the
case's saved match again is not a start), `openQuickMatch` (Home) and
`startNewReferralMatch` ("Start over" on a quick match); a save is counted
in `saveCurrentReferralMatch` only.

Sample workspace (wired on `feat/wire-1.5`, `docs/SAMPLE_WORKSPACE.md`):

- `casesToAttach` never lists a sample case, so "Which case is this for?"
  cannot put one of the practice's own matches on a case that "Remove
  sample data" takes away. `attachMatchToCase` refuses the same pair however
  the case was picked.
- The Match screen shows the Sample badge for a sample case's match, and
  that match ranks sample programs only. A Quick match (never sample) ranks
  the practice's own programs only: the rule is in `rankPrograms`
  (`src/lib/matching.ts`), and nothing in the screens filters a second time.
- Ask programs, Send packet and Assign & refer stop with the sample notice
  for a sample match, case or program. Each guard comes after the "needs a
  case" check, so the order this document describes is unchanged.
- The Placement card, Placements in progress and Matches without a case
  show the badge on a sample row.
- "Changes not saved yet" no longer shows for a saved match that has a
  budget beside an insurance plan (the sample match does): the form keeps a
  budget only for cash pay, so that is not an edit (`savedMatchFields`).

## App Store screenshots to re-shoot

Any screenshot that shows the tab bar now shows four tabs, so every
full-screen shot with the bar visible should be taken again (iPhone and
iPad). In particular:

1. **Home / Today**: four tabs; Quick match; Placements in progress.
2. **Match**: no longer a tab. Shoot it opened from a case: "Programs for
   <case>" with Back to case, the status card, criteria and ranked programs.
3. **Case file**: the Placement card with Find programs, the saved match,
   "Programs asked · Answers N of M", and a referral with its packet line.
4. **Cases list**: rows with the "Matching" / "Referred to <program>" line.
5. **Directory** and **Referrals**: unchanged screens, new tab bar.
6. Optional: "Which case is this for?" from a Quick match.

The App Review notes and the demo-account steps that say "Match tab" are
listed in `APP_REVIEW.md` section 3d.

## Audit, 2026-11-28 (branch `fix/case-hub-audit`)

Ten findings from the audit of this branch, each fixed with a check in
`scripts/case-hub-test.mjs` (section h), `scripts/usage-test.mjs` or
`scripts/sample-workspace-test.mjs`:

1. A match changed elsewhere made an untouched form read as edited, and a
   step that saves first wrote the old criteria over the newer ones. Now a
   baseline (see Rules).
2. Changes to a saved match were dropped without asking by Quick match,
   Find programs on another case, and a program chosen on the answers.
3. "New case" for a match could open another family's waiting draft and
   save the match to it; a draft opened later attached whatever was on the
   form then.
4. A match's own case now wins over a case link left on the form; the
   rollbacks no longer put one match's id or fields on another match.
5. A refused Assign & refer left Back pointing at Referrals.
6. "Which case is this for?" with more than 40 open cases told people to
   open the case and tap Find programs (a new, blank match). It has a search
   box now.
7. Ticking In-network (or a need) off and on again read as a change.
8. iOS reused one scroll view for Home, Cases, Match and Referrals, so
   Match opened scrolled down and Back returned Cases at Match's position.
9. Sharing the intake link, a family explanation or a case brief was
   counted when the share sheet was closed without sending (and a copy when
   it may not have been made). Counted now only when it went
   (`src/lib/share-result.ts`, `copyForSure`).
10. Totals on screen added sample rows in: revenue and open balance on
    Cases, the Referrals ledger, the partner count on Home and Directory.
    They count the practice's own rows now (`realPartners`, `realCases` in
    `src/app/model/samples.ts`); sample rows stay listed with their badge.

Decided with this: Assign & refer between a sample case and a sample program
stays blocked (`docs/SAMPLE_WORKSPACE.md`, decision 10).

### From the signed-in browser test (local stack, 1280 and 390 wide)

Fixed on the same branch, each with a check (section i of the test):

- **Typed text lost in the case file (web).** Summary, Quoted and Paid saved
  only in `onEndEditing`, which a browser never sends, and closing the file
  saved ONE of them and dropped the rest. They save when the field is left
  (blur as well), and closing, opening another case, backgrounding, and a
  tab being hidden or closed save every one still pending
  (`flushPendingCaseFields`, `src/lib/case-fields.ts`). Several at once go
  under one save, in order, one timeline entry per changed amount.
- **The match label named the family** (see Rules).
- **Forms opened from the case file** (insurance plan, benefits check,
  contact, payment...) each have their own scroll view, and the case file
  comes back where it was (`RememberedScrollView`).
- **New lead, "Calling about"**: the second input ran off a 390px screen.
- **Regional plans** (Regence, Moda...): the Insurance plan form lists them
  for the state of the case's match, a state named in the case's title or
  summary, or one picked in the form; the Directory's "Takes plan" lists the
  ones a partner of the practice takes.
- **Two referrals for one family** (see Rules), **Assign & refer lands on
  the case file** (see Rules).
- **Screen leftovers on an account switch**: the "More" section on Home, the
  closed-cases section, the Directory's search and category, the bed
  filter and a note being typed are reset with the rest.
- **Wording**: the share and send lines are worded for a browser when shown
  in one (`src/lib/platform-copy.ts`); counts agree with their number
  ("1 person or program", "1 RESULT", "1 case"); "Estimate, not a quote" and
  "Family's estimate" are no longer said twice; a card's cost line names
  the amount that is missing; the shared Directory marks the practice's own
  listing instead of offering to add it; `match_started` counts new
  matches only; the Add and New case buttons have a button role; Home's
  list scrolls clear of the "+" button.

Left as it is: a 48-hour follow-up made at 12:08 AM is due at 12:08 AM. The
app has no rule for business hours to apply (`dueAfter` in
`src/lib/outreach.ts` adds the hours and nothing else).

## Not checked on a device

Built and tested with the type check, the regex and logic tests, and web and
iOS exports. The sign-in screen was opened in a browser. The signed-in flows
above were **not** tapped through on a phone or in a signed-in browser: do
that before a build goes out (a case with no match, a case with answers,
Quick match → New case, attaching an old match, Back from each).
