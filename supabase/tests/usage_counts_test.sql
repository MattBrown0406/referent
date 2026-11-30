-- Focused coverage for 20261128120000_usage_counts.sql: counts per practice,
-- per day, per feature. Own workspace only, the fixed feature list, the
-- caps, staff-only reads, and rows going with the workspace.
-- Run after a local migration reset with: supabase test db
--
-- This file is never pasted into production.

BEGIN;
SELECT plan(46);

-- a1 is ReferralFit staff (a platform admin). u1 and u3 share practice A
-- (u3 joined it). u2 is practice B, alone.
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES
  ('a1000000-0000-0000-0000-0000000000c5', 'staff-c5@example.test', '{"practice_name":"ReferralFit staff"}'),
  ('c1000000-0000-0000-0000-0000000000c5', 'owner-a-c5@example.test', '{"practice_name":"Practice A"}'),
  ('c2000000-0000-0000-0000-0000000000c5', 'owner-b-c5@example.test', '{"practice_name":"Practice B"}'),
  ('c3000000-0000-0000-0000-0000000000c5', 'member-a-c5@example.test', '{"practice_name":"Soon gone"}');
INSERT INTO public.platform_admins (user_id) VALUES ('a1000000-0000-0000-0000-0000000000c5');
SELECT set_config('test.org_a', org_id::text, true) FROM public.org_members WHERE user_id = 'c1000000-0000-0000-0000-0000000000c5';
SELECT set_config('test.org_b', org_id::text, true) FROM public.org_members WHERE user_id = 'c2000000-0000-0000-0000-0000000000c5';
UPDATE public.org_members SET org_id = current_setting('test.org_a')::uuid, role = 'member'
 WHERE user_id = 'c3000000-0000-0000-0000-0000000000c5';
SELECT set_config('test.today', ((now() AT TIME ZONE 'UTC')::date)::text, true);

-- ===========================================================================
-- A. Schema and grants
-- ===========================================================================

SELECT has_table('public', 'usage_counts', 'usage_counts exists');
SELECT ok(
  (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.usage_counts'::regclass, 'public.usage_features'::regclass)),
  'row level security is on for both tables'
);
SELECT is(
  (SELECT count(*)::integer FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('usage_counts', 'usage_features')),
  0,
  'and no policy opens either table'
);
SELECT is(
  (SELECT count(*)::integer
     FROM (VALUES ('public.usage_counts'), ('public.usage_features')) t(name)
    CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) r(name)
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(name)
    WHERE has_table_privilege(r.name, t.name, p.name)),
  0,
  'no client role holds any privilege on either table'
);
SELECT is(
  (SELECT array_agg(column_name::text ORDER BY column_name) FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'usage_counts'),
  ARRAY['count', 'day', 'feature', 'org_id', 'updated_at'],
  'a workspace, a day, a feature key and a number: nothing that names a person, a case or a program'
);
SELECT is(
  (SELECT array_agg(a.attname::text ORDER BY a.attnum)
     FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
    WHERE i.indrelid = 'public.usage_counts'::regclass AND i.indisprimary),
  ARRAY['org_id', 'day', 'feature'],
  'one row per workspace, day and feature'
);
SELECT ok(
  has_function_privilege('authenticated', 'public.count_use(uuid, jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.count_use(uuid, jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.usage_by_practice(date, date)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.usage_totals(date, date)', 'EXECUTE'),
  'signed-in users count; signed-out callers reach nothing'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.usage_add(uuid, text, integer)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.usage_add(uuid, text, integer)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.usage_counts_prune()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.usage_count_assessment_received()', 'EXECUTE'),
  'the internal functions (add for any workspace, prune) are closed to clients'
);

-- The same keys as src/lib/usage-features.ts (scripts/usage-test.mjs checks
-- this list against it).
SELECT is(
  (SELECT array_agg(feature ORDER BY feature) FROM public.usage_features WHERE source = 'app'),
  (SELECT array_agg(k ORDER BY k) FROM unnest(ARRAY[
    'app_opened', 'lead_created', 'case_created', 'case_closed', 'partner_added', 'partners_imported',
    'match_started', 'match_saved', 'match_from_assessment', 'explain_opened', 'explain_shared',
    'placement_request_sent', 'placement_answer_logged', 'packet_shared', 'referral_logged', 'outcome_logged',
    'follow_up_sent', 'ai_draft', 'day_review_run', 'day_review_approved', 'recorder_connected', 'share_received',
    'voice_note', 'conversation_file', 'assessment_sent', 'case_brief_shared', 'card_read', 'level_of_care_rated', 'benefits_saved',
    'vob_requested', 'handoff_sent', 'intake_link_shared', 'directory_viewed', 'directory_submitted',
    'sample_removed', 'program_invited'
  ]) k),
  'the app''s feature keys are the fixed list'
);
SELECT is(
  (SELECT array_agg(feature ORDER BY feature) FROM public.usage_features WHERE source = 'server'),
  ARRAY['assessment_received'],
  'one key is counted by the server only'
);

-- ===========================================================================
-- B. Counting: own workspace, today, listed keys only
-- ===========================================================================

SET LOCAL ROLE anon;
SELECT throws_ok(
  $$ SELECT public.count_use('c1000000-0000-0000-0000-0000000000c5', '{"lead_created":1}'::jsonb) $$,
  '42501', NULL, 'signed out cannot count'
);
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
SELECT is(
  public.count_use('c1000000-0000-0000-0000-0000000000c5', '{
    "lead_created": 2, "match_saved": 1, "explain_opened": 1.9,
    "Sarah called about her son Jake": 3, "LEAD_CREATED": 4, "lead_created ": 5,
    "assessment_received": 6,
    "case_created": "7", "case_closed": -1, "partner_added": 0, "voice_note": null,
    "card_read": {"n": 1}, "ai_draft": [1], "handoff_sent": true, "packet_shared": 0.4
  }'::jsonb),
  3,
  'only listed keys with a number of 1 or more are counted; the rest are ignored without an error'
);
SELECT throws_ok($$ SELECT * FROM public.usage_counts $$, '42501', NULL, 'the app cannot read the counts');
SELECT throws_ok($$ SELECT * FROM public.usage_features $$, '42501', NULL, 'nor the feature list');
SELECT throws_ok(
  format($$ INSERT INTO public.usage_counts (org_id, day, feature, count) VALUES (%L, current_date, 'lead_created', 9) $$, current_setting('test.org_b')),
  '42501', NULL, 'nor write a row itself, for its own workspace or another'
);
SELECT throws_ok($$ SELECT public.usage_add(public.current_org_id(), 'lead_created', 9) $$, '42501', NULL,
  'nor call the internal add');
RESET ROLE;
SELECT is(
  (SELECT string_agg(feature || '=' || count, ',' ORDER BY feature) FROM public.usage_counts),
  'explain_opened=1,lead_created=2,match_saved=1',
  'what was kept: the key and a whole number'
);
SELECT is(
  (SELECT array_agg(DISTINCT org_id::text || ':' || day::text) FROM public.usage_counts),
  ARRAY[current_setting('test.org_a') || ':' || current_setting('test.today')],
  'for the caller''s own workspace, on the server''s day (UTC)'
);

-- Shapes that are not an object: no error, nothing kept.
SET LOCAL ROLE authenticated;
SELECT is(
  (SELECT array_agg(public.count_use('c1000000-0000-0000-0000-0000000000c5', v) ORDER BY o)
     FROM (VALUES (1, '[{"lead_created":1}]'::jsonb), (2, '"lead_created"'::jsonb), (3, 'null'::jsonb), (4, '7'::jsonb), (5, NULL::jsonb), (6, '{}'::jsonb)) t(o, v)),
  ARRAY[0, 0, 0, 0, 0, 0],
  'anything that is not an object of counts is ignored without an error'
);
-- Another account's id: refused, nothing written.
SELECT throws_ok(
  $$ SELECT public.count_use('c2000000-0000-0000-0000-0000000000c5', '{"lead_created":50}'::jsonb) $$,
  '42501', NULL, 'counts kept for another account are refused'
);
SELECT throws_ok(
  $$ SELECT public.count_use(NULL, '{"lead_created":50}'::jsonb) $$,
  '42501', NULL, 'and so are counts that name no account'
);
-- Adding up, and the caps.
SELECT is(public.count_use('c1000000-0000-0000-0000-0000000000c5', '{"lead_created": 3, "directory_viewed": 100000}'::jsonb), 2,
  'a second call adds');
RESET ROLE;
SELECT is(
  (SELECT string_agg(feature || '=' || count, ',' ORDER BY feature) FROM public.usage_counts WHERE feature IN ('lead_created', 'directory_viewed')),
  'directory_viewed=500,lead_created=5',
  'to the same row, and one call counts at most 500 of a feature'
);
SET LOCAL ROLE authenticated;
SELECT public.count_use('c1000000-0000-0000-0000-0000000000c5', '{"directory_viewed": 1e30}'::jsonb) FROM generate_series(1, 12);
RESET ROLE;
SELECT is(
  (SELECT count FROM public.usage_counts WHERE feature = 'directory_viewed'),
  5000,
  'a day holds at most 5,000 of a feature, however often it is sent'
);

-- A teammate counts into the same practice; another practice into its own.
SELECT set_config('request.jwt.claim.sub', 'c3000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
SELECT is(public.count_use('c3000000-0000-0000-0000-0000000000c5', '{"lead_created": 1, "app_opened": 1}'::jsonb), 2, 'a teammate counts');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'c2000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
SELECT is(public.count_use('c2000000-0000-0000-0000-0000000000c5', '{"lead_created": 7, "app_opened": 1}'::jsonb), 2, 'another practice counts');
RESET ROLE;
SELECT is(
  (SELECT string_agg(CASE org_id::text WHEN current_setting('test.org_a') THEN 'A' WHEN current_setting('test.org_b') THEN 'B' ELSE '?' END
            || ':' || feature || '=' || count, ',' ORDER BY org_id::text = current_setting('test.org_b'), feature)
     FROM public.usage_counts WHERE feature IN ('lead_created', 'app_opened')),
  'A:app_opened=1,A:lead_created=6,B:app_opened=1,B:lead_created=7',
  'the teammate''s counts join practice A; practice B''s stay in practice B'
);
SELECT is(
  (SELECT count(*)::integer FROM public.usage_counts
    WHERE org_id::text NOT IN (current_setting('test.org_a'), current_setting('test.org_b'))),
  0,
  'and no other workspace got a row'
);
-- A user with no workspace: nothing kept, no error.
DELETE FROM public.org_members WHERE user_id = 'a1000000-0000-0000-0000-0000000000c5';
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
SELECT is(public.count_use('a1000000-0000-0000-0000-0000000000c5', '{"lead_created": 1}'::jsonb), 0, 'an account with no workspace counts nothing');
RESET ROLE;

-- The table itself refuses a key that is not on the list, whoever writes.
SELECT throws_ok(
  format($$ INSERT INTO public.usage_counts (org_id, day, feature, count) VALUES (%L, current_date, 'Jake R., 19, fentanyl', 1) $$, current_setting('test.org_a')),
  '23503', NULL, 'the feature column holds only a key from the list'
);
SELECT throws_ok(
  $$ INSERT INTO public.usage_features (feature) VALUES ('Jake R., 19') $$,
  '23514', NULL, 'and the list holds only short lowercase keys'
);

-- ===========================================================================
-- C. Counted on the server: a family finished an assessment
-- ===========================================================================

SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
INSERT INTO public.cases (id, title) VALUES ('ca100000-0000-0000-0000-0000000000c5', 'Usage test family');
RESET ROLE;
INSERT INTO public.family_assessments (id, case_id, recipient_name)
VALUES ('fa100000-0000-0000-0000-0000000000c5', 'ca100000-0000-0000-0000-0000000000c5', 'Parent');
UPDATE public.family_assessments SET status = 'started' WHERE id = 'fa100000-0000-0000-0000-0000000000c5';
SELECT is(
  (SELECT count(*)::integer FROM public.usage_counts WHERE feature = 'assessment_received'),
  0, 'an assessment that is only started is not counted'
);
UPDATE public.family_assessments SET status = 'submitted', submitted_at = now() WHERE id = 'fa100000-0000-0000-0000-0000000000c5';
UPDATE public.family_assessments SET status = 'submitted' WHERE id = 'fa100000-0000-0000-0000-0000000000c5';
SELECT is(
  (SELECT org_id::text || ':' || count FROM public.usage_counts WHERE feature = 'assessment_received'),
  current_setting('test.org_a') || ':1',
  'a finished assessment is counted once, for the practice whose case it is'
);

-- ===========================================================================
-- D. ReferralFit staff read; nobody else
-- ===========================================================================

-- Older days, written as the database owner (the app never can).
INSERT INTO public.usage_counts (org_id, day, feature, count) VALUES
  (current_setting('test.org_a')::uuid, current_setting('test.today')::date - 10, 'lead_created', 4),
  (current_setting('test.org_b')::uuid, current_setting('test.today')::date - 45, 'match_saved', 9),
  (current_setting('test.org_b')::uuid, current_setting('test.today')::date - 400, 'match_saved', 1),
  (current_setting('test.org_b')::uuid, current_setting('test.today')::date - 401, 'match_saved', 1);

SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT * FROM public.usage_by_practice() $$, '42501', NULL, 'a practice cannot read the per-practice report, not even its own row');
SELECT throws_ok($$ SELECT public.usage_totals() $$, '42501', NULL, 'nor the totals');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.usage_totals() $$, '42501', NULL, 'nor can a signed-out caller');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
SELECT is(
  (SELECT string_agg(practice_name || '|' || (last_active_day = current_setting('test.today')::date) || '|' || active_days || '|'
            || (feature_counts->>'lead_created') || '|' || coalesce(feature_counts->>'match_saved', '-'), ' / ' ORDER BY practice_name)
     FROM public.usage_by_practice(current_setting('test.today')::date - 6, NULL)
    WHERE practice_id::text IN (current_setting('test.org_a'), current_setting('test.org_b'))),
  'Practice A|true|1|6|1 / Practice B|true|1|7|-',
  'staff see each practice by name with its last active day and its counts for the last 7 days'
);
SELECT is(
  (SELECT string_agg(practice_name || '|' || active_days || '|' || (feature_counts->>'lead_created') || '|' || coalesce(feature_counts->>'match_saved', '-'),
            ' / ' ORDER BY practice_name)
     FROM public.usage_by_practice()
    WHERE practice_id::text IN (current_setting('test.org_a'), current_setting('test.org_b'))),
  'Practice A|2|10|1 / Practice B|1|7|-',
  'with no dates the report covers the last 30 days'
);
SELECT is(
  (SELECT string_agg(practice_name || '|' || last_active_day::text || '|' || active_days || '|' || total_uses, ' / ' ORDER BY practice_name)
     FROM public.usage_by_practice(current_setting('test.today')::date - 60, current_setting('test.today')::date - 40)
    WHERE practice_id::text IN (current_setting('test.org_a'), current_setting('test.org_b'))),
  'Practice A|' || current_setting('test.today') || '|0|0 / Practice B|' || current_setting('test.today') || '|1|9',
  'a practice with nothing in the range still shows, with the last day it was active at all'
);
SELECT is(
  (SELECT total_uses FROM public.usage_by_practice('2000-01-01', NULL) WHERE practice_id::text = current_setting('test.org_b')),
  (7 + 1 + 9)::bigint,
  'a report never covers more than 400 days (the row 400 days back is left out)'
);
-- Totals: counted against this test's two practices only where the local
-- database may hold other rows (it does not after a reset).
SELECT ok(
  (SELECT (t->>'active_practices')::integer >= 2
          AND (t->'by_feature'->'lead_created'->>'uses')::integer >= 13
          AND (t->'by_feature'->'lead_created'->>'practices')::integer >= 2
          AND jsonb_array_length(t->'by_day') >= 1 AND jsonb_array_length(t->'by_week') >= 1
          AND (t->>'to') = current_setting('test.today')
          AND (t->>'from') = (current_setting('test.today')::date - 6)::text
     FROM (SELECT public.usage_totals(current_setting('test.today')::date - 6, NULL) AS t) x),
  'staff see the totals: active practices, per day, per week, and per feature'
);
SELECT ok(
  (SELECT jsonb_agg(d->'day') @> to_jsonb(ARRAY[current_setting('test.today')])
          AND (SELECT (d2->>'practices')::integer FROM jsonb_array_elements(t->'by_day') d2 WHERE d2->>'day' = current_setting('test.today')) >= 2
     FROM (SELECT public.usage_totals() AS t) x, jsonb_array_elements(x.t->'by_day') d GROUP BY x.t),
  'active practices per day counts each practice once'
);
SELECT throws_ok($$ SELECT public.usage_counts_prune() $$, '42501', NULL, 'not even staff run the clean-up by hand through the app');
RESET ROLE;

-- ===========================================================================
-- E. Kept 400 days; gone with the workspace
-- ===========================================================================

SELECT is(public.usage_counts_prune(), 1, 'the daily clean-up removes rows older than 400 days');
SELECT is(
  (SELECT min(day) FROM public.usage_counts WHERE org_id = current_setting('test.org_b')::uuid),
  current_setting('test.today')::date - 400,
  'and keeps day 400'
);
-- Practice B's only member deletes the account: the workspace goes, and its counts with it.
SELECT set_config('request.jwt.claim.sub', 'c2000000-0000-0000-0000-0000000000c5', true);
SET LOCAL ROLE authenticated;
SELECT public.delete_own_account();
RESET ROLE;
SELECT is(
  (SELECT count(*)::integer FROM public.usage_counts WHERE org_id = current_setting('test.org_b')::uuid),
  0,
  'deleting a workspace deletes its counts'
);

SELECT * FROM finish();
ROLLBACK;
