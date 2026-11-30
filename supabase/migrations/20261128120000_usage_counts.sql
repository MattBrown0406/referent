-- ReferralFit - privacy-safe usage counts (2026-11-28).
--
-- How often each feature is used, per practice (workspace), per day. Only
-- ReferralFit staff read it (docs/USAGE_COUNTS.md).
--
--   1. usage_features: the fixed list of feature keys that may be counted.
--      A key marked 'server' is counted by the database only, never taken
--      from the app.
--   2. usage_counts: one row per (workspace, day, feature) with a number.
--      Nothing else is stored: no user id, no case, client, partner or
--      program id, no text a person typed. The feature column can only hold
--      a key from the list (foreign key).
--   3. Clients cannot read or write either table (row level security on, no
--      policy, no grant). The app adds counts only through count_use(),
--      which writes for the caller's own workspace and for today only (the
--      server's date, in UTC), ignores unknown keys, takes at most 500 per
--      feature per call and holds at most 5,000 per feature per workspace
--      per day.
--   4. assessment_received is counted here, when a family finishes an
--      assessment on the web page (no app is open then).
--   5. Staff read through usage_by_practice() and usage_totals(), which
--      refuse (42501) anyone who is not a platform admin
--      (public.is_platform_admin(), as the other staff queues).
--   6. Rows go with their workspace (ON DELETE CASCADE) and after 400 days,
--      every day (pg_cron, where it is on).
--
-- The app keeps working without this migration: it drops its counts quietly
-- until count_use() exists. Safe to re-run. Transit-safe: ASCII only, no
-- backslashes, every statement under 3,700 characters.

BEGIN;

-- ===========================================================================
-- 1. The feature list
-- ===========================================================================

CREATE TABLE IF NOT EXISTS public.usage_features (
  feature text PRIMARY KEY CHECK (feature ~ '^[a-z][a-z0-9_]{2,39}$'),
  source text NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'server'))
);
ALTER TABLE public.usage_features ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.usage_features FROM PUBLIC, anon, authenticated, service_role;

-- The same keys as src/lib/usage-features.ts (scripts/usage-test.mjs checks).
INSERT INTO public.usage_features (feature, source) VALUES
  ('app_opened', 'app'),
  ('lead_created', 'app'),
  ('case_created', 'app'),
  ('case_closed', 'app'),
  ('partner_added', 'app'),
  ('partners_imported', 'app'),
  ('match_started', 'app'),
  ('match_saved', 'app'),
  ('match_from_assessment', 'app'),
  ('explain_opened', 'app'),
  ('explain_shared', 'app'),
  ('placement_request_sent', 'app'),
  ('placement_answer_logged', 'app'),
  ('packet_shared', 'app'),
  ('referral_logged', 'app'),
  ('outcome_logged', 'app'),
  ('follow_up_sent', 'app'),
  ('ai_draft', 'app'),
  ('day_review_run', 'app'),
  ('day_review_approved', 'app'),
  ('recorder_connected', 'app'),
  ('share_received', 'app'),
  ('voice_note', 'app'),
  ('conversation_file', 'app'),
  ('assessment_sent', 'app'),
  ('case_brief_shared', 'app'),
  ('card_read', 'app'),
  ('level_of_care_rated', 'app'),
  ('benefits_saved', 'app'),
  ('vob_requested', 'app'),
  ('handoff_sent', 'app'),
  ('intake_link_shared', 'app'),
  ('directory_viewed', 'app'),
  ('directory_submitted', 'app'),
  ('sample_removed', 'app'),
  ('program_invited', 'app'),
  ('assessment_received', 'server')
ON CONFLICT (feature) DO UPDATE SET source = EXCLUDED.source;

-- ===========================================================================
-- 2. The counts
-- ===========================================================================

CREATE TABLE IF NOT EXISTS public.usage_counts (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  day date NOT NULL,
  feature text NOT NULL REFERENCES public.usage_features(feature) ON UPDATE CASCADE,
  count integer NOT NULL CHECK (count BETWEEN 1 AND 5000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, day, feature)
);
CREATE INDEX IF NOT EXISTS usage_counts_day_idx ON public.usage_counts (day);

ALTER TABLE public.usage_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.usage_counts FROM PUBLIC, anon, authenticated, service_role;

-- Today, as the counts see it: the server's date in UTC.
CREATE OR REPLACE FUNCTION public.usage_today()
RETURNS date
LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$ SELECT (now() AT TIME ZONE 'UTC')::date $$;
REVOKE ALL ON FUNCTION public.usage_today() FROM PUBLIC, anon, authenticated, service_role;

-- Internal: add to one workspace's count for today. Only a key on the list
-- is kept, and a day never holds more than 5,000 of one feature.
CREATE OR REPLACE FUNCTION public.usage_add(p_org uuid, p_feature text, p_count integer)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.usage_counts AS u (org_id, day, feature, count)
  SELECT p_org, public.usage_today(), f.feature, least(p_count, 5000)
    FROM public.usage_features f
   WHERE f.feature = p_feature AND p_org IS NOT NULL AND p_count >= 1
  ON CONFLICT (org_id, day, feature) DO UPDATE
    SET count = least(u.count + EXCLUDED.count, 5000), updated_at = now()
$$;
REVOKE ALL ON FUNCTION public.usage_add(uuid, text, integer) FROM PUBLIC, anon, authenticated, service_role;

-- ===========================================================================
-- 3. What the app calls
-- ===========================================================================

-- p_counts: a JSON object of feature key to a whole number, for example
-- {"lead_created": 1, "match_saved": 2}. Added to the caller's own workspace
-- for today (UTC). p_user names the account the counts were kept for: the
-- call is refused (42501) when another account is signed in by then, so one
-- account's counts never land on another's workspace. Anything that is not
-- on the list, is marked 'server', or is not a number of 1 or more is
-- ignored without an error. Each feature takes at most 500 per call and a
-- day holds at most 5,000. Answers how many features were counted.
CREATE OR REPLACE FUNCTION public.count_use(p_user uuid, p_counts jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_org uuid;
  v_taken integer := 0;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
  END IF;
  IF p_user IS DISTINCT FROM v_user THEN
    RAISE EXCEPTION 'These counts are for another account' USING ERRCODE = '42501';
  END IF;
  IF p_counts IS NULL OR jsonb_typeof(p_counts) <> 'object' THEN
    RETURN 0;
  END IF;
  SELECT m.org_id INTO v_org FROM public.org_members m WHERE m.user_id = v_user;
  IF v_org IS NULL THEN
    RETURN 0;
  END IF;
  WITH sent AS (
    SELECT e.key AS feature,
           CASE WHEN jsonb_typeof(e.value) = 'number' THEN floor((e.value #>> '{}')::numeric) END AS n
      FROM jsonb_each(p_counts) e
      JOIN public.usage_features f ON f.feature = e.key AND f.source = 'app'
  ), added AS (
    INSERT INTO public.usage_counts AS u (org_id, day, feature, count)
    SELECT v_org, public.usage_today(), s.feature, least(s.n, 500)::integer
      FROM sent s
     WHERE s.n >= 1
     ORDER BY s.feature
    ON CONFLICT (org_id, day, feature) DO UPDATE
      SET count = least(u.count + EXCLUDED.count, 5000), updated_at = now()
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_taken FROM added;
  RETURN v_taken;
END
$$;
REVOKE ALL ON FUNCTION public.count_use(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.count_use(uuid, jsonb) TO authenticated;

-- ===========================================================================
-- 4. Counted on the server: a family finished an assessment
-- ===========================================================================

-- Never stops the family's submit: any failure here is swallowed.
CREATE OR REPLACE FUNCTION public.usage_count_assessment_received()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM public.usage_add((SELECT c.org_id FROM public.cases c WHERE c.id = NEW.case_id), 'assessment_received', 1);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.usage_count_assessment_received() FROM PUBLIC, anon, authenticated, service_role;

-- Only where family assessments exist (migration 20261109140000).
DO $do$
BEGIN
  IF to_regclass('public.family_assessments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS family_assessments_usage_count ON public.family_assessments;
    CREATE TRIGGER family_assessments_usage_count
      AFTER UPDATE OF status ON public.family_assessments
      FOR EACH ROW WHEN (NEW.status = 'submitted' AND OLD.status IS DISTINCT FROM 'submitted')
      EXECUTE FUNCTION public.usage_count_assessment_received();
  END IF;
END
$do$;

-- ===========================================================================
-- 5. ReferralFit staff read (platform admins)
-- ===========================================================================

-- The days a report covers: p_to is today (UTC) unless an earlier day is
-- given, p_from is 30 days by default, and never more than 400 days.
CREATE OR REPLACE FUNCTION public.usage_range(p_from date, p_to date)
RETURNS TABLE (range_from date, range_to date)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT greatest(least(coalesce(p_from, t.range_to - 29), t.range_to), t.range_to - 399), t.range_to
    FROM (SELECT least(coalesce(p_to, public.usage_today()), public.usage_today()) AS range_to) t
$$;
REVOKE ALL ON FUNCTION public.usage_range(date, date) FROM PUBLIC, anon, authenticated, service_role;

-- One row per practice that has any count on file: its name, the last day it
-- was active (any day on file, not only in the range), and for the range how
-- many days it was active, its total, and its count per feature as a JSON
-- object. Most recently active first, at most 500 practices.
CREATE OR REPLACE FUNCTION public.usage_by_practice(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE (
  practice_id uuid, practice_name text, last_active_day date, active_days integer, total_uses bigint, feature_counts jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from date;
  v_to date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform admins can read usage counts' USING ERRCODE = '42501';
  END IF;
  SELECT r.range_from, r.range_to INTO v_from, v_to FROM public.usage_range(p_from, p_to) r;
  RETURN QUERY
  WITH per_feature AS (
    SELECT u.org_id, u.feature, sum(u.count)::bigint AS uses
      FROM public.usage_counts u
     WHERE u.day BETWEEN v_from AND v_to
     GROUP BY u.org_id, u.feature
  ), ranged AS (
    SELECT p.org_id, sum(p.uses)::bigint AS uses, jsonb_object_agg(p.feature, p.uses) AS by_feature
      FROM per_feature p GROUP BY p.org_id
  ), days AS (
    SELECT u.org_id, count(DISTINCT u.day)::integer AS n
      FROM public.usage_counts u
     WHERE u.day BETWEEN v_from AND v_to
     GROUP BY u.org_id
  ), seen AS (
    SELECT u.org_id, max(u.day) AS last_day FROM public.usage_counts u GROUP BY u.org_id
  )
  SELECT o.id, o.name, s.last_day, coalesce(d.n, 0), coalesce(r.uses, 0)::bigint, coalesce(r.by_feature, '{}'::jsonb)
    FROM seen s
    JOIN public.orgs o ON o.id = s.org_id
    LEFT JOIN ranged r ON r.org_id = s.org_id
    LEFT JOIN days d ON d.org_id = s.org_id
   ORDER BY s.last_day DESC, coalesce(r.uses, 0) DESC, o.name, o.id
   LIMIT 500;
END
$$;
REVOKE ALL ON FUNCTION public.usage_by_practice(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usage_by_practice(date, date) TO authenticated;

-- Every practice together, for the range: how many were active at all, per
-- day and per week (weeks start on Monday), and per feature the total and
-- how many practices used it.
CREATE OR REPLACE FUNCTION public.usage_totals(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from date;
  v_to date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Only platform admins can read usage counts' USING ERRCODE = '42501';
  END IF;
  SELECT r.range_from, r.range_to INTO v_from, v_to FROM public.usage_range(p_from, p_to) r;
  RETURN jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'active_practices', (SELECT count(DISTINCT u.org_id) FROM public.usage_counts u WHERE u.day BETWEEN v_from AND v_to),
    'by_day', coalesce((
      SELECT jsonb_agg(jsonb_build_object('day', x.day, 'practices', x.n) ORDER BY x.day)
        FROM (SELECT u.day, count(DISTINCT u.org_id) AS n FROM public.usage_counts u
               WHERE u.day BETWEEN v_from AND v_to GROUP BY u.day) x), '[]'::jsonb),
    'by_week', coalesce((
      SELECT jsonb_agg(jsonb_build_object('week', x.week, 'practices', x.n) ORDER BY x.week)
        FROM (SELECT date_trunc('week', u.day::timestamp)::date AS week, count(DISTINCT u.org_id) AS n
                FROM public.usage_counts u
               WHERE u.day BETWEEN v_from AND v_to GROUP BY 1) x), '[]'::jsonb),
    'by_feature', coalesce((
      SELECT jsonb_object_agg(x.feature, jsonb_build_object('uses', x.uses, 'practices', x.n))
        FROM (SELECT u.feature, sum(u.count)::bigint AS uses, count(DISTINCT u.org_id) AS n
                FROM public.usage_counts u
               WHERE u.day BETWEEN v_from AND v_to GROUP BY u.feature) x), '{}'::jsonb)
  );
END
$$;
REVOKE ALL ON FUNCTION public.usage_totals(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usage_totals(date, date) TO authenticated;

-- ===========================================================================
-- 6. Kept 400 days
-- ===========================================================================

CREATE OR REPLACE FUNCTION public.usage_counts_prune()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM public.usage_counts WHERE day < public.usage_today() - 400;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;
REVOKE ALL ON FUNCTION public.usage_counts_prune() FROM PUBLIC, anon, authenticated, service_role;

-- Daily, where pg_cron is on (harmless elsewhere, and a re-run replaces the job).
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'referralfit-usage-counts-prune-daily') THEN
      PERFORM cron.unschedule('referralfit-usage-counts-prune-daily');
    END IF;
    PERFORM cron.schedule('referralfit-usage-counts-prune-daily', '55 3 * * *', 'SELECT public.usage_counts_prune()');
  END IF;
END
$do$;

-- Self-check: clients hold nothing on either table. If a grant made by
-- another role survived the REVOKE above, stop and change nothing.
DO $do$
DECLARE
  v_left text;
BEGIN
  SELECT string_agg(t.name || ' to ' || r.name || ': ' || p.name, ', ') INTO v_left
    FROM (VALUES ('public.usage_counts'), ('public.usage_features')) t(name)
   CROSS JOIN (VALUES ('anon'), ('authenticated')) r(name)
   CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(name)
   WHERE has_table_privilege(r.name, t.name, p.name);
  IF v_left IS NOT NULL THEN
    RAISE EXCEPTION 'Usage tables are still open to clients (%)', v_left;
  END IF;
END
$do$;

COMMIT;
