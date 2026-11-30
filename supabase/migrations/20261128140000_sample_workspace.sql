-- ReferralFit: a sample workspace for new accounts.
--
-- A practice that signs up in the app opens to a few fictional cases,
-- partner programs, follow-ups, a referral with an outcome, a saved match
-- and one family's benefits, each marked as sample, so the app is seen
-- working in the first minute. One call (remove_sample_data) removes them.
--
-- The marker: is_sample on the five root tables (partners, cases, referrals,
-- match_profiles, follow_ups). Everything else is a child of one of those
-- and is sample when its parent is: touches and credentials (partner),
-- contacts, timeline, stage history, benefits, benefits checks and
-- assessments (case), placement decisions (match).
--
-- Rules the database keeps, whatever the app sends:
--   1. Only seed_sample_workspace makes a sample row with no sample parent.
--      A row created under a sample parent is sample too (a note on a sample
--      case, a follow-up for a sample program).
--   2. is_sample never changes after insert, and a sample row never changes
--      workspace.
--   3. A sample row and a real row are never linked to each other.
--   4. A sample program is never linked to a Directory listing.
--   5. Nothing is sent for a sample row: no placement request, answer link,
--      handoff link, family assessment, program referral, file or contract
--      link, push or email.
--   6. Sample rows are left out of benchmarks, the established-workspace
--      test (so the network statistics), speed to lead, the morning summary
--      and the overdue push.
--
--   7. Sample rows are given only to a client that says it can show them
--      (the request header x-referralfit-samples: 1). To every other client
--      they are not there: not read, not changed, not deleted.
--
-- Who is seeded: a sign-up that asks for it. The Create account form of a
-- build that has the sample workspace UI sends sample_workspace: 1 with the
-- practice name, and only a sign-up with both is seeded. Not seeded: a
-- sign-up from an older build (it sends no marker and has no badge or Remove
-- button to show), a user made in the Supabase dashboard (the App Review
-- demo account), a Center Portal sign-up and every existing workspace. So
-- this migration can go live before the new build reaches anyone.
--
-- Who sees them: a seeded workspace opened in a build that has the sample
-- workspace UI. That build sends the header with every request (section 8).
-- The same workspace opened in an older build, by its owner or by a
-- teammate, is empty of sample rows, as if they had been removed.
--
-- Re-creates eight existing functions with one change each (see section 7).
-- Additive and re-runnable. Transit-safe: ASCII only, no backslashes, every
-- statement under 3,700 characters.

BEGIN;

-- ===========================================================================
-- 1. The marker
-- ===========================================================================

ALTER TABLE public.partners       ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;
ALTER TABLE public.cases          ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;
ALTER TABLE public.referrals      ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;
ALTER TABLE public.match_profiles ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;
ALTER TABLE public.follow_ups     ADD COLUMN IF NOT EXISTS is_sample boolean NOT NULL DEFAULT false;

-- When the workspace was given its sample rows, and when they were removed.
-- Clients can read these and cannot write them (orgs is read-only to clients
-- except its name and first-call target).
ALTER TABLE public.orgs ADD COLUMN IF NOT EXISTS sample_seeded_at timestamptz;
ALTER TABLE public.orgs ADD COLUMN IF NOT EXISTS sample_removed_at timestamptz;

CREATE INDEX IF NOT EXISTS partners_sample_idx       ON public.partners (org_id)       WHERE is_sample;
CREATE INDEX IF NOT EXISTS cases_sample_idx          ON public.cases (org_id)          WHERE is_sample;
CREATE INDEX IF NOT EXISTS referrals_sample_idx      ON public.referrals (org_id)      WHERE is_sample;
CREATE INDEX IF NOT EXISTS match_profiles_sample_idx ON public.match_profiles (org_id) WHERE is_sample;
CREATE INDEX IF NOT EXISTS follow_ups_sample_idx     ON public.follow_ups (org_id)     WHERE is_sample;

-- Is this root row sample? NULL when there is no such row (yet).
CREATE OR REPLACE FUNCTION public.sample_row_is(p_table text, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is boolean;
BEGIN
  IF p_id IS NULL THEN RETURN NULL; END IF;
  IF p_table = 'cases' THEN
    SELECT c.is_sample INTO v_is FROM public.cases c WHERE c.id = p_id;
  ELSIF p_table = 'partners' THEN
    SELECT p.is_sample INTO v_is FROM public.partners p WHERE p.id = p_id;
  ELSIF p_table = 'referrals' THEN
    SELECT r.is_sample INTO v_is FROM public.referrals r WHERE r.id = p_id;
  ELSIF p_table = 'match_profiles' THEN
    SELECT m.is_sample INTO v_is FROM public.match_profiles m WHERE m.id = p_id;
  ELSIF p_table = 'follow_ups' THEN
    SELECT f.is_sample INTO v_is FROM public.follow_ups f WHERE f.id = p_id;
  ELSE
    RAISE EXCEPTION 'sample_row_is: unknown table %', p_table;
  END IF;
  RETURN v_is;
END
$$;
REVOKE ALL ON FUNCTION public.sample_row_is(text, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The seeding switch: on only inside seed_sample_workspace, and never in a
-- session that runs as a signed-in or anonymous client (the role setting
-- stays the client's even inside a SECURITY DEFINER function).
CREATE OR REPLACE FUNCTION public.sample_seeding()
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT coalesce(current_setting('referralfit.sample_seed', true), '') = 'on'
     AND coalesce(current_setting('role', true), 'none') NOT IN ('authenticated', 'anon')
$$;
REVOKE ALL ON FUNCTION public.sample_seeding() FROM PUBLIC, anon, authenticated, service_role;

-- Rules 1 to 4, on the five root tables. The trigger's arguments name the
-- row's links as column:table. It runs on every insert and on an update that
-- names is_sample, the workspace or a link (an ordinary edit skips it).
CREATE OR REPLACE FUNCTION public.sample_marker_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  v_arg text;
  v_col text;
  v_is boolean;
  i integer;
  v_sample_link boolean := false;
  v_real_link boolean := false;
  v_mixed constant text := 'Sample records and real records cannot be linked. Add a real case or program to use here.';
BEGIN
  FOR i IN 0 .. TG_NARGS - 1 LOOP
    v_arg := TG_ARGV[i];
    v_col := split_part(v_arg, ':', 1);
    IF v_new ->> v_col IS NULL THEN CONTINUE; END IF;
    IF TG_OP = 'UPDATE' AND v_old ->> v_col IS NOT DISTINCT FROM v_new ->> v_col THEN CONTINUE; END IF;
    v_is := public.sample_row_is(split_part(v_arg, ':', 2), (v_new ->> v_col)::uuid);
    IF v_is THEN v_sample_link := true; ELSIF v_is IS FALSE THEN v_real_link := true; END IF;
  END LOOP;
  IF TG_OP = 'INSERT' THEN
    IF v_sample_link AND v_real_link THEN
      RAISE EXCEPTION '%', v_mixed USING ERRCODE = '22023';
    END IF;
    IF public.sample_seeding() AND NEW.is_sample THEN
      IF v_real_link THEN RAISE EXCEPTION '%', v_mixed USING ERRCODE = '22023'; END IF;
    ELSIF NEW.is_sample AND NOT v_sample_link THEN
      RAISE EXCEPTION 'Only ReferralFit can mark a record as sample.' USING ERRCODE = '42501';
    ELSE
      NEW.is_sample := v_sample_link;
    END IF;
  ELSE
    IF NEW.is_sample IS DISTINCT FROM OLD.is_sample THEN
      RAISE EXCEPTION 'A record cannot be changed between sample and real.' USING ERRCODE = '42501';
    END IF;
    IF OLD.is_sample AND NEW.org_id IS DISTINCT FROM OLD.org_id THEN
      RAISE EXCEPTION 'Sample records stay in the workspace they were made for.' USING ERRCODE = '42501';
    END IF;
    IF (OLD.is_sample AND v_real_link) OR (NOT OLD.is_sample AND v_sample_link) THEN
      RAISE EXCEPTION '%', v_mixed USING ERRCODE = '22023';
    END IF;
  END IF;
  IF NEW.is_sample AND TG_TABLE_NAME = 'partners' AND v_new ->> 'global_partner_id' IS NOT NULL THEN
    RAISE EXCEPTION 'This is sample data. Add a real program to share it with the Directory.' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.sample_marker_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS partners_sample_marker ON public.partners;
CREATE TRIGGER partners_sample_marker BEFORE INSERT OR UPDATE OF is_sample, org_id, global_partner_id ON public.partners
  FOR EACH ROW EXECUTE FUNCTION public.sample_marker_guard();
DROP TRIGGER IF EXISTS cases_sample_marker ON public.cases;
CREATE TRIGGER cases_sample_marker BEFORE INSERT OR UPDATE OF is_sample, org_id, match_profile_id ON public.cases
  FOR EACH ROW EXECUTE FUNCTION public.sample_marker_guard('match_profile_id:match_profiles');
DROP TRIGGER IF EXISTS referrals_sample_marker ON public.referrals;
CREATE TRIGGER referrals_sample_marker BEFORE INSERT OR UPDATE OF is_sample, org_id, partner_id, case_id, match_profile_id ON public.referrals
  FOR EACH ROW EXECUTE FUNCTION public.sample_marker_guard('partner_id:partners', 'case_id:cases', 'match_profile_id:match_profiles');
DROP TRIGGER IF EXISTS match_profiles_sample_marker ON public.match_profiles;
CREATE TRIGGER match_profiles_sample_marker BEFORE INSERT OR UPDATE OF is_sample, org_id, case_id, assigned_partner_id, referral_id ON public.match_profiles
  FOR EACH ROW EXECUTE FUNCTION public.sample_marker_guard('case_id:cases', 'assigned_partner_id:partners', 'referral_id:referrals');
DROP TRIGGER IF EXISTS follow_ups_sample_marker ON public.follow_ups;
CREATE TRIGGER follow_ups_sample_marker BEFORE INSERT OR UPDATE OF is_sample, org_id, case_id, partner_id, referral_id ON public.follow_ups
  FOR EACH ROW EXECUTE FUNCTION public.sample_marker_guard('case_id:cases', 'partner_id:partners', 'referral_id:referrals');

-- Rule 3 for a child table with more than one parent: its parents must be
-- the same kind. A benefits check ties a case to a program. A placement
-- decision ties a match to the program chosen and to the programs that were
-- on the list. Arguments name the links as column:table, or as
-- column.key:table for a column that holds a JSON list of rows with the id
-- under that key.
CREATE OR REPLACE FUNCTION public.sample_same_kind_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_col text;
  v_key text;
  v_table text;
  v_id text;
  v_is boolean;
  v_sample_link boolean := false;
  v_real_link boolean := false;
  i integer;
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  FOR i IN 0 .. TG_NARGS - 1 LOOP
    v_col := split_part(split_part(TG_ARGV[i], ':', 1), '.', 1);
    v_key := split_part(split_part(TG_ARGV[i], ':', 1), '.', 2);
    v_table := split_part(TG_ARGV[i], ':', 2);
    IF v_key = '' THEN
      IF v_new ->> v_col IS NULL THEN CONTINUE; END IF;
      v_is := public.sample_row_is(v_table, (v_new ->> v_col)::uuid);
      IF v_is THEN v_sample_link := true; ELSIF v_is IS FALSE THEN v_real_link := true; END IF;
    ELSIF jsonb_typeof(v_new -> v_col) = 'array' THEN
      FOR v_id IN SELECT DISTINCT e.item ->> v_key FROM jsonb_array_elements(v_new -> v_col) AS e(item) LOOP
        -- Nested, so a value that is not an id is never cast to one.
        IF v_id ~ v_uuid THEN
          v_is := public.sample_row_is(v_table, v_id::uuid);
          IF v_is THEN v_sample_link := true; ELSIF v_is IS FALSE THEN v_real_link := true; END IF;
        END IF;
      END LOOP;
    END IF;
  END LOOP;
  IF v_sample_link AND v_real_link THEN
    RAISE EXCEPTION 'Sample records and real records cannot be linked. Add a real case or program to use here.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.sample_same_kind_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS vob_requests_sample_kind ON public.vob_requests;
CREATE TRIGGER vob_requests_sample_kind BEFORE INSERT OR UPDATE OF case_id, partner_id ON public.vob_requests
  FOR EACH ROW EXECUTE FUNCTION public.sample_same_kind_guard('case_id:cases', 'partner_id:partners');
-- The app keeps each listed program's id as partnerId (placementToRow in
-- src/lib/store.ts).
DROP TRIGGER IF EXISTS placement_decisions_sample_kind ON public.placement_decisions;
CREATE TRIGGER placement_decisions_sample_kind
  BEFORE INSERT OR UPDATE OF match_profile_id, case_id, referral_id, chosen_partner_id, candidates ON public.placement_decisions
  FOR EACH ROW EXECUTE FUNCTION public.sample_same_kind_guard(
    'match_profile_id:match_profiles', 'case_id:cases', 'referral_id:referrals', 'chosen_partner_id:partners',
    'candidates.partnerId:partners');

-- ===========================================================================
-- 2. Nothing is sent for a sample row
-- ===========================================================================

-- On the tables that send something to a program or a family, or that hold
-- a real file or contract: the row is refused when any of its links is a
-- sample row. Arguments: the message, then the links as column:table.
CREATE OR REPLACE FUNCTION public.sample_block_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  v_col text;
  i integer;
BEGIN
  FOR i IN 1 .. TG_NARGS - 1 LOOP
    v_col := split_part(TG_ARGV[i], ':', 1);
    IF v_new ->> v_col IS NULL THEN CONTINUE; END IF;
    IF TG_OP = 'UPDATE' AND v_old ->> v_col IS NOT DISTINCT FROM v_new ->> v_col THEN CONTINUE; END IF;
    IF public.sample_row_is(split_part(TG_ARGV[i], ':', 2), (v_new ->> v_col)::uuid) THEN
      RAISE EXCEPTION '%', TG_ARGV[0] USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.sample_block_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS placement_requests_no_sample ON public.placement_requests;
CREATE TRIGGER placement_requests_no_sample BEFORE INSERT OR UPDATE OF case_id, match_profile_id ON public.placement_requests
  FOR EACH ROW EXECUTE FUNCTION public.sample_block_guard(
    'This is sample data. Add a real case to send this.', 'case_id:cases', 'match_profile_id:match_profiles');
DROP TRIGGER IF EXISTS placement_request_recipients_no_sample ON public.placement_request_recipients;
CREATE TRIGGER placement_request_recipients_no_sample BEFORE INSERT OR UPDATE OF partner_id ON public.placement_request_recipients
  FOR EACH ROW EXECUTE FUNCTION public.sample_block_guard(
    'This is a sample program. Choose your own programs to ask.', 'partner_id:partners');
DROP TRIGGER IF EXISTS referral_handoffs_no_sample ON public.referral_handoffs;
CREATE TRIGGER referral_handoffs_no_sample BEFORE INSERT OR UPDATE OF referral_id, partner_id, case_id ON public.referral_handoffs
  FOR EACH ROW EXECUTE FUNCTION public.sample_block_guard(
    'This is sample data. Add a real case to send this.', 'referral_id:referrals', 'partner_id:partners', 'case_id:cases');
DROP TRIGGER IF EXISTS family_assessments_no_sample ON public.family_assessments;
CREATE TRIGGER family_assessments_no_sample BEFORE INSERT OR UPDATE OF case_id ON public.family_assessments
  FOR EACH ROW EXECUTE FUNCTION public.sample_block_guard(
    'This is sample data. Add a real case to send this.', 'case_id:cases');
DROP TRIGGER IF EXISTS program_referrals_no_sample ON public.program_referrals;
CREATE TRIGGER program_referrals_no_sample BEFORE INSERT OR UPDATE OF case_id ON public.program_referrals
  FOR EACH ROW EXECUTE FUNCTION public.sample_block_guard(
    'This is sample data. Add a real case to use this.', 'case_id:cases');
DROP TRIGGER IF EXISTS case_documents_no_sample ON public.case_documents;
CREATE TRIGGER case_documents_no_sample BEFORE INSERT OR UPDATE OF case_id ON public.case_documents
  FOR EACH ROW EXECUTE FUNCTION public.sample_block_guard(
    'This is sample data. Add a real case to keep files.', 'case_id:cases');
DROP TRIGGER IF EXISTS case_integrations_no_sample ON public.case_integrations;
CREATE TRIGGER case_integrations_no_sample BEFORE INSERT OR UPDATE OF case_id ON public.case_integrations
  FOR EACH ROW EXECUTE FUNCTION public.sample_block_guard(
    'This is sample data. Add a real case to link a contract or payment.', 'case_id:cases');

-- A push or an email about a sample case or follow-up is never queued. The
-- senders name the row in data (case_id, follow_up_id).
CREATE OR REPLACE FUNCTION public.sample_outbox_skip()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_case text := NEW.data ->> 'case_id';
  v_follow_up text := NEW.data ->> 'follow_up_id';
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  -- Nested, so a value that is not an id is never cast to one.
  IF v_case ~ v_uuid THEN
    IF public.sample_row_is('cases', v_case::uuid) THEN RETURN NULL; END IF;
  END IF;
  IF v_follow_up ~ v_uuid THEN
    IF public.sample_row_is('follow_ups', v_follow_up::uuid) THEN RETURN NULL; END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.sample_outbox_skip() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS notification_outbox_skip_sample ON public.notification_outbox;
CREATE TRIGGER notification_outbox_skip_sample BEFORE INSERT ON public.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION public.sample_outbox_skip();
DROP TRIGGER IF EXISTS email_outbox_skip_sample ON public.email_outbox;
CREATE TRIGGER email_outbox_skip_sample BEFORE INSERT ON public.email_outbox
  FOR EACH ROW EXECUTE FUNCTION public.sample_outbox_skip();

-- ===========================================================================
-- 3. The sample content
-- ===========================================================================
-- Fictional throughout: 555-01xx phone numbers, example.com addresses, and
-- "(sample)" in every program's name. Dates are counted from the day of
-- seeding so Today has something due, something overdue and something ahead.
-- The em dash in titles is chr(8212), which keeps this file ASCII.

-- One stable id per workspace and sample row, so the pieces below can name
-- each other and a second run changes nothing.
CREATE OR REPLACE FUNCTION public.sample_id(p_org uuid, p_key text)
RETURNS uuid
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT md5(p_org::text || ':sample:' || p_key)::uuid
$$;
REVOKE ALL ON FUNCTION public.sample_id(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sample_seed_partners_a(p_org uuid, p_user uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.partners (id, owner_id, org_id, is_sample, name, organization, types, city, state, regions,
    phone, email, website, cash_min, cash_max, insurance, therapies, populations, levels, note, favorite, touch_cadence_days)
  VALUES
  (public.sample_id(p_org, 'p-pine'), p_user, p_org, true, 'Dana Whitlow', 'Pine Hollow Recovery (sample)',
   ARRAY['Inpatient','Detox'], 'Bend', 'OR', ARRAY['OR','WA','ID'], '(541) 555-0142',
   'admissions@pinehollow.example.com', 'https://pinehollow.example.com', 28000, 36000,
   ARRAY['Cash pay','Aetna','Cigna','Blue Cross'], ARRAY['Dual diagnosis','Trauma','EMDR','Family systems'],
   ARRAY['Adults'], ARRAY['Inpatient','Detox'], 'Strong family program. Admissions answers on the first ring.', true, 14),
  (public.sample_id(p_org, 'p-tide'), p_user, p_org, true, 'Marcus Oyelade', 'Tidewater Men''s Center (sample)',
   ARRAY['Inpatient'], 'Newport Beach', 'CA', ARRAY['Nationwide'], '(949) 555-0187',
   'intake@tidewatermens.example.com', 'https://tidewatermens.example.com', 45000, 60000,
   ARRAY['Cash pay','Anthem','UnitedHealthcare'], ARRAY['Men only','Chronic relapse','CBT','DBT','Adventure'],
   ARRAY['Adults','Men'], ARRAY['Inpatient'], 'Men only, 60 to 90 days. Flies clients in.', true, 30),
  (public.sample_id(p_org, 'p-mesa'), p_user, p_org, true, 'Priya Raman', 'Mesa Verde IOP (sample)',
   ARRAY['IOP / PHP'], 'Phoenix', 'AZ', ARRAY['AZ','NM'], '(602) 555-0119',
   'priya@mesaverdeiop.example.com', 'https://mesaverdeiop.example.com', 6000, 9000,
   ARRAY['Cash pay','Blue Cross','Aetna'], ARRAY['Dual diagnosis','MAT','CBT'],
   ARRAY['Adults'], ARRAY['IOP / PHP'], 'Good step-down after residential. Evening track for working adults.', false, 21),
  (public.sample_id(p_org, 'p-lark'), p_user, p_org, true, 'Elena Castellanos', 'Larkspur House Sober Living (sample)',
   ARRAY['Sober Living'], 'Denver', 'CO', ARRAY['CO'], '(303) 555-0163',
   'elena@larkspurhouse.example.com', NULL, 1200, 1800,
   ARRAY['Cash pay'], ARRAY['Women only','Faith based'],
   ARRAY['Adults','Women'], ARRAY['Sober Living'], 'Women only, six beds. Asks for 30 days sober on entry.', false, 30)
  ON CONFLICT (id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.sample_seed_partners_a(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- An empty insurance_networks is filled in from the insurance list (every plan
-- in network). Gulfview names its own, so one program bills Blue Cross out of
-- network and the sample match shows both kinds.
CREATE OR REPLACE FUNCTION public.sample_seed_partners_b(p_org uuid, p_user uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.partners (id, owner_id, org_id, is_sample, name, organization, types, city, state, regions,
    phone, email, website, cash_min, cash_max, insurance, therapies, populations, levels, note, favorite, touch_cadence_days,
    insurance_networks)
  VALUES
  (public.sample_id(p_org, 'p-stone'), p_user, p_org, true, 'Dr. Samuel Okoro, LMFT', 'Stonebridge Family Counseling (sample)',
   ARRAY['Therapist'], 'Austin', 'TX', ARRAY['TX'], '(512) 555-0128',
   'sam@stonebridgefamily.example.com', 'https://stonebridgefamily.example.com', 150, 200,
   ARRAY['Cash pay','Aetna','Blue Cross'], ARRAY['Family systems','Trauma','IFS'],
   ARRAY['Adults','Adolescents'], ARRAY['Therapist'], 'Sends families to us for intervention. We send family work back.', true, 14, '{}'),
  (public.sample_id(p_org, 'p-north'), p_user, p_org, true, 'Jordan Blake', 'Northfield Intervention Services (sample)',
   ARRAY['Interventionist'], 'Boise', 'ID', ARRAY['ID','MT','UT'], '(208) 555-0176',
   'jordan@northfieldis.example.com', NULL, 5000, 8000,
   ARRAY['Cash pay'], ARRAY['Chronic relapse','Family systems'],
   ARRAY['Adults'], ARRAY['Interventionist'], 'Covers Idaho and Montana when we are booked.', false, 45, '{}'),
  (public.sample_id(p_org, 'p-gulf'), p_user, p_org, true, 'Hannah Ellery', 'Gulfview Recovery (sample)',
   ARRAY['Inpatient','Detox'], 'Tampa', 'FL', ARRAY['Nationwide'], '(813) 555-0190',
   'admissions@gulfviewrecovery.example.com', 'https://gulfviewrecovery.example.com', 24000, 32000,
   ARRAY['Cash pay','Aetna','Cigna','Humana','Blue Cross'], ARRAY['Dual diagnosis','Trauma','MAT','Family systems'],
   ARRAY['Adults'], ARRAY['Inpatient','Detox'], 'Young adult track. Answers within the hour.', false, 30,
   '{"Aetna":["In-network"],"Cigna":["In-network"],"Humana":["In-network"],"Blue Cross":["Out-of-network"]}'),
  (public.sample_id(p_org, 'p-heron'), p_user, p_org, true, 'Rosa Abernathy', 'Blue Heron Adolescent Program (sample)',
   ARRAY['Inpatient'], 'Asheville', 'NC', ARRAY['NC','SC','TN','VA'], '(828) 555-0177',
   'admissions@blueheronprogram.example.com', 'https://blueheronprogram.example.com', 32000, 42000,
   ARRAY['Cash pay','Blue Cross','UnitedHealthcare'], ARRAY['Adolescent','Trauma','DBT','Family systems'],
   ARRAY['Adolescents'], ARRAY['Inpatient'], 'Ages 13 to 17. School on site.', false, 30, '{}')
  ON CONFLICT (id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.sample_seed_partners_b(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Five families at five stages. No case is a captured lead (lead_captured_at
-- stays empty), so none starts a new-lead push or counts toward speed to lead.
CREATE OR REPLACE FUNCTION public.sample_seed_cases(p_org uuid, p_user uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.cases (id, owner_id, org_id, is_sample, title, status, summary, payment_status, quoted_amount,
    paid_amount, lead_source, lead_source_detail, created_at, stage_changed_at)
  VALUES
  (public.sample_id(p_org, 'c-rivera'), p_user, p_org, true, 'Rivera family ' || chr(8212) || ' son Leo, 23', 'intervention',
   'Alcohol and benzos, two ER visits this year. Parents agree, sister is unsure. Intervention set for Saturday 10am at the parents'' home.',
   'deposit', 7500, 3750, 'Professional referral', 'Stonebridge Family Counseling (sample)', now() - interval '12 days', now() - interval '2 days'),
  (public.sample_id(p_org, 'c-okafor'), p_user, p_org, true, 'Okafor family ' || chr(8212) || ' husband Daniel, 41', 'placed',
   'Opioids after a back injury. His wife called after the second overdose. Placed at Tidewater. Family coaching continues.',
   'paid', 7500, 7500, 'Website', 'Inquiry form', now() - interval '33 days', now() - interval '27 days'),
  (public.sample_id(p_org, 'c-tran'), p_user, p_org, true, 'Tran family ' || chr(8212) || ' daughter Mai, 19', 'consult',
   'Stimulants, college sophomore. Her sister reached out. Parents are not on board yet. Consult set with both parents.',
   'quoted', 7500, 0, 'Professional referral', 'Northfield Intervention Services (sample)', now() - interval '4 days', now() - interval '3 days'),
  (public.sample_id(p_org, 'c-whitaker'), p_user, p_org, true, 'Whitaker family ' || chr(8212) || ' mother Denise, 58', 'inquiry',
   'Wine every night, a recent DUI. Her adult son called this morning. He wants to know the options before he tells his sisters.',
   'none', NULL, 0, 'Inbound call', 'Called the office line', now() - interval '6 hours', now() - interval '6 hours'),
  (public.sample_id(p_org, 'c-bell'), p_user, p_org, true, 'Bell family ' || chr(8212) || ' brother Marcus, 35', 'deciding',
   'Meth, lost his job in the spring. His sister has the quote and is talking with their father about the cost.',
   'quoted', 6500, 0, 'Word of mouth', 'A past client family', now() - interval '9 days', now() - interval '5 days')
  ON CONFLICT (id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.sample_seed_cases(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sample_seed_contacts(p_org uuid, p_user uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.case_contacts (id, owner_id, org_id, case_id, name, relationship, phone, email, is_primary, note)
  VALUES
  (public.sample_id(p_org, 'ct-rivera-1'), p_user, p_org, public.sample_id(p_org, 'c-rivera'), 'Karen Rivera', 'Mother', '(541) 555-0101', 'karen.rivera@example.com', true, 'Best reached after 5pm.'),
  (public.sample_id(p_org, 'ct-rivera-2'), p_user, p_org, public.sample_id(p_org, 'c-rivera'), 'Tom Rivera', 'Father', '(541) 555-0102', 'tom.rivera@example.com', false, ''),
  (public.sample_id(p_org, 'ct-okafor-1'), p_user, p_org, public.sample_id(p_org, 'c-okafor'), 'Maria Okafor', 'Wife', '(503) 555-0111', 'maria.okafor@example.com', true, ''),
  (public.sample_id(p_org, 'ct-tran-1'), p_user, p_org, public.sample_id(p_org, 'c-tran'), 'Linh Tran', 'Sister', '(971) 555-0121', 'linh.tran@example.com', true, 'First caller.'),
  (public.sample_id(p_org, 'ct-whitaker-1'), p_user, p_org, public.sample_id(p_org, 'c-whitaker'), 'Chris Whitaker', 'Son', '(541) 555-0131', 'chris.whitaker@example.com', true, ''),
  (public.sample_id(p_org, 'ct-bell-1'), p_user, p_org, public.sample_id(p_org, 'c-bell'), 'Tasha Bell', 'Sister', '(208) 555-0141', 'tasha.bell@example.com', true, '')
  ON CONFLICT (id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.sample_seed_contacts(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Referrals (one placed, with its outcome), the saved match and its case link.
CREATE OR REPLACE FUNCTION public.sample_seed_referrals(p_org uuid, p_user uuid, p_today date)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.referrals (id, owner_id, org_id, is_sample, partner_id, case_id, direction, referred_on, client_label,
    outcome, note, admitted, admitted_on, family_experience)
  VALUES
  (public.sample_id(p_org, 'r-okafor'), p_user, p_org, true, public.sample_id(p_org, 'p-tide'), public.sample_id(p_org, 'c-okafor'),
   'outbound', p_today - 28, 'Male, 41, opioids', 'Placed', 'Admitted the next day. The family reports good contact from staff.', true, p_today - 27, 5),
  (public.sample_id(p_org, 'r-rivera'), p_user, p_org, true, public.sample_id(p_org, 'p-pine'), public.sample_id(p_org, 'c-rivera'),
   'outbound', p_today - 2, 'Male, 23, alcohol and benzos', 'Pending', 'Bed held for Saturday.', NULL, NULL, NULL),
  (public.sample_id(p_org, 'r-rivera-in'), p_user, p_org, true, public.sample_id(p_org, 'p-stone'), public.sample_id(p_org, 'c-rivera'),
   'inbound', p_today - 12, 'Family of male, 23', 'Consulted', 'Stonebridge sent the Rivera family to us.', NULL, NULL, NULL),
  (public.sample_id(p_org, 'r-tran-in'), p_user, p_org, true, public.sample_id(p_org, 'p-north'), public.sample_id(p_org, 'c-tran'),
   'inbound', p_today - 4, 'Family of female, 19', 'Consulted', 'Outside Northfield''s area, so they sent the family to us.', NULL, NULL, NULL)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.match_profiles (id, owner_id, org_id, is_sample, client_label, level_of_care, state, insurance,
    network_preferences, max_budget, therapies, population, status, case_id)
  VALUES (public.sample_id(p_org, 'm-tran'), p_user, p_org, true, 'Female, 19, stimulants', 'Inpatient', 'OR', 'Blue Cross',
    ARRAY['In-network','Out-of-network'], 40000, ARRAY['Dual diagnosis','Trauma'], 'Women', 'Matching', public.sample_id(p_org, 'c-tran'))
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.cases SET match_profile_id = public.sample_id(p_org, 'm-tran')
   WHERE id = public.sample_id(p_org, 'c-tran') AND org_id = p_org AND match_profile_id IS NULL;
END
$$;
REVOKE ALL ON FUNCTION public.sample_seed_referrals(uuid, uuid, date) FROM PUBLIC, anon, authenticated, service_role;

-- Contact history with each program. Two programs are past their stay in
-- touch rhythm, so Today shows them.
CREATE OR REPLACE FUNCTION public.sample_seed_touches(p_org uuid, p_user uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.touches (id, owner_id, org_id, partner_id, kind, note, occurred_at)
  VALUES
  (public.sample_id(p_org, 't-1'), p_user, p_org, public.sample_id(p_org, 'p-pine'), 'call', 'Two detox beds open this week.', now() - interval '3 days'),
  (public.sample_id(p_org, 't-2'), p_user, p_org, public.sample_id(p_org, 'p-pine'), 'meeting', 'Toured the family lodge. Family weekend is monthly now.', now() - interval '20 days'),
  (public.sample_id(p_org, 't-3'), p_user, p_org, public.sample_id(p_org, 'p-stone'), 'email', 'Sent the outline for family sessions after treatment.', now() - interval '2 days'),
  (public.sample_id(p_org, 't-4'), p_user, p_org, public.sample_id(p_org, 'p-tide'), 'call', 'Checked on Daniel. Settled in and doing well.', now() - interval '20 days'),
  (public.sample_id(p_org, 't-5'), p_user, p_org, public.sample_id(p_org, 'p-lark'), 'text', 'One bed opens on the 1st.', now() - interval '9 days'),
  (public.sample_id(p_org, 't-6'), p_user, p_org, public.sample_id(p_org, 'p-mesa'), 'call', 'The evening track has a one week wait.', now() - interval '30 days'),
  (public.sample_id(p_org, 't-7'), p_user, p_org, public.sample_id(p_org, 'p-gulf'), 'call', 'The young adult track has openings.', now() - interval '6 days'),
  (public.sample_id(p_org, 't-8'), p_user, p_org, public.sample_id(p_org, 'p-heron'), 'call', 'Went over their school program.', now() - interval '12 days'),
  (public.sample_id(p_org, 't-9'), p_user, p_org, public.sample_id(p_org, 'p-north'), 'call', 'Traded coverage for the holidays.', now() - interval '50 days')
  ON CONFLICT (id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.sample_seed_touches(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Each case's timeline.
CREATE OR REPLACE FUNCTION public.sample_seed_events(p_org uuid, p_user uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.case_events (id, owner_id, org_id, case_id, kind, body, contact_id, referral_id, occurred_at)
  SELECT public.sample_id(p_org, e.k), p_user, p_org, public.sample_id(p_org, e.c), e.kind, e.body,
         CASE WHEN e.ct IS NOT NULL THEN public.sample_id(p_org, e.ct) END,
         CASE WHEN e.r IS NOT NULL THEN public.sample_id(p_org, e.r) END, now() - e.ago
    FROM (VALUES
    ('e-1', 'c-rivera', 'call', 'First call with Karen. Two ER visits, the last one three weeks ago. She wants to move fast.', 'ct-rivera-1', NULL, interval '12 days'),
    ('e-2', 'c-rivera', 'meeting', 'Family consult with both parents and Leo''s sister. Explained the invitational approach.', NULL, NULL, interval '8 days'),
    ('e-3', 'c-rivera', 'payment', 'Deposit received: $3,750.', NULL, NULL, interval '7 days'),
    ('e-4', 'c-rivera', 'referral', 'Bed held at Pine Hollow Recovery.', NULL, 'r-rivera', interval '2 days'),
    ('e-5', 'c-okafor', 'call', 'Maria called after the second overdose. Went over a safety plan for tonight.', 'ct-okafor-1', NULL, interval '33 days'),
    ('e-6', 'c-okafor', 'referral', 'Placed at Tidewater. Sober transport arranged.', NULL, 'r-okafor', interval '28 days'),
    ('e-7', 'c-okafor', 'payment', 'Balance paid in full.', NULL, NULL, interval '26 days'),
    ('e-8', 'c-okafor', 'note', 'Week 4 family session. Limits around money are holding.', NULL, NULL, interval '6 days'),
    ('e-9', 'c-tran', 'call', 'Linh: her parents think it is just college. Talked through how to invite them to a consult.', 'ct-tran-1', NULL, interval '4 days'),
    ('e-10', 'c-tran', 'email', 'Sent the consult prep sheet to Linh.', 'ct-tran-1', NULL, interval '3 days'),
    ('e-11', 'c-whitaker', 'call', 'Chris: his mother had a DUI last week. Not urgent. He wants the options first.', 'ct-whitaker-1', NULL, interval '6 hours'),
    ('e-12', 'c-bell', 'call', 'Tasha: Marcus is staying on her couch. Their father would pay but wants to see the cost.', 'ct-bell-1', NULL, interval '9 days'),
    ('e-13', 'c-bell', 'email', 'Sent the quote and what it covers.', 'ct-bell-1', NULL, interval '5 days')
    ) AS e(k, c, kind, body, ct, r, ago)
  ON CONFLICT (id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.sample_seed_events(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Next steps: two due today, one overdue, four ahead (one is a 30-day
-- outcome check-in, one belongs to a program and no case).
CREATE OR REPLACE FUNCTION public.sample_seed_follow_ups(p_org uuid, p_user uuid, p_today date)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.follow_ups (id, owner_id, org_id, is_sample, case_id, partner_id, referral_id, kind, title,
    due_on, due_time, status, note, waiting_on, check_in_days)
  SELECT public.sample_id(p_org, f.k), p_user, p_org, true,
         CASE WHEN f.c IS NOT NULL THEN public.sample_id(p_org, f.c) END,
         CASE WHEN f.p IS NOT NULL THEN public.sample_id(p_org, f.p) END,
         CASE WHEN f.r IS NOT NULL THEN public.sample_id(p_org, f.r) END,
         f.kind, f.title, p_today + f.days, f.at::time, 'open', f.note, f.waiting, f.check_in::smallint
    FROM (VALUES
    ('f-1', 'c-whitaker', NULL, NULL, 'first_call', 'First call back ' || chr(8212) || ' Chris Whitaker', 0, NULL, 'He asked for a call this afternoon.', '', NULL),
    ('f-2', 'c-rivera', 'p-pine', 'r-rivera', 'promised_call', 'Confirm the Pine Hollow bed for Saturday', 0, NULL, '', '', NULL),
    ('f-3', 'c-bell', NULL, NULL, 'waiting_on', 'Waiting on the family about the cost', -1, NULL, '', 'Tasha Bell', NULL),
    ('f-4', 'c-tran', NULL, NULL, 'consult', 'Consult ' || chr(8212) || ' Tran parents', 1, '18:30', 'Video link sent.', '', NULL),
    ('f-5', 'c-rivera', NULL, NULL, 'follow_up', 'Rehearsal call with the Rivera family', 2, '17:00', 'Letters are due before the call.', '', NULL),
    ('f-6', 'c-okafor', 'p-tide', 'r-okafor', 'check_in', '30-day check-in: Male, 41, opioids', 3, NULL, '', '', 30),
    ('f-7', NULL, 'p-gulf', NULL, 'follow_up', 'Ask Gulfview about their family weekend', 4, NULL, '', '', NULL)
    ) AS f(k, c, p, r, kind, title, days, at, note, waiting, check_in)
  ON CONFLICT (id) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.sample_seed_follow_ups(uuid, uuid, date) FROM PUBLIC, anon, authenticated, service_role;

-- The Tran family's plan and two programs' answers about it.
CREATE OR REPLACE FUNCTION public.sample_seed_benefits(p_org uuid, p_user uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.case_benefits (case_id, owner_id, org_id, carrier, plan_name, subscriber_relationship,
    in_deductible, in_deductible_met, in_oop_max, in_oop_met, in_coinsurance_pct,
    oon_benefits, oon_deductible, oon_deductible_met, oon_oop_max, oon_oop_met, oon_coinsurance_pct)
  VALUES (public.sample_id(p_org, 'c-tran'), p_user, p_org, 'Blue Cross', 'PPO 1500', 'parent',
    1500, 400, 6500, 900, 20, true, 4000, 0, 13000, 0, 40)
  ON CONFLICT (case_id) DO NOTHING;

  INSERT INTO public.vob_requests (id, owner_id, org_id, case_id, partner_id, program_name, status, requested_at,
    requested_by, answered_at, answered_by, note, allowed_daily_rate, billed_daily_rate, copay_per_day, precert_required)
  VALUES
  (public.sample_id(p_org, 'v-pine'), p_user, p_org, public.sample_id(p_org, 'c-tran'), public.sample_id(p_org, 'p-pine'),
   'Pine Hollow Recovery (sample)', 'in_network', now() - interval '3 days', p_user, now() - interval '2 days',
   'Plan representative', '', 950, 1150, 0, true),
  (public.sample_id(p_org, 'v-gulf'), p_user, p_org, public.sample_id(p_org, 'c-tran'), public.sample_id(p_org, 'p-gulf'),
   'Gulfview Recovery (sample)', 'out_of_network', now() - interval '3 days', p_user, now() - interval '1 day',
   'Plan representative', '', 760, 1300, 0, true)
  ON CONFLICT (id) DO NOTHING;
END
$$;
REVOKE ALL ON FUNCTION public.sample_seed_benefits(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ===========================================================================
-- 4. Seed and remove
-- ===========================================================================

-- Gives a workspace its sample rows, once. Does nothing (returns false) for
-- a workspace that was seeded before, even if its samples were removed since,
-- for one that already has any program, case, referral, match or follow-up,
-- for the workspace that publishes the Directory, and when p_user is not a
-- member. Only the sign-up trigger and the database owner can call it.
CREATE OR REPLACE FUNCTION public.seed_sample_workspace(p_org uuid, p_user uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev text := coalesce(current_setting('referralfit.sample_seed', true), '');
  -- The seeding day where most practices are: a late-evening sign-up in the
  -- United States is already tomorrow in UTC.
  v_today date := (now() AT TIME ZONE 'America/Denver')::date;
BEGIN
  PERFORM 1 FROM public.orgs o WHERE o.id = p_org AND o.sample_seeded_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_members m WHERE m.org_id = p_org AND m.user_id = p_user)
     OR public.org_is_platform_seed(p_org)
     OR EXISTS (SELECT 1 FROM public.partners WHERE org_id = p_org)
     OR EXISTS (SELECT 1 FROM public.cases WHERE org_id = p_org)
     OR EXISTS (SELECT 1 FROM public.referrals WHERE org_id = p_org)
     OR EXISTS (SELECT 1 FROM public.match_profiles WHERE org_id = p_org)
     OR EXISTS (SELECT 1 FROM public.follow_ups WHERE org_id = p_org) THEN
    RETURN false;
  END IF;
  PERFORM set_config('referralfit.sample_seed', 'on', true);
  PERFORM public.sample_seed_partners_a(p_org, p_user);
  PERFORM public.sample_seed_partners_b(p_org, p_user);
  PERFORM public.sample_seed_cases(p_org, p_user);
  PERFORM public.sample_seed_contacts(p_org, p_user);
  PERFORM public.sample_seed_referrals(p_org, p_user, v_today);
  PERFORM public.sample_seed_touches(p_org, p_user);
  PERFORM public.sample_seed_events(p_org, p_user);
  PERFORM public.sample_seed_follow_ups(p_org, p_user, v_today);
  PERFORM public.sample_seed_benefits(p_org, p_user);
  PERFORM set_config('referralfit.sample_seed', v_prev, true);
  UPDATE public.orgs SET sample_seeded_at = now() WHERE id = p_org;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.seed_sample_workspace(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Deletes every sample row of one workspace, and with each its children
-- (they cascade). No real row can go with them: a real row is never linked
-- to a sample one (rule 3). Returns how many of each were removed.
CREATE OR REPLACE FUNCTION public.sample_delete_rows(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_follow_ups integer;
  v_referrals integer;
  v_matches integer;
  v_cases integer;
  v_partners integer;
BEGIN
  DELETE FROM public.user_favorites f
   USING public.partners p
   WHERE f.target_type = 'partner' AND f.target_id = p.id AND f.org_id = p_org
     AND p.org_id = p_org AND p.is_sample;
  DELETE FROM public.follow_ups WHERE org_id = p_org AND is_sample;
  GET DIAGNOSTICS v_follow_ups = ROW_COUNT;
  DELETE FROM public.referrals WHERE org_id = p_org AND is_sample;
  GET DIAGNOSTICS v_referrals = ROW_COUNT;
  DELETE FROM public.match_profiles WHERE org_id = p_org AND is_sample;
  GET DIAGNOSTICS v_matches = ROW_COUNT;
  DELETE FROM public.cases WHERE org_id = p_org AND is_sample;
  GET DIAGNOSTICS v_cases = ROW_COUNT;
  DELETE FROM public.partners WHERE org_id = p_org AND is_sample;
  GET DIAGNOSTICS v_partners = ROW_COUNT;
  RETURN jsonb_build_object('cases', v_cases, 'partners', v_partners, 'follow_ups', v_follow_ups,
                            'referrals', v_referrals, 'matches', v_matches);
END
$$;
REVOKE ALL ON FUNCTION public.sample_delete_rows(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- "Remove sample data": every sample row in the caller's workspace, in one
-- step. Any member may run it, as any member may delete a case or a program
-- (the workspace tables are open to every member). Safe to run again: with
-- nothing left it removes nothing.
CREATE OR REPLACE FUNCTION public.remove_sample_data()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid := public.current_org_id();
  v_removed jsonb;
BEGIN
  IF auth.uid() IS NULL OR v_org IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
  END IF;
  -- One at a time per workspace.
  PERFORM 1 FROM public.orgs o WHERE o.id = v_org FOR UPDATE;
  v_removed := public.sample_delete_rows(v_org);
  UPDATE public.orgs SET sample_removed_at = now()
   WHERE id = v_org AND sample_seeded_at IS NOT NULL AND sample_removed_at IS NULL;
  RETURN v_removed;
END
$$;
REVOKE ALL ON FUNCTION public.remove_sample_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_sample_data() TO authenticated;

-- ===========================================================================
-- 5. Sign-up seeds the new workspace
-- ===========================================================================

-- Same as 20260929174333 plus the last step: a sign-up that names its
-- practice and carries sample_workspace: 1 gets the sample rows. The app
-- sends that marker from the build that has the Sample badge and "Remove
-- sample data" (signUpMetadata in src/lib/auth-flows.ts). An older build
-- sends the names alone and gets an empty workspace, as before. A failure
-- in seeding is a warning and never stops the sign-up.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_meta jsonb := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
  v_practice text := left(nullif(btrim(coalesce(v_meta->>'practice_name', '')), ''), 120);
  v_display text := left(nullif(btrim(coalesce(v_meta->>'display_name', '')), ''), 80);
  v_wants_samples boolean := coalesce(v_meta->>'sample_workspace', '') = '1';
BEGIN
  INSERT INTO public.orgs (name, created_by)
  VALUES (coalesce(v_practice, 'My Practice'), NEW.id)
  RETURNING id INTO v_org;
  INSERT INTO public.org_members (org_id, user_id, role, display_name)
  VALUES (
    v_org, NEW.id, 'owner',
    coalesce(
      v_display,
      nullif(split_part(coalesce(NEW.email, ''), '@', 1), ''),
      'Member'
    )
  );
  IF v_practice IS NOT NULL AND v_wants_samples THEN
    BEGIN
      PERFORM public.seed_sample_workspace(v_org, NEW.id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'sample workspace not seeded for % (%: %)', v_org, SQLSTATE, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END
$$;

-- ===========================================================================
-- 6. Joining another practice leaves the samples behind
-- ===========================================================================

-- Same as 20261108170000 plus the first line: accept_org_invite moves a
-- personal workspace's rows into the practice being joined, and sample rows
-- must not arrive there. A later migration that re-creates this function
-- has to keep that line (sample_workspace_test.sql fails without it).
--
-- Plus the tables added since 20261108170000, which cascade from orgs and
-- would vanish with the personal workspace: the invitations it sent to
-- programs (20261128130000: its limits are counted from these rows, so they
-- move with them), its usage counts (20261128120000: added to the joined
-- practice's counts for the same day and feature, up to the same ceiling)
-- and the record that a lead's first-call push was sent (20261126120000:
-- without it the push could be sent a second time).
CREATE OR REPLACE FUNCTION public.org_move_workspace_rows(p_from uuid, p_to uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sample_delete_rows(p_from);
  UPDATE public.partners              SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.touches               SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.referrals             SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.match_profiles        SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.follow_ups            SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.cases                 SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.case_contacts         SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.case_events           SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.case_documents        SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.case_stage_history    SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.case_integrations     SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.case_benefits         SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.vob_requests          SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.placement_decisions   SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.placement_requests    SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.placement_request_recipients SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.case_assessments      SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.referral_handoffs     SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.referral_handoff_events SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.program_referrals     SET to_org_id = p_to WHERE to_org_id = p_from;
  -- These cascade from orgs, so without a move they would vanish with the
  -- personal workspace: favorites, the AI draft cap history, and the
  -- practitioner's own store purchases (RevenueCat maps a purchase to the
  -- buyer's current workspace anyway).
  UPDATE public.user_favorites        SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.outreach_drafts       SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.org_revenuecat_grants SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.program_invites       SET org_id = p_to WHERE org_id = p_from;
  UPDATE public.lead_first_call_nudges SET org_id = p_to WHERE org_id = p_from;
  INSERT INTO public.usage_counts AS u (org_id, day, feature, count)
  SELECT p_to, s.day, s.feature, s.count FROM public.usage_counts s WHERE s.org_id = p_from
  ON CONFLICT (org_id, day, feature) DO UPDATE
    SET count = least(u.count + EXCLUDED.count, 5000), updated_at = now();
  DELETE FROM public.usage_counts WHERE org_id = p_from;
END
$$;

-- ===========================================================================
-- 7. Sample rows count nowhere
-- ===========================================================================
-- Each function below is its latest version with only "not sample" added.
-- Not changed, and why: global_partner_stats, center_listing_import_count,
-- notify_bed_followers and the Directory sync read linked programs only, and
-- a sample program is never linked (rule 4). partner_scorecard and
-- partner_balances are one program's own figures inside the workspace, and a
-- sample program only ever has sample referrals (rule 3).

-- Same as 20261024120000 with sample rows left out, so a new workspace's
-- sample cases never make it look established (which would let it count
-- toward network statistics and the benchmark cohort).
CREATE OR REPLACE FUNCTION public.org_is_established(p_org_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.orgs o
     WHERE o.id = p_org_id
       AND o.created_at <= now() - interval '60 days'
       AND ((SELECT count(*) FROM (SELECT 1 FROM public.cases c WHERE c.org_id = o.id AND NOT c.is_sample LIMIT 3) AS c3) >= 3
         OR (SELECT count(*) FROM (SELECT 1 FROM public.referrals r WHERE r.org_id = o.id AND NOT r.is_sample LIMIT 5) AS r5) >= 5)
       AND (SELECT count(*) FROM (
              SELECT a.day FROM (
                SELECT (c.created_at AT TIME ZONE 'UTC')::date AS day FROM public.cases c WHERE c.org_id = o.id AND NOT c.is_sample
                UNION
                SELECT (r.created_at AT TIME ZONE 'UTC')::date FROM public.referrals r WHERE r.org_id = o.id AND NOT r.is_sample
                UNION
                SELECT (t.created_at AT TIME ZONE 'UTC')::date FROM public.touches t
                  JOIN public.partners p ON p.id = t.partner_id
                 WHERE t.org_id = o.id AND NOT p.is_sample
              ) AS a LIMIT 10) AS d10) >= 10
  )
$$;

-- Same as 20261024120000 with sample rows left out of the caller's own
-- benchmark column.
CREATE OR REPLACE FUNCTION public.benchmark_workspace_values(p_org uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'outbound_referrals', (SELECT count(*) FROM public.referrals WHERE org_id=p_org AND direction='outbound' AND NOT is_sample),
    'admit_rate', (SELECT round(avg(CASE WHEN admitted THEN 1.0 ELSE 0.0 END)::numeric,3) FROM public.referrals WHERE org_id=p_org AND direction='outbound' AND admitted IS NOT NULL AND NOT is_sample),
    'family_experience', (SELECT round(avg(family_experience)::numeric,2) FROM public.referrals WHERE org_id=p_org AND direction='outbound' AND NOT is_sample),
    'cases_total', (SELECT count(*) FROM public.cases WHERE org_id=p_org AND NOT is_sample),
    'placement_rate', (SELECT CASE WHEN count(*) FILTER (WHERE status IN ('placed','aftercare','lost')) > 0 THEN round((count(*) FILTER (WHERE status IN ('placed','aftercare')))::numeric / (count(*) FILTER (WHERE status IN ('placed','aftercare','lost'))),3) END FROM public.cases WHERE org_id=p_org AND NOT is_sample),
    'median_quote', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY quoted_amount))::numeric) FROM public.cases WHERE org_id=p_org AND quoted_amount > 0 AND NOT is_sample)
  )
$$;

-- Same as 20261024120000 with sample rows left out of the network cohort.
CREATE OR REPLACE FUNCTION public.fetch_benchmarks()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid := public.current_org_id();
  v_network jsonb;
  v_workspace jsonb;
BEGIN
  IF v_org IS NULL THEN RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000'; END IF;
  IF NOT public.org_has_entitlement('benchmarks') THEN
    RAISE EXCEPTION 'Benchmarks require the benchmarks plan' USING ERRCODE = '42501';
  END IF;

  WITH eligible_orgs AS (
    SELECT c.org_id FROM public.benchmark_cohort_orgs() c WHERE c.org_id <> v_org
  ), referral_stats AS (
    SELECT r.org_id, count(*) FILTER (WHERE admitted IS NOT NULL) AS decided,
           avg(CASE WHEN admitted THEN 1.0 ELSE 0.0 END) FILTER (WHERE admitted IS NOT NULL) AS admit_rate,
           count(family_experience) AS rated, avg(family_experience)::numeric AS family_experience
      FROM public.referrals r JOIN eligible_orgs e ON e.org_id = r.org_id
     WHERE direction = 'outbound' AND NOT r.is_sample GROUP BY r.org_id
  ), case_stats AS (
    SELECT c.org_id, count(*) FILTER (WHERE status IN ('placed','aftercare')) AS placed,
           count(*) FILTER (WHERE status = 'lost') AS lost,
           count(quoted_amount) FILTER (WHERE quoted_amount > 0) AS quoted,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY quoted_amount) FILTER (WHERE quoted_amount > 0) AS median_quote
      FROM public.cases c JOIN eligible_orgs e ON e.org_id = c.org_id
     WHERE NOT c.is_sample
     GROUP BY c.org_id
  ), qualified AS (
    SELECT
      (SELECT count(*) FROM referral_stats WHERE decided >= 5) AS admit_orgs,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY admit_rate) FROM referral_stats WHERE decided >= 5) AS admit_rate,
      (SELECT count(*) FROM referral_stats WHERE rated >= 3) AS rating_orgs,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY family_experience) FROM referral_stats WHERE rated >= 3) AS family_experience,
      (SELECT count(*) FROM case_stats WHERE placed + lost >= 5) AS placement_orgs,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY placed::numeric / (placed + lost)) FROM case_stats WHERE placed + lost >= 5) AS placement_rate,
      (SELECT count(*) FROM case_stats WHERE quoted >= 5) AS quote_orgs,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY median_quote) FROM case_stats WHERE quoted >= 5) AS median_quote
  )
  SELECT jsonb_build_object(
    'admit_rate', CASE WHEN admit_orgs >= 5 THEN round(admit_rate::numeric,3) END,
    'family_experience', CASE WHEN rating_orgs >= 5 THEN round(family_experience::numeric,2) END,
    'placement_rate', CASE WHEN placement_orgs >= 5 THEN round(placement_rate::numeric,3) END,
    'median_quote', CASE WHEN quote_orgs >= 5 THEN round(median_quote::numeric) END,
    'contributor_floor', 5
  ) INTO v_network FROM qualified;

  v_workspace := public.benchmark_workspace_values(v_org);
  RETURN jsonb_build_object('network',v_network,'workspace',v_workspace);
END
$$;

-- Same as 20261001120000 with sample cases left out of speed to lead.
CREATE OR REPLACE FUNCTION public.lead_capture_metrics(p_since timestamptz DEFAULT NULL)
RETURNS TABLE(lead_source text, leads integer, touched integer, within_target integer, median_seconds numeric)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH scoped AS (
    SELECT c.lead_source,
           extract(epoch FROM (c.first_touch_at - c.lead_captured_at)) AS seconds,
           o.lead_response_target_minutes * 60 AS target_seconds
      FROM public.cases AS c
      JOIN public.orgs AS o ON o.id = c.org_id
     WHERE c.org_id = public.current_org_id()
       AND c.lead_captured_at IS NOT NULL
       AND NOT c.is_sample
       AND (p_since IS NULL OR c.lead_captured_at >= p_since)
  )
  SELECT CASE WHEN grouping(s.lead_source) = 1 THEN '*' ELSE s.lead_source END AS lead_source,
         count(*)::integer AS leads,
         count(s.seconds)::integer AS touched,
         count(*) FILTER (WHERE s.seconds IS NOT NULL AND s.seconds >= 0 AND s.seconds <= s.target_seconds)::integer AS within_target,
         round((percentile_cont(0.5) WITHIN GROUP (ORDER BY s.seconds) FILTER (WHERE s.seconds IS NOT NULL AND s.seconds >= 0))::numeric, 1) AS median_seconds
    FROM scoped AS s
   GROUP BY GROUPING SETS ((s.lead_source), ())
   ORDER BY grouping(s.lead_source) DESC, leads DESC, lead_source
$$;

-- Same as 20261108120000 with sample rows left out of the morning summary:
-- a workspace with only sample steps due gets no email.
CREATE OR REPLACE FUNCTION public.email_daily_summary_counts(p_user_id uuid, p_day date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (SELECT m.org_id FROM public.org_members m WHERE m.user_id = p_user_id),
  mine AS (
    SELECT coalesce(f.snoozed_until, f.due_on) AS day
      FROM public.follow_ups f
      JOIN me ON me.org_id = f.org_id
      LEFT JOIN public.cases c ON c.id = f.case_id
     WHERE f.status = 'open'
       AND NOT f.is_sample
       AND coalesce(f.assigned_to, c.assigned_to, f.owner_id) = p_user_id
       AND (c.id IS NULL OR c.status NOT IN ('closed', 'lost'))
  )
  SELECT jsonb_build_object(
    'new_leads', (SELECT count(*) FROM public.cases c JOIN me ON me.org_id = c.org_id
                   WHERE c.lead_captured_at IS NOT NULL AND c.first_touch_at IS NULL
                     AND NOT c.is_sample
                     AND c.status NOT IN ('closed', 'lost')
                     AND (c.assigned_to IS NULL OR c.assigned_to = p_user_id)),
    'due_today', (SELECT count(*) FROM mine WHERE day = p_day),
    'overdue', (SELECT count(*) FROM mine WHERE day < p_day),
    'answers', (SELECT count(*) FROM public.placement_request_recipients x
                  JOIN public.placement_requests r ON r.id = x.request_id
                 WHERE r.created_by = p_user_id AND r.status = 'open'
                   AND x.status IN ('responded', 'declined') AND NOT x.entered_by_practice
                   AND x.responded_at > now() - interval '24 hours'))
$$;

-- Same as 20261126120000 with sample steps left out of the 9 AM overdue push.
CREATE OR REPLACE FUNCTION public.notify_overdue_follow_ups()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pref record;
  v_local timestamp;
  v_count integer := 0;
BEGIN
  FOR v_pref IN SELECT p.user_id, p.tz_offset_minutes, p.overdue_notified_on, m.org_id
                  FROM public.notification_preferences p
                  LEFT JOIN public.org_members m ON m.user_id = p.user_id
                 WHERE p.push_enabled AND p.overdue_mine LOOP
    v_local := (now() AT TIME ZONE 'UTC') + make_interval(mins => v_pref.tz_offset_minutes);
    IF extract(hour FROM v_local) <> 9 THEN CONTINUE; END IF;
    IF v_pref.overdue_notified_on IS NOT DISTINCT FROM v_local::date THEN CONTINUE; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.follow_ups f
        LEFT JOIN public.cases c ON c.id = f.case_id
       WHERE f.status = 'open'
         AND NOT f.is_sample
         AND coalesce(f.snoozed_until, f.due_on) < v_local::date
         AND (coalesce(f.assigned_to, c.assigned_to) = v_pref.user_id
              OR (coalesce(f.assigned_to, c.assigned_to) IS NULL
                  AND v_pref.org_id IS NOT NULL
                  AND f.org_id = v_pref.org_id))
    ) THEN CONTINUE; END IF;
    IF public.notify_enqueue(v_pref.user_id, 'overdue_mine', jsonb_build_object('day', v_local::date::text)) THEN
      v_count := v_count + 1;
    END IF;
    UPDATE public.notification_preferences SET overdue_notified_on = v_local::date WHERE user_id = v_pref.user_id;
  END LOOP;
  RETURN v_count;
END
$$;

-- ===========================================================================
-- 8. Only a client that can show sample rows is given them
-- ===========================================================================
-- Seeding is decided at sign-up, and the same account can be opened later
-- in another client: the builds already in the App Store (1.2, 1.4.0) load
-- every row, have no Sample badge, no Remove button, count every case in the
-- Business dashboard and set a phone reminder for every follow-up. So a
-- client has to say that it can show sample rows before it is given any:
-- it sends the request header x-referralfit-samples: 1 with every request
-- (src/lib/supabase.ts). To a request without the header a sample row is
-- not there.
--
-- This is a row-level rule (RESTRICTIVE: it can only take rows away from
-- what the workspace rules already allow, so the header can never show
-- anyone a row of another workspace). It binds the clients, anon and
-- authenticated, and names them on each rule: the service role skips
-- row-level security, and any other role (one made later, a dashboard or
-- reporting login) is not granted the two functions a rule calls, so a rule
-- reaching it would fail every read with "permission denied for function". It does not bind the database's own
-- functions: remove_sample_data, account deletion, joining a practice, the
-- senders and the statistics see sample rows as before, header or not.

-- Did this request say it can show sample rows? PostgREST hands the
-- request's headers to the database as one JSON object, names in lower
-- case. False when there is no request (no header to read), no such header,
-- another value, or a setting that is not JSON (the handler: it must never
-- be an error, every read of these tables goes through here).
CREATE OR REPLACE FUNCTION public.sample_rows_visible()
RETURNS boolean
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
BEGIN
  RETURN coalesce((nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-referralfit-samples') = '1', false);
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END
$$;
REVOKE ALL ON FUNCTION public.sample_rows_visible() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sample_rows_visible() TO anon, authenticated, service_role;

-- The caller's own sample cases or sample programs, by id: what a child
-- table has to hide with them. A handful of ids, read through the small
-- index on sample rows.
CREATE OR REPLACE FUNCTION public.sample_parent_ids(p_table text)
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE p_table
    WHEN 'cases' THEN ARRAY(SELECT c.id FROM public.cases c WHERE c.org_id = public.current_org_id() AND c.is_sample)
    WHEN 'partners' THEN ARRAY(SELECT p.id FROM public.partners p WHERE p.org_id = public.current_org_id() AND p.is_sample)
  END
$$;
REVOKE ALL ON FUNCTION public.sample_parent_ids(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sample_parent_ids(text) TO anon, authenticated, service_role;

-- The five root tables. Each rule is one comparison a row. The header is
-- read once a statement (the sub-select), not once a row. FOR ALL: a hidden
-- row cannot be read, changed or deleted, and a row that would be hidden
-- (a follow-up on a sample case) cannot be added.
DROP POLICY IF EXISTS "partners: sample rows on request" ON public.partners;
CREATE POLICY "partners: sample rows on request" ON public.partners AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (NOT is_sample OR (SELECT public.sample_rows_visible()))
  WITH CHECK (NOT is_sample OR (SELECT public.sample_rows_visible()));
DROP POLICY IF EXISTS "cases: sample rows on request" ON public.cases;
CREATE POLICY "cases: sample rows on request" ON public.cases AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (NOT is_sample OR (SELECT public.sample_rows_visible()))
  WITH CHECK (NOT is_sample OR (SELECT public.sample_rows_visible()));
DROP POLICY IF EXISTS "referrals: sample rows on request" ON public.referrals;
CREATE POLICY "referrals: sample rows on request" ON public.referrals AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (NOT is_sample OR (SELECT public.sample_rows_visible()))
  WITH CHECK (NOT is_sample OR (SELECT public.sample_rows_visible()));
DROP POLICY IF EXISTS "match_profiles: sample rows on request" ON public.match_profiles;
CREATE POLICY "match_profiles: sample rows on request" ON public.match_profiles AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (NOT is_sample OR (SELECT public.sample_rows_visible()))
  WITH CHECK (NOT is_sample OR (SELECT public.sample_rows_visible()));
DROP POLICY IF EXISTS "follow_ups: sample rows on request" ON public.follow_ups;
CREATE POLICY "follow_ups: sample rows on request" ON public.follow_ups AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (NOT is_sample OR (SELECT public.sample_rows_visible()))
  WITH CHECK (NOT is_sample OR (SELECT public.sample_rows_visible()));

-- The child tables a client loads whole, not one case or program at a time
-- (the builds in the App Store: contacts and stage history and benefits
-- checks for the Business dashboard and search, contact history, the
-- practice's own credential checks, favorites). A child of a hidden parent
-- is hidden. With the header the second half is never worked out. Without
-- it the workspace's sample ids are read once a statement and each row is
-- compared with that short list. The other child tables (timeline, plan,
-- assessments, placement decisions) are only ever read for one case or
-- match the client already holds, and it cannot hold a hidden one.
DROP POLICY IF EXISTS "case_contacts: sample rows on request" ON public.case_contacts;
CREATE POLICY "case_contacts: sample rows on request" ON public.case_contacts AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.sample_rows_visible()) OR case_id <> ALL ((SELECT public.sample_parent_ids('cases'))::uuid[]));
DROP POLICY IF EXISTS "case_stage_history: sample rows on request" ON public.case_stage_history;
CREATE POLICY "case_stage_history: sample rows on request" ON public.case_stage_history AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.sample_rows_visible()) OR case_id <> ALL ((SELECT public.sample_parent_ids('cases'))::uuid[]));
DROP POLICY IF EXISTS "vob_requests: sample rows on request" ON public.vob_requests;
CREATE POLICY "vob_requests: sample rows on request" ON public.vob_requests AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.sample_rows_visible()) OR case_id <> ALL ((SELECT public.sample_parent_ids('cases'))::uuid[]));
DROP POLICY IF EXISTS "touches: sample rows on request" ON public.touches;
CREATE POLICY "touches: sample rows on request" ON public.touches AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.sample_rows_visible()) OR partner_id <> ALL ((SELECT public.sample_parent_ids('partners'))::uuid[]));
DROP POLICY IF EXISTS "program_credentials: sample rows on request" ON public.program_credentials;
CREATE POLICY "program_credentials: sample rows on request" ON public.program_credentials AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.sample_rows_visible()) OR partner_id IS NULL
         OR partner_id <> ALL ((SELECT public.sample_parent_ids('partners'))::uuid[]));
DROP POLICY IF EXISTS "user_favorites: sample rows on request" ON public.user_favorites;
CREATE POLICY "user_favorites: sample rows on request" ON public.user_favorites AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING ((SELECT public.sample_rows_visible()) OR target_type <> 'partner'
         OR target_id <> ALL ((SELECT public.sample_parent_ids('partners'))::uuid[]));

COMMIT;
