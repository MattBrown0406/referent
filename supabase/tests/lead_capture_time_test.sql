-- 20261204100000_lead_capture_time.sql: a lead saved late (the phone had no
-- connection) keeps when it was taken, within the last 7 days, so the waiting
-- clock and speed-to-lead count from the call, not from the retry.
BEGIN;
SELECT plan(6);

INSERT INTO auth.users (id, email)
VALUES ('4d000000-0000-0000-0000-00000000004d', 'late-lead@example.test');

SELECT set_config('request.jwt.claim.sub', '4d000000-0000-0000-0000-00000000004d', true);
SET LOCAL ROLE authenticated;

CREATE TEMP TABLE IF NOT EXISTS late_leads (n int, captured text) ON COMMIT DROP;
GRANT ALL ON late_leads TO authenticated;
INSERT INTO late_leads VALUES
  (1, to_char((now() - interval '2 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  (2, to_char((now() - interval '30 days') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  (3, to_char((now() + interval '3 days') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  (4, 'yesterday'),
  (5, NULL);

SELECT lives_ok(
  $$ SELECT public.create_lead('4d000000-0000-0000-0000-00000000004d', jsonb_strip_nulls(jsonb_build_object(
       'id', '4d10000' || n || '-0000-0000-0000-00000000004d',
       'contact_id', '4d20000' || n || '-0000-0000-0000-00000000004d',
       'follow_up_id', '4d30000' || n || '-0000-0000-0000-00000000004d',
       'caller_name', 'Caller ' || n,
       'phone', '(541) 555-010' || n,
       'lead_source', 'Inbound call',
       'captured_at', captured)))
       FROM late_leads ORDER BY n $$,
  'create_lead takes captured_at (and still works without it)'
);

SELECT is(
  (SELECT lead_captured_at FROM public.cases WHERE id = '4d100001-0000-0000-0000-00000000004d'),
  date_trunc('milliseconds', now() - interval '2 hours'),
  'a lead taken two hours ago and saved now keeps the time it was taken'
);

SELECT is(
  (SELECT lead_captured_at FROM public.cases WHERE id = '4d100002-0000-0000-0000-00000000004d'),
  now() - interval '7 days',
  'a time older than 7 days is clamped to 7 days ago'
);

SELECT is(
  (SELECT lead_captured_at FROM public.cases WHERE id = '4d100003-0000-0000-0000-00000000004d'),
  now(),
  'a time in the future is read as now'
);

SELECT is(
  (SELECT array_agg(lead_captured_at = now() ORDER BY id) FROM public.cases
    WHERE id IN ('4d100004-0000-0000-0000-00000000004d', '4d100005-0000-0000-0000-00000000004d')),
  ARRAY[true, true],
  'a value that is not a timestamp, or none, means now'
);

SELECT ok(
  (SELECT bool_and(occurred_at = now()) FROM public.case_events
    WHERE case_id = '4d100001-0000-0000-0000-00000000004d'),
  'the timeline entry is still stamped when it reached the server'
);

SELECT * FROM finish();
ROLLBACK;
