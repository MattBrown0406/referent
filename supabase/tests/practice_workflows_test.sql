-- Synthetic fixtures only; no external calls or persistent records.
BEGIN;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES ('81000000-0000-0000-0000-000000000001','practice-qa@example.test'),('82000000-0000-0000-0000-000000000002','practice-other@example.test');
SELECT set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',true);
SELECT set_config('test.case',public.create_lead_internal(public.current_org_id(),auth.uid(),'{"caller_name":"Example","phone":"5035550111","callback_preference":"After 4 Pacific · No voicemail"}','intake_link')::text,true);
SELECT set_config('test.person',id::text,true) FROM public.case_contacts WHERE case_id=current_setting('test.case')::uuid;
SET LOCAL ROLE authenticated;
SELECT is((SELECT callback_preference FROM public.cases WHERE id=current_setting('test.case')::uuid),'After 4 Pacific · No voicemail','safe callback directions persist');
INSERT INTO public.case_contacts(id,case_id,name) VALUES ('84000000-0000-0000-0000-000000000004',current_setting('test.case')::uuid,'Other contact');
INSERT INTO public.follow_ups(id,case_id,contact_id,title,kind,due_on) VALUES ('83000000-0000-0000-0000-000000000003',current_setting('test.case')::uuid,current_setting('test.person')::uuid,'Call Example','promised_call',current_date);
CREATE FUNCTION pg_temp.attempt(person text,result text) RETURNS void LANGUAGE sql AS $$
 SELECT public.record_outreach_sent(auth.uid(),'83000000-0000-0000-0000-000000000003',
 jsonb_build_object('id',gen_random_uuid(),'case_id',current_setting('test.case'),'title','Follow up','due_on',current_date+2),
 jsonb_build_object('id',gen_random_uuid(),'case_id',current_setting('test.case'),'contact_id',person,'kind','call','body','Called Example — '||result),NULL);
$$;
SELECT pg_temp.attempt(current_setting('test.person'),'left a voicemail');
SELECT ok((SELECT first_touch_at IS NOT NULL AND first_reached_at IS NULL FROM public.cases WHERE id=current_setting('test.case')::uuid),'voicemail is an attempt, not a conversation');
SELECT pg_temp.attempt('84000000-0000-0000-0000-000000000004','talked');
SELECT is((SELECT status FROM public.follow_ups WHERE id='83000000-0000-0000-0000-000000000003'),'open','conversation with the wrong person leaves the promise open');
SELECT pg_temp.attempt(current_setting('test.person'),'talked');
SELECT is((SELECT status FROM public.follow_ups WHERE id='83000000-0000-0000-0000-000000000003'),'done','conversation with the intended person completes it');
SELECT ok((SELECT first_reached_at IS NOT NULL FROM public.cases WHERE id=current_setting('test.case')::uuid),'confirmed call records contact');
INSERT INTO public.case_engagements(id,case_id,kind,goal,purchased) VALUES ('85000000-0000-0000-0000-000000000005',current_setting('test.case')::uuid,'Coaching','Family planning',4),(gen_random_uuid(),current_setting('test.case')::uuid,'Intervention','Prepare for meeting',0);
SELECT is((SELECT count(*)::int FROM public.case_engagements WHERE case_id=current_setting('test.case')::uuid),2,'one family can have two distinct services');
SELECT throws_ok($$UPDATE public.case_engagements SET used=5 WHERE id='85000000-0000-0000-0000-000000000005'$$,'23514',NULL,'session use cannot exceed the package');
INSERT INTO public.case_admission_plans(case_id,program,confirmed_by,hold_until,arrival_by,zone,transport,fallback_call)
VALUES(current_setting('test.case')::uuid,'Example Program','Admissions','2026-12-04 21:00Z','2026-12-04 22:00Z','America/Denver','Family','Admissions line');
UPDATE public.case_admission_plans SET transport='Driver confirmed' WHERE case_id=current_setting('test.case')::uuid AND version=1;
SELECT is((SELECT version FROM public.case_admission_plans),2,'plan edits advance the concurrency token');
SELECT is((SELECT to_char(arrival_by AT TIME ZONE zone,'HH24:MI') FROM public.case_admission_plans),'15:00','arrival is in the program time zone');
SELECT * FROM public.record_case_payment(current_setting('test.case')::uuid,'86000000-0000-0000-0000-000000000006',100,'Check');
INSERT INTO public.case_receipt_assignments(case_id,receipt,engagement_id) VALUES(current_setting('test.case')::uuid,'manual:86000000-0000-0000-0000-000000000006','85000000-0000-0000-0000-000000000005');
SELECT is((SELECT count(*)::int FROM public.practice_coaching_due()),1,'paid unbooked coaching returns to Home');
UPDATE public.case_engagements SET next_session=now()+interval '2 days' WHERE kind='Coaching';
SELECT is((SELECT count(*)::int FROM public.practice_coaching_due()),0,'scheduled coaching leaves the queue');
UPDATE public.case_engagements SET next_session=NULL,used=purchased WHERE kind='Coaching';
SELECT is((SELECT count(*)::int FROM public.practice_coaching_due()),0,'an exhausted coaching package has no appointment owed');
RESET ROLE;
INSERT INTO public.case_integrations(case_id,provider,record_type,external_id,status,amount_cents,last_synced_at,metadata)
 VALUES(current_setting('test.case')::uuid,'square','invoice','fixture-inv','paid',8000,now(),'{"square_order_id":"fixture-order"}');
INSERT INTO public.practice_square_cash(owner_id,type,external_id,order_id,payment_id,occurred_at,cents,currency) VALUES
(auth.uid(),'payment','fixture-pay','fixture-order',NULL,'2026-11-30 12:00Z',8000,'USD'),
(auth.uid(),'refund','fixture-ref',NULL,'fixture-pay','2026-12-01 12:00Z',1500,'USD');
SET LOCAL ROLE authenticated;
SELECT is((SELECT cash_state FROM public.practice_receipts() WHERE receipt LIKE 'manual:%'),'review','possible manual duplicates are held out until reviewed');
UPDATE public.case_receipt_assignments SET manual_choice='separate' WHERE receipt LIKE 'manual:%';
SELECT is((SELECT sum(cents)::bigint FROM public.practice_receipts() WHERE cash_state='counted'),16500::bigint,'a separate check and Square net cash both count once');
SELECT is((SELECT cents FROM public.practice_receipts() WHERE occurred_at::date='2026-12-01' AND receipt LIKE 'sq:%'),-1500::bigint,'refund is negative in its own period, also when only the parent carries the order id');
UPDATE public.case_receipt_assignments SET manual_choice='duplicate' WHERE receipt LIKE 'manual:%';
SELECT is((SELECT sum(cents)::bigint FROM public.practice_receipts() WHERE cash_state='counted'),6500::bigint,'a duplicate check is not counted');
UPDATE public.cases SET status='lost' WHERE id=current_setting('test.case')::uuid;
INSERT INTO public.case_balance_decisions(case_id,amount_cents,decision) VALUES(current_setting('test.case')::uuid,2500,'Waive');
SELECT is((SELECT decision FROM public.case_balance_decisions),'Waive','lost-case decision is retained separately from cash');
SELECT set_config('request.jwt.claim.sub','82000000-0000-0000-0000-000000000002',true);
SELECT is((SELECT count(*)::int FROM public.practice_receipts()),0,'another workspace cannot read receipts');
SELECT is((SELECT count(*)::int FROM public.case_admission_plans),0,'another workspace cannot see admission plans');
SELECT is((SELECT count(*)::int FROM public.case_engagements),0,'another workspace cannot see engagements');
SELECT * FROM finish();
ROLLBACK;
