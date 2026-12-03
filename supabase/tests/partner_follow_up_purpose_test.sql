-- Local fixtures only. Dates deliberately relative so replay works later, too.
BEGIN;
SELECT no_plan();
INSERT INTO auth.users(id,email) VALUES ('d1000000-0000-0000-0000-000000000001','reminder@example.test'),('d1000000-0000-0000-0000-000000000002','elsewhere@example.test');
SELECT set_config('request.jwt.claim.sub','d1000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.partners(id,owner_id,name,organization) VALUES ('d2000000-0000-0000-0000-000000000001',auth.uid(),'Example','Org A'),('d2000000-0000-0000-0000-000000000002',auth.uid(),'Example','Org B');
CREATE FUNCTION pg_temp.save_reason(touch_kind text, reason text, same_partner boolean) RETURNS void LANGUAGE sql AS $$
 SELECT public.record_outreach_sent(auth.uid(),NULL,
   jsonb_build_object('id','d3000000-0000-0000-0000-000000000001','kind','partner_promise','title',reason,'due_on',current_date+7,
     'assigned_to',auth.uid(),'partner_id', CASE WHEN same_partner THEN 'd2000000-0000-0000-0000-000000000001' ELSE 'd2000000-0000-0000-0000-000000000002' END),NULL,
   jsonb_build_object('id','d4000000-0000-0000-0000-000000000001','kind',touch_kind,'partner_id','d2000000-0000-0000-0000-000000000001'));
$$;
SELECT throws_ok($$SELECT pg_temp.save_reason('meeting','Wrong partner',false)$$,'22023',NULL,'cannot save the reason on a different partner');
SELECT throws_ok($$SELECT pg_temp.save_reason('meeting',repeat('x',181),true)$$,'23514',NULL,'overlong reason fails atomically');
SELECT is((SELECT count(*)::int FROM public.touches WHERE id='d4000000-0000-0000-0000-000000000001'),0,'no orphan meeting after rejected reminder');
SELECT pg_temp.save_reason('meeting','Send the workshop outline',true);
SELECT pg_temp.save_reason('meeting','Send the workshop outline',true);
SELECT is((SELECT count(*)::int FROM public.touches WHERE id='d4000000-0000-0000-0000-000000000001'),1,'replay records one meeting');
SELECT ok((SELECT assigned_to=auth.uid() AND due_on=current_date+7 AND title='Send the workshop outline' AND kind='partner_promise' FROM public.follow_ups WHERE id='d3000000-0000-0000-0000-000000000001'),'reason, date, kind and owner saved together');
SELECT public.record_outreach_sent(auth.uid(),'d3000000-0000-0000-0000-000000000001',
  jsonb_build_object('id',gen_random_uuid(),'kind','partner_topic','title','Ask about the group','due_on',current_date,'partner_id','d2000000-0000-0000-0000-000000000001'),NULL,
  jsonb_build_object('id',gen_random_uuid(),'kind','call','note','Called — talked','partner_id','d2000000-0000-0000-0000-000000000001'));
SELECT is((SELECT status FROM public.follow_ups WHERE id='d3000000-0000-0000-0000-000000000001'),'open','even a conversation does not implicitly fulfill a promise');
UPDATE public.follow_ups SET status='done',completed_at=now() WHERE id='d3000000-0000-0000-0000-000000000001';
SELECT pg_temp.save_reason('meeting','Send the workshop outline',true);
SELECT is((SELECT status FROM public.follow_ups WHERE id='d3000000-0000-0000-0000-000000000001'),'done','replay after explicit completion never reopens promise');
-- A lost acknowledgement may be replayed after a teammate explicitly reopens the old step.
INSERT INTO public.follow_ups(id, partner_id, kind, title, due_on)
VALUES ('d5000000-0000-0000-0000-000000000001','d2000000-0000-0000-0000-000000000001','touch','Discuss the agenda',current_date);
CREATE FUNCTION pg_temp.retry_call() RETURNS void LANGUAGE sql AS $$
 SELECT public.record_outreach_sent(auth.uid(),'d5000000-0000-0000-0000-000000000001',
   jsonb_build_object('id','d3000000-0000-0000-0000-000000000003','kind','partner_topic','title','Ask about timing','due_on',current_date+7,'partner_id','d2000000-0000-0000-0000-000000000001'),
   NULL,jsonb_build_object('id','d4000000-0000-0000-0000-000000000003','kind','call','partner_id','d2000000-0000-0000-0000-000000000001'));
$$;
SELECT pg_temp.retry_call();
UPDATE public.follow_ups SET status='open',completed_at=NULL WHERE id='d5000000-0000-0000-0000-000000000001';
SELECT pg_temp.retry_call();
SELECT is((SELECT status FROM public.follow_ups WHERE id='d5000000-0000-0000-0000-000000000001'),'open','lost acknowledgement cannot re-close a deliberately reopened task');
SELECT set_config('request.jwt.claim.sub','d1000000-0000-0000-0000-000000000002',true);
SELECT is((SELECT count(*)::int FROM public.follow_ups WHERE kind IN ('partner_topic','partner_promise')),0,'another workspace cannot read these partner reminders');
SELECT * FROM finish();
ROLLBACK;
