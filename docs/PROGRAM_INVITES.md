# Program invitations, and claiming by email at the program's own domain

Approved by Matt, 2026-11-28. The shared directory and live bed counts are
the long-term value of ReferralFit, and they need treatment programs to
claim their listings and keep them current. Two things make that happen
without Matt in the middle:

1. **Invite a partner program.** From a partner's page, a practice invites
   that program to claim its directory listing.
2. **Claim by email at the program's own domain.** A program proves it
   receives mail at the domain of its listing's website and manages the
   listing at once, when ReferralFit set or confirmed that website. Matt
   reviews only what cannot be proved that way, and is emailed about every
   claim approved without him.

Not built here: loading public federal data, and "Bed watch".

| Piece | File |
| --- | --- |
| Migration | `supabase/migrations/20261128130000_program_invites.sql` |
| pgTAP | `supabase/tests/program_invites_test.sql` (229 tests) |
| Emails | `supabase/functions/email-dispatch/email.ts`, `index.ts`, `email_test.ts` |
| Portal | `portal/src/App.tsx` (the `/i#<token>` link), `portal/src/ClaimRequest.tsx`, `portal/src/ProgramEmailStop.tsx` (`/s#<token>`), `portal/src/claim-rules.ts` |
| App (on the partner page, see WIRING) | `src/lib/ProgramInviteCard.tsx`, `src/lib/program-invites.ts`, `src/lib/program-invites-api.ts`, mounted in `src/app/sheets/PartnerDetailModal.tsx` |
| ReferralFit's queue and staff actions | `src/lib/ClaimRequestQueue.tsx`, `src/lib/claim-requests.ts` (the reason, what was proved, Website confirmed, Remove this manager) |
| Node test | `scripts/program-invite-test.mjs` (in `npm test`) |

Read with `docs/DIRECTORY_OWNERSHIP.md` (claims), `docs/DIRECTORY_SUBMISSIONS.md`
(how a partner gets into the directory), `docs/EMAIL.md` (the outbox) and
`docs/PROGRAM_INTEGRITY.md`.

## Integrity first

- **Nothing here ranks.** Matching (`src/lib/matching.ts`) never reads an
  invitation or a claim. A program cannot pay for anything. Claiming changes
  only who keeps a listing current.
- **An invitation carries no client information.** It has the practice's
  name, the program's own listing name, and what claiming gives the program.
  There is no free-text note from the practice at all, so there is nothing
  to check for identifying details. The email and the node test both assert
  it.
- **An invitation gives no right to the listing.** The practice has the
  link too (it can copy it), so the link only says who invited whom. The
  program still proves its address, or waits for ReferralFit.

## What a practice sees

On a partner's page, the card **Their directory listing**
(`ProgramInviteCard`). It shows only for treatment programs. An
interventionist or therapist keeps their own workspace profile and is never
invited to claim (the existing claim model, `listing_is_program`).

| The partner's program | The card says | The practice can |
| --- | --- | --- |
| Not in the directory | "Not in the shared directory" | Submit it first, in the Shared directory section below (ReferralFit still reviews every new listing). No invitation yet. |
| Submitted, under review | "Listing under review" | Get a link to send themselves. No email until ReferralFit approves the listing. |
| Live, nobody manages it | "Not claimed yet" | **Invite them to keep their listing current** (email), or get a link to send themselves. |
| Claimed | "Claimed by the program", and "Beds confirmed 3 days ago" or "It has not confirmed its beds yet" | Nothing to do. |

Step by step, for a live unclaimed listing:

1. Tap **Invite them to keep their listing current**.
2. A confirmation shows exactly what is sent: the address it goes to and the
   words of the email. Tap **Send invitation**.
3. The card reads "The invitation email is on its way", then "Invited by
   email on November 28". If the email could not be delivered it says so.
4. When the program claims the listing, the card reads "Claimed by the
   program" and "They claimed it after your invitation".

**Get a link to send yourself** is always there for an invitable program,
for every practice. It shows a short message with the link, with Copy and
Share, for a text or the practice's own email.

When the email button is not offered, the card says why, in one of these
ways (`program_invite_email_block` decides, `emailBlockedReason` words it):

| The card says | When |
| --- | --- |
| "No email address on file for this partner. ..." | The partner has no address. |
| "ReferralFit emails a program only at the address on its listing or at its own website. ..." | The address is not one ReferralFit emails (see the limits). |
| "ReferralFit emails invitations for practices that have used it for at least 7 days and have a case or three partners of their own. Until then, send them the link yourself." | The practice is new (see the limits). |
| "Two of your invitation emails could not be delivered in the last 30 days. For now, send them the link yourself." | Two of this practice's emails were refused by the mail provider, bounced, or were marked as spam in 30 days. |
| "You can email them again after December 28. ..." | This practice emailed this program in the last 30 days. |
| "You have emailed 10 invitations today. ..." | This practice's daily limit. |
| **"ReferralFit cannot email this address. Send them the link yourself."** | Everything that is about the program and not about this practice: the address or the program opted out, the address bounced, another practice invited them recently, the limits per address, per listing and per website. **It never says which**, so a practice learns nothing about what the program or another practice did. |

## What a program sees

**From an emailed invitation**

1. An email from ReferralFit: "Brown Family Interventions invited you to
   manage your listing", what claiming gives them, "It is free. Programs
   cannot pay for placement or ranking on ReferralFit.", a **Claim your
   listing** button, why they got it, and **Don't email me again**.
2. The button opens the program portal (`/i#<token>`; the token is in the
   fragment and leaves the address bar at once). The page names the practice
   and the listing. They create an account or sign in.
3. **Claim your listing**: their name (role, phone and a note are optional)
   and their email address at the program.
4. If the invitation was emailed to an address at the domain of the
   listing's website and it is opened within 7 days, that is the proof:
   **"You now manage this listing."** No code. The link is proof once: for
   the first account that brings it, and never again once the listing has
   been claimed. When ReferralFit has not set or confirmed the listing's
   website, the link still proves the mailbox, and the request waits for
   ReferralFit ("We could not verify automatically...").
5. Otherwise a one-time 8-digit code goes to the address they gave. They
   enter it: **"You now manage this listing."**
6. The portal opens their listing and scrolls to **Beds available today**.

**From a link the practice sent, or with no invitation at all**

The same, starting at step 2 (or at "Find your program" in the portal):
their name, their email address at the program, the code, "You now manage
this listing", the bed counts.

**When it cannot be verified automatically**

"We could not verify automatically: ReferralFit will review your request,
usually within one business day, and email you." with the reason in plain
words (for example "A personal or shared email address cannot show that you
work at the program. If you have an address at your program, enter it
below."). The request is in Matt's existing queue with the reason. A program
can try another address while it waits.

**Don't email me again** opens `/s#<token>`. Nothing changes on opening it
(mail scanners open links). One press and ReferralFit never emails that
address again. Mail clients also get one-click unsubscribe.

## The automatic-approval rule

One function decides: `program_claim_auto_reason(listing, email domain,
account)`. It returns nothing when the claim is approved without staff, or
the reason it waits. `program_claim_bind` calls it again with the listing
locked, for the address the request proved, and binds only on "nothing".
**A claim is approved automatically only when all of this holds:**

1. The person **proved** they receive mail at an address: they entered the
   one-time code sent to it, or they were the first account to open the link
   of an invitation that ReferralFit emailed to it no more than 7 days ago,
   for a listing nobody has claimed since. (The account's own sign-in email
   proves nothing: email confirmation is off in production.)
2. The listing is a **live treatment program** listing (active, not merged,
   not an interventionist's or therapist's).
3. **Nobody manages it yet** (no center account, no owning workspace).
4. The listing **has a website**, that website is **not on a shared host**
   (the deny list), and it is **the site's home page**: a website with
   anything after the host (`bighost.com/juniper`, `bighost.com/?id=7`) is a
   page on a larger site and waits for Matt.
5. The address is **not free mail or a shared domain** (the same list).
6. The address is **at the listing's website domain, or under it**
   (`ana@example.com` and `ana@mail.example.com` match `www.example.com`;
   `example-admissions.com` does not). When the website is itself a
   subdomain of something bigger (`recovery.hospital.org`), only an address
   at that subdomain matches: `someone@hospital.org` waits for Matt.
7. **ReferralFit stands behind the website**: a platform admin (or the SQL
   editor) set it, or a platform admin tapped **Website confirmed** after
   someone else set it. A website a practice supplied never approves a
   claim by itself, however long ago it was set. There is no waiting period
   that runs out.
8. **Automatic claims are not off** for the listing (they go off when staff
   remove a manager, and when a listing somebody managed is left with no
   manager: its workspace lets it go or is deleted, or its last program
   account leaves or is deleted. They stay off until staff turn them on).
9. **Nobody else is waiting for the listing**: no practice has an open
   request to manage it, and no other program account has a waiting
   request. If one does, both wait for Matt. An automatic approval never
   declines somebody else's request.

Everything else stays a waiting request in Workspace > Program claim
requests, with the reason shown, and Matt is emailed as before.

| Reason | What Matt reads in the queue |
| --- | --- |
| `no_work_email` | They did not give an email address at the program. |
| `free_mail` | Their email is at a free or shared email service, not the program's own domain. |
| `domain_mismatch` | Their email is not at the domain of the listing's website. |
| `no_website` | The listing has no website to check an email against. |
| `shared_website` | The listing's website is on a shared site (a site builder, a social page, a government or school site), so an email cannot prove who they are. |
| `website_page` | The listing's website is a page on a larger site (something follows the site's name), so an email at that site cannot prove who they are. |
| `website_unconfirmed` | The listing's website was set by a practice or a listing's manager, not by ReferralFit, and nobody at ReferralFit has confirmed it. Open it and check it is the program's real website before you decide. |
| `website_confirmed` | You confirmed the listing's website after this request was made. Approve it if they proved an address at that website. If they did not, they can now ask for a code from the portal. |
| `auto_claims_off` | Automatic claims are off for this listing (a manager was removed, or you turned them off). Call the main number on the program's website before approving. |
| `workspace_claim_waiting` | A practice also asked to manage this listing. |
| `other_request_waiting` | Another account also asked to manage this listing. Decide which one is the program. |
| `code_not_confirmed` | A code was sent to their email at the program, and they have not entered it. |
| `address_opted_out` | That address asked not to get email from ReferralFit, so no code was sent. |
| `too_many_codes` | Too many codes were sent today, so no code was sent. |
| `code_bounced` | A code sent for this account bounced (the address does not exist) or was marked as spam, so no more codes are sent for it. |
| `already_claimed`, `already_manages`, `listing_unavailable` | Another account manages it, this account manages another, or the listing is not live. |

For the four reasons where the address is at the listing's website and a
person must still decide (`website_unconfirmed`, `auto_claims_off`,
`workspace_claim_waiting`, `other_request_waiting`), an emailed invitation's
link still counts as proof, so the queue shows what was proved. For three
of them the code still goes out too, for example "Proved by a code sent to
pat@program.com". **For `website_unconfirmed` no code goes out**: the domain
is only a practice's (or a claimant's) word, so ReferralFit does not send
mail there on a stranger's request. The request waits for Matt with nothing
proved. When he taps **Website confirmed**, the request reads
`website_confirmed` and the portal offers the program "send a code" again:
the code now goes, and a right code approves it as usual (or Matt approves
it by hand). When an emailed link proved the address and ReferralFit has
not confirmed the website, the line under it says so: "That address is at
the website now on the listing, which ReferralFit has not confirmed." The
same words are in Matt's email. Nothing calls an unconfirmed website "the
program's domain".

ReferralFit's "a program asked" email is held for 30 minutes while a code is
out. A request that confirms itself never sends that email (Matt gets the
"claimed without review" email instead). One that does not arrives with its
reason.

### The website rule

Today a listing's website can be set by: ReferralFit (a platform admin, the
SQL editor), a practice submitting a partner (`suggest_global_listing`, then
Matt approves the listing), the seed workspace's edits, and a claimant
editing its own listing. There was no record of who set it.

The migration adds `listing_website_changes`: one row per listing, written
by a trigger whenever the website changes (or a listing is created with
one): when, whether **staff** did it, and whether staff **confirmed** it
since. Staff means a platform admin, or no signed-in user at all (the SQL
editor, a migration).

- A change is a new domain **or a new page** on it: `bighost.com/juniper` to
  `bighost.com` is a change (a page on a larger site became a home page that
  can match an address). The same website written another way (capitals,
  `http` or `https`, `www`, a trailing slash, a `#fragment`) is not.
- A platform admin **approving a claimant's proposed website** in the
  directory review queue (an `identity_edit`) records it as the
  claimant's, not as staff's: approving that request is not a check of
  the website. Only **Website confirmed** is.
- Backfilled as not set by staff, not confirmed: every listing whose
  website may have come from outside ReferralFit before the migration. One
  a practice submitted, one a workspace owns or a program account manages
  (claimants edit their own listing), and one made by a signed-in account
  that is not a platform admin. A workspace with a platform admin in it
  counts as staff. Listings ReferralFit made itself (the seed, the SQL
  editor) are not backfilled and count as staff's.

**Rule:** a website set or changed by anyone else never approves a claim
until a platform admin taps **Website confirmed** for that listing. This is
the case that matters: a practice submits "Real Program" with a look-alike
website it controls, and then claims it by email at that domain. With the
rule, that claim waits for Matt however long the practice waits.

- Approving a submission does **not** confirm the website.
- A platform admin **changing** the website to another domain makes it
  ReferralFit's own (staff set it).
- A platform admin **saving** a listing with the website as it was does
  **not** confirm it. Only the button does (`confirm_listing_website`).
- A new change by anyone else clears the confirmation.

### The deny list

`program_claim_denied_domains()` in the migration, mirrored in
`portal/src/claim-rules.ts` (`CLAIM_DENIED_DOMAINS`; the node test holds the
two equal, name for name). It lists free mail (gmail.com, outlook.com,
hotmail.com, yahoo.com, icloud.com, proton.me, aol.com and others), internet
providers' mail, site builders and shared hosts (wixsite.com,
squarespace.com, godaddysites.com, wordpress.com, sites under google.com,
linktr.ee and others), and social and directory sites (facebook.com,
instagram.com, psychologytoday.com and others). Also never matched, by rule
rather than by name: `.gov`, `.edu` and `.mil` hosts, every United States
state or locality name (anything at or under a two-letter state label:
`state.mn.us`, `k12.or.us`, `portland.or.us`, `clinic.bend.or.us`, and the
reserved `fed.us`, `nsn.us`, `dni.us`, `isa.us`, `kids.us`), and anything
that is not a plain host name. An ordinary `.us` domain (`newleaf.us`) is
fine.

To add a domain: add it to both lists, in the same place, in a new
migration that redefines the function.

## Staff actions (Matt)

All three are in the app under **Workspace and settings > Program claim
requests** (`ClaimRequestQueue`). Each is a platform-admin call that checks
for a platform admin on the server.

| Action | Where | What it does | Call |
| --- | --- | --- | --- |
| **Website confirmed** | On a waiting request whose listing's website a practice set (the request says "The listing's website was set by a practice, not by ReferralFit..."), next to "Program website" and "Call the program's main number" | Says the website on the listing is the program's own. From then on a person who proves an address there is approved without Matt. It does not approve the request in front of him: that request then reads "You confirmed the listing's website after this request was made", and he approves or declines it. If the website changed since he looked, nothing is confirmed. | `confirm_listing_website(listing, website)` |
| **Remove this manager** | In the section **Approved without you**, which lists every automatic approval of the last 90 days that still stands, with how it was proved | Undoes a claim. The program account loses the listing, its request reads declined with "ReferralFit removed this account from the listing while it checks who manages it. Reply to this email if that is wrong.", and it is emailed. **Automatic claims go off for that listing**, so the same account, or another with the same proof, cannot claim it again without Matt. The emailed invitation link that was used is dead. The listing keeps what the removed account wrote on it (beds, contacts, and its website and email address if the account changed them): check it. A website the account changed is not confirmed, so it approves nothing. | `remove_program_manager(listing, words)` |
| **Allow automatic claims again** | In the section **Automatic claims are off**, which lists those listings | Turns automatic claims back on for the listing. | `set_listing_auto_claims(listing, true)` |

`set_listing_auto_claims(listing, false)` turns automatic claims off for a
listing without removing anyone (SQL editor: there is no button for it).

What the queue shows as proof: a green line only when the person proved an
address ("Proved by a code sent to ...", or "Proved by opening the
invitation ReferralFit emailed to an address at ..."). Otherwise "Nothing
proved: check first". The account's sign-in email is shown as "Sign-in
email (not confirmed)" for contact, and is never compared with the website.
Approve when the person proved an address by code, or you called the main
number on the program's website.

## What Matt gets by email

| Email | When | Says |
| --- | --- | --- |
| "Claim request: <listing>" (`claim_request`, as before) | A request needs him. Held 30 minutes while a code is out. | Why it needs him, what was proved and how, and whether ReferralFit has confirmed the website the address is at. |
| **"Claimed without review: <listing>"** (`claim_auto_approved`, new) | **Every** automatic approval, at once | The listing and its city, how the address was proved (a code, or the emailed invitation), and **only the domain** of that address. Where to undo it: Program claim requests > Approved without you > Remove this manager. |

A reply to a code email ("If this was not you ... reply to this email and we
will stop the request") reaches Matt (`EMAIL_REPLY_TO`, default
matt@freedominterventions.com). To stop the request, decline it in the
queue.

## Limits (anti-abuse)

**Invitations**

| Limit | Value |
| --- | --- |
| Who can be invited | A partner that is a treatment program, linked to a listing that is live and unclaimed (email or link) or under review (link only) |
| Where ReferralFit emails | Only the address on the program's own listing, or an address at the domain of the listing's website when ReferralFit stands behind that website (staff set or confirmed it, not a shared host, not a page on a larger site). The mail domain must be a plain host name. Anything else: the link |
| Which practices ReferralFit emails for | A workspace at least 7 days old with at least one case or three partners of its own (sample rows do not count). Every practice can use the link |
| A practice whose emails do not arrive | Two invitation emails refused by the mail provider, bounced or marked as spam in 30 days: the link only, until 30 days have passed |
| Same practice, same program, by email | Once every 30 days (a failed email does not count) |
| One practice, emails | 10 a day (a failed email counts) |
| One practice, invitations of any kind | 30 a day |
| One address, across all practices | Once every 14 days, and 3 in any 90 days |
| One listing, across all practices | 2 emails in 14 days |
| One website domain, across all practices and listings | 2 emails in 14 days |
| All practices together, emails | 200 a day (referralfit.com's sending reputation) |
| The practitioner's own email | Must be confirmed, as for family assessment emails |
| An address that opted out or bounced | Never emailed again, by anyone |
| A program that opted out, or marked an invitation as spam | No invitation is emailed for that listing again, to any address, from any practice |
| An invitation link | Works for 30 days |

An address is counted without its `+tag` and without capitals:
`intake+a@program.com` and `Intake@program.com` are one mailbox for every
limit above and for "never email again" (`program_email_normal`).

**The partner row is not trusted.** A practice's partner rows are its own to
edit, and a row can be made to point at any listing with any address. So
nothing about the partner decides where ReferralFit sends mail: only the
listing does (its own address, or its website when ReferralFit stands behind
it). The most a made-up partner row can do is ask ReferralFit to invite a
real program at that program's own address, within the limits above.

The practice's name comes from the workspace. It reads "A practice that
uses ReferralFit" when the workspace is still called "My Practice", or when
its name carries a link, an address or any dotted word (`evil.com`,
`Best.Deals`), has five or more digits or a toll-free number in it (a phone
number), or uses ReferralFit's own name. The database, the email and the
app apply the same rule. The email says "<practice> asked us to invite
you": ReferralFit does not say the practice works with the program.

**Codes**

| Limit | Value |
| --- | --- |
| A code | 8 digits, 30 minutes, 5 tries, kept only as a hash |
| Where a code goes | Only to an address at the listing's website (rules 2 to 6). Nobody else can be mailed through this |
| New code | One a minute. Asking for a new one retires the old one |
| One account | 5 codes a day, at most 3 of them for one listing |
| An account whose code bounced or was marked as spam | No more codes (for 30 days, while the code row is kept) |
| One address (without its `+tag`) | 3 codes a day |
| One listing | Codes for at most 5 accounts a day. An account whose code bounced is not counted, and an account already counted keeps its own limits |
| All together | Past 300 codes in a day, an account gets at most 2 that day. Past 1,000, none |

**Why these limits.** Accounts are free and "Confirm email" is off in
production, so a limit that a few accounts can fill is a switch anyone can
press. The old limits (10 codes a listing, 300 in all) let two accounts send
ten codes to made-up addresses at a program's domain and push that program
to Matt's queue for the day, and about sixty accounts stop claiming by code
for everybody. Now:

- A listing counts **accounts**, not codes, so filling it takes five
  accounts, and a code to a made-up address bounces: the bounce takes that
  account out of the listing's count and ends codes for it. To fill a
  listing, five accounts must each send codes to **real** mailboxes at the
  program, at most 3 a mailbox a day, which the program sees.
- The day's total stops **the accounts driving it**: past 300 codes, each
  account gets two that day (a person who mistyped their address can still
  try again), not five. The hard stop for everybody is 1,000 a day, a
  ceiling on cost and on referralfit.com's sending reputation, about a
  hundred times a normal day. Reaching it takes hundreds of accounts, each
  stopped after a code or two by the bounce rule.
- Nothing here stops a program for good: a request that cannot get a code
  waits for Matt, as before.

Without the Resend webhook (see Deploy) bounces are not recorded, and the
limits fall back to counting accounts.

Guessing: a listing's codes come from at most 5 accounts with 3 codes each
(15 codes, 5 tries each), so guessing a code is about a 1 in 1,300,000 chance
per listing per day, and only for codes the guesser never sees (sent to the
program's real mailboxes, 3 a mailbox a day).

**Bounces.** Resend tells the function when an email bounced for good or was
marked as spam (a signed webhook, see Deploy). The address is added to the
"never email again" list, the invitation reads failed and counts toward the
practice's two in 30 days, and a spam complaint also ends invitation emails
for that listing. A code that bounced or was marked as spam reads bounced,
and the account that asked for it gets no more codes (`code_bounced`). Without the webhook, an address the provider refuses
outright still marks the invitation failed, but only opting out adds it to
the list.

## A partner that is not in the directory yet

The simplest safe design: **the existing submission flow is not bypassed.**

- Not submitted: no invitation. The card tells the practice to submit the
  partner first (the section right below it). ReferralFit reviews it as
  always.
- Submitted, under review: the practice can send the link itself. The page
  tells the program the listing is being reviewed (usually one business day)
  and to open the link again then. ReferralFit sends no email for a listing
  it has not approved, so an email only ever names a listing ReferralFit
  reviewed.
- Approved: email or link, as above. The email goes to the address on the
  listing (the one the practice submitted and Matt approved). A listing a
  practice submitted never approves a claim automatically until Matt
  confirms its website (the website rule). Until then the program's request
  goes to Matt with that reason and, if they entered a code or opened the
  emailed link, with their address proved. He taps Website confirmed and
  approves, in one visit.

A program whose listing does not exist can still ask to be listed the
existing way (the portal's "email matt@..." line). No new way to create a
listing was added.

## Data kept

| Table | What | Kept |
| --- | --- | --- |
| `program_invites` | The practice, the practitioner, the partner, the listing, email or link, the **hash** of the link's token, the **hash** of the address and its domain (never the address), the listing's website domain, when it was made, sent, failed (and why: refused, bounced, complained), claimed, and the one account whose claim an emailed link stood as proof for | 180 days after it expires |
| `program_claim_codes` | The request, the account, the listing, the address the code went to, the **hash** of the code, tries, times | 30 days |
| `program_claim_requests` (new columns) | `review_reason`, `verified_email` (the address proved by a code, or `@domain` for an invitation link), `verified_by`, `invite_id` | With the request |
| `program_email_suppressions` | The **hash** of an address that opted out, bounced or complained, and which | For good |
| `program_email_stop_tokens` | The **hash** of each email's "do not email me again" token, the hash of its address, and the listing the email was about | 2 years |
| `listing_website_changes` | Per listing: when its website last changed, whether staff changed it, who, and when and by whom it was confirmed | With the listing |
| `program_listing_controls` | Per listing: automatic claims off (when, by whom), and invitation emails off (when) | With the listing |
| `email_outbox` | While an email waits: the address. Once it is sent or has failed, the address, the link, the code and the opt-out token are removed from the row | 30 days |

No client role can read or write any of these tables (row security on, no
grants, not even the service role). Everything goes through SECURITY DEFINER
functions with a fixed `search_path`. Whether a practice is old enough to
have invitations emailed is worked out by counting its cases and partners:
nothing in them is read.

## Security review (what was checked)

- **Claiming a listing you do not control.** A copied link proves nothing.
  An emailed link proves only the mailbox it went to, only when that
  mailbox is at the listing's website domain, only for the first account
  that brings it, and never after the listing has been claimed. A code goes
  only to such an address. The account's sign-in email is never trusted, and
  never shown as a match. Look-alike domains, free mail, shared hosts, pages
  on a larger site, listings with no website, websites ReferralFit has not
  confirmed, listings with automatic claims off, listings somebody else is
  waiting for and already-claimed listings all go to Matt. The decision is
  taken with the listing row locked, so two accounts confirming at the same
  moment cannot both be bound, and nothing changes between the decision and
  the binding.
- **Undoing a wrong claim sticks.** Remove this manager turns automatic
  claims off for the listing. The same account with the same link, another
  account with a forwarded link, and a fresh code all wait for Matt.
- **Tokens and codes.** Stored as hashes. The link token and the code are
  made when the email is made ready, and leave the outbox when it is sent or
  fails. Tokens travel in URL fragments. The one-click unsubscribe address
  carries a separate token that can only stop mail. The portal and the
  function log none of them.
- **Email abuse.** ReferralFit mails only a program's own address, about a
  listing ReferralFit reviewed, with the practice's cleaned name and no free
  text, and only for practices that have been here a week with work of
  their own. Codes go only to addresses at the listing's own domain. Every
  limit is counted under a lock, on the address without its `+tag`.
  Opt-outs and bounces are final, and an opt-out covers the listing.
- **Cross-workspace reads.** `program_invite_state` answers only for the
  caller's own partner and only about its own practice's invitations. When
  ReferralFit will not email for a reason that is about the program (an
  opt-out, a bounce, another practice's invitation, a limit across
  practices), the practice reads one sentence, "ReferralFit cannot email
  this address. Send them the link yourself.", whatever the reason.
- **Two managers.** `approve_center_claim_request` (a workspace asking for a
  listing) refuses a listing a program account already manages.

### Audit of 2026-11-28 (what changed)

| # | Finding | Fix |
| --- | --- | --- |
| 1 | The queue showed a green "Email matches the program's website" from the unconfirmed sign-in email | Gone from the queue, the approve dialog, the queue's call and Matt's email. Green only for a proved address. The sign-in email is labelled "not confirmed" |
| 2 | A practice-supplied website approved claims by itself after 30 days, and Matt heard nothing | No expiry: staff must tap Website confirmed. Matt is emailed about every automatic approval |
| 3 | Undoing a claim did not stick, and an emailed link was proof for anyone for 7 days | Remove this manager turns automatic claims off for the listing. An emailed link is proof for one account, and dead once the listing is claimed |
| 4 | Limits: `+tag` addresses, opt-outs per address only, no limit per listing or website, practices whose mail bounces, brand-new practices, the partner row | See Limits |
| 5 | Wording that vouched for more than was known | "at the website now on the listing, which ReferralFit has not confirmed", "reply to this email and we will stop the request", "asked us to invite you", a stricter practice-name rule |
| 6 | An automatic approval declined another account's waiting request | Both wait for Matt |
| 7 | A page on a shared host, and state or locality `.us` names | Both wait for Matt |
| 8 | The doc said any staff save ends the website hold. It did not | Only Website confirmed does, and the doc says so |
| 9 | A practice was told that an address opted out or was recently invited. Mail domains that are not host names | One neutral sentence. A plain host name is required |
| 10 | A workspace claim could be approved on a listing a program account manages | Refused |

## Deploy

Nothing here was deployed. Order: **the function first, then the database,
then the portal.** Each step is safe without the next: the new function
ignores kinds an older database never queues; the new database only queues
the three new emails when someone invites or claims; the new portal falls
back to the old request on an older database. The function must go first:
an older function cannot write the "Claimed without review" email, and
would drop it (`render_failed`), so Matt would not hear of automatic
approvals. The app's queue (Website confirmed, Approved without you) ships
with the next build and web deploy: deploy the web app with the database,
so the staff actions are there from the first automatic approval. The three
staff calls need a signed-in platform admin. From the SQL editor, which has
no signed-in user, say who you are first, in the same run:

```sql
BEGIN;
SELECT set_config('request.jwt.claim.sub', (SELECT user_id::text FROM public.platform_admins LIMIT 1), true);
SELECT public.remove_program_manager('<listing id>', '');
-- or: SELECT public.confirm_listing_website('<listing id>', '<the website on it>');
-- or: SELECT public.set_listing_auto_claims('<listing id>', true);
COMMIT;
```

1. **Function** (from the repo root):

   ```sh
   supabase functions deploy email-dispatch --project-ref ovfafffvcpaahktvlsdm
   ```

2. **Database.** Paste the whole of
   `supabase/migrations/20261128130000_program_invites.sql` into the SQL
   editor and run it. It is one `BEGIN ... COMMIT`, ASCII only, and safe to
   run twice. Then record it:

   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name)
   VALUES ('20261128130000', 'program_invites')
   ON CONFLICT DO NOTHING;
   ```

3. **Portal.** Deploy `portal/` (adds `/i` and `/s`, and the code step).
4. **Bounces (recommended).** In Resend: Webhooks > Add endpoint,
   `https://ovfafffvcpaahktvlsdm.supabase.co/functions/v1/email-dispatch`,
   events `email.bounced` and `email.complained`. Copy its signing secret
   (`whsec_...`) and set it:

   ```sh
   supabase secrets set RESEND_WEBHOOK_SECRET="whsec_..." --project-ref ovfafffvcpaahktvlsdm
   ```

   Until it is set the function answers a webhook with 503 and nothing else
   changes.
5. **App.** The partner card is on the partner page from build 1.5.0
   (WIRING below). Programs can claim by email as soon as steps 1 to 3 are
   done, with no app build.

Verify after step 2:

```sql
-- The rule answers.
SELECT public.program_registrable_domain('mail.example.co.uk');          -- example.co.uk
SELECT public.program_domain_denied('juniper.wixsite.com');              -- true
SELECT public.program_domain_denied('k12.or.us');                        -- true
SELECT public.program_website_is_page('https://bighost.com/juniper');    -- true
-- Tables exist with no client grants.
SELECT relname, relrowsecurity FROM pg_class
 WHERE relname IN ('program_invites', 'program_claim_codes', 'program_email_suppressions', 'program_email_stop_tokens',
                   'listing_website_changes', 'program_listing_controls');
-- The daily clean-up job.
SELECT jobname, schedule FROM cron.job WHERE jobname = 'referralfit-program-invites-prune-daily';
-- Listings whose website a practice set and nobody at ReferralFit has confirmed:
-- none of them approves a claim until you tap Website confirmed.
SELECT count(*) FROM public.listing_website_changes WHERE NOT by_staff AND confirmed_at IS NULL;
```

What happened lately (Matt, SQL editor):

```sql
-- Claims approved without you, newest first.
SELECT r.decided_at, public.listing_display_name(r.global_partner_id) AS listing, r.verified_by, r.verified_email
  FROM public.program_claim_requests r
 WHERE r.status = 'approved' AND r.decided_by IS NULL AND r.verified_by <> ''
 ORDER BY r.decided_at DESC LIMIT 50;
-- Invitations: sent, failed (and why), claimed.
SELECT channel, failure, count(*) AS made, count(sent_at) AS sent, count(failed_at) AS failed, count(claimed_at) AS claimed
  FROM public.program_invites GROUP BY channel, failure;
-- Listings with a switch set.
SELECT public.listing_display_name(global_partner_id) AS listing, auto_claims_off_at, invite_emails_off_at
  FROM public.program_listing_controls;
```

To undo an automatic claim: **Remove this manager** in the app (Staff
actions above). Do not delete the `center_members` row by hand: that leaves
automatic claims on, and the same account can claim the listing again.
To let a program be invited by email again after it opted out by mistake:
`UPDATE public.program_listing_controls SET invite_emails_off_at = NULL WHERE global_partner_id = '<listing>';`
(the address itself stays on the never-again list).

## Proposed privacy-policy paragraph

> **Invitations to treatment programs.** A practice that uses ReferralFit
> can invite a treatment program to claim the program's listing in our
> directory. We email the program at its business address (the address on
> its listing, or an address at its own website), or we give the practice a
> link to send. An invitation names the practice and the program's listing.
> It never includes information about a client, a family or a case. We keep
> a record of each invitation (which practice, which listing, when it was
> sent and whether it was delivered) and a one-way hash of the address, so
> we can limit how often a program is emailed. Every invitation has a
> "Don't email me again" link. If you use it, we keep only the hash of your
> address so that we never email it again, and a mark on your program's
> listing so that no practice's invitation is emailed for it again. When
> someone claims a listing, we send a one-time code to the email address
> they give at the program's domain and keep that address with the claim,
> as the record of who manages the listing.

Changed on 2026-11-28 (the audit): "a treatment program it works with"
became "a treatment program" (ReferralFit does not check that), and the
sentence about the mark on the listing is new.

The Terms could add one line under program accounts: "Claiming a listing is
free. A program cannot pay ReferralFit for placement or ranking."

## WIRING

**As wired, 2026-11-28, on `feat/wire-1.5` (build 1.5.0).** `App.tsx` has
since been split, so the partner profile sheet is its own file:
`src/app/sheets/PartnerDetailModal.tsx`, `PartnerDetailModal({ app })` (the
function that returns null when there is no `selectedPartner`).

1. Imports, in that file:

   ```ts
   import ProgramInviteCard from '../../lib/ProgramInviteCard';
   import { countUse } from '../../lib/usage';
   ```

2. The card is right after the **"Beds today"** block (the self-calling
   function that reads `listingBeds[selectedPartner.globalPartnerId]`) and
   right before `<CredentialsCard key={selectedPartner.id} ... />`:

   ```tsx
   {samplePartner ? null : (
     <ProgramInviteCard
       key={`invite-${selectedPartner.id}`}
       partner={selectedPartner}
       onInvited={() => countUse('program_invited')}
     />
   )}
   ```

   It is **above** the "Shared directory" section: for a partner that is
   not listed, the card says "Submit this partner to the shared directory
   first (below)".

3. **Never for a sample program** (`docs/SAMPLE_WORKSPACE.md`):
   `samplePartner` is `partnerIsSample(selectedPartner, sampleIdx)`, and for
   one the card is not drawn at all. A sample program is never in the
   directory, and its "Shared directory" section shows the sample notice in
   place of Submit.

4. Nothing else. The card takes `selectedPartner` as it is (it reads `id`,
   `organization`, `name`, `email`, `type`, `types`, `globalPartnerId`,
   `globalListingStatus`), makes one call when it opens, and loads again by
   itself when the partner is submitted or approved (those two fields
   change). It renders nothing for an interventionist or therapist, on a
   server without the migration, or for a partner saved offline that the
   server does not have yet. It needs no entitlement check: the server
   answers only for the practice's own partner. The page is drawn by a plain
   function call and adds no hook of its own: the card is an element with
   its own state, keyed by the partner.

`countUse('program_invited')` counts once per invitation made, by email or
as a link (`docs/USAGE_COUNTS.md`). `onInvited` gets the channel (`'email'`
or `'link'`) if a separate count is ever wanted; that would need a new key
in `src/lib/usage-features.ts` first.

`scripts/program-invite-test.mjs` pins the mount: where it sits, the key,
the count, and that a sample program never gets the card.

## Tests

- `supabase/tests/program_invites_test.sql` (229): the domain rules and the
  deny list (state and locality names, pages on a larger site, `+tag`
  addresses), every reason of the decision, website tracking and Website
  confirmed, invitations (hashed tokens, each limit, the new-practice gate,
  the link-only rule, what the email carries, opting out for the address
  and the listing, a bounce), codes (tries, expiry, limits), the portal's
  calls, approval by invitation link (once, one account), Remove this
  manager and that it sticks, automatic claims off and on, two accounts
  waiting for one listing, the email to staff for every automatic approval,
  the queue's reason and proof, the workspace-claim guard, and every grant.
- `supabase/functions/email-dispatch/email_test.ts` (`deno test`): the
  emails, the opt-out links, practice names that are not shown, what Matt's
  emails say about proof and an unconfirmed website, the "claimed without
  review" email, the reply-to of a program email, the webhook signature,
  which events stop mail.
- `scripts/program-invite-test.mjs`: the card's rules and calls, the queue's
  proof lines, dialogs and staff calls, the portal's rules, the deny list
  and the name rule equal on every side, the migration's paste rules and
  grants, and each fix of the audit held in place.
- `scripts/claim-test.mjs`: the queue no longer reads the sign-in email
  comparison.
- By hand on 2026-11-28, on a scratch local stack (not in CI): every
  migration applied to a fresh database, this migration applied a second
  time, and the full pgTAP suite. Before the fixes, each finding was
  reproduced on the same stack with the migration as it was. The app's and
  the portal's screens were not clicked through in a simulator or a
  browser, and no email left the machine.

## Decisions for Matt to confirm

1. **The numbers.** 30 days between emails to the same program from one
   practice, 10 emails a day per practice, one email per address every 14
   days across all practices, **2 emails per listing and 2 per website
   domain every 14 days across all practices**, 200 a day in all, links good
   for 30 days. The limit per website means a network with many listings on
   one domain gets at most two emailed invitations in 14 days in all: the
   rest go by link.
2. **ReferralFit emails only the program's own address** (the one on its
   listing, or one at its website's domain when ReferralFit set or confirmed
   that website). A partner contact at a personal address gets the link from
   the practice instead. The partner row itself is not trusted.
3. **No email while a listing is under review**, and no invitation at all
   before the partner is submitted.
4. **An emailed invitation's link counts as proof for 7 days** (no code
   needed), when it went to an address at the listing's website domain,
   **for the first account that opens it, once.**
5. **A practice-supplied website never approves a claim until you tap
   Website confirmed.** No 30 days. Approving a submission does not confirm
   it. Every listing practices submitted before this goes to you on its
   first claim (one tap, then Approve). If that is too much work, a list of
   "websites to confirm" on the listing review screen is the next step: it
   is not built.
6. **The deny list**, treating `.gov`, `.edu`, `.mil` and every state or
   locality `.us` name as shared, and sending a website with a path
   (`example.com/admissions`) to you even when the program owns the whole
   site. To fix one, save the listing with the home page as its website.
7. **A program gets the "You can now manage ..." email** after an automatic
   approval too, as a receipt. **You get "Claimed without review" for every
   one.**
8. **A practice is told only "ReferralFit cannot email this address"** when
   the reason is about the program or another practice.
9. **ReferralFit emails invitations only for practices 7 days old with one
   case or three partners of their own.** Newer practices use the link.
10. **Remove this manager emails the removed account** ("We could not
    confirm your request...", with the reason), and turns automatic claims
    off for that listing until you turn them on.
11. **Another account's waiting request stops an automatic approval.** Any
    account can make a waiting request, so somebody can force a listing's
    first claim onto your desk. It cannot get them the listing.
12. **An opt-out covers the whole listing**: one person at a program who
    presses "Don't email me again" (or marks an invitation as spam) ends
    emailed invitations for that listing from every practice. Programs can
    still be sent the link, and can still claim.
13. **Practice names**: "J.R. Smith Interventions" (a dotted word) and
    names with a toll-free number read "A practice that uses ReferralFit".
14. **Privacy policy and Terms**: the paragraph above.

## Known limits

- The practice is not told when the program claims (no push, no email). It
  sees it on the partner's card.
- A code email that the provider refuses is not shown as failed in the
  portal. The page offers "Send a new code".
- The website rule knows only about changes since the migration, plus the
  listings backfilled above. A website that staff copied from a practice
  by hand, or typed into a listing a claimant later edited only in other
  fields, counts as staff's.
- Invitation emails still go to the address on the listing while its
  website is unconfirmed (that address came with the listing Matt approved),
  and an emailed link opened from it still counts as proof. Only codes to
  the website's domain wait for Website confirmed.
- Website confirmed is offered only on a waiting request. There is no list
  of unconfirmed websites to work through ahead of time.
- Remove this manager is offered for automatic approvals of the last 90
  days. For any other program account, call
  `remove_program_manager('<listing>', '')` as a platform admin.
- A practice that is 7 days old needs only one case to have invitations
  emailed, and a case is free to make. The age is what slows abuse down,
  with the limits per listing, per website and in all.
- The deny list is checked against a host's registrable domain, worked out
  with a short list of country-code second levels (`co.uk`, `com.au`,
  `or.us` and so on), not the full public suffix list. The match itself
  (rule 6) does not depend on it: an address must be at the website's own
  host or under it.
- A shared host that is not on the deny list (a small local provider that
  gives customers both a `name.provider.net` site and a `@provider.net`
  mailbox) is still safe, because of rule 6. A shared host where sites live
  under a path (`provider.net/name`) is not, until it is added to the list.
  Add such hosts as they turn up.
- Removing a manager does not reset `claimed_at` on the listing's old
  invitations, on purpose: an emailed link that has claimed once is never
  proof again.
