BEGIN;
CREATE TABLE public.case_engagements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL, org_id uuid NOT NULL DEFAULT public.current_org_id(),
 kind text NOT NULL CHECK(kind IN ('Coaching','Intervention')), goal text NOT NULL CHECK(length(trim(goal)) BETWEEN 1 AND 500),
 purchased integer NOT NULL DEFAULT 0 CHECK(purchased BETWEEN 0 AND 1000), used integer NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND purchased),
 next_session timestamptz, finished boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1,
 UNIQUE(id,case_id), FOREIGN KEY(case_id,org_id) REFERENCES public.cases(id,org_id) ON DELETE CASCADE
);
CREATE TABLE public.case_admission_plans (
 case_id uuid PRIMARY KEY, org_id uuid NOT NULL DEFAULT public.current_org_id(), program text NOT NULL CHECK(length(trim(program)) BETWEEN 1 AND 200),
 confirmed_by text NOT NULL CHECK(length(trim(confirmed_by)) BETWEEN 1 AND 200), confirmed_at timestamptz NOT NULL DEFAULT now(),
 hold_until timestamptz, arrival_by timestamptz, zone text NOT NULL CHECK(length(trim(zone)) BETWEEN 1 AND 80),
 transport text NOT NULL CHECK(length(transport)<=300), fallback_call text NOT NULL CHECK(length(fallback_call)<=300),
 version integer NOT NULL DEFAULT 1, FOREIGN KEY(case_id,org_id) REFERENCES public.cases(id,org_id) ON DELETE CASCADE
);
CREATE TABLE public.case_balance_decisions (
 case_id uuid PRIMARY KEY, org_id uuid NOT NULL DEFAULT public.current_org_id(), amount_cents bigint NOT NULL CHECK(amount_cents>0),
 decision text NOT NULL CHECK(decision IN ('Collect','Waive','Correct')), decided_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(case_id,org_id) REFERENCES public.cases(id,org_id) ON DELETE CASCADE
);
CREATE TABLE public.case_receipt_assignments (
 case_id uuid NOT NULL, org_id uuid NOT NULL DEFAULT public.current_org_id(), receipt text NOT NULL CHECK(length(receipt) BETWEEN 1 AND 300), engagement_id uuid,
 manual_choice text CHECK(manual_choice IN ('separate','duplicate')), PRIMARY KEY(case_id,receipt), FOREIGN KEY(case_id,org_id) REFERENCES public.cases(id,org_id) ON DELETE CASCADE,
 FOREIGN KEY(engagement_id,case_id) REFERENCES public.case_engagements(id,case_id) ON DELETE CASCADE
);
CREATE FUNCTION public.practice_row_version() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.case_id<>OLD.case_id OR NEW.org_id<>OLD.org_id THEN RAISE EXCEPTION 'Case cannot change'; END IF;
  NEW.version=OLD.version+1; RETURN NEW;
END $$;
CREATE TRIGGER increment_version BEFORE UPDATE ON public.case_engagements FOR EACH ROW EXECUTE FUNCTION public.practice_row_version();
CREATE TRIGGER increment_version BEFORE UPDATE ON public.case_admission_plans FOR EACH ROW EXECUTE FUNCTION public.practice_row_version();
DO $$ DECLARE tab text; BEGIN FOREACH tab IN ARRAY ARRAY['case_engagements','case_admission_plans','case_balance_decisions','case_receipt_assignments'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',tab);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO authenticated',tab);
 EXECUTE format('CREATE POLICY practice_member ON public.%I FOR ALL TO authenticated USING (org_id=public.current_org_id()) WITH CHECK (org_id=public.current_org_id())',tab);
END LOOP; END $$;

-- Completed payments and refunds only. Kept until an authoritative invoice/order or transaction link identifies its case.
CREATE TABLE public.practice_square_cash (
 owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, type text NOT NULL CHECK(type IN ('payment','refund')),
 external_id text NOT NULL, order_id text, payment_id text, occurred_at timestamptz NOT NULL,
 cents bigint NOT NULL CHECK(cents>=0), currency text NOT NULL, PRIMARY KEY(owner_id,type,external_id)
);
ALTER TABLE public.practice_square_cash ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.practice_square_cash FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.practice_square_cash TO service_role;
CREATE INDEX practice_square_cash_order ON public.practice_square_cash(owner_id,order_id);
CREATE INDEX practice_engagements_case ON public.case_engagements(org_id,case_id);

CREATE FUNCTION public.practice_receipts() RETURNS TABLE(case_id uuid,receipt text,occurred_at timestamptz,cents bigint,currency text,engagement_id uuid,cash_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
WITH cases AS (SELECT c.id,c.org_id FROM public.cases c WHERE c.org_id=public.current_org_id() AND NOT c.is_sample),
links AS (SELECT i.* FROM public.case_integrations i JOIN cases c ON c.id=i.case_id WHERE i.provider='square' AND i.last_synced_at IS NOT NULL),
square_rows AS (
 SELECT DISTINCT ON(t.owner_id,t.type,t.external_id) i.case_id, 'sq:'||t.type||':'||t.external_id receipt,
 t.occurred_at, CASE WHEN t.type='refund' THEN -t.cents ELSE t.cents END cents,t.currency
 FROM public.practice_square_cash t JOIN links i ON i.owner_id=t.owner_id AND (
 (i.record_type=t.type AND i.external_id=t.external_id) OR
 (i.record_type='invoice' AND i.metadata->>'square_order_id'=coalesce(t.order_id,(SELECT parent.order_id FROM public.practice_square_cash parent WHERE t.type='refund' AND parent.type='payment' AND parent.owner_id=t.owner_id AND parent.external_id=t.payment_id))) OR
 (i.record_type='payment' AND t.type='refund' AND i.external_id=t.payment_id))
 ORDER BY t.owner_id,t.type,t.external_id,(i.record_type=t.type) DESC,i.id
), historical AS (
 SELECT DISTINCT ON(i.record_type,i.external_id) i.case_id,'sq:'||i.record_type||':'||i.external_id receipt,i.completed_at,
 CASE WHEN i.record_type='refund' THEN -i.amount_cents ELSE i.amount_cents END cents,i.currency
 FROM links i WHERE i.record_type IN ('payment','refund') AND i.status='completed' AND i.completed_at IS NOT NULL
 AND i.amount_cents IS NOT NULL AND NOT EXISTS(SELECT 1 FROM square_rows s WHERE s.receipt='sq:'||i.record_type||':'||i.external_id)
 ORDER BY i.record_type,i.external_id,i.id
), all_rows AS (
 SELECT * FROM square_rows UNION ALL SELECT * FROM historical
 UNION ALL SELECT e.case_id,'manual:'||e.id,e.occurred_at,replace(substring(e.body from '^Payment received: \$([0-9,]+)'),',','')::bigint*100,'USD'
 FROM public.case_events e JOIN cases c ON c.id=e.case_id
 WHERE e.kind='payment' AND e.body ~ '^Payment received: \$[0-9][0-9,]{0,13} ·'
)
SELECT r.*,a.engagement_id,CASE
 WHEN r.receipt NOT LIKE 'manual:%' THEN 'counted'
 WHEN a.manual_choice='duplicate' THEN 'duplicate'
 WHEN a.manual_choice='separate' THEN 'counted'
 WHEN EXISTS(SELECT FROM links i WHERE i.case_id=r.case_id AND i.record_type IN ('payment','invoice') AND i.status NOT IN ('draft','canceled')) THEN 'review'
 ELSE 'counted' END FROM all_rows r LEFT JOIN public.case_receipt_assignments a ON a.receipt=r.receipt AND a.case_id=r.case_id
$$;
REVOKE ALL ON FUNCTION public.practice_receipts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.practice_receipts() TO authenticated;
CREATE FUNCTION public.practice_coaching_due() RETURNS TABLE(id uuid,case_id uuid,goal text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT e.id,e.case_id,e.goal FROM public.case_engagements e
 WHERE e.kind='Coaching' AND NOT e.finished AND (e.purchased=0 OR e.used<e.purchased) AND (e.next_session IS NULL OR e.next_session<=now())
 AND EXISTS (SELECT FROM public.practice_receipts() r WHERE r.engagement_id=e.id AND r.cash_state='counted' GROUP BY r.currency HAVING sum(r.cents)>0)
$$;
REVOKE ALL ON FUNCTION public.practice_coaching_due() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.practice_coaching_due() TO authenticated;
COMMIT;
