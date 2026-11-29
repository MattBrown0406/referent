-- Focused coverage for 20261128140000_sample_workspace.sql.
-- Run after a local migration reset with: supabase test db
--
-- This file is never pasted into production.

BEGIN;
SELECT plan(87);

-- Actors. "The new build" sends sample_workspace: 1 with the practice name
-- (signUpMetadata in src/lib/auth-flows.ts).
--   s1  signs up in the new build             -> workspace S, seeded
--   s2  a teammate, moved into S as a member
--   t1  signs up in the new build             -> workspace T, seeded
--   d1  made in the dashboard (no metadata)   -> workspace D, not seeded
--   j1  signs up in the new build, then joins D with an invite
--   x1  signs up in the new build, then deletes the account
--   o1  signs up in an older build (practice name, no marker) -> not seeded
--   k1  sends the marker with no practice name                -> not seeded
--   z1  sends a practice name and a marker that is not 1      -> not seeded
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('51000000-0000-0000-0000-0000000000d5', 'sw-s1@example.test', '{"practice_name":"Sample Test Practice","display_name":"Sam","sample_workspace":1}'),
  ('53000000-0000-0000-0000-0000000000d5', 'sw-t1@example.test', '{"practice_name":"Other Practice","display_name":"Tess","sample_workspace":1}'),
  ('55000000-0000-0000-0000-0000000000d5', 'sw-j1@example.test', '{"practice_name":"Joiner Practice","display_name":"Jo","sample_workspace":1}'),
  ('56000000-0000-0000-0000-0000000000d5', 'sw-x1@example.test', '{"practice_name":"Leaving Practice","display_name":"Lee","sample_workspace":1}'),
  ('57000000-0000-0000-0000-0000000000d5', 'sw-o1@example.test', '{"practice_name":"Older Build Practice","display_name":"Ola"}'),
  ('58000000-0000-0000-0000-0000000000d5', 'sw-k1@example.test', '{"sample_workspace":1}'),
  ('59000000-0000-0000-0000-0000000000d5', 'sw-z1@example.test', '{"practice_name":"Other Marker Practice","display_name":"Zed","sample_workspace":0}');
INSERT INTO auth.users (id, email) VALUES
  ('52000000-0000-0000-0000-0000000000d5', 'sw-s2@example.test'),
  ('54000000-0000-0000-0000-0000000000d5', 'sw-d1@example.test');

SELECT set_config('test.org_s', org_id::text, true) FROM public.org_members WHERE user_id = '51000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_t', org_id::text, true) FROM public.org_members WHERE user_id = '53000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_d', org_id::text, true) FROM public.org_members WHERE user_id = '54000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_j', org_id::text, true) FROM public.org_members WHERE user_id = '55000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_x', org_id::text, true) FROM public.org_members WHERE user_id = '56000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_s2', org_id::text, true) FROM public.org_members WHERE user_id = '52000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_o', org_id::text, true) FROM public.org_members WHERE user_id = '57000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_k', org_id::text, true) FROM public.org_members WHERE user_id = '58000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.org_z', org_id::text, true) FROM public.org_members WHERE user_id = '59000000-0000-0000-0000-0000000000d5';
SELECT set_config('test.today', ((now() AT TIME ZONE 'America/Denver')::date)::text, true);

-- ===========================================================================
-- A. Schema and access
-- ===========================================================================

SELECT is(
  (SELECT count(*)::int FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'is_sample'
      AND table_name IN ('partners', 'cases', 'referrals', 'match_profiles', 'follow_ups')),
  5, 'the five root tables carry is_sample');
SELECT is(
  has_function_privilege('authenticated', 'public.seed_sample_workspace(uuid, uuid)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.seed_sample_workspace(uuid, uuid)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.sample_delete_rows(uuid)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.sample_seed_cases(uuid, uuid)', 'EXECUTE'),
  false, 'no client can seed a workspace or call the internal pieces');
SELECT is(
  has_function_privilege('authenticated', 'public.remove_sample_data()', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.remove_sample_data()', 'EXECUTE'),
  true, 'a signed-in member can remove sample data, an anonymous caller cannot');
SELECT is(
  has_column_privilege('authenticated', 'public.orgs', 'sample_seeded_at', 'UPDATE')
    OR has_column_privilege('authenticated', 'public.orgs', 'sample_removed_at', 'UPDATE'),
  false, 'a client cannot write the workspace''s sample dates');

-- ===========================================================================
-- B. Who is seeded, and with what
-- ===========================================================================

SELECT is(
  (SELECT (count(*) FILTER (WHERE is_sample))::text || ' of ' || count(*) FROM public.partners WHERE org_id = current_setting('test.org_s')::uuid),
  '8 of 8', 'a sign-up that asks for the sample workspace gets eight sample programs');
SELECT is(
  (SELECT string_agg(status, ',' ORDER BY status) FROM public.cases WHERE org_id = current_setting('test.org_s')::uuid AND is_sample),
  'consult,deciding,inquiry,intervention,placed', 'five sample cases at five stages');
SELECT is(
  (SELECT count(*)::int FROM public.follow_ups WHERE org_id = current_setting('test.org_s')::uuid AND is_sample AND status = 'open'),
  7, 'seven open sample follow-ups');
SELECT is(
  (SELECT (count(*) FILTER (WHERE due_on = current_setting('test.today')::date)) || '|'
       || (count(*) FILTER (WHERE due_on < current_setting('test.today')::date)) || '|'
       || (count(*) FILTER (WHERE due_on > current_setting('test.today')::date))
     FROM public.follow_ups WHERE org_id = current_setting('test.org_s')::uuid),
  '2|1|4', 'two due today, one overdue, four ahead');
SELECT is(
  (SELECT count(*)::int FROM public.referrals WHERE org_id = current_setting('test.org_s')::uuid AND is_sample AND admitted AND family_experience = 5),
  1, 'one sample referral has an outcome');
SELECT is(
  (SELECT count(*)::int FROM public.match_profiles m JOIN public.cases c ON c.match_profile_id = m.id
    WHERE m.org_id = current_setting('test.org_s')::uuid AND m.is_sample AND c.is_sample),
  1, 'one saved sample match, on its sample case');
SELECT is(
  (SELECT count(*)::int FROM public.case_benefits b JOIN public.cases c ON c.id = b.case_id
    WHERE c.org_id = current_setting('test.org_s')::uuid AND c.is_sample)
  + (SELECT count(*)::int FROM public.vob_requests v WHERE v.org_id = current_setting('test.org_s')::uuid),
  3, 'one sample case has its plan and two benefits answers');
SELECT is(
  (SELECT count(*)::int FROM public.partners
    WHERE is_sample AND (phone !~ '^[(][0-9]{3}[)] 555-01[0-9]{2}$' OR email !~ '@[a-z]+[.]example[.]com$'
       OR (website IS NOT NULL AND website !~ '^https://[a-z]+[.]example[.]com$') OR organization !~ '[(]sample[)]$'))
  + (SELECT count(*)::int FROM public.case_contacts ct JOIN public.cases c ON c.id = ct.case_id
      WHERE c.is_sample AND (ct.phone !~ '^[(][0-9]{3}[)] 555-01[0-9]{2}$' OR ct.email !~ '@example[.]com$')),
  0, 'every sample phone is a 555-01xx number, every address is example.com, every program is named (sample)');
SELECT is(
  (SELECT count(DISTINCT state)::int FROM public.partners WHERE org_id = current_setting('test.org_s')::uuid),
  8, 'the sample programs are in eight states');
SELECT is(
  (SELECT count(*)::int FROM public.cases WHERE is_sample AND lead_captured_at IS NOT NULL),
  0, 'no sample case is a captured lead');
SELECT is(
  (SELECT count(*)::int FROM public.notification_outbox) + (SELECT count(*)::int FROM public.email_outbox),
  0, 'seeding queues no push and no email');
SELECT is(
  (SELECT sample_seeded_at IS NOT NULL AND sample_removed_at IS NULL FROM public.orgs WHERE id = current_setting('test.org_s')::uuid),
  true, 'the workspace records that it was seeded');

SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_d')::uuid)
  + (SELECT count(*)::int FROM public.cases WHERE org_id = current_setting('test.org_d')::uuid)
  + (SELECT count(*)::int FROM public.follow_ups WHERE org_id = current_setting('test.org_d')::uuid),
  0, 'a user made with no sign-up data (dashboard, Center Portal, the App Review account) is not seeded');
SELECT is(
  (SELECT sample_seeded_at FROM public.orgs WHERE id = current_setting('test.org_d')::uuid),
  NULL, '...and its workspace is not marked as seeded');

-- The marker decides. An older build names its practice and sends no marker:
-- it has no badge and no Remove button, so it must open empty as before.
SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_o')::uuid)
  + (SELECT count(*)::int FROM public.cases WHERE org_id = current_setting('test.org_o')::uuid)
  + (SELECT count(*)::int FROM public.referrals WHERE org_id = current_setting('test.org_o')::uuid)
  + (SELECT count(*)::int FROM public.match_profiles WHERE org_id = current_setting('test.org_o')::uuid)
  + (SELECT count(*)::int FROM public.follow_ups WHERE org_id = current_setting('test.org_o')::uuid),
  0, 'a sign-up from an older build (practice name, no marker) gets an empty workspace');
SELECT is(
  (SELECT name || '|' || (sample_seeded_at IS NULL)::text FROM public.orgs WHERE id = current_setting('test.org_o')::uuid),
  'Older Build Practice|true', '...named as it asked, and not marked as seeded');
SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_k')::uuid)
  + (SELECT count(*)::int FROM public.cases WHERE org_id = current_setting('test.org_k')::uuid)
  + (SELECT count(*)::int FROM public.orgs WHERE id = current_setting('test.org_k')::uuid AND sample_seeded_at IS NOT NULL),
  0, 'the marker with no practice name seeds nothing');
SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_z')::uuid)
  + (SELECT count(*)::int FROM public.cases WHERE org_id = current_setting('test.org_z')::uuid)
  + (SELECT count(*)::int FROM public.orgs WHERE id = current_setting('test.org_z')::uuid AND sample_seeded_at IS NOT NULL),
  0, 'a marker that is not 1 seeds nothing');
SELECT is(
  (SELECT count(*)::int FROM public.orgs WHERE sample_seeded_at IS NOT NULL
      AND id IN (SELECT org_id FROM public.org_members WHERE user_id::text LIKE '5_000000-0000-0000-0000-0000000000d5')),
  4, 'of the nine sign-ups here, exactly the four that sent both are seeded');

SELECT is(public.seed_sample_workspace(current_setting('test.org_s')::uuid, '51000000-0000-0000-0000-0000000000d5'),
  false, 'seeding a seeded workspace again does nothing');
SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_s')::uuid),
  8, '...and adds no row');
INSERT INTO public.partners (id, owner_id, org_id, name, organization)
VALUES ('d1000000-0000-0000-0000-0000000000d5', '54000000-0000-0000-0000-0000000000d5', current_setting('test.org_d')::uuid, 'Real Contact', 'Real Program D');
SELECT is(public.seed_sample_workspace(current_setting('test.org_d')::uuid, '54000000-0000-0000-0000-0000000000d5'),
  false, 'a workspace that already has data is never seeded');
SELECT is(public.seed_sample_workspace(current_setting('test.org_s2')::uuid, '51000000-0000-0000-0000-0000000000d5'),
  false, 'a workspace is not seeded for someone who is not its member');

-- ===========================================================================
-- C. The marker cannot be set, cleared or crossed
-- ===========================================================================

-- s2 joins S as a member. Real rows in S, made by its owner.
UPDATE public.org_members SET org_id = current_setting('test.org_s')::uuid, role = 'member'
 WHERE user_id = '52000000-0000-0000-0000-0000000000d5';

SELECT set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;

INSERT INTO public.partners (id, owner_id, name, organization)
VALUES ('a1000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', 'Real Contact', 'Real Program S');
INSERT INTO public.cases (id, owner_id, title, status)
VALUES ('a2000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', 'Real family', 'inquiry');
INSERT INTO public.referrals (id, owner_id, partner_id, case_id, direction, referred_on, client_label, outcome)
VALUES ('a3000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', 'a1000000-0000-0000-0000-0000000000d5',
        'a2000000-0000-0000-0000-0000000000d5', 'outbound', CURRENT_DATE, 'Real client', 'Pending');
INSERT INTO public.follow_ups (id, owner_id, case_id, title, due_on)
VALUES ('a4000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', 'a2000000-0000-0000-0000-0000000000d5', 'Real step', CURRENT_DATE - 1);
INSERT INTO public.match_profiles (id, owner_id, client_label, level_of_care, state, insurance, case_id)
VALUES ('a5000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', 'Real match', 'Inpatient', 'OR', 'Cash pay', 'a2000000-0000-0000-0000-0000000000d5');

SELECT is(
  (SELECT bool_or(is_sample) FROM (
     SELECT is_sample FROM public.partners WHERE id = 'a1000000-0000-0000-0000-0000000000d5'
     UNION ALL SELECT is_sample FROM public.cases WHERE id = 'a2000000-0000-0000-0000-0000000000d5'
     UNION ALL SELECT is_sample FROM public.referrals WHERE id = 'a3000000-0000-0000-0000-0000000000d5'
     UNION ALL SELECT is_sample FROM public.follow_ups WHERE id = 'a4000000-0000-0000-0000-0000000000d5'
     UNION ALL SELECT is_sample FROM public.match_profiles WHERE id = 'a5000000-0000-0000-0000-0000000000d5') AS x),
  false, 'what a member adds is real');

SELECT throws_ok(
  $$ INSERT INTO public.partners (owner_id, name, organization, is_sample)
     VALUES ('51000000-0000-0000-0000-0000000000d5', 'Fake', 'Fake Program', true) $$,
  '42501', 'Only ReferralFit can mark a record as sample.', 'a client cannot insert a sample row');
SELECT throws_ok(
  $$ UPDATE public.partners SET is_sample = true WHERE id = 'a1000000-0000-0000-0000-0000000000d5' $$,
  '42501', 'A record cannot be changed between sample and real.', 'a real row cannot be made sample');
SELECT throws_ok(
  $$ UPDATE public.cases SET is_sample = false WHERE is_sample $$,
  '42501', 'A record cannot be changed between sample and real.', 'a sample row cannot be made real');
SELECT throws_ok(
  $$ UPDATE public.follow_ups SET is_sample = false, title = 'Mine now' WHERE is_sample $$,
  '42501', 'A record cannot be changed between sample and real.', '...not even together with another change');

-- A row made under a sample parent is sample, whatever the client sends.
INSERT INTO public.follow_ups (id, owner_id, case_id, title, due_on)
SELECT 'a6000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', id, 'Step on a sample case', CURRENT_DATE + 3
  FROM public.cases WHERE is_sample AND status = 'inquiry';
INSERT INTO public.referrals (id, owner_id, partner_id, case_id, direction, referred_on, client_label, outcome)
SELECT 'a7000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5',
       (SELECT id FROM public.partners WHERE is_sample AND state = 'OR'), id, 'outbound', CURRENT_DATE, 'Sample client', 'Pending'
  FROM public.cases WHERE is_sample AND status = 'inquiry';
INSERT INTO public.touches (id, owner_id, partner_id, kind, note, occurred_at)
SELECT 'a8000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', id, 'call', 'Tried it out.', now()
  FROM public.partners WHERE is_sample AND state = 'OR';
INSERT INTO public.case_events (id, owner_id, case_id, kind, body, occurred_at)
SELECT 'a9000000-0000-0000-0000-0000000000d5', '51000000-0000-0000-0000-0000000000d5', id, 'note', 'Tried a note.', now()
  FROM public.cases WHERE is_sample AND status = 'inquiry';
SELECT is(
  (SELECT is_sample FROM public.follow_ups WHERE id = 'a6000000-0000-0000-0000-0000000000d5')
    AND (SELECT is_sample FROM public.referrals WHERE id = 'a7000000-0000-0000-0000-0000000000d5'),
  true, 'a follow-up or referral made on a sample case is sample');

SELECT throws_ok(
  $$ INSERT INTO public.referrals (owner_id, partner_id, case_id, direction, referred_on, client_label, outcome)
     SELECT '51000000-0000-0000-0000-0000000000d5', 'a1000000-0000-0000-0000-0000000000d5', id, 'outbound', CURRENT_DATE, 'Mixed', 'Pending'
       FROM public.cases WHERE is_sample AND status = 'inquiry' $$,
  '22023', 'Sample records and real records cannot be linked. Add a real case or program to use here.',
  'a sample case cannot be referred to a real program');
SELECT throws_ok(
  $$ INSERT INTO public.referrals (owner_id, partner_id, case_id, direction, referred_on, client_label, outcome)
     SELECT '51000000-0000-0000-0000-0000000000d5', id, 'a2000000-0000-0000-0000-0000000000d5', 'outbound', CURRENT_DATE, 'Mixed', 'Pending'
       FROM public.partners WHERE is_sample AND state = 'OR' $$,
  '22023', 'Sample records and real records cannot be linked. Add a real case or program to use here.',
  'a real case cannot be referred to a sample program');
SELECT throws_ok(
  $$ UPDATE public.follow_ups SET case_id = (SELECT id FROM public.cases WHERE is_sample AND status = 'inquiry')
      WHERE id = 'a4000000-0000-0000-0000-0000000000d5' $$,
  '22023', 'Sample records and real records cannot be linked. Add a real case or program to use here.',
  'a real follow-up cannot be moved onto a sample case');
SELECT throws_ok(
  $$ UPDATE public.match_profiles SET assigned_partner_id = 'a1000000-0000-0000-0000-0000000000d5' WHERE is_sample $$,
  '22023', 'Sample records and real records cannot be linked. Add a real case or program to use here.',
  'a sample match cannot be assigned a real program');
SELECT lives_ok(
  $$ UPDATE public.partners SET note = 'Edited by the practice.', favorite = true WHERE is_sample AND state = 'OR' $$,
  'a sample row can still be edited');
SELECT throws_ok(
  $$ SELECT public.request_vob(jsonb_build_object('id', gen_random_uuid(), 'case_id', 'a2000000-0000-0000-0000-0000000000d5',
       'partner_id', (SELECT id FROM public.partners WHERE is_sample AND state = 'OR'), 'program_name', 'Pine Hollow Recovery (sample)',
       'note', '', 'due_on', CURRENT_DATE + 1, 'event_id', gen_random_uuid(), 'follow_up_id', gen_random_uuid())) $$,
  '22023', 'Sample records and real records cannot be linked. Add a real case or program to use here.',
  'a real family''s benefits cannot be checked with a sample program');
SELECT lives_ok(
  $$ SELECT public.request_vob(jsonb_build_object('id', 'aa000000-0000-0000-0000-0000000000d5',
       'case_id', (SELECT id FROM public.cases WHERE is_sample AND status = 'consult'),
       'partner_id', (SELECT id FROM public.partners WHERE is_sample AND state = 'CA'), 'program_name', 'Tidewater (sample)',
       'note', '', 'due_on', CURRENT_DATE + 1, 'event_id', gen_random_uuid(), 'follow_up_id', 'ab000000-0000-0000-0000-0000000000d5')) $$,
  'a sample family''s benefits can be checked with a sample program');
SELECT is(
  (SELECT is_sample FROM public.follow_ups WHERE id = 'ab000000-0000-0000-0000-0000000000d5'),
  true, '...and the reminder it sets is sample');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);

-- ===========================================================================
-- D. The Directory never sees a sample program
-- ===========================================================================

INSERT INTO public.global_partners (id, name, organization, types, city, state, status)
VALUES ('b1000000-0000-0000-0000-0000000000d5', 'Listing Contact', 'A Listed Program', ARRAY['Inpatient'], 'Bend', 'OR', 'active');
SELECT throws_ok(
  $$ UPDATE public.partners SET global_partner_id = 'b1000000-0000-0000-0000-0000000000d5'
      WHERE is_sample AND state = 'OR' AND org_id = current_setting('test.org_s')::uuid $$,
  '22023', 'This is sample data. Add a real program to share it with the Directory.',
  'a sample program cannot be linked to a Directory listing, even by the database owner');

SELECT set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok(
  $$ SELECT public.suggest_global_listing((SELECT id FROM public.partners WHERE is_sample AND state = 'FL')) $$,
  '22023', 'This is sample data. Add a real program to share it with the Directory.',
  'a sample program cannot be submitted to the Directory');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is(
  (SELECT count(*)::int FROM public.global_partners WHERE organization LIKE '%(sample)%')
  + (SELECT count(*)::int FROM public.partners WHERE is_sample AND global_partner_id IS NOT NULL),
  0, 'no listing was made from a sample program and none is linked');
REFRESH MATERIALIZED VIEW public.global_partner_stats;
SELECT is(
  (SELECT coalesce(sum(importing_orgs + referrals_12m), 0)::int FROM public.global_partner_stats),
  0, 'sample programs and referrals are in no listing''s network statistics');

-- ===========================================================================
-- E. Nothing is sent for a sample row
-- ===========================================================================

SELECT set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;

SELECT throws_ok(
  $$ SELECT public.create_placement_request(gen_random_uuid(), (SELECT id FROM public.match_profiles WHERE is_sample), '{}'::jsonb,
       ARRAY['a1000000-0000-0000-0000-0000000000d5'::uuid], 24, 'this_week', '') $$,
  '22023', 'This is sample data. Add a real case to send this.', 'a sample match cannot ask programs');
SELECT throws_ok(
  $$ SELECT public.create_placement_request(gen_random_uuid(), 'a5000000-0000-0000-0000-0000000000d5', '{}'::jsonb,
       ARRAY[(SELECT id FROM public.partners WHERE is_sample AND state = 'OR')], 24, 'this_week', '') $$,
  '22023', 'This is a sample program. Choose your own programs to ask.', 'a real match cannot ask a sample program');
SELECT throws_ok(
  $$ SELECT * FROM public.create_referral_handoff('a7000000-0000-0000-0000-0000000000d5', NULL,
       (SELECT id FROM public.partners WHERE is_sample AND state = 'OR'), 'Young adult', 'Admissions', '') $$,
  '22023', 'This is sample data. Add a real case to send this.', 'a sample referral gets no handoff link');
SELECT throws_ok(
  $$ SELECT public.family_assessment_send((SELECT id FROM public.cases WHERE is_sample AND status = 'consult'), 'Linh Tran', 'linh.tran@example.com', false) $$,
  '22023', 'This is sample data. Add a real case to send this.', 'a sample case sends no family assessment');
SELECT throws_ok(
  $$ INSERT INTO public.case_documents (owner_id, case_id, label, storage_path)
     SELECT '51000000-0000-0000-0000-0000000000d5', id, 'Scan', '51000000-0000-0000-0000-0000000000d5/' || id || '/x.pdf'
       FROM public.cases WHERE is_sample AND status = 'consult' $$,
  '22023', 'This is sample data. Add a real case to keep files.', 'a sample case holds no file');
SELECT throws_ok(
  $$ INSERT INTO public.case_integrations (owner_id, case_id, provider, record_type, external_id)
     SELECT '51000000-0000-0000-0000-0000000000d5', id, 'square', 'invoice', 'inv_1' FROM public.cases WHERE is_sample AND status = 'consult' $$,
  '22023', 'This is sample data. Add a real case to link a contract or payment.', 'a sample case links no contract or payment');

RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);

SELECT throws_ok(
  $$ INSERT INTO public.program_referrals (from_global_partner_id, from_display, to_org_id, to_display, case_id, family_label, consent_attested_at)
     SELECT 'b1000000-0000-0000-0000-0000000000d5', 'A Listed Program', org_id, 'Sample Test Practice', id, 'A family', now()
       FROM public.cases WHERE is_sample AND status = 'consult' AND org_id = current_setting('test.org_s')::uuid $$,
  '22023', 'This is sample data. Add a real case to use this.', 'a program referral never lands on a sample case');
SELECT is(
  (SELECT count(*)::int FROM public.placement_requests WHERE org_id = current_setting('test.org_s')::uuid)
  + (SELECT count(*)::int FROM public.referral_handoffs WHERE org_id = current_setting('test.org_s')::uuid)
  + (SELECT count(*)::int FROM public.family_assessments a JOIN public.cases c ON c.id = a.case_id WHERE c.org_id = current_setting('test.org_s')::uuid)
  + (SELECT count(*)::int FROM public.email_outbox WHERE user_id = '51000000-0000-0000-0000-0000000000d5'),
  0, 'none of those left a request, a link, an invite or an email behind');

-- ===========================================================================
-- F. No push, no email
-- ===========================================================================

INSERT INTO public.notification_preferences (user_id, push_enabled, overdue_mine, assigned_to_me, new_lead, tz_offset_minutes) VALUES
  ('51000000-0000-0000-0000-0000000000d5', true, true, true, true, 0),
  ('52000000-0000-0000-0000-0000000000d5', true, true, true, true, 0);
-- 9 AM where they are, whenever this runs.
UPDATE public.notification_preferences
   SET tz_offset_minutes = ((9 - extract(hour FROM (now() AT TIME ZONE 'UTC'))::integer + 24) % 24) * 60 - (CASE WHEN ((9 - extract(hour FROM (now() AT TIME ZONE 'UTC'))::integer + 24) % 24) > 14 THEN 1440 ELSE 0 END)
 WHERE user_id IN ('51000000-0000-0000-0000-0000000000d5', '52000000-0000-0000-0000-0000000000d5');
INSERT INTO public.push_tokens (expo_push_token, user_id, org_id, platform) VALUES
  ('ExponentPushToken[swowner000001]', '51000000-0000-0000-0000-0000000000d5', current_setting('test.org_s')::uuid, 'ios'),
  ('ExponentPushToken[swmember00001]', '52000000-0000-0000-0000-0000000000d5', current_setting('test.org_s')::uuid, 'ios');

-- Every sample step long overdue, every sample case a waiting lead, and the
-- one real step not due yet: the worst case for a leak.
UPDATE public.follow_ups SET due_on = CURRENT_DATE - 5 WHERE is_sample AND org_id = current_setting('test.org_s')::uuid;
UPDATE public.cases SET lead_captured_at = now() - interval '1 hour', first_touch_at = NULL
 WHERE is_sample AND org_id = current_setting('test.org_s')::uuid;
UPDATE public.follow_ups SET due_on = CURRENT_DATE + 5 WHERE id = 'a4000000-0000-0000-0000-0000000000d5';

SELECT is(public.notify_overdue_follow_ups(), 0, 'overdue sample steps send no overdue push');
SELECT is(
  public.email_daily_summary_counts('51000000-0000-0000-0000-0000000000d5', CURRENT_DATE),
  '{"new_leads": 0, "due_today": 0, "overdue": 0, "answers": 0}'::jsonb,
  'sample steps and sample cases are not in the morning summary');
-- The first-call pass still walks the case (its count is of attempts), and
-- the outbox refuses the push.
SELECT lives_ok($$ SELECT public.notify_missed_first_calls() $$, 'the first-call pass runs over sample cases');
SELECT is((SELECT count(*)::int FROM public.notification_outbox), 0, 'a sample case never sends the first-call push');
UPDATE public.cases SET assigned_to = '52000000-0000-0000-0000-0000000000d5'
 WHERE is_sample AND status = 'inquiry' AND org_id = current_setting('test.org_s')::uuid;
UPDATE public.follow_ups SET assigned_to = '52000000-0000-0000-0000-0000000000d5'
 WHERE id = 'a6000000-0000-0000-0000-0000000000d5';
SELECT is(public.notify_enqueue('51000000-0000-0000-0000-0000000000d5', 'new_lead',
    jsonb_build_object('case_id', (SELECT id FROM public.cases WHERE is_sample AND status = 'consult' AND org_id = current_setting('test.org_s')::uuid))) IS NOT NULL
  AND (SELECT count(*) FROM public.notification_outbox) = 0,
  true, 'no push about a sample case or step is ever queued (assigned, new lead)');

-- The same checks see real work.
UPDATE public.follow_ups SET due_on = CURRENT_DATE - 5 WHERE id = 'a4000000-0000-0000-0000-0000000000d5';
UPDATE public.notification_preferences SET overdue_notified_on = NULL;
SELECT is(public.notify_overdue_follow_ups(), 2, 'a real overdue step still sends the overdue push (to both members: nobody has taken it)');
SELECT is(
  (public.email_daily_summary_counts('51000000-0000-0000-0000-0000000000d5', CURRENT_DATE) ->> 'overdue')::int,
  1, '...and is in the morning summary');
DELETE FROM public.notification_outbox;
UPDATE public.cases SET assigned_to = '52000000-0000-0000-0000-0000000000d5' WHERE id = 'a2000000-0000-0000-0000-0000000000d5';
SELECT is(
  (SELECT count(*)::int FROM public.notification_outbox WHERE kind = 'assigned_to_me' AND user_id = '52000000-0000-0000-0000-0000000000d5'),
  1, '...and assigning a real case still tells the assignee');
DELETE FROM public.notification_outbox;

-- ===========================================================================
-- G. Sample rows count in no statistic
-- ===========================================================================

SELECT is(
  public.benchmark_workspace_values(current_setting('test.org_t')::uuid),
  '{"outbound_referrals": 0, "admit_rate": null, "family_experience": null, "cases_total": 0, "placement_rate": null, "median_quote": null}'::jsonb,
  'a workspace with only sample rows has empty benchmarks');
SELECT is(
  (public.benchmark_workspace_values(current_setting('test.org_s')::uuid) ->> 'cases_total')
    || '|' || (public.benchmark_workspace_values(current_setting('test.org_s')::uuid) ->> 'outbound_referrals'),
  '1|1', 'a workspace with one real case and referral beside its samples counts one of each');
SELECT ok(
  (SELECT prosrc LIKE '%NOT r.is_sample%' AND prosrc LIKE '%NOT c.is_sample%' FROM pg_proc WHERE oid = 'public.fetch_benchmarks()'::regprocedure),
  'the benchmark cohort leaves sample referrals and cases out');

-- Workspace T is old enough and its sample rows are spread over more than
-- ten days: it would pass the established test if they counted.
UPDATE public.orgs SET created_at = now() - interval '70 days'
 WHERE id IN (current_setting('test.org_t')::uuid, current_setting('test.org_d')::uuid);
UPDATE public.touches t SET created_at = t.occurred_at WHERE t.org_id = current_setting('test.org_t')::uuid;
SELECT ok(
  (SELECT count(DISTINCT d)::int FROM (
     SELECT (created_at AT TIME ZONE 'UTC')::date AS d FROM public.cases WHERE org_id = current_setting('test.org_t')::uuid
     UNION SELECT (created_at AT TIME ZONE 'UTC')::date FROM public.touches WHERE org_id = current_setting('test.org_t')::uuid) AS x) >= 10,
  'the sample rows of workspace T span ten days or more');
SELECT is(public.org_is_established(current_setting('test.org_t')::uuid), false,
  'sample rows never make a workspace established (so it adds nothing to network statistics or the benchmark cohort)');
-- Real work on ten days does.
INSERT INTO public.cases (owner_id, org_id, title, status, created_at)
SELECT '54000000-0000-0000-0000-0000000000d5', current_setting('test.org_d')::uuid, 'Real family ' || n, 'inquiry', now() - make_interval(days => n)
  FROM generate_series(1, 3) AS n;
INSERT INTO public.touches (owner_id, org_id, partner_id, kind, note, occurred_at, created_at)
SELECT '54000000-0000-0000-0000-0000000000d5', current_setting('test.org_d')::uuid, 'd1000000-0000-0000-0000-0000000000d5', 'call', '', now() - make_interval(days => n), now() - make_interval(days => n)
  FROM generate_series(4, 10) AS n;
SELECT is(public.org_is_established(current_setting('test.org_d')::uuid), true, 'real cases and contact on ten days still do');

SELECT set_config('request.jwt.claim.sub', '51000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;
SELECT is(
  coalesce((SELECT leads FROM public.lead_capture_metrics() WHERE lead_source = '*'), 0),
  0, 'sample cases are not in speed to lead');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);

-- ===========================================================================
-- H. Remove sample data
-- ===========================================================================

SELECT throws_ok(
  $$ UPDATE public.partners SET org_id = current_setting('test.org_d')::uuid
      WHERE is_sample AND org_id = current_setting('test.org_t')::uuid $$,
  '42501', 'Sample records stay in the workspace they were made for.', 'a sample row cannot be moved to another workspace');

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.remove_sample_data() $$, '42501', NULL, 'an anonymous caller cannot remove anything');
RESET ROLE;

-- By a member who is not the owner.
SELECT set_config('request.jwt.claim.sub', '52000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;
SELECT is(
  public.remove_sample_data(),
  '{"cases": 5, "partners": 8, "follow_ups": 9, "referrals": 5, "matches": 1}'::jsonb,
  'one call removes every sample row, with those the practice made on them');
SELECT is(
  public.remove_sample_data(),
  '{"cases": 0, "partners": 0, "follow_ups": 0, "referrals": 0, "matches": 0}'::jsonb,
  'a second call finds nothing');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);

SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_s')::uuid AND is_sample)
  + (SELECT count(*)::int FROM public.cases WHERE org_id = current_setting('test.org_s')::uuid AND is_sample)
  + (SELECT count(*)::int FROM public.referrals WHERE org_id = current_setting('test.org_s')::uuid AND is_sample)
  + (SELECT count(*)::int FROM public.match_profiles WHERE org_id = current_setting('test.org_s')::uuid AND is_sample)
  + (SELECT count(*)::int FROM public.follow_ups WHERE org_id = current_setting('test.org_s')::uuid AND is_sample),
  0, 'no sample row is left in the workspace');
SELECT is(
  (SELECT count(*)::int FROM public.case_contacts WHERE org_id = current_setting('test.org_s')::uuid)
  + (SELECT count(*)::int FROM public.case_events WHERE org_id = current_setting('test.org_s')::uuid)
  + (SELECT count(*)::int FROM public.touches WHERE org_id = current_setting('test.org_s')::uuid)
  + (SELECT count(*)::int FROM public.case_benefits WHERE org_id = current_setting('test.org_s')::uuid)
  + (SELECT count(*)::int FROM public.vob_requests WHERE org_id = current_setting('test.org_s')::uuid),
  0, '...and none of their contacts, timeline, contact history, plan or benefits answers');
SELECT is(
  (SELECT count(*)::int FROM public.case_stage_history WHERE org_id = current_setting('test.org_s')::uuid),
  1, '...and only the real case''s stage history');
SELECT is(
  (SELECT count(*) FROM public.partners WHERE id = 'a1000000-0000-0000-0000-0000000000d5')
  + (SELECT count(*) FROM public.cases WHERE id = 'a2000000-0000-0000-0000-0000000000d5')
  + (SELECT count(*) FROM public.referrals WHERE id = 'a3000000-0000-0000-0000-0000000000d5' AND partner_id IS NOT NULL AND case_id IS NOT NULL)
  + (SELECT count(*) FROM public.follow_ups WHERE id = 'a4000000-0000-0000-0000-0000000000d5' AND case_id IS NOT NULL)
  + (SELECT count(*) FROM public.match_profiles WHERE id = 'a5000000-0000-0000-0000-0000000000d5' AND case_id IS NOT NULL),
  5::bigint, 'every real row is still there, links and all');
SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_t')::uuid AND is_sample)
  + (SELECT count(*)::int FROM public.cases WHERE org_id = current_setting('test.org_t')::uuid AND is_sample),
  13, 'another workspace keeps its own sample rows');
SELECT is(
  (SELECT sample_removed_at IS NOT NULL FROM public.orgs WHERE id = current_setting('test.org_s')::uuid),
  true, 'the workspace records that its samples were removed');
SELECT is(public.seed_sample_workspace(current_setting('test.org_s')::uuid, '51000000-0000-0000-0000-0000000000d5'),
  false, 'a workspace is never seeded a second time');

-- ===========================================================================
-- I. Joining another practice, and deleting the account
-- ===========================================================================

SELECT set_config('request.jwt.claim.sub', '55000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;
INSERT INTO public.partners (id, owner_id, name, organization)
VALUES ('c1000000-0000-0000-0000-0000000000d5', '55000000-0000-0000-0000-0000000000d5', 'Real Contact', 'Real Program J');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '54000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$ SELECT set_config('test.invite_code', code, true) FROM public.create_org_invite() $$,
  'the owner of workspace D invites');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '55000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok(
  $$ SELECT public.accept_org_invite(current_setting('test.invite_code')) $$,
  'someone with a sample workspace can join another practice');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is(
  (SELECT org_id FROM public.partners WHERE id = 'c1000000-0000-0000-0000-0000000000d5'),
  current_setting('test.org_d')::uuid, 'their real program comes with them');
SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE is_sample AND org_id IN (current_setting('test.org_d')::uuid, current_setting('test.org_j')::uuid))
  + (SELECT count(*)::int FROM public.cases WHERE is_sample AND org_id IN (current_setting('test.org_d')::uuid, current_setting('test.org_j')::uuid))
  + (SELECT count(*)::int FROM public.follow_ups WHERE is_sample AND org_id IN (current_setting('test.org_d')::uuid, current_setting('test.org_j')::uuid)),
  0, 'their sample rows do not: none arrives in the practice they joined');
SELECT is(
  (SELECT count(*)::int FROM public.orgs WHERE id = current_setting('test.org_j')::uuid),
  0, '...and the personal workspace is gone');

SELECT set_config('request.jwt.claim.sub', '56000000-0000-0000-0000-0000000000d5', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$ SELECT public.prepare_account_deletion() $$, 'an account with a sample workspace can be prepared for deletion');
SELECT lives_ok($$ SELECT public.delete_own_account() $$, '...and deleted');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is(
  (SELECT count(*)::int FROM public.partners WHERE org_id = current_setting('test.org_x')::uuid)
  + (SELECT count(*)::int FROM public.cases WHERE org_id = current_setting('test.org_x')::uuid)
  + (SELECT count(*)::int FROM public.orgs WHERE id = current_setting('test.org_x')::uuid)
  + (SELECT count(*)::int FROM auth.users WHERE id = '56000000-0000-0000-0000-0000000000d5'),
  0, 'its sample rows, workspace and sign-in are all gone');

SELECT * FROM finish();
ROLLBACK;
