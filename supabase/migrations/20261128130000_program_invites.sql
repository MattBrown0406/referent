-- Program invitations, and claiming a listing by email at the program's own
-- domain (docs/PROGRAM_INVITES.md).
--
--   1. Domain rules: when an address is at a website's domain, and an
--      explicit list of free-mail and shared-host domains (checked against
--      the registrable domain) that never prove who someone is.
--   2. listing_website_changes: whether a listing's website was last set by
--      ReferralFit staff, and whether staff confirmed it since. And
--      program_listing_controls: automatic claims off, invitation emails off.
--   3. program_claim_auto_reason: the one decision. NULL means a claim by a
--      person who proved an address at that domain is approved without
--      staff. Anything else is the reason it waits for ReferralFit.
--   4. program_email_suppressions and program_email_stop_tokens: an address
--      that opted out or bounced is never emailed again. Hashes only.
--   5. program_invites: a practice invites a partner program to claim its
--      listing. Hashed tokens, 30 days, limits per practice, per address, per
--      listing, per website and for all practices together. An invitation
--      carries the practice's name and the program's own listing name, never
--      anything about a client.
--   6. program_claim_codes: a one-time code sent to an address at the
--      program's domain. Hashed, 30 minutes, five tries, daily limits.
--   7. start_program_claim, program_claim_send_code, program_claim_check_code:
--      the portal's calls. Whatever is not approved automatically stays in
--      ReferralFit's existing queue with the reason.
--   8. Three emails on the outbox from 20261108120000: 'program_invite' and
--      'program_claim_code', each with its own "do not email me again", and
--      'claim_auto_approved', which tells staff about every automatic approval.
--   9. Staff actions: confirm a listing's website, remove a manager, turn
--      automatic claims off or on.
--  10. approve_center_claim_request never approves a workspace claim on a
--      listing a program account already manages.
--
-- Claiming never buys ranking. Nothing here reads or changes matching.
-- Transit-safe: ASCII only, no backslashes, every statement under 3,700
-- characters, no semicolons in comments. Safe to run twice.

BEGIN;

-- ===========================================================================
-- 1. Domain rules
-- ===========================================================================

-- Domains that never prove a person works at a program: free mail, internet
-- providers, site builders, social and directory sites. Registrable domains,
-- lower case. The portal mirrors this list (portal/src/claim-rules.ts) and
-- scripts/program-invite-test.mjs holds the two equal.
CREATE OR REPLACE FUNCTION public.program_claim_denied_domains()
RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT ARRAY[
    'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com',
    'rocketmail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me',
    'gmx.com', 'gmx.net', 'mail.com', 'zoho.com', 'zohomail.com', 'yandex.com', 'fastmail.com', 'hey.com',
    'tutanota.com', 'tuta.io', 'duck.com', 'hushmail.com',
    'comcast.net', 'att.net', 'verizon.net', 'sbcglobal.net', 'bellsouth.net', 'cox.net', 'charter.net',
    'spectrum.net', 'earthlink.net', 'frontier.com', 'centurylink.net', 'optonline.net', 'juno.com', 'netzero.net',
    'wixsite.com', 'wix.com', 'squarespace.com', 'godaddysites.com', 'godaddy.com', 'weebly.com', 'wordpress.com',
    'blogspot.com', 'webflow.io', 'carrd.co', 'site123.me', 'strikingly.com', 'mystrikingly.com', 'jimdofree.com',
    'jimdosite.com', 'webnode.com', 'webnode.page', 'square.site', 'business.site', 'google.com', 'github.io',
    'netlify.app', 'vercel.app', 'pages.dev', 'herokuapp.com', 'myshopify.com', 'hubspotpagebuilder.com',
    'linktr.ee', 'bit.ly', 'tinyurl.com', 'facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'linkedin.com',
    'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'yelp.com', 'psychologytoday.com', 'rehabs.com',
    'recovery.com', 'findtreatment.gov', 'samhsa.gov', 'apple.com', 'microsoft.com', 'referralfit.com'
  ]::text[]
$$;
REVOKE ALL ON FUNCTION public.program_claim_denied_domains() FROM PUBLIC, anon, authenticated, service_role;

-- The domain a person or business registers: the last two labels of a host,
-- or the last three under a country code with a generic second level
-- (example.co.uk, example.or.us). '' when it is not a plain host name.
CREATE OR REPLACE FUNCTION public.program_registrable_domain(p_host text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE
           WHEN n < 2 OR h !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?([.][a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' OR parts[n] !~ '^[a-z]{2,}$' THEN ''
           WHEN length(parts[n]) = 2 AND parts[n - 1] = ANY (ARRAY['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'or', 'ne',
                                                                  'go', 'gob', 'nom', 'sch', 'ltd', 'plc']) THEN
             CASE WHEN n >= 3 THEN parts[n - 2] || '.' || parts[n - 1] || '.' || parts[n] ELSE '' END
           ELSE parts[n - 1] || '.' || parts[n]
         END
    FROM (SELECT h, string_to_array(h, '.') AS parts, cardinality(string_to_array(h, '.')) AS n
            FROM (SELECT lower(btrim(coalesce(p_host, ''))) AS h) a) b
$$;
REVOKE ALL ON FUNCTION public.program_registrable_domain(text) FROM PUBLIC, anon, authenticated, service_role;

-- A host that can never be matched automatically: not a plain host name, on
-- the list above, a government, school or military site, or a United States
-- state or locality name (anything at or under a two-letter state label such
-- as state.mn.us, k12.or.us and portland.or.us, and the reserved fed, nsn,
-- dni, isa and kids), where one domain is shared by many bodies.
CREATE OR REPLACE FUNCTION public.program_domain_denied(p_host text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT r = '' OR r = ANY (public.program_claim_denied_domains()) OR h = ANY (public.program_claim_denied_domains())
         OR h ~ '[.](gov|edu|mil)([.][a-z]{2})?$' OR h ~ '^([^.]+[.])*([a-z]{2}|fed|nsn|dni|isa|kids)[.]us$'
    FROM (SELECT lower(btrim(coalesce(p_host, ''))) AS h, public.program_registrable_domain(p_host) AS r) x
$$;
REVOKE ALL ON FUNCTION public.program_domain_denied(text) FROM PUBLIC, anon, authenticated, service_role;

-- A website that is a page on a larger site: something follows the host, a
-- path or a query (bighost.example/juniper, linkpage.example/?id=7). An
-- address at that host proves nothing about the listing. A bare trailing
-- slash and a fragment are not a page.
CREATE OR REPLACE FUNCTION public.program_website_is_page(p_website text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT regexp_replace(split_part(regexp_replace(w, '^[^/?#]*', ''), '#', 1), '^/+', '') NOT IN ('', '?')
    FROM (SELECT regexp_replace(lower(btrim(coalesce(p_website, ''), ' ' || chr(9) || chr(10) || chr(13))), '^[a-z][a-z0-9+.-]*://', '') AS w) x
$$;
REVOKE ALL ON FUNCTION public.program_website_is_page(text) FROM PUBLIC, anon, authenticated, service_role;

-- An address is at a website when its domain is the website's own host or
-- under it: mail.example.com is at example.com. It is never the other way
-- round. A website that is itself a subdomain (recovery.hospital.org) is
-- matched only by addresses at that subdomain, so sharing a parent domain
-- with other bodies proves nothing.
CREATE OR REPLACE FUNCTION public.program_email_at_website(p_email_domain text, p_website_host text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT d <> '' AND h <> '' AND (d = h OR right(d, length(h) + 1) = '.' || h)
    FROM (SELECT lower(btrim(coalesce(p_email_domain, ''))) AS d, lower(btrim(coalesce(p_website_host, ''))) AS h) x
$$;
REVOKE ALL ON FUNCTION public.program_email_at_website(text, text) FROM PUBLIC, anon, authenticated, service_role;

-- The domain of a well-formed address, lower case, or ''.
CREATE OR REPLACE FUNCTION public.program_email_domain(p_email text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN length(e) <= 254 AND e ~ '^[^@[:space:]"<>,;]+@[^@[:space:]"<>,;]+[.][^@[:space:]"<>,;]+$'
              THEN split_part(e, '@', 2) ELSE '' END
    FROM (SELECT lower(btrim(coalesce(p_email, ''))) AS e) x
$$;
REVOKE ALL ON FUNCTION public.program_email_domain(text) FROM PUBLIC, anon, authenticated, service_role;

-- An address as the limits and the "never again" list see it: lower case,
-- and without a +tag (ana+1@x and ana+2@x are one mailbox).
CREATE OR REPLACE FUNCTION public.program_email_normal(p_email text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN position('@' in e) > 0 THEN split_part(split_part(e, '@', 1), '+', 1) || '@' || split_part(e, '@', 2) ELSE e END
    FROM (SELECT lower(btrim(coalesce(p_email, ''))) AS e) x
$$;
REVOKE ALL ON FUNCTION public.program_email_normal(text) FROM PUBLIC, anon, authenticated, service_role;

-- An address is only ever kept as this hash outside the row that sends it.
CREATE OR REPLACE FUNCTION public.program_email_hash(p_email text)
RETURNS bytea
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT extensions.digest(public.program_email_normal(p_email), 'sha256')
$$;
REVOKE ALL ON FUNCTION public.program_email_hash(text) FROM PUBLIC, anon, authenticated, service_role;

-- "a***@example.com", for showing where a code went.
CREATE OR REPLACE FUNCTION public.program_email_masked(p_email text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN public.program_email_domain(p_email) = '' THEN ''
              ELSE left(lower(btrim(p_email)), 1) || '***@' || public.program_email_domain(p_email) END
$$;
REVOKE ALL ON FUNCTION public.program_email_masked(text) FROM PUBLIC, anon, authenticated, service_role;

-- The numbers the rules use, in one place each: days between one practice's
-- emails to one program, days an emailed link counts as proof, and how old a
-- practice must be before ReferralFit emails invitations for it.
CREATE OR REPLACE FUNCTION public.program_invite_repeat_days()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$ SELECT 30 $$;
CREATE OR REPLACE FUNCTION public.program_invite_proof_days()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$ SELECT 7 $$;
CREATE OR REPLACE FUNCTION public.program_invite_practice_days()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$ SELECT 7 $$;
REVOKE ALL ON FUNCTION public.program_invite_repeat_days() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.program_invite_proof_days() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.program_invite_practice_days() FROM PUBLIC, anon, authenticated, service_role;

-- ===========================================================================
-- 2. What ReferralFit knows about a listing's website, and its switches
-- ===========================================================================

-- One row per listing whose website was set or changed since this migration,
-- plus the listings practices submitted before it (backfilled below). Staff
-- means a platform admin, or no signed-in user at all (the SQL editor, a
-- migration, the service role). No row means nobody outside ReferralFit has
-- set the website. confirmed_at: a platform admin looked at a website that
-- someone else set and said it is the program's own (confirm_listing_website
-- in section 9). A new change by anyone else clears it.
CREATE TABLE IF NOT EXISTS public.listing_website_changes (
  global_partner_id uuid PRIMARY KEY REFERENCES public.global_partners(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL DEFAULT now(),
  by_staff boolean NOT NULL,
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  confirmed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
ALTER TABLE public.listing_website_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_website_changes FROM PUBLIC, anon, authenticated, service_role;

-- What follows a website's host, lower case, without a fragment and without
-- slashes at either end: '' for a home page, 'juniper' for
-- bighost.example/juniper/, '?id=7' for a query.
CREATE OR REPLACE FUNCTION public.program_website_path(p_website text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT regexp_replace(regexp_replace(split_part(regexp_replace(w, '^[^/?#]*', ''), '#', 1), '^/+', ''), '/+$', '')
    FROM (SELECT regexp_replace(lower(btrim(coalesce(p_website, ''), ' ' || chr(9) || chr(10) || chr(13))), '^[a-z][a-z0-9+.-]*://', '') AS w) x
$$;
REVOKE ALL ON FUNCTION public.program_website_path(text) FROM PUBLIC, anon, authenticated, service_role;

-- A change is a new domain or a new page on it (bighost.example/juniper to
-- bighost.example is a change: a page became a home page). The same website
-- written another way (capitals, http or https, www, a trailing slash) is
-- not, and a staff save that leaves it as it was is not a confirmation. Only
-- confirm_listing_website is. A platform admin approving a claimant's
-- proposed website (an identity_edit in the directory review queue) records
-- the claimant's website, not a staff one: approving that request is not a
-- check of the website.
CREATE OR REPLACE FUNCTION public.track_listing_website_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new text := public.directory_website_domain(NEW.website);
  v_staff boolean := auth.uid() IS NULL OR public.is_platform_admin();
  v_by uuid := auth.uid();
  v_claimant uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND v_new = public.directory_website_domain(OLD.website)
     AND public.program_website_path(NEW.website) = public.program_website_path(OLD.website) THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' AND v_new = '' THEN RETURN NULL; END IF;
  IF v_staff AND TG_OP = 'UPDATE' THEN
    SELECT r.requested_by INTO v_claimant FROM public.directory_review_requests r
     WHERE r.kind = 'identity_edit' AND r.global_partner_id = NEW.id AND r.status = 'pending'
       AND r.proposed ? 'website' AND (r.proposed ->> 'website') IS NOT DISTINCT FROM NEW.website
     LIMIT 1;
    IF FOUND THEN
      v_staff := false;
      v_by := v_claimant;
    END IF;
  END IF;
  INSERT INTO public.listing_website_changes (global_partner_id, changed_at, by_staff, changed_by)
  VALUES (NEW.id, now(), v_staff, v_by)
  ON CONFLICT (global_partner_id) DO UPDATE
    SET changed_at = excluded.changed_at, by_staff = excluded.by_staff, changed_by = excluded.changed_by,
        confirmed_at = NULL, confirmed_by = NULL;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.track_listing_website_change() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS global_partners_track_website ON public.global_partners;
CREATE TRIGGER global_partners_track_website AFTER INSERT OR UPDATE OF website ON public.global_partners
  FOR EACH ROW EXECUTE FUNCTION public.track_listing_website_change();

-- Listings whose website may have come from outside ReferralFit before this
-- migration: one a practice submitted, one a workspace owns or a program
-- account manages (a claimant edits its own listing), and one made by a
-- signed-in account that is not a platform admin. Each counts as set, at
-- the time the listing was made, by somebody other than staff. A workspace
-- with a platform admin in it (ReferralFit's own) counts as staff.
INSERT INTO public.listing_website_changes (global_partner_id, changed_at, by_staff)
SELECT g.id, g.created_at, false
  FROM public.global_partners g
 WHERE public.directory_website_domain(g.website) <> ''
   AND ((g.suggested_by_org_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.org_members m JOIN public.platform_admins a ON a.user_id = m.user_id
                          WHERE m.org_id = g.suggested_by_org_id))
        OR (g.owner_org_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM public.org_members m JOIN public.platform_admins a ON a.user_id = m.user_id
                             WHERE m.org_id = g.owner_org_id))
        OR EXISTS (SELECT 1 FROM public.center_members c WHERE c.global_partner_id = g.id)
        OR (g.created_by IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.user_id = g.created_by)))
ON CONFLICT (global_partner_id) DO NOTHING;

-- The website on the listing is ReferralFit's word: staff set it, or staff
-- confirmed it after someone else did. There is no waiting period that ends
-- by itself. A website a practice supplied never approves a claim until a
-- platform admin confirms it.
CREATE OR REPLACE FUNCTION public.program_listing_website_trusted(p_global_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.listing_website_changes c
                      WHERE c.global_partner_id = p_global_id AND NOT c.by_staff AND c.confirmed_at IS NULL)
$$;
REVOKE ALL ON FUNCTION public.program_listing_website_trusted(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Two switches per listing. auto_claims_off_at: no claim of this listing is
-- approved without staff (set when staff remove a manager, cleared only by
-- staff, section 9). invite_emails_off_at: the program asked not to be
-- emailed, so no practice's invitation is emailed for this listing again.
CREATE TABLE IF NOT EXISTS public.program_listing_controls (
  global_partner_id uuid PRIMARY KEY REFERENCES public.global_partners(id) ON DELETE CASCADE,
  auto_claims_off_at timestamptz,
  auto_claims_off_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  invite_emails_off_at timestamptz
);
ALTER TABLE public.program_listing_controls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.program_listing_controls FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.program_listing_auto_claims_off(p_global_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.program_listing_controls c
                  WHERE c.global_partner_id = p_global_id AND c.auto_claims_off_at IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.program_listing_auto_claims_off(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.program_listing_invites_off(p_global_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.program_listing_controls c
                  WHERE c.global_partner_id = p_global_id AND c.invite_emails_off_at IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.program_listing_invites_off(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The program said stop (an opt-out link, or a spam complaint): no more
-- invitation emails for this listing, from any practice.
CREATE OR REPLACE FUNCTION public.program_listing_stop_invites(p_global_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.program_listing_controls (global_partner_id, invite_emails_off_at)
  SELECT g.id, now() FROM public.global_partners g WHERE g.id = p_global_id
  ON CONFLICT (global_partner_id) DO UPDATE
    SET invite_emails_off_at = coalesce(public.program_listing_controls.invite_emails_off_at, excluded.invite_emails_off_at)
$$;
REVOKE ALL ON FUNCTION public.program_listing_stop_invites(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- A listing that somebody managed and nobody manages any more (its workspace
-- let it go or was deleted, its last program account left or was deleted)
-- had its words and maybe its website written by that manager. So automatic
-- claims for it go off, as when staff remove a manager, and only staff turn
-- them back on (section 9).
CREATE OR REPLACE FUNCTION public.program_listing_orphaned()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'global_partners' THEN
    v_id := NEW.id;
  ELSE
    v_id := OLD.global_partner_id;
  END IF;
  IF public.global_listing_is_claimed(v_id) THEN RETURN NULL; END IF;
  INSERT INTO public.program_listing_controls (global_partner_id, auto_claims_off_at, auto_claims_off_by)
  SELECT g.id, now(), auth.uid() FROM public.global_partners g WHERE g.id = v_id
  ON CONFLICT (global_partner_id) DO UPDATE
    SET auto_claims_off_at = coalesce(public.program_listing_controls.auto_claims_off_at, excluded.auto_claims_off_at),
        auto_claims_off_by = CASE WHEN public.program_listing_controls.auto_claims_off_at IS NULL THEN excluded.auto_claims_off_by
                                  ELSE public.program_listing_controls.auto_claims_off_by END;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.program_listing_orphaned() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS global_partners_orphaned ON public.global_partners;
CREATE TRIGGER global_partners_orphaned AFTER UPDATE OF owner_org_id ON public.global_partners
  FOR EACH ROW WHEN (OLD.owner_org_id IS NOT NULL AND NEW.owner_org_id IS NULL)
  EXECUTE FUNCTION public.program_listing_orphaned();
DROP TRIGGER IF EXISTS center_members_orphaned ON public.center_members;
CREATE TRIGGER center_members_orphaned AFTER DELETE ON public.center_members
  FOR EACH ROW EXECUTE FUNCTION public.program_listing_orphaned();

-- ===========================================================================
-- 3. The decision
-- ===========================================================================

-- NULL: a person who proved they receive mail at p_email_domain may manage
-- this listing without staff. Otherwise the reason it waits for ReferralFit.
-- Proof of the address is checked by the callers, never here. p_user is the
-- account asking, so its own waiting request does not hold it back. The
-- reasons up to domain_mismatch mean the address proves nothing here. The
-- four after it (program_claim_reason_holds) mean the address is at the
-- listing's website and a person must still decide.
CREATE OR REPLACE FUNCTION public.program_claim_auto_reason(p_global_id uuid, p_email_domain text, p_user uuid)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g public.global_partners%ROWTYPE;
  v_host text;
  v_mail text := lower(btrim(coalesce(p_email_domain, '')));
BEGIN
  SELECT * INTO g FROM public.global_partners x WHERE x.id = p_global_id;
  IF NOT FOUND OR g.status <> 'active' OR g.merged_into IS NOT NULL OR NOT public.listing_is_program(g.types) THEN
    RETURN 'listing_unavailable';
  END IF;
  IF public.global_listing_is_claimed(g.id) THEN RETURN 'already_claimed'; END IF;
  v_host := public.directory_website_domain(g.website);
  IF v_host = '' THEN RETURN 'no_website'; END IF;
  IF public.program_domain_denied(v_host) THEN RETURN 'shared_website'; END IF;
  IF public.program_website_is_page(g.website) THEN RETURN 'website_page'; END IF;
  IF v_mail = '' THEN RETURN 'no_work_email'; END IF;
  IF public.program_domain_denied(v_mail) THEN RETURN 'free_mail'; END IF;
  IF NOT public.program_email_at_website(v_mail, v_host) THEN RETURN 'domain_mismatch'; END IF;
  IF public.program_listing_auto_claims_off(g.id) THEN RETURN 'auto_claims_off'; END IF;
  IF NOT public.program_listing_website_trusted(g.id) THEN RETURN 'website_unconfirmed'; END IF;
  IF EXISTS (SELECT 1 FROM public.center_claim_requests c WHERE c.global_partner_id = g.id AND c.status = 'pending') THEN
    RETURN 'workspace_claim_waiting';
  END IF;
  IF EXISTS (SELECT 1 FROM public.program_claim_requests r
              WHERE r.global_partner_id = g.id AND r.status = 'pending' AND r.user_id IS DISTINCT FROM p_user) THEN
    RETURN 'other_request_waiting';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_auto_reason(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Reasons that hold a claim for a person although the address is at the
-- listing's website. An emailed invitation's link still counts as proof for
-- these, and a code still goes out for all but website_unconfirmed, so
-- ReferralFit sees the address proved when it decides. No code goes to a
-- domain that only a practice or a claimant vouches for
-- (program_claim_verify).
CREATE OR REPLACE FUNCTION public.program_claim_reason_holds(p_reason text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT coalesce(p_reason, '') IN ('auto_claims_off', 'website_unconfirmed', 'workspace_claim_waiting', 'other_request_waiting')
$$;
REVOKE ALL ON FUNCTION public.program_claim_reason_holds(text) FROM PUBLIC, anon, authenticated, service_role;

-- What ReferralFit reads in its queue for each reason.
CREATE OR REPLACE FUNCTION public.program_claim_reason_label(p_reason text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE coalesce(p_reason, '')
    WHEN '' THEN 'No email at the program was checked.'
    WHEN 'no_work_email' THEN 'They did not give an email address at the program.'
    WHEN 'free_mail' THEN 'Their email is at a free or shared email service, not the program''s own domain.'
    WHEN 'domain_mismatch' THEN 'Their email is not at the domain of the listing''s website.'
    WHEN 'no_website' THEN 'The listing has no website to check an email against.'
    WHEN 'shared_website' THEN 'The listing''s website is on a shared site (a site builder, a social page, a government or school site), so an email cannot prove who they are.'
    WHEN 'website_page' THEN 'The listing''s website is a page on a larger site (something follows the site''s name), so an email at that site cannot prove who they are.'
    WHEN 'website_unconfirmed' THEN 'The listing''s website was set by a practice or a listing''s manager, not by ReferralFit, and nobody at ReferralFit has confirmed it. Open it and check it is the program''s real website before you decide.'
    WHEN 'website_confirmed' THEN 'You confirmed the listing''s website after this request was made. Approve it if they proved an address at that website. If they did not, they can now ask for a code from the portal.'
    WHEN 'auto_claims_off' THEN 'Automatic claims are off for this listing (a manager was removed, or you turned them off). Call the main number on the program''s website before approving.'
    WHEN 'workspace_claim_waiting' THEN 'A practice also asked to manage this listing.'
    WHEN 'other_request_waiting' THEN 'Another account also asked to manage this listing. Decide which one is the program.'
    WHEN 'already_claimed' THEN 'Another account manages this listing now.'
    WHEN 'already_manages' THEN 'This account already manages another listing.'
    WHEN 'listing_unavailable' THEN 'The listing is not live in the directory.'
    WHEN 'code_not_confirmed' THEN 'A code was sent to their email at the program, and they have not entered it.'
    WHEN 'address_opted_out' THEN 'That address asked not to get email from ReferralFit, so no code was sent.'
    WHEN 'too_many_codes' THEN 'Too many codes were sent today, so no code was sent.'
    WHEN 'code_bounced' THEN 'A code sent for this account bounced (the address does not exist) or was marked as spam, so no more codes are sent for it.'
    ELSE 'It could not be checked automatically.' END
$$;
REVOKE ALL ON FUNCTION public.program_claim_reason_label(text) FROM PUBLIC, anon, authenticated, service_role;

-- ===========================================================================
-- 4. Addresses that are never emailed again
-- ===========================================================================

CREATE TABLE IF NOT EXISTS public.program_email_suppressions (
  email_hash bytea PRIMARY KEY,
  reason text NOT NULL CHECK (reason IN ('unsubscribed', 'bounced', 'complained')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.program_email_suppressions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.program_email_suppressions FROM PUBLIC, anon, authenticated, service_role;

-- The "do not email me again" link in each email: 256 random bits, kept as
-- a hash, good for nothing but stopping mail. It remembers the address (as a
-- hash) and the listing the email was about.
CREATE TABLE IF NOT EXISTS public.program_email_stop_tokens (
  token_hash bytea PRIMARY KEY,
  email_hash bytea NOT NULL,
  global_partner_id uuid REFERENCES public.global_partners(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.program_email_stop_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.program_email_stop_tokens FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.program_email_suppressed(p_email_hash bytea)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.program_email_suppressions s WHERE s.email_hash = p_email_hash)
$$;
REVOKE ALL ON FUNCTION public.program_email_suppressed(bytea) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.program_email_new_stop_token(p_email_hash bytea, p_global_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token text := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  INSERT INTO public.program_email_stop_tokens (token_hash, email_hash, global_partner_id)
  VALUES (extensions.digest(v_token, 'sha256'), p_email_hash, p_global_id);
  RETURN v_token;
END
$$;
REVOKE ALL ON FUNCTION public.program_email_new_stop_token(bytea, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The portal's /s page and the mail client's one-click unsubscribe (through
-- the email-dispatch function). Signed out. Only ever stops mail: to that
-- address for good, and invitation emails about that listing from anyone.
CREATE OR REPLACE FUNCTION public.public_program_email_stop(p_token text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash bytea;
  v_listing uuid;
BEGIN
  IF length(coalesce(p_token, '')) = 64 THEN
    SELECT t.email_hash, t.global_partner_id INTO v_hash, v_listing FROM public.program_email_stop_tokens t
     WHERE t.token_hash = extensions.digest(p_token, 'sha256');
  END IF;
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'This link is not active' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.program_email_suppressions (email_hash, reason) VALUES (v_hash, 'unsubscribed')
  ON CONFLICT (email_hash) DO NOTHING;
  PERFORM public.program_listing_stop_invites(v_listing);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.public_program_email_stop(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_program_email_stop(text) TO anon, authenticated, service_role;

-- ===========================================================================
-- 5. Invitations
-- ===========================================================================

-- token_hash: the link in the invitation (portal /i#<token>). An emailed
-- invitation gets its token when the email is made ready, so no token waits
-- in the outbox. The address itself is never kept here: its hash, for the
-- limits and for opting out, and its domain, for the decision in section 3.
-- site_domain: the registrable domain of the listing's website when the
-- email was asked for, for the limit per website. failure: why an email did
-- not arrive (the provider's refusal, 'bounced', 'complained', or a reason
-- of ours). proof_user_id: the one account whose claim this emailed link has
-- stood as proof for. It never stands for another account.
CREATE TABLE IF NOT EXISTS public.program_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  partner_id uuid REFERENCES public.partners(id) ON DELETE SET NULL,
  global_partner_id uuid NOT NULL REFERENCES public.global_partners(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email', 'link')),
  token_hash bytea UNIQUE,
  email_hash bytea,
  email_domain text NOT NULL DEFAULT '',
  site_domain text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  sent_at timestamptz,
  failed_at timestamptz,
  failure text NOT NULL DEFAULT '',
  claimed_at timestamptz,
  proof_used_at timestamptz,
  proof_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT program_invites_channel_address CHECK ((channel = 'email') = (email_hash IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS program_invites_org_listing_idx ON public.program_invites (org_id, global_partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS program_invites_listing_idx ON public.program_invites (global_partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS program_invites_email_idx ON public.program_invites (email_hash, created_at DESC) WHERE email_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS program_invites_site_idx ON public.program_invites (site_domain, created_at DESC) WHERE channel = 'email';
ALTER TABLE public.program_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.program_invites FROM PUBLIC, anon, authenticated, service_role;

-- The practice's name as a program reads it, in the email, on the portal
-- and in ReferralFit's queue. A practice types its own name, and an
-- invitation is not an advertisement, so a name is not shown when it is
-- still the default, carries a link, an address or any dotted word, has
-- five or more digits or a toll-free number in it (a phone number), or uses
-- ReferralFit's own name.
CREATE OR REPLACE FUNCTION public.program_invite_practice_name(p_org_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT nullif(left(btrim(o.name), 80), '') FROM public.orgs o
                    WHERE o.id = p_org_id AND lower(btrim(o.name)) <> 'my practice'
                      AND o.name !~* '(https?:|www[.]|@|/|[a-z0-9][.][a-z0-9]|referral[^a-z0-9]*fit)'
                      AND length(regexp_replace(o.name, '[^0-9]', '', 'g')) < 5
                      AND o.name !~* '(^|[^0-9])1?[^a-z0-9]?8(00|33|44|55|66|77|88)[^a-z0-9]'), 'A practice that uses ReferralFit')
$$;
REVOKE ALL ON FUNCTION public.program_invite_practice_name(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ReferralFit emails a program only at the address on its own listing, or at
-- an address on the listing's own website domain when ReferralFit stands
-- behind that website (staff set or confirmed it, it is not a shared host and
-- not a page on a larger site). Anything else the practice sends itself (the
-- link). The mail domain must be a plain host name. A partner row is the
-- practice's own to edit and can point at any listing, so nothing about the
-- partner is trusted here: only the listing decides where mail may go.
CREATE OR REPLACE FUNCTION public.program_invite_address_ok(p_global_id uuid, p_email text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.program_registrable_domain(public.program_email_domain(p_email)) <> ''
         AND (lower(btrim(g.email)) = lower(btrim(p_email))
              OR (public.program_listing_website_trusted(g.id)
                  AND NOT public.program_domain_denied(public.directory_website_domain(g.website))
                  AND NOT public.program_website_is_page(g.website)
                  AND public.program_email_at_website(public.program_email_domain(p_email), public.directory_website_domain(g.website))))
    FROM public.global_partners g WHERE g.id = p_global_id
$$;
REVOKE ALL ON FUNCTION public.program_invite_address_ok(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- The registrable domain of a listing's website, for the limit per website,
-- or '' when it has none or is on a shared host.
CREATE OR REPLACE FUNCTION public.program_invite_site_domain(p_global_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT CASE WHEN x.h <> '' AND NOT public.program_domain_denied(x.h) THEN public.program_registrable_domain(x.h) ELSE '' END
                     FROM (SELECT public.directory_website_domain(g.website) AS h FROM public.global_partners g WHERE g.id = p_global_id) x), '')
$$;
REVOKE ALL ON FUNCTION public.program_invite_site_domain(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ReferralFit sends invitation emails for a practice that has been here a
-- week and has work of its own: one case, or three partners, not counting
-- the sample ones. (An account is free and its own email is not confirmed
-- in production, so neither says a practice is real.) It counts rows and
-- reads nothing in them. is_sample arrives with 20261128140000, so it is
-- read through to_jsonb and this runs with or without that column.
CREATE OR REPLACE FUNCTION public.program_invite_practice_ready(p_org uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.orgs o
                  WHERE o.id = p_org AND o.created_at <= now() - make_interval(days => public.program_invite_practice_days()))
         AND (EXISTS (SELECT 1 FROM public.cases c WHERE c.org_id = p_org AND NOT coalesce((to_jsonb(c) ->> 'is_sample')::boolean, false))
              OR (SELECT count(*) FROM public.partners p
                   WHERE p.org_id = p_org AND NOT coalesce((to_jsonb(p) ->> 'is_sample')::boolean, false)) >= 3)
$$;
REVOKE ALL ON FUNCTION public.program_invite_practice_ready(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Where a partner's program stands: 'none' (not in the directory),
-- 'pending' (ReferralFit is reviewing the listing), 'archived', 'unclaimed'
-- or 'claimed'.
CREATE OR REPLACE FUNCTION public.program_invite_listing_state(p_global_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT CASE WHEN g.status = 'archived' OR g.merged_into IS NOT NULL OR NOT public.listing_is_program(g.types) THEN 'archived'
                WHEN g.status = 'pending' THEN 'pending'
                WHEN public.global_listing_is_claimed(g.id) THEN 'claimed'
                ELSE 'unclaimed' END
      FROM public.global_partners g WHERE g.id = p_global_id), 'none')
$$;
REVOKE ALL ON FUNCTION public.program_invite_listing_state(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Why ReferralFit will not email this invitation now, or NULL. In the order
-- a practice would want to hear it. 'cannot_email' is one answer for every
-- reason that is about the program and not about this practice (the address
-- or the listing opted out, a bounce, another practice's recent invitation,
-- the limits per address, per listing and per website), so a practice
-- learns nothing about what other practices or the program did. The caller
-- that sends holds the lock (program_invite_email_check).
CREATE OR REPLACE FUNCTION public.program_invite_email_block(p_org uuid, p_user uuid, p_global_id uuid, p_email text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash bytea := public.program_email_hash(p_email);
  v_site text := public.program_invite_site_domain(p_global_id);
  v_two_weeks timestamptz := now() - interval '14 days';
BEGIN
  IF public.program_email_domain(p_email) = '' THEN RETURN 'no_email'; END IF;
  IF NOT coalesce(public.program_invite_address_ok(p_global_id, p_email), false) THEN RETURN 'not_program_address'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user AND u.email_confirmed_at IS NOT NULL) THEN RETURN 'confirm_your_email'; END IF;
  IF NOT public.program_invite_practice_ready(p_org) THEN RETURN 'practice_new'; END IF;
  IF (SELECT count(*) FROM public.program_invites x
       WHERE x.org_id = p_org AND x.channel = 'email' AND x.failed_at > now() - interval '30 days'
         AND (x.failure LIKE 'resend%' OR x.failure IN ('bounced', 'complained'))) >= 2 THEN
    RETURN 'link_only';
  END IF;
  IF EXISTS (SELECT 1 FROM public.program_invites x
              WHERE x.org_id = p_org AND x.global_partner_id = p_global_id AND x.channel = 'email' AND x.failed_at IS NULL
                AND x.created_at > now() - make_interval(days => public.program_invite_repeat_days())) THEN
    RETURN 'wait';
  END IF;
  IF (SELECT count(*) FROM public.program_invites x
       WHERE x.org_id = p_org AND x.channel = 'email' AND x.created_at > now() - interval '24 hours') >= 10 THEN
    RETURN 'daily_cap';
  END IF;
  IF public.program_email_suppressed(v_hash) OR public.program_listing_invites_off(p_global_id)
     OR EXISTS (SELECT 1 FROM public.program_invites x WHERE x.email_hash = v_hash AND x.failed_at IS NULL AND x.created_at > v_two_weeks)
     OR (SELECT count(*) FROM public.program_invites x WHERE x.email_hash = v_hash AND x.created_at > now() - interval '90 days') >= 3
     OR (SELECT count(*) FROM public.program_invites x
          WHERE x.channel = 'email' AND x.global_partner_id = p_global_id AND x.created_at > v_two_weeks) >= 2
     OR (v_site <> '' AND (SELECT count(*) FROM public.program_invites x
                            WHERE x.channel = 'email' AND x.site_domain = v_site AND x.created_at > v_two_weeks) >= 2) THEN
    RETURN 'cannot_email';
  END IF;
  IF (SELECT count(*) FROM public.program_invites x WHERE x.channel = 'email' AND x.created_at > now() - interval '24 hours') >= 200 THEN
    RETURN 'paused';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.program_invite_email_block(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- The words a practice reads for each answer above ('wait' gets its dates
-- where it is raised). The app shows them as they are.
CREATE OR REPLACE FUNCTION public.program_invite_block_message(p_block text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE coalesce(p_block, '')
    WHEN 'no_email' THEN 'Add the program''s email address in Edit, or copy the link and send it yourself.'
    WHEN 'not_program_address' THEN 'ReferralFit emails a program only at the address on its listing or at its own website. Copy the link and send it yourself.'
    WHEN 'confirm_your_email' THEN 'Confirm your own email address first (the link is in your inbox), then send the invitation by email. You can copy the link now.'
    WHEN 'practice_new' THEN 'ReferralFit emails invitations for practices that have used it for at least 7 days and have a case or three partners of their own. Until then, copy the link and send it yourself.'
    WHEN 'link_only' THEN 'Two of your invitation emails could not be delivered in the last 30 days. For now, copy the link and send it yourself.'
    WHEN 'wait' THEN 'You emailed this program an invitation not long ago. You can copy the link any time.'
    WHEN 'daily_cap' THEN 'You have emailed 10 invitations today. Try again tomorrow, or copy the link.'
    WHEN 'cannot_email' THEN 'ReferralFit cannot email this address. Send them the link yourself.'
    WHEN 'paused' THEN 'Invitation emails are paused for today. Copy the link instead.'
    ELSE '' END
$$;
REVOKE ALL ON FUNCTION public.program_invite_block_message(text) FROM PUBLIC, anon, authenticated, service_role;

-- What the partner page shows (src/lib/ProgramInviteCard.tsx). Only the
-- caller's own partner and only its own practice's invitations.
CREATE OR REPLACE FUNCTION public.program_invite_state(p_partner_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid := public.current_org_id();
  p public.partners%ROWTYPE;
  g public.global_partners%ROWTYPE;
  m public.program_invites%ROWTYPE;
  v_state text;
  v_email text;
  v_mailed timestamptz;
  v_link timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO p FROM public.partners x WHERE x.id = p_partner_id AND x.org_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partner not found' USING ERRCODE = 'P0002';
  END IF;
  v_state := public.program_invite_listing_state(p.global_partner_id);
  SELECT * INTO g FROM public.global_partners x WHERE x.id = p.global_partner_id;
  -- The practice's last emailed invitation for this listing, and its last link.
  SELECT * INTO m FROM public.program_invites x
   WHERE x.org_id = v_org AND x.global_partner_id = p.global_partner_id AND x.channel = 'email' ORDER BY x.created_at DESC, x.id LIMIT 1;
  SELECT max(x.created_at) INTO v_link FROM public.program_invites x
   WHERE x.org_id = v_org AND x.global_partner_id = p.global_partner_id AND x.channel = 'link';
  SELECT max(x.created_at) INTO v_mailed FROM public.program_invites x
   WHERE x.org_id = v_org AND x.global_partner_id = p.global_partner_id AND x.channel = 'email' AND x.failed_at IS NULL;
  v_email := CASE WHEN v_state <> 'unclaimed' THEN 'not_live'
                  ELSE coalesce(public.program_invite_email_block(v_org, auth.uid(), g.id, lower(btrim(p.email))), 'ok') END;
  RETURN jsonb_build_object(
    'is_program', public.listing_is_program(p.types),
    'practice_name', public.program_invite_practice_name(v_org),
    'listing', v_state,
    'listing_name', CASE WHEN v_state = 'none' THEN NULL ELSE public.listing_display_name(g.id) END,
    'beds_updated_at', CASE WHEN v_state = 'claimed' THEN g.beds_updated_at END,
    'emailed_at', m.created_at, 'link_at', v_link,
    'email_delivery', CASE WHEN m.id IS NULL THEN NULL WHEN m.failed_at IS NOT NULL THEN 'failed'
                           WHEN m.sent_at IS NOT NULL THEN 'sent' ELSE 'waiting' END,
    'email', v_email, 'email_message', public.program_invite_block_message(v_email),
    'next_email_at', CASE WHEN v_email = 'wait' THEN v_mailed + make_interval(days => public.program_invite_repeat_days()) END);
END
$$;
REVOKE ALL ON FUNCTION public.program_invite_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.program_invite_state(uuid) TO authenticated;

-- The limits on an emailed invitation, counted under one lock so parallel
-- calls cannot slip past them. Raises with words the app shows as they are.
CREATE OR REPLACE FUNCTION public.program_invite_email_check(p_org uuid, p_user uuid, p_global_id uuid, p_email text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_block text;
  v_last timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('program_invite:all', 0));
  v_block := public.program_invite_email_block(p_org, p_user, p_global_id, p_email);
  IF v_block IS NULL THEN RETURN; END IF;
  IF v_block = 'wait' THEN
    SELECT max(x.created_at) INTO v_last FROM public.program_invites x
     WHERE x.org_id = p_org AND x.global_partner_id = p_global_id AND x.channel = 'email' AND x.failed_at IS NULL;
    RAISE EXCEPTION 'You emailed this program an invitation on %. You can email them again after %. You can copy the link any time.',
      to_char(v_last, 'FMMonth FMDD'), to_char(v_last + make_interval(days => public.program_invite_repeat_days()), 'FMMonth FMDD')
      USING ERRCODE = '54000';
  END IF;
  RAISE EXCEPTION '%', public.program_invite_block_message(v_block)
    USING ERRCODE = CASE WHEN v_block IN ('no_email', 'not_program_address') THEN '22023'
                         WHEN v_block IN ('confirm_your_email', 'practice_new') THEN '42501' ELSE '54000' END;
END
$$;
REVOKE ALL ON FUNCTION public.program_invite_email_check(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- Invite a partner program to claim its listing. p_send_email: ReferralFit
-- emails the program. Otherwise a link comes back for the practice to send
-- itself. The invitation gives no right to the listing: the program still
-- proves its address (section 7) or waits for ReferralFit.
CREATE OR REPLACE FUNCTION public.send_program_invite(p_partner_id uuid, p_send_email boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_org uuid := public.current_org_id();
  p public.partners%ROWTYPE;
  v_state text;
  v_email text;
  v_token text;
  v_id uuid;
  v_expires timestamptz := now() + interval '30 days';
BEGIN
  IF v_user IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('program_invite:' || v_org::text, 0));
  SELECT * INTO p FROM public.partners x WHERE x.id = p_partner_id AND x.org_id = v_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Partner not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.listing_is_program(p.types) THEN
    RAISE EXCEPTION 'Invitations are for treatment programs. An interventionist or therapist builds their own profile in ReferralFit.' USING ERRCODE = '22023';
  END IF;
  v_state := public.program_invite_listing_state(p.global_partner_id);
  IF v_state = 'claimed' THEN
    RAISE EXCEPTION 'This program already manages its listing.' USING ERRCODE = '22023';
  ELSIF v_state NOT IN ('unclaimed', 'pending') THEN
    RAISE EXCEPTION 'Submit this partner to the shared directory first. Once it is sent for review, you can invite the program to claim its listing.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM public.program_invites x WHERE x.org_id = v_org AND x.created_at > now() - interval '24 hours') >= 30 THEN
    RAISE EXCEPTION 'You have made many invitations today. Try again tomorrow.' USING ERRCODE = '54000';
  END IF;
  IF coalesce(p_send_email, false) THEN
    IF v_state <> 'unclaimed' THEN
      RAISE EXCEPTION 'ReferralFit is still reviewing this listing. You can copy the link now. Email invitations start once it is approved.' USING ERRCODE = '22023';
    END IF;
    v_email := lower(btrim(p.email));
    PERFORM public.program_invite_email_check(v_org, v_user, p.global_partner_id, v_email);
    INSERT INTO public.program_invites (org_id, invited_by, partner_id, global_partner_id, channel, email_hash, email_domain, site_domain, expires_at)
    VALUES (v_org, v_user, p.id, p.global_partner_id, 'email', public.program_email_hash(v_email),
            public.program_email_domain(v_email), public.program_invite_site_domain(p.global_partner_id), v_expires)
    RETURNING id INTO v_id;
    PERFORM public.email_enqueue(v_user, 'program_invite', jsonb_build_object('invite_id', v_id, 'to', v_email));
  ELSE
    v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
    INSERT INTO public.program_invites (org_id, invited_by, partner_id, global_partner_id, channel, token_hash, expires_at)
    VALUES (v_org, v_user, p.id, p.global_partner_id, 'link', extensions.digest(v_token, 'sha256'), v_expires)
    RETURNING id INTO v_id;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'token', v_token, 'emailed', v_token IS NULL, 'expires_at', v_expires);
END
$$;
REVOKE ALL ON FUNCTION public.send_program_invite(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_program_invite(uuid, boolean) TO authenticated;

-- The invitation a link's token opens, or NULL (unknown or past its date).
CREATE OR REPLACE FUNCTION public.program_invite_for_token(p_token text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.id FROM public.program_invites i
   WHERE length(coalesce(p_token, '')) = 64 AND i.token_hash = extensions.digest(p_token, 'sha256') AND i.expires_at > now()
$$;
REVOKE ALL ON FUNCTION public.program_invite_for_token(text) FROM PUBLIC, anon, authenticated, service_role;

-- The portal's /i page, signed out. Opening changes nothing. It says who
-- invited the program, which listing, and whether it can be claimed now.
CREATE OR REPLACE FUNCTION public.public_program_invite_open(p_token text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
           'listing_id', g.id, 'listing_name', public.listing_display_name(g.id), 'city', g.city, 'state', g.state,
           'website', coalesce(g.website, ''), 'practice_name', public.program_invite_practice_name(i.org_id),
           'status', CASE public.program_invite_listing_state(g.id) WHEN 'unclaimed' THEN 'open' WHEN 'claimed' THEN 'claimed'
                                                                    WHEN 'pending' THEN 'pending' ELSE 'unavailable' END,
           'expires_at', i.expires_at)
    FROM public.program_invites i
    JOIN public.global_partners g ON g.id = i.global_partner_id
   WHERE i.id = public.program_invite_for_token(p_token)
$$;
REVOKE ALL ON FUNCTION public.public_program_invite_open(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_program_invite_open(text) TO anon, authenticated;

-- However a listing comes to be managed (a code from ReferralFit, an
-- approved request, or section 7), its invitations read claimed.
CREATE OR REPLACE FUNCTION public.program_invites_mark_claimed()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.program_invites i SET claimed_at = now()
   WHERE i.global_partner_id = NEW.global_partner_id AND i.claimed_at IS NULL;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.program_invites_mark_claimed() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS center_members_mark_invites ON public.center_members;
CREATE TRIGGER center_members_mark_invites AFTER INSERT ON public.center_members
  FOR EACH ROW EXECUTE FUNCTION public.program_invites_mark_claimed();

-- ===========================================================================
-- 6. Codes, and what a request remembers
-- ===========================================================================

ALTER TABLE public.program_claim_requests ADD COLUMN IF NOT EXISTS review_reason text NOT NULL DEFAULT '';
ALTER TABLE public.program_claim_requests ADD COLUMN IF NOT EXISTS verified_email text NOT NULL DEFAULT '';
ALTER TABLE public.program_claim_requests ADD COLUMN IF NOT EXISTS verified_by text NOT NULL DEFAULT '';
ALTER TABLE public.program_claim_requests ADD COLUMN IF NOT EXISTS invite_id uuid REFERENCES public.program_invites(id) ON DELETE SET NULL;
ALTER TABLE public.program_claim_requests DROP CONSTRAINT IF EXISTS program_claim_requests_verified_by_check;
ALTER TABLE public.program_claim_requests ADD CONSTRAINT program_claim_requests_verified_by_check
  CHECK (verified_by IN ('', 'code', 'invite_link'));

-- code_hash: sha256 of the row id and the eight digits, set when the email
-- is made ready. The address is kept on this short-lived row so a confirmed
-- request can record which address was proved. bounced_at: Resend reported
-- that this code's email bounced for good or was marked as spam.
CREATE TABLE IF NOT EXISTS public.program_claim_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.program_claim_requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  global_partner_id uuid NOT NULL REFERENCES public.global_partners(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  email_hash bytea NOT NULL,
  code_hash bytea,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes',
  used_at timestamptz,
  bounced_at timestamptz
);
CREATE INDEX IF NOT EXISTS program_claim_codes_request_idx ON public.program_claim_codes (request_id, created_at DESC);
CREATE INDEX IF NOT EXISTS program_claim_codes_created_idx ON public.program_claim_codes (created_at);
CREATE INDEX IF NOT EXISTS program_claim_codes_user_idx ON public.program_claim_codes (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS program_claim_codes_listing_idx ON public.program_claim_codes (global_partner_id, created_at DESC);
ALTER TABLE public.program_claim_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.program_claim_codes FROM PUBLIC, anon, authenticated, service_role;

-- Why no code can go to this address now, or NULL. Counted under a lock so
-- parallel calls cannot slip past a limit. Accounts are free, so no limit
-- here lets a few accounts stop a program, or everybody, from claiming by
-- code (docs/PROGRAM_INVITES.md, Limits):
--   an account: 5 codes a day, 3 of them for one listing, and none at all
--     once a code it asked for bounced or was marked as spam (made-up
--     addresses bounce, so each account gets about one)
--   a mailbox: 3 a day
--   a listing: codes for at most 5 accounts a day, an account whose code
--     bounced not counted, and an account already counted keeps its own
--     limits (so filling it takes 5 accounts sending to real mailboxes)
--   everybody: past 300 codes in a day an account gets at most 2 that day
--     (the accounts driving the total stop, a person retrying a typo does
--     not), and past 1,000 nobody gets one (a ceiling on cost and on
--     referralfit.com's sending reputation)
CREATE OR REPLACE FUNCTION public.program_claim_code_problem(p_user uuid, p_global_id uuid, p_email text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash bytea := public.program_email_hash(p_email);
  v_day timestamptz := now() - interval '24 hours';
  v_mine integer;
  v_mine_here integer;
  v_all integer;
BEGIN
  IF public.program_email_suppressed(v_hash) THEN RETURN 'address_opted_out'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('program_claim_code:all', 0));
  IF EXISTS (SELECT 1 FROM public.program_claim_codes c WHERE c.user_id = p_user AND c.bounced_at IS NOT NULL) THEN
    RETURN 'code_bounced';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE c.global_partner_id = p_global_id) INTO v_mine, v_mine_here
    FROM public.program_claim_codes c WHERE c.user_id = p_user AND c.created_at > v_day;
  SELECT count(*) INTO v_all FROM public.program_claim_codes c WHERE c.created_at > v_day;
  IF v_mine >= 5 OR v_mine_here >= 3 OR v_all >= 1000 OR (v_all >= 300 AND v_mine >= 2)
     OR (SELECT count(*) FROM public.program_claim_codes c WHERE c.email_hash = v_hash AND c.created_at > v_day) >= 3
     OR (v_mine_here = 0 AND (SELECT count(DISTINCT c.user_id) FROM public.program_claim_codes c
                               WHERE c.global_partner_id = p_global_id AND c.created_at > v_day AND c.bounced_at IS NULL) >= 5) THEN
    RETURN 'too_many_codes';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_code_problem(uuid, uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- ===========================================================================
-- 7. Claiming: the portal's calls
-- ===========================================================================

-- The same binding as decide_program_claim_request (20261108150000), with
-- nobody deciding. Returns NULL when the account now manages the listing,
-- or the reason it does not. The request must already record how its person
-- proved an address (verified_by, verified_email). The decision of section 3
-- is taken here, for that address, with the listing locked, so nothing can
-- change between the decision and the binding, and two accounts confirming
-- together cannot both be bound. Another account's waiting request is never
-- declined here: it sends both to ReferralFit. Every binding is reported to
-- ReferralFit staff by email.
CREATE OR REPLACE FUNCTION public.program_claim_bind(p_request_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.program_claim_requests%ROWTYPE;
  v_prev_pub text := coalesce(current_setting('referralfit.seed_publish', true), '');
  v_reason text;
  v_admin record;
BEGIN
  SELECT * INTO r FROM public.program_claim_requests x WHERE x.id = p_request_id AND x.status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'listing_unavailable'; END IF;
  PERFORM 1 FROM public.global_partners g WHERE g.id = r.global_partner_id FOR UPDATE;
  IF r.verified_by = '' THEN RETURN 'no_work_email'; END IF;
  v_reason := public.program_claim_auto_reason(r.global_partner_id, split_part(r.verified_email, '@', 2), r.user_id);
  IF v_reason IS NOT NULL THEN RETURN v_reason; END IF;
  IF EXISTS (SELECT 1 FROM public.center_members m WHERE m.user_id = r.user_id) THEN RETURN 'already_manages'; END IF;
  INSERT INTO public.center_members (user_id, global_partner_id) VALUES (r.user_id, r.global_partner_id);
  UPDATE public.center_claim_codes c SET expires_at = now()
   WHERE c.global_partner_id = r.global_partner_id AND c.claimed_at IS NULL AND c.expires_at > now();
  PERFORM set_config('referralfit.seed_publish', 'on', true);
  UPDATE public.global_partners g SET verified_at = coalesce(g.verified_at, now()) WHERE g.id = r.global_partner_id;
  PERFORM set_config('referralfit.seed_publish', v_prev_pub, true);
  UPDATE public.program_claim_requests x
     SET status = 'approved', decided_by = NULL, decided_at = now(), review_reason = '',
         decision_note = 'Confirmed by email at the program''s own domain.'
   WHERE x.id = r.id;
  PERFORM public.email_enqueue(r.user_id, 'claim_decision', jsonb_build_object('claim_request_id', r.id));
  FOR v_admin IN SELECT a.user_id FROM public.platform_admins a LOOP
    PERFORM public.email_enqueue(v_admin.user_id, 'claim_auto_approved', jsonb_build_object('claim_request_id', r.id));
  END LOOP;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_bind(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ReferralFit's "a program asked" email for this request: held back while a
-- code is out (p_minutes), so a request that confirms itself never reaches
-- ReferralFit, or let go now (0).
CREATE OR REPLACE FUNCTION public.program_claim_hold_admin_email(p_request_id uuid, p_minutes integer)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.email_outbox o SET not_before = now() + make_interval(mins => greatest(coalesce(p_minutes, 0), 0))
   WHERE o.kind = 'claim_request' AND o.data ->> 'claim_request_id' = p_request_id::text
     AND o.sent_at IS NULL AND o.error IS NULL AND o.claimed_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.program_claim_hold_admin_email(uuid, integer) FROM PUBLIC, anon, authenticated, service_role;

-- A request whose person has just proved an address: bind it, or leave it
-- for ReferralFit with the reason and let ReferralFit's email go now.
CREATE OR REPLACE FUNCTION public.program_claim_settle(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reason text := public.program_claim_bind(p_request_id);
BEGIN
  IF v_reason IS NULL THEN
    RETURN jsonb_build_object('outcome', 'approved', 'request_id', p_request_id);
  END IF;
  UPDATE public.program_claim_requests x SET review_reason = v_reason WHERE x.id = p_request_id;
  PERFORM public.program_claim_hold_admin_email(p_request_id, 0);
  RETURN jsonb_build_object('outcome', 'review', 'request_id', p_request_id, 'reason', v_reason);
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_settle(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- A new code for a waiting request, to an address the caller has already
-- checked against section 3 and the limits. The older code stops working,
-- the code's email is queued (the code itself is made with the email), and
-- ReferralFit's email waits half an hour for the code to be entered.
CREATE OR REPLACE FUNCTION public.program_claim_issue_code(p_request_id uuid, p_email text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.program_claim_requests%ROWTYPE;
  v_code uuid;
  v_until timestamptz := now() + interval '30 minutes';
BEGIN
  SELECT * INTO r FROM public.program_claim_requests x WHERE x.id = p_request_id AND x.status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No request is waiting' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.program_claim_codes c SET expires_at = now() WHERE c.request_id = r.id AND c.used_at IS NULL AND c.expires_at > now();
  INSERT INTO public.program_claim_codes (request_id, user_id, global_partner_id, email, email_hash, expires_at)
  VALUES (r.id, r.user_id, r.global_partner_id, p_email, public.program_email_hash(p_email), v_until)
  RETURNING id INTO v_code;
  PERFORM public.email_enqueue(r.user_id, 'program_claim_code', jsonb_build_object('code_id', v_code, 'to', p_email));
  PERFORM public.program_claim_hold_admin_email(r.id, 30);
  UPDATE public.program_claim_requests x SET review_reason = 'code_not_confirmed' WHERE x.id = r.id;
  RETURN jsonb_build_object('outcome', 'code_sent', 'request_id', r.id,
                            'sent_to', public.program_email_masked(p_email), 'expires_at', v_until);
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_issue_code(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- A waiting request tries to confirm itself. First an emailed invitation's
-- link, opened within seven days (it went to one mailbox, so opening it
-- proves that address). The link stands as proof once: for the first account
-- that brings it, and never again after the listing has been claimed, so it
-- cannot be passed on or used again after staff remove a manager. Then a
-- code to p_work_email. A code goes only to an address section 3 accepts for
-- this listing, so this never mails anyone else, and never while the
-- listing's website is one ReferralFit has not checked (website_unconfirmed:
-- the domain is only a practice's or a claimant's word, so the request waits
-- for staff, who can confirm the website, after which a code can go).
-- p_strict: a limit raises instead of sending the request to review.
CREATE OR REPLACE FUNCTION public.program_claim_verify(p_request_id uuid, p_work_email text, p_invite_id uuid, p_strict boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.program_claim_requests%ROWTYPE;
  i public.program_invites%ROWTYPE;
  v_email text := lower(btrim(coalesce(p_work_email, '')));
  v_reason text;
BEGIN
  SELECT * INTO r FROM public.program_claim_requests x WHERE x.id = p_request_id AND x.status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No request is waiting' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO i FROM public.program_invites x
   WHERE x.id = p_invite_id AND x.global_partner_id = r.global_partner_id AND x.channel = 'email' AND x.sent_at IS NOT NULL
     AND x.failed_at IS NULL AND x.claimed_at IS NULL AND (x.proof_used_at IS NULL OR x.proof_user_id = r.user_id)
     AND x.created_at > now() - make_interval(days => public.program_invite_proof_days())
     FOR UPDATE;
  IF FOUND THEN
    v_reason := public.program_claim_auto_reason(r.global_partner_id, i.email_domain, r.user_id);
    IF v_reason IS NULL OR public.program_claim_reason_holds(v_reason) THEN
      UPDATE public.program_invites x SET proof_used_at = coalesce(x.proof_used_at, now()), proof_user_id = r.user_id WHERE x.id = i.id;
      UPDATE public.program_claim_requests x SET verified_by = 'invite_link', verified_email = '@' || i.email_domain WHERE x.id = r.id;
      RETURN public.program_claim_settle(r.id);
    END IF;
  END IF;
  v_reason := public.program_claim_auto_reason(r.global_partner_id, public.program_email_domain(v_email), r.user_id);
  IF v_reason IS NULL OR (public.program_claim_reason_holds(v_reason) AND v_reason <> 'website_unconfirmed') THEN
    v_reason := public.program_claim_code_problem(r.user_id, r.global_partner_id, v_email);
    IF v_reason IS NULL THEN
      RETURN public.program_claim_issue_code(r.id, v_email);
    ELSIF coalesce(p_strict, false) THEN
      RAISE EXCEPTION '%', CASE v_reason WHEN 'address_opted_out' THEN 'We could not send a code to that address. Use another address at your program.'
                                         WHEN 'code_bounced' THEN 'A code sent for this request could not be delivered, so no more codes are sent. ReferralFit will review your request.'
                                         ELSE 'Too many codes were sent today. Try again tomorrow, or wait for ReferralFit to review your request.' END
        USING ERRCODE = '54000';
    END IF;
  ELSIF coalesce(p_strict, false) THEN
    RETURN jsonb_build_object('outcome', 'review', 'request_id', r.id, 'reason', v_reason, 'kept', true);
  END IF;
  UPDATE public.program_claim_requests x SET review_reason = v_reason WHERE x.id = r.id;
  RETURN jsonb_build_object('outcome', 'review', 'request_id', r.id, 'reason', v_reason);
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_verify(uuid, text, uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;

-- Ask to manage a listing and try to confirm it at once. The request itself
-- is request_program_claim (20261108150000), unchanged: its checks, its row
-- and ReferralFit's email. p_invite_token: the link that brought them here.
CREATE OR REPLACE FUNCTION public.start_program_claim(
  p_global_id uuid, p_contact_name text, p_contact_role text, p_contact_phone text, p_note text,
  p_work_email text, p_invite_token text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_invite uuid;
BEGIN
  v_id := public.request_program_claim(p_global_id, p_contact_name, p_contact_role, p_contact_phone, p_note);
  SELECT i.id INTO v_invite FROM public.program_invites i
   WHERE i.id = public.program_invite_for_token(p_invite_token) AND i.global_partner_id = p_global_id;
  IF v_invite IS NOT NULL THEN
    UPDATE public.program_claim_requests x SET invite_id = v_invite WHERE x.id = v_id;
  END IF;
  RETURN public.program_claim_verify(v_id, p_work_email, v_invite, false);
END
$$;
REVOKE ALL ON FUNCTION public.start_program_claim(uuid, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_program_claim(uuid, text, text, text, text, text, text) TO authenticated;

-- A new code for the caller's waiting request, to the same or another
-- address at the program. At most one a minute.
CREATE OR REPLACE FUNCTION public.program_claim_send_code(p_work_email text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
  END IF;
  SELECT r.id INTO v_id FROM public.program_claim_requests r WHERE r.user_id = v_user AND r.status = 'pending' FOR UPDATE;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'No request is waiting' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.program_claim_codes c WHERE c.request_id = v_id AND c.created_at > now() - interval '60 seconds') THEN
    RAISE EXCEPTION 'A code was just sent. Wait a minute, then try again.' USING ERRCODE = '54000';
  END IF;
  RETURN public.program_claim_verify(v_id, p_work_email, NULL, true);
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_send_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.program_claim_send_code(text) TO authenticated;

-- Enter the code. A wrong code is counted and answered, never raised, so
-- the count is kept. Five tries per code.
CREATE OR REPLACE FUNCTION public.program_claim_check_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  r public.program_claim_requests%ROWTYPE;
  c public.program_claim_codes%ROWTYPE;
  v_digits text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO r FROM public.program_claim_requests x WHERE x.user_id = v_user AND x.status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No request is waiting' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO c FROM public.program_claim_codes x
   WHERE x.request_id = r.id AND x.used_at IS NULL ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND OR c.expires_at <= now() THEN
    RETURN jsonb_build_object('outcome', 'expired');
  END IF;
  IF c.attempts >= 5 THEN
    RETURN jsonb_build_object('outcome', 'locked');
  END IF;
  IF c.code_hash IS NULL OR length(v_digits) <> 8
     OR c.code_hash <> extensions.digest(c.id::text || ':' || v_digits, 'sha256') THEN
    UPDATE public.program_claim_codes x SET attempts = x.attempts + 1 WHERE x.id = c.id;
    RETURN jsonb_build_object('outcome', CASE WHEN c.attempts + 1 >= 5 THEN 'locked' ELSE 'wrong' END,
                              'tries_left', greatest(4 - c.attempts, 0));
  END IF;
  UPDATE public.program_claim_codes x SET used_at = now() WHERE x.id = c.id;
  UPDATE public.program_claim_requests x SET verified_email = c.email, verified_by = 'code' WHERE x.id = r.id;
  RETURN public.program_claim_settle(r.id);
END
$$;
REVOKE ALL ON FUNCTION public.program_claim_check_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.program_claim_check_code(text) TO authenticated;

-- The caller's latest request with where its confirmation stands, for the
-- portal after a reload. NULL when there is none.
CREATE OR REPLACE FUNCTION public.my_program_claim_progress()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
           'id', r.id, 'listing_id', r.global_partner_id, 'listing_name', public.listing_display_name(r.global_partner_id),
           'status', r.status, 'decision_note', r.decision_note, 'created_at', r.created_at,
           'review_reason', r.review_reason, 'email_confirmed', r.verified_by <> '',
           'code', (SELECT jsonb_build_object('sent_to', public.program_email_masked(c.email), 'expires_at', c.expires_at,
                                              'tries_left', greatest(5 - c.attempts, 0))
                      FROM public.program_claim_codes c
                     WHERE c.request_id = r.id AND c.used_at IS NULL AND c.expires_at > now() AND r.status = 'pending'
                     ORDER BY c.created_at DESC LIMIT 1))
    FROM public.program_claim_requests r
   WHERE r.user_id = auth.uid()
   ORDER BY r.created_at DESC
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.my_program_claim_progress() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_program_claim_progress() TO authenticated;

-- ReferralFit's queue (20261108150000) with why each request needs a person,
-- how an address was proved (if one was), the practice that invited the
-- program (if one did), and where the listing's website and its automatic
-- claims stand. The account's sign-in email is shown for contact only: it is
-- not confirmed and is never compared with the website here. New columns, so
-- DROP and CREATE.
DROP FUNCTION IF EXISTS public.list_program_claim_requests();
CREATE OR REPLACE FUNCTION public.list_program_claim_requests()
RETURNS TABLE (
  id uuid, global_partner_id uuid, listing_name text, city text, state text, website text, listing_phone text,
  listing_claimed boolean, requester_email text, contact_name text, contact_role text,
  contact_phone text, note text, created_at timestamptz,
  review_reason text, review_label text, verified_email text, verified_by text, invited_by text,
  website_unconfirmed boolean, auto_claims_off boolean,
  -- Kept for the App Store builds 1.2 and 1.4.0, whose queue reads it. Always
  -- false: an unconfirmed sign-in email is never vouched for, so those builds
  -- show "check first" on every request.
  email_matches_website boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform admins can review claim requests' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT r.id, r.global_partner_id, public.listing_display_name(g.id), g.city, g.state, g.website, g.phone,
         public.global_listing_is_claimed(g.id), u.email::text,
         r.contact_name, r.contact_role, r.contact_phone, r.note, r.created_at,
         r.review_reason, public.program_claim_reason_label(r.review_reason), r.verified_email, r.verified_by,
         (SELECT public.program_invite_practice_name(i.org_id) FROM public.program_invites i WHERE i.id = r.invite_id),
         public.directory_website_domain(g.website) <> '' AND NOT public.program_listing_website_trusted(g.id),
         public.program_listing_auto_claims_off(g.id),
         false
    FROM public.program_claim_requests r
    JOIN public.global_partners g ON g.id = r.global_partner_id
    JOIN auth.users u ON u.id = r.user_id
   WHERE r.status = 'pending'
   ORDER BY r.created_at;
END
$$;
REVOKE ALL ON FUNCTION public.list_program_claim_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_program_claim_requests() TO authenticated;

-- ===========================================================================
-- 8. The emails (on the outbox from 20261108120000)
-- ===========================================================================

ALTER TABLE public.email_outbox DROP CONSTRAINT IF EXISTS email_outbox_kind_check;
ALTER TABLE public.email_outbox ADD CONSTRAINT email_outbox_kind_check
  CHECK (kind IN ('placement_response', 'daily_summary', 'bed_reminder', 'claim_request', 'claim_decision',
                  'family_assessment_invite', 'family_assessment_submitted', 'family_assessment_urgent',
                  'program_invite', 'program_claim_code', 'claim_auto_approved'));

-- Same as 20261109140000 plus the two program emails and the notice to
-- staff of an automatic approval. Each program email is asked for by a
-- person acting (a practice inviting, a program asking for a code), and the
-- address it goes to has its own opt-out (section 4).
CREATE OR REPLACE FUNCTION public.email_wanted(p_user_id uuid, p_kind text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE p_kind
           WHEN 'placement_response' THEN coalesce((SELECT placement_response FROM public.email_preferences WHERE user_id = p_user_id), true)
           WHEN 'daily_summary' THEN coalesce((SELECT daily_summary FROM public.email_preferences WHERE user_id = p_user_id), false)
           WHEN 'bed_reminder' THEN coalesce((SELECT bed_reminder FROM public.email_preferences WHERE user_id = p_user_id), true)
           WHEN 'claim_request' THEN true
           WHEN 'claim_decision' THEN true
           WHEN 'claim_auto_approved' THEN true
           WHEN 'family_assessment_invite' THEN true
           WHEN 'family_assessment_submitted' THEN true
           WHEN 'family_assessment_urgent' THEN true
           WHEN 'program_invite' THEN true
           WHEN 'program_claim_code' THEN true
           ELSE false END
$$;
REVOKE ALL ON FUNCTION public.email_wanted(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- Why a program email should no longer go out, or NULL. An invitation: the
-- listing must still be live and unclaimed, the practitioner still in the
-- practice, and the address the one the invitation was made for and still
-- one ReferralFit emails for this listing. A code: still unused and in time.
-- Neither goes to an address that opted out, and no invitation goes for a
-- listing whose program asked not to be emailed.
CREATE OR REPLACE FUNCTION public.program_mail_problem(p_kind text, p_user_id uuid, p_data jsonb)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_to text := lower(btrim(coalesce(p_data ->> 'to', '')));
  v_id text := coalesce(p_data ->> CASE WHEN p_kind = 'program_invite' THEN 'invite_id' ELSE 'code_id' END, '');
  i public.program_invites%ROWTYPE;
  c public.program_claim_codes%ROWTYPE;
BEGIN
  IF v_to = '' OR v_id !~ '^[0-9a-f-]{36}$' THEN RETURN 'not_open'; END IF;
  IF public.program_email_suppressed(public.program_email_hash(v_to)) THEN RETURN 'suppressed'; END IF;
  IF p_kind = 'program_invite' THEN
    SELECT * INTO i FROM public.program_invites x WHERE x.id = v_id::uuid;
    IF NOT FOUND OR i.expires_at <= now() OR i.email_hash IS DISTINCT FROM public.program_email_hash(v_to)
       OR public.program_invite_listing_state(i.global_partner_id) <> 'unclaimed'
       OR NOT coalesce(public.program_invite_address_ok(i.global_partner_id, v_to), false) THEN
      RETURN 'not_open';
    END IF;
    IF public.program_listing_invites_off(i.global_partner_id) THEN RETURN 'suppressed'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = i.org_id AND m.user_id = p_user_id) THEN
      RETURN 'not_member';
    END IF;
  ELSE
    SELECT * INTO c FROM public.program_claim_codes x WHERE x.id = v_id::uuid;
    IF NOT FOUND OR c.used_at IS NOT NULL OR c.expires_at <= now() OR c.email <> v_to
       OR NOT EXISTS (SELECT 1 FROM public.program_claim_requests r WHERE r.id = c.request_id AND r.status = 'pending') THEN
      RETURN 'not_open';
    END IF;
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.program_mail_problem(text, uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- What a program email says, made once. The invitation's link and the code
-- are made here, so neither waits in the outbox, and each email gets its own
-- "do not email me again" token, which remembers the listing it was about.
CREATE OR REPLACE FUNCTION public.program_mail_data(p_kind text, p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash bytea := public.program_email_hash(p_data ->> 'to');
  v_token text := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  v_bytes bytea := extensions.gen_random_bytes(4);
  v_code text;
  i public.program_invites%ROWTYPE;
  c public.program_claim_codes%ROWTYPE;
BEGIN
  IF p_kind = 'program_invite' THEN
    UPDATE public.program_invites x SET token_hash = extensions.digest(v_token, 'sha256')
     WHERE x.id = (p_data ->> 'invite_id')::uuid RETURNING * INTO i;
    RETURN jsonb_build_object('link_token', v_token, 'stop_token', public.program_email_new_stop_token(v_hash, i.global_partner_id),
                              'expires_at', i.expires_at,
                              'practice_name', public.program_invite_practice_name(i.org_id),
                              'listing_name', public.listing_display_name(i.global_partner_id));
  END IF;
  v_code := lpad((((get_byte(v_bytes, 0)::bigint * 16777216) + (get_byte(v_bytes, 1) * 65536) + (get_byte(v_bytes, 2) * 256)
                   + get_byte(v_bytes, 3)) % 100000000)::text, 8, '0');
  UPDATE public.program_claim_codes x SET code_hash = extensions.digest(x.id::text || ':' || v_code, 'sha256')
   WHERE x.id = (p_data ->> 'code_id')::uuid RETURNING * INTO c;
  RETURN jsonb_build_object('code', v_code, 'stop_token', public.program_email_new_stop_token(v_hash, c.global_partner_id),
                            'expires_at', c.expires_at, 'listing_name', public.listing_display_name(c.global_partner_id));
END
$$;
REVOKE ALL ON FUNCTION public.program_mail_data(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- A program email that is sent, or never will be: the address, the link,
-- the code and the opt-out token leave the row, and the invitation records
-- whether it went and, if it did not, why.
CREATE OR REPLACE FUNCTION public.email_outbox_program_mail()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.kind IN ('program_invite', 'program_claim_code') AND (NEW.sent_at IS NOT NULL OR NEW.error IS NOT NULL) THEN
    IF NEW.kind = 'program_invite' AND OLD.sent_at IS NULL AND OLD.error IS NULL
       AND coalesce(NEW.data ->> 'invite_id', '') ~ '^[0-9a-f-]{36}$' THEN
      UPDATE public.program_invites i
         SET sent_at = CASE WHEN NEW.sent_at IS NOT NULL THEN now() ELSE i.sent_at END,
             failed_at = CASE WHEN NEW.sent_at IS NULL THEN now() ELSE i.failed_at END,
             failure = CASE WHEN NEW.sent_at IS NULL THEN left(coalesce(NEW.error, ''), 60) ELSE i.failure END
       WHERE i.id = (NEW.data ->> 'invite_id')::uuid;
    END IF;
    NEW.data := NEW.data - 'link_token' - 'stop_token' - 'code' - 'to';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.email_outbox_program_mail() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS email_outbox_program_mail ON public.email_outbox;
CREATE TRIGGER email_outbox_program_mail BEFORE UPDATE ON public.email_outbox
  FOR EACH ROW EXECUTE FUNCTION public.email_outbox_program_mail();

-- Same as 20261108150000, without the comparison of the account's sign-in
-- email with the website (that email is not confirmed, so it says nothing).
-- For ReferralFit's "a program asked" email: why the request needs a person,
-- how an address was proved, and whether ReferralFit stands behind the
-- website. And the notice of an automatic approval: the listing, how the
-- address was proved, and that address's domain only.
CREATE OR REPLACE FUNCTION public.email_claim_details(p_kind text, p_data jsonb)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
           WHEN p_kind = 'claim_request' AND r.status = 'pending' THEN
             jsonb_build_object('listing_name', public.listing_display_name(g.id), 'city', g.city, 'state', g.state,
                                'waiting', (SELECT count(*) FROM public.program_claim_requests w WHERE w.status = 'pending'),
                                'review', public.program_claim_reason_label(r.review_reason),
                                'email_confirmed', r.verified_by <> '', 'verified_by', r.verified_by,
                                'website_unconfirmed', NOT public.program_listing_website_trusted(g.id))
           WHEN p_kind = 'claim_decision' AND r.status IN ('approved', 'declined') THEN
             jsonb_build_object('listing_name', public.listing_display_name(g.id), 'approved', r.status = 'approved',
                                'decision_note', r.decision_note)
           WHEN p_kind = 'claim_auto_approved' AND r.status = 'approved' AND r.decided_by IS NULL AND r.verified_by <> '' THEN
             jsonb_build_object('listing_name', public.listing_display_name(g.id), 'city', g.city, 'state', g.state,
                                'verified_by', r.verified_by, 'proved_domain', split_part(r.verified_email, '@', 2))
         END
    FROM public.program_claim_requests r
    JOIN public.global_partners g ON g.id = r.global_partner_id
   WHERE r.id = (p_data ->> 'claim_request_id')::uuid
$$;
REVOKE ALL ON FUNCTION public.email_claim_details(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- Same as 20261109140000 plus the two program emails and the notice to
-- staff of an automatic approval.
CREATE OR REPLACE FUNCTION public.email_prepare_problem(o public.email_outbox)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req record;
BEGIN
  IF NOT public.email_wanted(o.user_id, o.kind) THEN RETURN 'unsubscribed'; END IF;
  IF o.kind = 'placement_response' THEN
    SELECT r.status, r.org_id INTO v_req FROM public.placement_requests r WHERE r.id = (o.data ->> 'placement_request_id')::uuid;
    IF NOT FOUND OR v_req.status <> 'open' THEN RETURN 'request_closed'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = v_req.org_id AND m.user_id = o.user_id) THEN
      RETURN 'not_member';
    END IF;
  ELSIF o.kind = 'daily_summary' THEN
    IF o.created_at < now() - interval '3 hours' THEN RETURN 'expired'; END IF;
  ELSIF o.kind = 'bed_reminder' THEN
    IF NOT public.bed_reminder_eligible(o.user_id, (o.data ->> 'global_partner_id')::uuid) THEN RETURN 'not_eligible'; END IF;
  ELSIF o.kind IN ('claim_request', 'claim_decision', 'claim_auto_approved') THEN
    IF public.email_claim_details(o.kind, o.data) IS NULL THEN RETURN 'not_pending'; END IF;
    IF o.kind <> 'claim_decision' AND NOT EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.user_id = o.user_id) THEN
      RETURN 'not_admin';
    END IF;
  ELSIF o.kind IN ('family_assessment_invite', 'family_assessment_submitted', 'family_assessment_urgent') THEN
    IF public.email_family_assessment_details(o.kind, o.data, '') IS NULL THEN RETURN 'not_open'; END IF;
    -- An invite prepared before, and retried: its link must still work.
    IF o.kind = 'family_assessment_invite' AND coalesce((o.data ->> 'prepared')::boolean, false)
       AND public.family_assessment_for_token(o.data ->> 'link_token') IS DISTINCT FROM (o.data ->> 'assessment_id')::uuid THEN
      RETURN 'link_retired';
    END IF;
  ELSIF o.kind IN ('program_invite', 'program_claim_code') THEN
    RETURN public.program_mail_problem(o.kind, o.user_id, o.data);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.email_prepare_problem(public.email_outbox) FROM PUBLIC, anon, authenticated, service_role;

-- Same as 20261109140000 plus the two program emails and the notice to
-- staff of an automatic approval.
CREATE OR REPLACE FUNCTION public.email_prepare_data(o public.email_outbox)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_data jsonb := o.data;
  v_details jsonb;
BEGIN
  IF o.kind = 'placement_response' THEN
    SELECT v_data || jsonb_build_object('asked', count(*),
             'answered', count(*) FILTER (WHERE x.status IN ('responded', 'declined')))
      INTO v_data
      FROM public.placement_request_recipients x WHERE x.request_id = (o.data ->> 'placement_request_id')::uuid;
  ELSIF o.kind = 'bed_reminder' THEN
    SELECT v_data || jsonb_build_object(
             'listing_name', public.listing_display_name(g.id), 'beds_male', g.beds_male, 'beds_female', g.beds_female,
             'beds_updated_at', g.beds_updated_at, 'link_token', public.mint_bed_link(o.user_id, g.id))
      INTO v_data
      FROM public.global_partners g WHERE g.id = (o.data ->> 'global_partner_id')::uuid;
  ELSIF o.kind IN ('claim_request', 'claim_decision', 'claim_auto_approved') THEN
    v_data := v_data || coalesce(public.email_claim_details(o.kind, o.data), '{}'::jsonb);
  ELSIF o.kind IN ('program_invite', 'program_claim_code') THEN
    v_data := v_data || public.program_mail_data(o.kind, o.data);
  ELSIF o.kind IN ('family_assessment_invite', 'family_assessment_submitted', 'family_assessment_urgent') THEN
    -- Held while the invite's link is made, so a corrected address sent at
    -- the same moment cannot slip between the check and the new link.
    IF o.kind = 'family_assessment_invite' AND coalesce(o.data ->> 'assessment_id', '') ~ '^[0-9a-f-]{36}$' THEN
      PERFORM 1 FROM public.family_assessments x WHERE x.id = (o.data ->> 'assessment_id')::uuid FOR UPDATE;
    END IF;
    v_details := public.email_family_assessment_details(o.kind, o.data,
                   (SELECT coalesce(u.email, '') FROM auth.users u WHERE u.id = o.user_id));
    v_data := v_data || coalesce(v_details -> 'data', '{}'::jsonb)
                     || jsonb_build_object('to', coalesce(v_details ->> 'to', ''));
    IF o.kind = 'family_assessment_invite' AND v_details IS NOT NULL THEN
      v_data := v_data || jsonb_build_object('link_token',
                  public.family_assessment_new_link((o.data ->> 'assessment_id')::uuid, o.user_id));
    END IF;
  END IF;
  RETURN v_data || jsonb_build_object('prepared', true, 'prepared_at', now());
END
$$;
REVOKE ALL ON FUNCTION public.email_prepare_data(public.email_outbox) FROM PUBLIC, anon, authenticated, service_role;

-- Same as 20261109140000, except that the two program emails also go to the
-- address in the row ('to'), not to the account that asked for them.
CREATE OR REPLACE FUNCTION public.email_outbox_prepare(p_id uuid)
RETURNS TABLE (id uuid, kind text, email text, data jsonb, unsubscribe_token text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o public.email_outbox%ROWTYPE;
  v_email text;
  v_fail text;
  v_data jsonb;
  v_pref public.email_preferences%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.email_outbox x WHERE x.id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = o.user_id;
  v_fail := CASE WHEN coalesce(btrim(v_email), '') = '' THEN 'no_email' ELSE public.email_prepare_problem(o) END;
  IF v_fail IS NOT NULL THEN
    UPDATE public.email_outbox x SET error = v_fail, data = x.data - 'link_token' WHERE x.id = p_id;
    RETURN;
  END IF;
  IF coalesce((o.data ->> 'prepared')::boolean, false) THEN
    v_data := o.data;
  ELSE
    v_data := public.email_prepare_data(o);
    UPDATE public.email_outbox x SET data = v_data WHERE x.id = p_id;
  END IF;
  IF o.kind IN ('family_assessment_invite', 'program_invite', 'program_claim_code') THEN
    v_email := v_data ->> 'to';
    IF coalesce(btrim(v_email), '') = '' THEN
      UPDATE public.email_outbox x SET error = 'no_email', data = x.data - 'link_token' WHERE x.id = p_id;
      RETURN;
    END IF;
  END IF;
  v_pref := public.email_preferences_row(o.user_id);
  RETURN QUERY SELECT o.id, o.kind, v_email, v_data, v_pref.unsubscribe_token;
END
$$;
REVOKE ALL ON FUNCTION public.email_outbox_prepare(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Resend told the email-dispatch function that a program email bounced for
-- good, or was marked as spam: that address is never emailed again. Only
-- for an email this feature sent, and only for the address it went to. A
-- spam complaint about an invitation also ends invitation emails for that
-- listing, from any practice. A code's bounce or complaint also ends codes
-- for the account that asked for it.
CREATE OR REPLACE FUNCTION public.program_email_bounced(p_provider_id text, p_email text, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o public.email_outbox%ROWTYPE;
  v_hash bytea := public.program_email_hash(p_email);
  v_why text := CASE WHEN p_reason = 'complained' THEN 'complained' ELSE 'bounced' END;
  v_listing uuid;
  v_known boolean;
BEGIN
  IF coalesce(p_provider_id, '') = '' OR public.program_email_domain(p_email) = '' THEN RETURN false; END IF;
  SELECT * INTO o FROM public.email_outbox x
   WHERE x.provider_id = p_provider_id AND x.kind IN ('program_invite', 'program_claim_code') LIMIT 1;
  IF NOT FOUND THEN RETURN false; END IF;
  IF o.kind = 'program_invite' THEN
    UPDATE public.program_invites i SET failed_at = now(), failure = v_why
     WHERE i.id::text = o.data ->> 'invite_id' AND i.email_hash = v_hash
    RETURNING i.global_partner_id INTO v_listing;
    v_known := FOUND;
  ELSE
    -- The account that asked for it gets no more codes (program_claim_code_problem).
    UPDATE public.program_claim_codes c SET bounced_at = coalesce(c.bounced_at, now())
     WHERE c.id::text = o.data ->> 'code_id' AND c.email_hash = v_hash;
    v_known := FOUND;
  END IF;
  IF NOT v_known THEN RETURN false; END IF;
  INSERT INTO public.program_email_suppressions (email_hash, reason) VALUES (v_hash, v_why)
  ON CONFLICT (email_hash) DO NOTHING;
  IF v_why = 'complained' THEN PERFORM public.program_listing_stop_invites(v_listing); END IF;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.program_email_bounced(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.program_email_bounced(text, text, text) TO service_role;

-- Daily: codes a month old, invitations and opt-out tokens long past use.
-- Opt-outs themselves are kept for good.
CREATE OR REPLACE FUNCTION public.program_invites_prune()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM public.program_claim_codes c WHERE c.created_at < now() - interval '30 days';
  DELETE FROM public.program_email_stop_tokens t WHERE t.created_at < now() - interval '2 years';
  DELETE FROM public.program_invites i WHERE i.expires_at < now() - interval '180 days';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;
REVOKE ALL ON FUNCTION public.program_invites_prune() FROM PUBLIC, anon, authenticated, service_role;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'referralfit-program-invites-prune-daily') THEN
      PERFORM cron.unschedule('referralfit-program-invites-prune-daily');
    END IF;
    PERFORM cron.schedule('referralfit-program-invites-prune-daily', '40 3 * * *', 'SELECT public.program_invites_prune()');
  END IF;
END
$do$;

-- ===========================================================================
-- 9. Staff actions (platform admins, from Workspace > Program claim requests)
-- ===========================================================================

-- "Website confirmed": a platform admin opened the website on a listing and
-- says it is the program's own. This is the only thing that lets a website
-- someone outside ReferralFit set approve a claim. p_website is the website
-- the admin looked at: if the listing's has changed since, nothing is
-- confirmed. Waiting requests held for this reason are not approved here:
-- they say the website is now confirmed, and staff approve them.
CREATE OR REPLACE FUNCTION public.confirm_listing_website(p_global_id uuid, p_website text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_website text;
BEGIN
  IF v_admin IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform admins can confirm a listing''s website' USING ERRCODE = '42501';
  END IF;
  SELECT g.website INTO v_website FROM public.global_partners g WHERE g.id = p_global_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Directory listing not found' USING ERRCODE = 'P0002';
  END IF;
  IF public.directory_website_domain(v_website) = '' THEN
    RAISE EXCEPTION 'This listing has no website to confirm' USING ERRCODE = '22023';
  END IF;
  IF public.directory_website_domain(v_website) <> public.directory_website_domain(p_website) THEN
    RAISE EXCEPTION 'The website on this listing changed. Open the listing again and look at the new one.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.listing_website_changes (global_partner_id, changed_at, by_staff, changed_by, confirmed_at, confirmed_by)
  VALUES (p_global_id, now(), true, v_admin, now(), v_admin)
  ON CONFLICT (global_partner_id) DO UPDATE SET confirmed_at = excluded.confirmed_at, confirmed_by = excluded.confirmed_by;
  UPDATE public.program_claim_requests r SET review_reason = 'website_confirmed'
   WHERE r.global_partner_id = p_global_id AND r.status = 'pending' AND r.review_reason = 'website_unconfirmed';
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.confirm_listing_website(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_listing_website(uuid, text) TO authenticated;

-- Automatic claims for one listing, off or on. Off: every claim of it waits
-- for staff, whatever is proved. Only staff turn it back on.
CREATE OR REPLACE FUNCTION public.set_listing_auto_claims(p_global_id uuid, p_allowed boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_on boolean := coalesce(p_allowed, false);
BEGIN
  IF v_admin IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform admins can change automatic claims' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.global_partners g WHERE g.id = p_global_id) THEN
    RAISE EXCEPTION 'Directory listing not found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.program_listing_controls (global_partner_id, auto_claims_off_at, auto_claims_off_by)
  VALUES (p_global_id, CASE WHEN v_on THEN NULL ELSE now() END, CASE WHEN v_on THEN NULL ELSE v_admin END)
  ON CONFLICT (global_partner_id) DO UPDATE
    SET auto_claims_off_at = excluded.auto_claims_off_at, auto_claims_off_by = excluded.auto_claims_off_by;
  RETURN v_on;
END
$$;
REVOKE ALL ON FUNCTION public.set_listing_auto_claims(uuid, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_listing_auto_claims(uuid, boolean) TO authenticated;

-- "Remove this manager": undo a claim that should not have happened. The
-- program accounts that manage the listing lose it, their approved requests
-- read declined with the words given (they are emailed), and automatic
-- claims for the listing go off, so the same account, or another with the
-- same proof, cannot claim it again without staff. The listing keeps what
-- the removed account wrote on it: check it. Returns how many were removed.
CREATE OR REPLACE FUNCTION public.remove_program_manager(p_global_id uuid, p_words text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_words text := coalesce(nullif(left(btrim(coalesce(p_words, '')), 500), ''),
    'ReferralFit removed this account from the listing while it checks who manages it. Reply to this email if that is wrong.');
  v_user uuid;
  v_request uuid;
  v_count integer := 0;
BEGIN
  IF v_admin IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform admins can remove a listing''s manager' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.global_partners g WHERE g.id = p_global_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Directory listing not found' USING ERRCODE = 'P0002';
  END IF;
  FOR v_user IN DELETE FROM public.center_members m WHERE m.global_partner_id = p_global_id RETURNING m.user_id LOOP
    v_count := v_count + 1;
    FOR v_request IN UPDATE public.program_claim_requests r
                        SET status = 'declined', decided_by = v_admin, decided_at = now(), decision_note = v_words
                      WHERE r.user_id = v_user AND r.global_partner_id = p_global_id AND r.status = 'approved'
                     RETURNING r.id LOOP
      PERFORM public.email_enqueue(v_user, 'claim_decision', jsonb_build_object('claim_request_id', v_request));
    END LOOP;
  END LOOP;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'No program account manages this listing' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.program_listing_controls (global_partner_id, auto_claims_off_at, auto_claims_off_by)
  VALUES (p_global_id, now(), v_admin)
  ON CONFLICT (global_partner_id) DO UPDATE
    SET auto_claims_off_at = excluded.auto_claims_off_at, auto_claims_off_by = excluded.auto_claims_off_by;
  RETURN v_count;
END
$$;
REVOKE ALL ON FUNCTION public.remove_program_manager(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.remove_program_manager(uuid, text) TO authenticated;

-- What staff look at beside the waiting requests: 'auto_approved', every
-- claim approved without them in the last 90 days that still stands (how it
-- was proved, the proved address's domain, and the account's sign-in email,
-- which is not confirmed), and 'auto_off', every listing whose automatic
-- claims are off. Newest first.
CREATE OR REPLACE FUNCTION public.list_program_claim_activity()
RETURNS TABLE (
  kind text, global_partner_id uuid, listing_name text, city text, state text, website text, listing_phone text,
  happened_at timestamptz, verified_by text, proved_domain text, account_email text, still_managed boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform admins can review claims' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT 'auto_approved'::text, g.id, public.listing_display_name(g.id), g.city, g.state, g.website, g.phone,
         r.decided_at, r.verified_by, split_part(r.verified_email, '@', 2), u.email::text,
         EXISTS (SELECT 1 FROM public.center_members m WHERE m.user_id = r.user_id AND m.global_partner_id = g.id)
    FROM public.program_claim_requests r
    JOIN public.global_partners g ON g.id = r.global_partner_id
    JOIN auth.users u ON u.id = r.user_id
   WHERE r.status = 'approved' AND r.decided_by IS NULL AND r.verified_by <> '' AND r.decided_at > now() - interval '90 days'
  UNION ALL
  SELECT 'auto_off'::text, g.id, public.listing_display_name(g.id), g.city, g.state, g.website, g.phone,
         c.auto_claims_off_at, ''::text, ''::text, ''::text, public.global_listing_is_claimed(g.id)
    FROM public.program_listing_controls c
    JOIN public.global_partners g ON g.id = c.global_partner_id
   WHERE c.auto_claims_off_at IS NOT NULL
   ORDER BY 8 DESC;
END
$$;
REVOKE ALL ON FUNCTION public.list_program_claim_activity() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_program_claim_activity() TO authenticated;

-- ===========================================================================
-- 10. A workspace claim never lands on a listing a program account manages
-- ===========================================================================

-- Same as 20261024120000, except that a listing a program account already
-- manages (center_members) is never also handed to a workspace: reject the
-- claim, or remove the manager first. Same signature and grants.
CREATE OR REPLACE FUNCTION public.approve_center_claim_request(p_request_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.center_claim_requests%ROWTYPE;
  v_owner uuid;
  v_merged uuid;
  v_prev_pub text := coalesce(current_setting('referralfit.seed_publish', true), '');
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Platform admin required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_req FROM public.center_claim_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Claim request not found' USING ERRCODE = 'P0002'; END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Claim request was already %', v_req.status USING ERRCODE = '22023';
  END IF;
  SELECT owner_org_id, merged_into INTO v_owner, v_merged FROM public.global_partners WHERE id = v_req.global_partner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Directory listing not found' USING ERRCODE = 'P0002'; END IF;
  IF v_merged IS NOT NULL THEN
    RAISE EXCEPTION 'This listing was merged into another; reject the claim instead' USING ERRCODE = '22023';
  END IF;
  IF v_owner IS NOT NULL AND v_owner <> v_req.org_id THEN
    RAISE EXCEPTION 'Directory listing is owned by another workspace' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.center_members m WHERE m.global_partner_id = v_req.global_partner_id) THEN
    RAISE EXCEPTION 'A program account already manages this listing; reject the claim instead' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.global_partners WHERE owner_org_id = v_req.org_id AND id <> v_req.global_partner_id) THEN
    RAISE EXCEPTION 'That workspace already owns a different listing' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('referralfit.seed_publish', 'on', true);
  UPDATE public.global_partners
     SET owner_org_id = v_req.org_id,
         status = 'active',
         verified_at = now()
   WHERE id = v_req.global_partner_id;
  PERFORM set_config('referralfit.seed_publish', v_prev_pub, true);

  UPDATE public.center_claim_requests
     SET status = 'approved', resolved_at = now(), resolved_by = auth.uid()
   WHERE id = v_req.id;
  RETURN v_req.global_partner_id;
END
$$;
REVOKE ALL ON FUNCTION public.approve_center_claim_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_center_claim_request(uuid) TO authenticated;

COMMIT;
