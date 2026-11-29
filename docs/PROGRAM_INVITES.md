# Program invitations, and claiming by email at the program's own domain

Approved by Matt, 2026-11-28. The shared directory and live bed counts are
the long-term value of ReferralFit, and they need treatment programs to
claim their listings and keep them current. Two things make that happen
without Matt in the middle:

1. **Invite a partner program.** From a partner's page, a practice invites
   that program to claim its directory listing.
2. **Claim by email at the program's own domain.** A program proves it
   receives mail at the domain of its listing's website and manages the
   listing at once. Matt reviews only what cannot be proved that way.

Not built here: loading public federal data, and "Bed watch".

| Piece | File |
| --- | --- |
| Migration | `supabase/migrations/20261128130000_program_invites.sql` |
| pgTAP | `supabase/tests/program_invites_test.sql` (145 tests) |
| Emails | `supabase/functions/email-dispatch/email.ts`, `index.ts`, `email_test.ts` |
| Portal | `portal/src/App.tsx` (the `/i#<token>` link), `portal/src/ClaimRequest.tsx`, `portal/src/ProgramEmailStop.tsx` (`/s#<token>`), `portal/src/claim-rules.ts` |
| App (on the partner page, see WIRING) | `src/lib/ProgramInviteCard.tsx`, `src/lib/program-invites.ts`, `src/lib/program-invites-api.ts`, mounted in `src/app/sheets/PartnerDetailModal.tsx` |
| ReferralFit's queue | `src/lib/ClaimRequestQueue.tsx`, `src/lib/claim-requests.ts` (the reason is shown) |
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

**Get a link to send yourself** is always there for an invitable program.
It shows a short message with the link, with Copy and Share, for a text or
the practice's own email. It is the only way when the partner has no email
address, when the address is not the program's own (see the limits), when
the address opted out, or when the practice emailed them in the last 30
days. The card says which.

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
   **"You now manage this listing."** No code.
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

One function decides: `program_claim_auto_reason(listing, email domain)`.
It returns nothing when the claim is approved without staff, or the reason
it waits. **A claim is approved automatically only when all of this holds:**

1. The person **proved** they receive mail at an address: they entered the
   one-time code sent to it, or they opened the link of an invitation that
   ReferralFit emailed to it no more than 7 days ago. (The account's own
   sign-in email proves nothing: email confirmation is off in production.)
2. The listing is a **live treatment program** listing (active, not merged,
   not an interventionist's or therapist's).
3. **Nobody manages it yet** (no center account, no owning workspace), and
   no practice has an open request to manage it.
4. The listing **has a website**, and that website is **not on a shared
   host** (see the deny list).
5. The address is **not free mail or a shared domain** (the same list).
6. The address is **at the listing's website domain, or under it**
   (`ana@example.com` and `ana@mail.example.com` match `www.example.com`;
   `example-admissions.com` does not). When the website is itself a
   subdomain of something bigger (`recovery.hospital.org`), only an address
   at that subdomain matches: `someone@hospital.org` waits for Matt.
7. The listing's website was **not set or changed in the last 30 days by
   anyone outside ReferralFit** (see below).

Everything else stays a waiting request in Workspace > Program claim
requests, with the reason shown, and Matt is emailed as before.

| Reason | What Matt reads in the queue |
| --- | --- |
| `no_work_email` | They did not give an email address at the program. |
| `free_mail` | Their email is at a free or shared email service, not the program's own domain. |
| `domain_mismatch` | Their email is not at the domain of the listing's website. |
| `no_website` | The listing has no website to check an email against. |
| `shared_website` | The listing's website is on a shared site (a site builder, a social page, a government or school site), so an email cannot prove who they are. |
| `website_changed_recently` | The listing's website was set or changed in the last 30 days by someone outside ReferralFit. Check that it is the program's real website. |
| `workspace_claim_waiting` | A practice also asked to manage this listing. |
| `code_not_confirmed` | A code was sent to their email at the program, and they have not entered it. |
| `address_opted_out` | That address asked not to get email from ReferralFit, so no code was sent. |
| `too_many_codes` | Too many codes were sent today, so no code was sent. |
| `already_claimed`, `already_manages`, `listing_unavailable` | Another account manages it, this account manages another, or the listing is not live. |

When a person proved their address but something else holds the claim back
(`website_changed_recently`, `workspace_claim_waiting`), the queue also shows
"Proved by a code sent to pat@program.com", so Matt's decision is quick.

ReferralFit's "a program asked" email is held for 30 minutes while a code is
out. A request that confirms itself never reaches Matt. One that does not
arrives with its reason.

### The website rule

Today a listing's website can be set by: ReferralFit (a platform admin, the
SQL editor), a practice submitting a partner (`suggest_global_listing`, then
Matt approves the listing), the seed workspace's edits, and a claimant
editing its own listing. There was no record of who set it.

The migration adds `listing_website_changes`: one row per listing, written
by a trigger whenever the website's domain changes (or a listing is created
with one): when, and whether **staff** did it. Staff means a platform admin,
or no signed-in user at all (the SQL editor, a migration). Listings that
practices submitted before the migration are backfilled as non-staff, dated
when they were created.

**Rule:** a website set or changed by anyone else in the last 30 days never
auto-approves. This is the case that matters: a practice submits "Real
Program" with a look-alike website it controls, and then claims it by email
at that domain. With the rule, that claim waits for Matt for 30 days after
the website was set, even after he approved the listing. Approving a
submission does **not** count as staff confirming the website. A platform
admin editing the website does.

### The deny list

`program_claim_denied_domains()` in the migration, mirrored in
`portal/src/claim-rules.ts` (`CLAIM_DENIED_DOMAINS`; the node test holds the
two equal, name for name). It lists free mail (gmail.com, outlook.com,
hotmail.com, yahoo.com, icloud.com, proton.me, aol.com and others), internet
providers' mail, site builders and shared hosts (wixsite.com,
squarespace.com, godaddysites.com, wordpress.com, sites under google.com,
linktr.ee and others), and social and directory sites (facebook.com,
instagram.com, psychologytoday.com and others). Also never matched, by rule
rather than by name: `.gov`, `.edu` and `.mil` hosts, United States locality
names (`clinic.bend.or.us`), and anything that is not a plain host name.

To add a domain: add it to both lists, in the same place, in a new
migration that redefines the function.

## Limits (anti-abuse)

**Invitations**

| Limit | Value |
| --- | --- |
| Who can be invited | A partner that is a treatment program, linked to a listing that is live and unclaimed (email or link) or under review (link only) |
| Where ReferralFit emails | Only the address on the program's own listing, or an address at the domain of the listing's website. Anything else: the link |
| Same practice, same program, by email | Once every 30 days (a failed email does not count) |
| One practice, emails | 10 a day |
| One practice, invitations of any kind | 30 a day |
| One address, across all practices | Once every 14 days, and 3 in any 90 days |
| All practices together, emails | 200 a day (referralfit.com's sending reputation) |
| The practitioner's own email | Must be confirmed, as for family assessment emails |
| An address that opted out or bounced | Never emailed again, by anyone |
| An invitation link | Works for 30 days |

The practice's name comes from the workspace. A workspace still called "My
Practice", or one whose name contains a link or an address, reads "A
practice on ReferralFit" (so an invitation cannot be turned into an
advertisement).

**Codes**

| Limit | Value |
| --- | --- |
| A code | 8 digits, 30 minutes, 5 tries, kept only as a hash |
| Where a code goes | Only to an address the rule above accepts for that listing (rules 2 to 6). Nobody else can be mailed through this |
| New code | One a minute. Asking for a new one retires the old one |
| One account | 5 codes a day |
| One address | 3 codes a day |
| One listing | 10 codes a day |
| All together | 300 a day |

With 8 digits, 5 tries per code and 10 codes a day per listing, guessing a
code is a 1 in 2,000,000 chance per listing per day.

**Bounces.** Resend tells the function when an email bounced for good or was
marked as spam (a signed webhook, see Deploy). The address is added to the
"never email again" list and the invitation reads failed. Without the
webhook, an address the provider refuses outright still marks the
invitation failed, but only opting out adds it to the list.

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
- Approved: email or link, as above. A listing a practice submitted waits
  30 days before its website can approve a claim automatically (the website
  rule). Until then the program's request goes to Matt with that reason and,
  if they entered a code, with their address proved.

A program whose listing does not exist can still ask to be listed the
existing way (the portal's "email matt@..." line). No new way to create a
listing was added.

## Data kept

| Table | What | Kept |
| --- | --- | --- |
| `program_invites` | The practice, the practitioner, the partner, the listing, email or link, the **hash** of the link's token, the **hash** of the address and its domain (never the address), when it was made, sent, failed, claimed | 180 days after it expires |
| `program_claim_codes` | The request, the account, the listing, the address the code went to, the **hash** of the code, tries, times | 30 days |
| `program_claim_requests` (new columns) | `review_reason`, `verified_email` (the address proved by a code, or `@domain` for an invitation link), `verified_by`, `invite_id` | With the request |
| `program_email_suppressions` | The **hash** of an address that opted out, bounced or complained, and which | For good |
| `program_email_stop_tokens` | The **hash** of each email's "do not email me again" token and the hash of its address | 2 years |
| `listing_website_changes` | Per listing: when its website last changed, whether staff changed it, who | With the listing |
| `email_outbox` | While an email waits: the address. Once it is sent or has failed, the address, the link, the code and the opt-out token are removed from the row | 30 days |

No client role can read or write any of these tables (row security on, no
grants, not even the service role). Everything goes through SECURITY DEFINER
functions with a fixed `search_path`.

## Security review (what was checked)

- **Claiming a listing you do not control.** A copied link proves nothing.
  An emailed link proves only the mailbox it went to, and only when that
  mailbox is at the listing's website domain. A code goes only to such an
  address. The account's sign-in email is never trusted. Look-alike
  domains, free mail, shared hosts, listings with no website, recently
  changed websites and already-claimed listings all go to Matt. Two
  accounts confirming at the same moment cannot both be bound (the listing
  row is locked).
- **Tokens and codes.** Stored as hashes. The link token and the code are
  made when the email is made ready, and leave the outbox when it is sent or
  fails. Tokens travel in URL fragments. The one-click unsubscribe address
  carries a separate token that can only stop mail. The portal and the
  function log none of them.
- **Email abuse.** ReferralFit mails only a program's own address, about a
  listing ReferralFit reviewed, with the practice's cleaned name and no free
  text. Codes go only to addresses at the listing's own domain. Every limit
  is counted under a lock. Opt-outs and bounces are final.
- **Cross-workspace reads.** `program_invite_state` answers only for the
  caller's own partner and only about its own practice's invitations. The
  one thing a practice can learn about others is that "ReferralFit emailed
  this program an invitation not long ago", when the 14-day limit refuses an
  email. It does not say who.

## Deploy

Nothing here was deployed. Order: **the function first, then the database,
then the portal.** Each step is safe without the next: the new function
ignores kinds an older database never queues; the new database only queues
the two new emails when someone invites or claims; the new portal falls back
to the old request on an older database.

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
-- Tables exist with no client grants.
SELECT relname, relrowsecurity FROM pg_class
 WHERE relname IN ('program_invites', 'program_claim_codes', 'program_email_suppressions', 'program_email_stop_tokens', 'listing_website_changes');
-- The daily clean-up job.
SELECT jobname, schedule FROM cron.job WHERE jobname = 'referralfit-program-invites-prune-daily';
-- Listings whose website was set by a practice (held for 30 days from changed_at).
SELECT count(*) FROM public.listing_website_changes WHERE NOT by_staff;
```

What happened lately (Matt, SQL editor):

```sql
-- Claims approved without you, newest first.
SELECT r.decided_at, public.listing_display_name(r.global_partner_id) AS listing, r.verified_by, r.verified_email
  FROM public.program_claim_requests r
 WHERE r.status = 'approved' AND r.decided_by IS NULL AND r.verified_by <> ''
 ORDER BY r.decided_at DESC LIMIT 50;
-- Invitations: sent, failed, claimed.
SELECT channel, count(*) AS made, count(sent_at) AS sent, count(failed_at) AS failed, count(claimed_at) AS claimed
  FROM public.program_invites GROUP BY channel;
```

To undo an automatic claim: delete the account's row in `center_members`
(the listing is unclaimed again and keeps its details).

## Proposed privacy-policy paragraph

> **Invitations to treatment programs.** A practice that uses ReferralFit
> can invite a treatment program it works with to claim the program's
> listing in our directory. We email the program at its business address
> (the address on its listing, or an address at its own website), or we give
> the practice a link to send. An invitation names the practice and the
> program's listing. It never includes information about a client, a family
> or a case. We keep a record of each invitation (which practice, which
> listing, when it was sent and whether it was delivered) and a one-way
> hash of the address, so we can limit how often a program is emailed. Every
> invitation has a "Don't email me again" link. If you use it, we keep only
> the hash of your address so that we never email it again. When someone
> claims a listing, we send a one-time code to the email address they give
> at the program's domain and keep that address with the claim, as the
> record of who manages the listing.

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

- `supabase/tests/program_invites_test.sql` (145): the domain rules and the
  deny list, every reason of the decision, website-change tracking,
  invitations (hashed tokens, each limit, what the email carries, opting
  out, a bounce), codes (tries, expiry, limits), the portal's calls,
  approval by invitation link, the queue's reason, and every grant.
- `supabase/functions/email-dispatch/email_test.ts` (`deno test`): both
  emails, the opt-out links, a practice name that is really a link, the
  webhook signature, which events stop mail.
- `scripts/program-invite-test.mjs`: the card's rules and calls, the
  portal's rules, the deny list equal on both sides, the migration's paste
  rules and grants.
- By hand on 2026-11-28, on a local stack (not in CI): the migration applied
  twice to a fresh database, and one pass through PostgREST, Auth, the
  function and a stand-in for Resend (no email left the machine): invite by
  link and by email, the code, the emailed link as proof, the bed counts,
  one-click unsubscribe, a forged and a signed bounce. The portal's signed-in
  claim screens were not clicked through in a browser.

## Decisions for Matt to confirm

1. **The numbers.** 30 days between emails to the same program from one
   practice, 10 emails a day per practice, one email per address every 14
   days across all practices, 200 a day in all, links good for 30 days.
2. **ReferralFit emails only the program's own address** (the one on its
   listing, or one at its website's domain). A partner contact at a personal
   address gets the link from the practice instead.
3. **No email while a listing is under review**, and no invitation at all
   before the partner is submitted.
4. **An emailed invitation's link counts as proof for 7 days** (no code
   needed), when it went to an address at the listing's website domain.
5. **The 30-day website hold**, and that approving a submission does not
   end it. To end it for one listing, a platform admin saves the listing's
   website (any staff write resets it), or approves the waiting request.
6. **The deny list**, and treating `.gov`, `.edu` and `.mil` sites as shared.
7. **A program gets the "You can now manage ..." email** after an automatic
   approval too, as a receipt. Matt gets none.
8. **A practice can learn that some practice invited a program recently**
   (the 14-day refusal), never who.
9. **Privacy policy and Terms**: the paragraph above.

## Known limits

- The practice is not told when the program claims (no push, no email). It
  sees it on the partner's card.
- A code email that the provider refuses is not shown as failed in the
  portal. The page offers "Send a new code".
- The website rule knows only about changes since the migration, plus the
  listings practices submitted before it.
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
- Unclaiming a listing (deleting its `center_members` row) does not reset
  `claimed_at` on its old invitations.
