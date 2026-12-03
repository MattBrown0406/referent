-- 20261203100000_dec3_audit_fixes. Synthetic fixtures only.
BEGIN;
SELECT plan(19);

INSERT INTO auth.users (id, email) VALUES
  ('e1000000-0000-0000-0000-0000000000d3', 'dec3-joiner@example.test'),
  ('e2000000-0000-0000-0000-0000000000d3', 'dec3-owner@example.test'),
  ('e3000000-0000-0000-0000-0000000000d3', 'dec3-solo@example.test');
SELECT set_config('test.practice', org_id::text, true) FROM public.org_members WHERE user_id = 'e2000000-0000-0000-0000-0000000000d3';

-- ===========================================================================
-- 1. Joining a practice with services, an admission plan, a balance decision
--    and a receipt assignment in the personal workspace
-- ===========================================================================

SELECT set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000000d3', true);
SELECT set_config('test.join_case', public.create_lead_internal(public.current_org_id(), auth.uid(),
  '{"caller_name":"Joiner Family","phone":"5035550190"}', 'app')::text, true);
SET LOCAL ROLE authenticated;
INSERT INTO public.case_engagements (id, case_id, kind, goal, purchased)
VALUES ('e4000000-0000-0000-0000-0000000000d3', current_setting('test.join_case')::uuid, 'Coaching', 'Family plan', 4);
INSERT INTO public.case_admission_plans (case_id, program, confirmed_by, zone, transport, fallback_call)
VALUES (current_setting('test.join_case')::uuid, 'Example Program', 'Admissions', 'America/Denver', 'Family', 'Admissions line');
INSERT INTO public.case_balance_decisions (case_id, amount_cents, decision)
VALUES (current_setting('test.join_case')::uuid, 2500, 'Waive');
INSERT INTO public.case_receipt_assignments (case_id, receipt, engagement_id)
VALUES (current_setting('test.join_case')::uuid, 'manual:e5000000-0000-0000-0000-0000000000d3', 'e4000000-0000-0000-0000-0000000000d3');
SELECT throws_ok(
  $$ UPDATE public.case_engagements SET case_id = gen_random_uuid() WHERE id = 'e4000000-0000-0000-0000-0000000000d3' $$,
  'P0001', 'Case cannot change', 'a service still cannot move to another case');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'e2000000-0000-0000-0000-0000000000d3', true);
SET LOCAL ROLE authenticated;
SELECT set_config('test.code', code, true) FROM public.create_org_invite();
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'e1000000-0000-0000-0000-0000000000d3', true);
SET LOCAL ROLE authenticated;
SELECT lives_ok($$ SELECT public.accept_org_invite(current_setting('test.code')) $$,
  'someone with practice records in a personal workspace can join a practice');
RESET ROLE;
SELECT is((SELECT org_id FROM public.cases WHERE id = current_setting('test.join_case')::uuid),
  current_setting('test.practice')::uuid, 'the case moved to the practice');
SELECT is(
  (SELECT count(*)::int FROM public.case_engagements WHERE case_id = current_setting('test.join_case')::uuid AND org_id = current_setting('test.practice')::uuid)
  + (SELECT count(*)::int FROM public.case_admission_plans WHERE case_id = current_setting('test.join_case')::uuid AND org_id = current_setting('test.practice')::uuid)
  + (SELECT count(*)::int FROM public.case_balance_decisions WHERE case_id = current_setting('test.join_case')::uuid AND org_id = current_setting('test.practice')::uuid)
  + (SELECT count(*)::int FROM public.case_receipt_assignments WHERE case_id = current_setting('test.join_case')::uuid AND org_id = current_setting('test.practice')::uuid),
  4, 'its service, admission plan, balance decision and receipt assignment came with it');
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*)::int FROM public.case_engagements WHERE id = 'e4000000-0000-0000-0000-0000000000d3'), 1,
  'the joiner still sees the service in the practice');
SELECT throws_ok(
  $$ UPDATE public.case_engagements SET org_id = 'e2000000-0000-0000-0000-0000000000d3' WHERE id = 'e4000000-0000-0000-0000-0000000000d3' $$,
  '42501', NULL, 'a client still cannot move a service to another workspace');
RESET ROLE;

-- ===========================================================================
-- 2. Deleting a case with a contact-linked promised call
-- ===========================================================================

SELECT set_config('request.jwt.claim.sub', 'e3000000-0000-0000-0000-0000000000d3', true);
SELECT set_config('test.case', public.create_lead_internal(public.current_org_id(), auth.uid(),
  '{"caller_name":"Solo Family","phone":"5035550191"}', 'app')::text, true);
SELECT set_config('test.person', id::text, true) FROM public.case_contacts WHERE case_id = current_setting('test.case')::uuid;
SET LOCAL ROLE authenticated;
INSERT INTO public.follow_ups (id, case_id, contact_id, title, kind, due_on) VALUES
  ('e6000000-0000-0000-0000-0000000000d3', current_setting('test.case')::uuid, current_setting('test.person')::uuid, 'Call back', 'promised_call', current_date);
UPDATE public.follow_ups SET case_id = NULL WHERE id = 'e6000000-0000-0000-0000-0000000000d3';
SELECT is((SELECT contact_id FROM public.follow_ups WHERE id = 'e6000000-0000-0000-0000-0000000000d3'), NULL::uuid,
  'taking a step off its case clears its contact');
UPDATE public.follow_ups SET case_id = current_setting('test.case')::uuid, contact_id = current_setting('test.person')::uuid
 WHERE id = 'e6000000-0000-0000-0000-0000000000d3';
SELECT lives_ok($$ DELETE FROM public.cases WHERE id = current_setting('test.case')::uuid $$,
  'a case with a contact-linked promised call can be deleted');
SELECT ok((SELECT case_id IS NULL AND contact_id IS NULL FROM public.follow_ups WHERE id = 'e6000000-0000-0000-0000-0000000000d3'),
  'the promise outlives the case without its case or contact');
RESET ROLE;

-- ===========================================================================
-- 3. record_outreach_sent and promises with and without a contact
-- ===========================================================================

SELECT set_config('test.case', public.create_lead_internal(public.current_org_id(), auth.uid(),
  '{"caller_name":"Outreach Family","phone":"5035550192"}', 'app')::text, true);
SELECT set_config('test.person', id::text, true) FROM public.case_contacts WHERE case_id = current_setting('test.case')::uuid;
SET LOCAL ROLE authenticated;
CREATE FUNCTION pg_temp.outreach(completed uuid, kind text, body text) RETURNS void LANGUAGE sql AS $$
  SELECT public.record_outreach_sent(auth.uid(), completed,
    jsonb_build_object('id', gen_random_uuid(), 'case_id', current_setting('test.case'), 'title', 'Follow up', 'due_on', current_date + 2),
    jsonb_build_object('id', gen_random_uuid(), 'case_id', current_setting('test.case'), 'contact_id', current_setting('test.person'),
                       'kind', kind, 'body', body),
    NULL);
$$;
-- As a 1.4.0 / 1.5.0 build makes a promise: no contact.
INSERT INTO public.follow_ups (id, case_id, title, kind, due_on) VALUES
  ('e7000000-0000-0000-0000-0000000000d3', current_setting('test.case')::uuid, 'Call back', 'promised_call', current_date),
  ('e7100000-0000-0000-0000-0000000000d3', current_setting('test.case')::uuid, 'Call back again', 'promised_call', current_date);
SELECT pg_temp.outreach('e7000000-0000-0000-0000-0000000000d3', 'call', 'Called Outreach Family — talked');
SELECT is((SELECT status FROM public.follow_ups WHERE id = 'e7000000-0000-0000-0000-0000000000d3'), 'done',
  'a promise with no contact is closed by the call, as before 12/02');
SELECT pg_temp.outreach('e7100000-0000-0000-0000-0000000000d3', 'text', 'Texted Outreach Family (follow-up)');
SELECT is((SELECT status FROM public.follow_ups WHERE id = 'e7100000-0000-0000-0000-0000000000d3'), 'done',
  'a promise with no contact is closed by any outreach, as before 12/02');
-- A promise tied to a contact keeps the strict rule.
INSERT INTO public.follow_ups (id, case_id, contact_id, title, kind, due_on) VALUES
  ('e7200000-0000-0000-0000-0000000000d3', current_setting('test.case')::uuid, current_setting('test.person')::uuid, 'Call back', 'promised_call', current_date);
SELECT pg_temp.outreach('e7200000-0000-0000-0000-0000000000d3', 'text', 'Texted Outreach Family (follow-up)');
SELECT is((SELECT status FROM public.follow_ups WHERE id = 'e7200000-0000-0000-0000-0000000000d3'), 'open',
  'a text does not fulfil a promise tied to a contact');
SELECT pg_temp.outreach('e7200000-0000-0000-0000-0000000000d3', 'call', 'Called Outreach Family — voicemail');
SELECT is((SELECT status FROM public.follow_ups WHERE id = 'e7200000-0000-0000-0000-0000000000d3'), 'open',
  'a voicemail does not fulfil a promise tied to a contact');
SELECT pg_temp.outreach('e7200000-0000-0000-0000-0000000000d3', 'call', 'Called Outreach Family — talked');
SELECT is((SELECT status FROM public.follow_ups WHERE id = 'e7200000-0000-0000-0000-0000000000d3'), 'done',
  'talking with that contact fulfils it');
RESET ROLE;

-- ===========================================================================
-- 4. A logged family reply is not the practice's first touch
-- ===========================================================================

SELECT set_config('test.case', public.create_lead_internal(public.current_org_id(), auth.uid(),
  '{"caller_name":"Reply Family","phone":"5035550193"}', 'app')::text, true);
SELECT set_config('test.person', id::text, true) FROM public.case_contacts WHERE case_id = current_setting('test.case')::uuid;
SET LOCAL ROLE authenticated;
INSERT INTO public.case_events (case_id, kind, body, contact_id, occurred_at)
VALUES (current_setting('test.case')::uuid, 'text', 'Confirmed two-way contact: family replied', current_setting('test.person')::uuid, now() - interval '1 hour');
SELECT ok((SELECT first_touch_at IS NULL AND first_reached_at IS NOT NULL FROM public.cases WHERE id = current_setting('test.case')::uuid),
  'a logged reply marks the family reached but is not a first touch');
INSERT INTO public.case_events (case_id, kind, body, contact_id, occurred_at)
VALUES (current_setting('test.case')::uuid, 'text', 'Texted Reply Family (follow-up)', current_setting('test.person')::uuid, now());
SELECT ok((SELECT first_touch_at IS NOT NULL FROM public.cases WHERE id = current_setting('test.case')::uuid),
  'an ordinary text still stamps the first touch');

-- ===========================================================================
-- 5. Sessions used on an open-ended service
-- ===========================================================================

SELECT lives_ok(
  $$ INSERT INTO public.case_engagements (case_id, kind, goal, purchased, used)
     VALUES (current_setting('test.case')::uuid, 'Coaching', 'Open-ended coaching', 0, 3) $$,
  'an open-ended service (nothing purchased) records sessions used');
SELECT throws_ok(
  $$ INSERT INTO public.case_engagements (case_id, kind, goal, purchased, used)
     VALUES (current_setting('test.case')::uuid, 'Coaching', 'Package', 4, 5) $$,
  '23514', NULL, 'a package still cannot be overused');
SELECT throws_ok(
  $$ INSERT INTO public.case_engagements (case_id, kind, goal, purchased, used)
     VALUES (current_setting('test.case')::uuid, 'Coaching', 'Negative', 0, -1) $$,
  '23514', NULL, 'used sessions cannot be negative');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
