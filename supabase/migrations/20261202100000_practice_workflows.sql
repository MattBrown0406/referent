BEGIN;
ALTER TABLE public.cases ADD COLUMN first_reached_at timestamptz, ADD COLUMN callback_preference text NOT NULL DEFAULT '';
ALTER TABLE public.case_contacts ADD UNIQUE (id,case_id);
ALTER TABLE public.follow_ups ADD COLUMN contact_id uuid, ADD FOREIGN KEY (contact_id,case_id) REFERENCES public.case_contacts(id,case_id) ON DELETE SET NULL (contact_id), ADD CHECK(contact_id IS NULL OR case_id IS NOT NULL);
CREATE FUNCTION public.mark_family_reached() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND ((NEW.kind='call' AND NEW.body LIKE '% — talked') OR (NEW.kind='text' AND NEW.body='Confirmed two-way contact: family replied')) THEN
    UPDATE public.cases SET first_reached_at=NEW.occurred_at WHERE id=NEW.case_id AND (first_reached_at IS NULL OR NEW.occurred_at < first_reached_at);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER family_reached AFTER INSERT ON public.case_events FOR EACH ROW EXECUTE FUNCTION public.mark_family_reached();
UPDATE public.cases c SET first_reached_at=e.at FROM (SELECT case_id,min(occurred_at) at FROM public.case_events WHERE contact_id IS NOT NULL AND kind='call' AND body LIKE '% — talked' GROUP BY case_id)e WHERE c.id=e.case_id;

CREATE OR REPLACE FUNCTION public.create_lead_internal(
  p_org_id uuid,
  p_owner_id uuid,
  p_lead jsonb,
  p_channel text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lead jsonb := public.lead_payload_normalize(p_lead);
  v_case_id uuid := coalesce(nullif(p_lead ->> 'id', '')::uuid, gen_random_uuid());
  v_contact_id uuid := coalesce(nullif(p_lead ->> 'contact_id', '')::uuid, gen_random_uuid());
  v_follow_up_id uuid := coalesce(nullif(p_lead ->> 'follow_up_id', '')::uuid, gen_random_uuid());
  v_title text := public.lead_case_title(v_lead);
  v_now timestamptz := now();
  v_summary text;
BEGIN
  IF p_channel NOT IN ('app', 'intake_link', 'program_referral') THEN
    RAISE EXCEPTION 'Unknown lead channel' USING ERRCODE = '22023';
  END IF;
  v_summary := CASE WHEN v_lead ->> 'urgency' = 'immediate_danger'
    THEN 'Caller reported immediate danger when this lead arrived.' ELSE '' END;
  IF v_lead ->> 'note' <> '' THEN
    v_summary := btrim(v_summary || chr(10) || (v_lead ->> 'note'));
  END IF;

  INSERT INTO public.cases (
    id, owner_id, org_id, title, status, summary, payment_status, paid_amount,
    lead_source, lead_source_detail, lost_reason,
    callback_preference, lead_captured_at, lead_channel, lead_urgency
  ) VALUES (
    v_case_id, p_owner_id, p_org_id, v_title, 'inquiry', v_summary, 'none', 0,
    v_lead ->> 'lead_source', v_lead ->> 'lead_source_detail', '',
    left(coalesce(p_lead ->> 'callback_preference',''),180), v_now, p_channel, v_lead ->> 'urgency'
  );

  INSERT INTO public.case_contacts (
    id, owner_id, org_id, case_id, name, relationship, phone, email, is_primary, note
  ) VALUES (
    v_contact_id, p_owner_id, p_org_id, v_case_id,
    v_lead ->> 'caller_name', public.lead_caller_relationship(v_lead ->> 'about_relationship'),
    v_lead ->> 'phone', v_lead ->> 'email', true, ''
  );

  INSERT INTO public.follow_ups (
    id, owner_id, org_id, case_id, title, due_on, status, note, kind, due_time
  ) VALUES (
    v_follow_up_id, p_owner_id, p_org_id, v_case_id,
    'First call ' || chr(8212) || ' ' || v_title,
    coalesce(nullif(p_lead ->> 'due_on', '')::date, CURRENT_DATE),
    'open', '', 'first_call',
    nullif(p_lead ->> 'due_time', '')::time
  );

  INSERT INTO public.case_events (owner_id, org_id, case_id, kind, body, contact_id, occurred_at)
  VALUES (
    p_owner_id, p_org_id, v_case_id, 'system',
    CASE WHEN p_channel = 'intake_link' THEN 'New lead arrived through the intake link'
         WHEN p_channel = 'program_referral' THEN 'New lead referred by '
           || coalesce(nullif(left(btrim(coalesce(p_lead ->> 'referred_by', '')), 200), ''), 'a treatment program')
           || ' through ReferralFit'
         ELSE 'New lead added in the app' END,
    v_contact_id, v_now
  );

  RETURN v_case_id;
END
$$;
CREATE OR REPLACE FUNCTION public.complete_follow_up_with_next(p_completed jsonb, p_next jsonb, p_event jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_owner_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_status text;
  v_assignee uuid;
BEGIN
  IF v_owner_id IS NULL OR v_org_id IS NULL THEN RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000'; END IF;

  SELECT f.status, f.assigned_to INTO v_status, v_assignee
    FROM public.follow_ups f
   WHERE f.id = (p_completed ->> 'id')::uuid AND f.org_id = v_org_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Follow-up not found for the authenticated owner' USING ERRCODE = 'P0002'; END IF;
  IF v_status <> 'open' AND EXISTS (SELECT 1 FROM public.follow_ups n
       WHERE n.id = nullif(p_next ->> 'id', '')::uuid AND n.org_id = v_org_id) THEN RETURN; END IF;

  IF p_next ? 'assigned_to' THEN
    v_assignee := nullif(p_next ->> 'assigned_to', '')::uuid;
  END IF;
  IF v_assignee IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.org_members m WHERE m.user_id = v_assignee AND m.org_id = v_org_id
  ) THEN
    v_assignee := NULL;
  END IF;

  IF v_status = 'open' THEN
    UPDATE public.follow_ups
       SET status = p_completed ->> 'status',
           completed_at = nullif(p_completed ->> 'completed_at', '')::timestamptz,
           snoozed_until = nullif(p_completed ->> 'snoozed_until', '')::date
     WHERE id = (p_completed ->> 'id')::uuid AND org_id = v_org_id;
  END IF;

  INSERT INTO public.follow_ups (
    id, owner_id, partner_id, referral_id, case_id, title, due_on, status,
    completed_at, note, kind, due_time, waiting_on, snoozed_until, contact_id, assigned_to
  ) VALUES (
    (p_next ->> 'id')::uuid, v_owner_id,
    nullif(p_next ->> 'partner_id', '')::uuid,
    nullif(p_next ->> 'referral_id', '')::uuid,
    nullif(p_next ->> 'case_id', '')::uuid,
    p_next ->> 'title', (p_next ->> 'due_on')::date,
    coalesce(p_next ->> 'status', 'open'),
    nullif(p_next ->> 'completed_at', '')::timestamptz,
    coalesce(p_next ->> 'note', ''), coalesce(p_next ->> 'kind', 'follow_up'),
    nullif(p_next ->> 'due_time', '')::time,
    coalesce(p_next ->> 'waiting_on', ''),
    nullif(p_next ->> 'snoozed_until', '')::date,
    nullif(p_next ->> 'contact_id','')::uuid, v_assignee
  )
  ON CONFLICT (id) DO NOTHING;

  IF p_event IS NOT NULL THEN
    INSERT INTO public.case_events (id, owner_id, case_id, kind, body, occurred_at)
    VALUES (
      (p_event ->> 'id')::uuid, v_owner_id,
      (p_event ->> 'case_id')::uuid,
      p_event ->> 'kind', coalesce(p_event ->> 'body', ''),
      coalesce(nullif(p_event ->> 'occurred_at', '')::timestamptz, pg_catalog.now())
    )
    ON CONFLICT (id) DO UPDATE SET
      case_id = EXCLUDED.case_id, kind = EXCLUDED.kind,
      body = EXCLUDED.body, occurred_at = EXCLUDED.occurred_at
    WHERE public.case_events.org_id = v_org_id;
  END IF;
END
$$;
CREATE OR REPLACE FUNCTION public.record_outreach_sent(
  p_expected_owner_id uuid,
  p_completed_id uuid,
  p_next jsonb,
  p_event jsonb DEFAULT NULL,
  p_touch jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_owner_id uuid := auth.uid();
  v_org_id uuid := public.current_org_id();
  v_has_event boolean := p_event IS NOT NULL AND p_event <> 'null'::jsonb;
  v_has_touch boolean := p_touch IS NOT NULL AND p_touch <> 'null'::jsonb;
BEGIN
  IF v_owner_id IS NULL OR v_owner_id <> p_expected_owner_id THEN
    RAISE EXCEPTION 'Authenticated account changed' USING ERRCODE = '42501';
  END IF;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Workspace membership required' USING ERRCODE = '42501';
  END IF;
  IF p_next IS NULL OR p_next = 'null'::jsonb
     OR nullif(btrim(coalesce(p_next ->> 'title', '')), '') IS NULL
     OR nullif(p_next ->> 'due_on', '') IS NULL THEN
    RAISE EXCEPTION 'The next follow-up needs a title and a due date' USING ERRCODE = '22023';
  END IF;
  IF NOT v_has_event AND NOT v_has_touch THEN
    RAISE EXCEPTION 'A case event or partner touch is required' USING ERRCODE = '22023';
  END IF;
  IF v_has_event AND coalesce(p_event ->> 'kind', '') NOT IN ('call', 'text', 'email') THEN
    RAISE EXCEPTION 'Outreach events are calls, texts, or emails' USING ERRCODE = '22023';
  END IF;
  IF v_has_touch AND coalesce(p_touch ->> 'kind', '') NOT IN ('call', 'text', 'email') THEN
    RAISE EXCEPTION 'Outreach touches are calls, texts, or emails' USING ERRCODE = '22023';
  END IF;

  -- Only an open outreach step (a call, follow-up, or touch) is closed, and
  -- only its status changes. A consult, a waiting-on item, a check-in, or a
  -- referral's admit check is left for its own flow. A replay finds the step
  -- already done and changes nothing.
  IF p_completed_id IS NOT NULL THEN
    UPDATE public.follow_ups
       SET status = 'done',
           completed_at = now(),
           snoozed_until = NULL
     WHERE id = p_completed_id
       AND org_id = v_org_id
       AND status = 'open'
       AND referral_id IS NULL
       AND ((v_has_event AND case_id = (p_event->>'case_id')::uuid) OR
            (v_has_touch AND case_id IS NULL AND partner_id = (p_touch->>'partner_id')::uuid))
       AND (kind IN ('first_call','follow_up','touch') OR
         (kind='promised_call' AND contact_id=(p_event->>'contact_id')::uuid
          AND p_event->>'kind'='call' AND p_event->>'body' LIKE '% — talked') OR
         (kind='promised_call' AND case_id IS NULL AND partner_id=(p_touch->>'partner_id')::uuid
          AND p_touch->>'kind'='call' AND p_touch->>'note' LIKE '% — talked'));
  END IF;

  IF v_has_event THEN
    INSERT INTO public.case_events (id, owner_id, case_id, kind, body, contact_id, occurred_at)
    VALUES (
      (p_event ->> 'id')::uuid, v_owner_id,
      (p_event ->> 'case_id')::uuid,
      p_event ->> 'kind',
      coalesce(p_event ->> 'body', ''),
      nullif(p_event ->> 'contact_id', '')::uuid,
      coalesce(nullif(p_event ->> 'occurred_at', '')::timestamptz, now())
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF v_has_touch THEN
    INSERT INTO public.touches (id, owner_id, partner_id, kind, note, occurred_at)
    VALUES (
      (p_touch ->> 'id')::uuid, v_owner_id,
      (p_touch ->> 'partner_id')::uuid,
      p_touch ->> 'kind',
      coalesce(p_touch ->> 'note', ''),
      coalesce(nullif(p_touch ->> 'occurred_at', '')::timestamptz, now())
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.follow_ups (
    id, owner_id, partner_id, case_id, title, due_on, due_time, status, note, kind, assigned_to
  ) VALUES (
    (p_next ->> 'id')::uuid, v_owner_id,
    nullif(p_next ->> 'partner_id', '')::uuid,
    nullif(p_next ->> 'case_id', '')::uuid,
    btrim(p_next ->> 'title'),
    (p_next ->> 'due_on')::date,
    nullif(p_next ->> 'due_time', '')::time,
    'open',
    coalesce(p_next ->> 'note', ''),
    coalesce(nullif(p_next ->> 'kind', ''), 'follow_up'),
    -- An assignee who has left the workspace (a stale copy on the phone)
    -- becomes unassigned instead of failing the write.
    (SELECT m.user_id FROM public.org_members m
      WHERE m.user_id = nullif(p_next ->> 'assigned_to', '')::uuid
        AND m.org_id = v_org_id)
  )
  ON CONFLICT (id) DO NOTHING;
END
$$;
-- Older referrals were sent under the original, bundled authorization.
ALTER TABLE public.program_referrals ADD COLUMN scoped_consent boolean NOT NULL DEFAULT false,
 ADD COLUMN contact_ok boolean NOT NULL DEFAULT true, ADD COLUMN destination_ok boolean NOT NULL DEFAULT true, ADD COLUMN authorized_by text, ADD COLUMN release_until date;
CREATE OR REPLACE FUNCTION public.program_refer_family_scoped(
  p_to_global_id uuid, p_caller_first_name text, p_phone text, p_email text, p_relationship text,
  p_about_first_name text, p_urgency text, p_note text, p_consent boolean, p_contact_ok boolean, p_destination_ok boolean, p_authorized_by text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_from uuid := public.program_referral_caller_listing();
  v_status text := public.program_referral_receive_status(p_to_global_id);
  v_org uuid;
  v_owner uuid;
  v_from_name text;
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_existing uuid;
  v_case uuid;
  v_id uuid := gen_random_uuid();
BEGIN
  IF nullif(trim(p_authorized_by),'') IS NULL OR length(p_authorized_by)>160 THEN RAISE EXCEPTION 'Name the person who authorized this introduction'; END IF;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '28000';
  END IF;
  IF v_from IS NULL THEN
    RAISE EXCEPTION 'Only a program account with a live listing can refer families' USING ERRCODE = '42501';
  END IF;
  IF p_consent IS NOT TRUE THEN
    RAISE EXCEPTION 'Confirm that the family asked you to share their details with this interventionist.' USING ERRCODE = '22023';
  END IF;
  IF v_status = 'not_taking' THEN
    RAISE EXCEPTION 'This practice is not taking referrals through ReferralFit right now. Contact them directly.' USING ERRCODE = '22023';
  END IF;
  IF v_status <> 'ready' THEN
    RAISE EXCEPTION 'This interventionist is not on ReferralFit yet. Contact them directly.' USING ERRCODE = 'P0002';
  END IF;
  SELECT g.owner_org_id INTO v_org FROM public.global_partners g WHERE g.id = p_to_global_id;
  IF (SELECT count(*) FROM public.program_referrals pr
       WHERE pr.from_global_partner_id = v_from AND pr.created_at > now() - interval '24 hours') >= 30 THEN
    RAISE EXCEPTION 'Your program sent 30 referrals in the last 24 hours. Try again later, or call the practice directly.'
      USING ERRCODE = '22023';
  END IF;
  -- A second tap: same family, same practice, last ten minutes.
  SELECT pr.id INTO v_existing
    FROM public.program_referrals pr
    JOIN public.case_contacts cc ON cc.case_id = pr.case_id AND cc.is_primary
   WHERE pr.from_global_partner_id = v_from AND pr.to_org_id = v_org AND pr.created_at > now() - interval '10 minutes'
     AND length(v_digits) >= 10 AND regexp_replace(coalesce(cc.phone, ''), '[^0-9]', '', 'g') = v_digits
   LIMIT 1;
  IF v_existing IS NOT NULL THEN
    IF NOT EXISTS (SELECT FROM public.program_referrals pr WHERE pr.id=v_existing AND pr.scoped_consent
      AND pr.contact_ok=coalesce(p_contact_ok,false) AND pr.destination_ok=coalesce(p_destination_ok,false)
      AND pr.authorized_by=trim(p_authorized_by)) THEN
      RAISE EXCEPTION 'A recent referral exists with different permissions. Contact the practice to review the release.' USING ERRCODE='22023';
    END IF;
    RETURN v_existing;
  END IF;
  SELECT m.user_id INTO v_owner FROM public.org_members m
   WHERE m.org_id = v_org ORDER BY (m.role = 'owner') DESC, m.created_at LIMIT 1;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'This interventionist is not on ReferralFit yet. Contact them directly.' USING ERRCODE = 'P0002';
  END IF;
  v_from_name := public.program_referral_listing_name(v_from);
  v_case := public.program_referral_lead(v_org, v_owner, v_from_name, jsonb_build_object(
      'caller_name', p_caller_first_name, 'phone', p_phone, 'email', p_email, 'about_relationship', p_relationship,
      'about_first_name', p_about_first_name, 'urgency', p_urgency, 'note', p_note));
  INSERT INTO public.program_referrals (id, from_global_partner_id, from_user_id, from_display, to_global_partner_id,
                                        to_org_id, to_display, case_id, family_label, consent_attested_at, contact_ok, destination_ok, authorized_by, scoped_consent, share_progress)
  VALUES (v_id, v_from, v_user, v_from_name, p_to_global_id, v_org, public.program_referral_listing_name(p_to_global_id),
          v_case,
          left(btrim(btrim(coalesce(p_caller_first_name, ''))
               || CASE WHEN btrim(coalesce(p_relationship, '')) <> '' THEN ' (' || btrim(p_relationship) || ')' ELSE '' END), 120),
          now(), coalesce(p_contact_ok,false), coalesce(p_destination_ok,false), trim(p_authorized_by), true, false);
  RETURN v_id;
END
$$;
REVOKE ALL ON FUNCTION public.program_refer_family_scoped(uuid,text,text,text,text,text,text,text,boolean,boolean,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.program_refer_family_scoped(uuid,text,text,text,text,text,text,text,boolean,boolean,boolean,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.program_referral_rows(p_from uuid)
RETURNS TABLE (
  id uuid, to_global_partner_id uuid, to_org_id uuid, to_display text, family_label text, created_at timestamptz,
  shared boolean, milestone text, reached_at timestamptz, minutes_to_reach integer,
  consult boolean, intervention boolean, entered_treatment boolean, placed_with text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pr.id, pr.to_global_partner_id, pr.to_org_id, pr.to_display, pr.family_label, pr.created_at,
         s.shared,
         CASE WHEN NOT pr.share_progress OR (pr.scoped_consent AND NOT s.shared) THEN 'not_shared'
              WHEN pr.scoped_consent THEN CASE
                WHEN pr.destination_ok AND m.placed_with IS NOT NULL THEN 'entered_treatment'
                WHEN pr.contact_ok AND c.first_reached_at IS NOT NULL THEN 'family_reached'
                WHEN pr.contact_ok OR pr.destination_ok THEN 'received' ELSE 'not_shared' END
              WHEN m.closed IS NULL THEN 'closed'
              WHEN m.entered_treatment THEN 'entered_treatment'
              WHEN m.lost THEN 'not_proceeding'
              WHEN m.intervention THEN 'intervention'
              WHEN m.consult THEN 'consult'
              WHEN m.closed THEN 'closed'
              WHEN m.reached_at IS NOT NULL THEN 'family_reached'
              ELSE 'received' END,
         CASE WHEN s.shared AND pr.contact_ok THEN timing.reached END,
         CASE WHEN s.shared AND pr.contact_ok AND timing.reached IS NOT NULL
              THEN greatest(0, round(extract(epoch FROM (timing.reached - pr.created_at)) / 60))::integer END,
         CASE WHEN s.shared AND NOT pr.scoped_consent THEN m.consult END,
         CASE WHEN s.shared AND NOT pr.scoped_consent THEN m.intervention END,
         CASE WHEN s.shared AND NOT pr.scoped_consent THEN m.entered_treatment END,
         CASE WHEN s.shared AND pr.destination_ok AND m.entered_treatment THEN m.placed_with END
    FROM public.program_referrals pr
    LEFT JOIN LATERAL public.program_referral_milestones(pr.case_id) m ON true
    LEFT JOIN public.cases c ON c.id=pr.case_id
    CROSS JOIN LATERAL (SELECT CASE WHEN pr.scoped_consent THEN c.first_reached_at ELSE m.reached_at END AS reached) timing
    CROSS JOIN LATERAL (SELECT (pr.contact_ok OR pr.destination_ok) AND pr.share_progress AND (NOT pr.scoped_consent OR pr.release_until >= CURRENT_DATE) AND m.closed IS NOT NULL AS shared) s
   WHERE pr.from_global_partner_id = p_from
$$;
DROP FUNCTION public.case_program_referral(uuid);
CREATE FUNCTION public.case_program_referral(p_case_id uuid)
RETURNS TABLE (id uuid, from_display text, share_progress boolean, created_at timestamptz,
               in_network boolean, logged boolean, can_log boolean, contact_ok boolean, destination_ok boolean, authorized_by text, scoped_consent boolean, release_until date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pr.id, pr.from_display, pr.share_progress AND (NOT pr.scoped_consent OR coalesce(pr.release_until>=CURRENT_DATE,false)), pr.created_at,
         p.id IS NOT NULL,
         EXISTS (SELECT 1 FROM public.referrals r
                  WHERE r.case_id = c.id AND r.org_id = c.org_id AND r.direction = 'inbound' AND r.partner_id = p.id),
         p.id IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.global_partners g WHERE g.id = pr.from_global_partner_id AND g.status = 'active')
         ,pr.contact_ok, pr.destination_ok, pr.authorized_by, pr.scoped_consent, pr.release_until
    FROM public.program_referrals pr
    JOIN public.cases c ON c.id = pr.case_id
    LEFT JOIN public.partners p ON p.org_id = c.org_id AND p.global_partner_id = pr.from_global_partner_id
   WHERE pr.case_id = p_case_id AND auth.uid() IS NOT NULL AND c.org_id = public.current_org_id()
   ORDER BY pr.created_at DESC
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.case_program_referral(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.case_program_referral(uuid) TO authenticated;
-- An older portal lacks independent scopes: accept its introduction only.
CREATE OR REPLACE FUNCTION public.program_refer_family(
 p_to_global_id uuid,p_caller_first_name text,p_phone text,p_email text,p_relationship text,
 p_about_first_name text,p_urgency text,p_note text,p_consent boolean) RETURNS uuid
 LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 SELECT public.program_refer_family_scoped(p_to_global_id,p_caller_first_name,p_phone,p_email,p_relationship,
 p_about_first_name,p_urgency,p_note,p_consent,false,false,p_caller_first_name)
$$;
-- The original function also records the change in the private case timeline.
ALTER FUNCTION public.set_program_referral_sharing(uuid,boolean) RENAME TO set_program_referral_sharing_internal;
REVOKE ALL ON FUNCTION public.set_program_referral_sharing_internal(uuid,boolean) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.set_program_referral_sharing(p_referral_id uuid,p_share boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF p_share AND EXISTS(SELECT FROM public.program_referrals WHERE id=p_referral_id AND to_org_id=public.current_org_id() AND scoped_consent)
 THEN RAISE EXCEPTION 'Verify the current release before sharing'; END IF;
 RETURN public.set_program_referral_sharing_internal(p_referral_id,p_share);
END $$;
CREATE FUNCTION public.verify_program_release(p_id uuid,p_until date) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_until IS NULL OR p_until<CURRENT_DATE THEN RAISE EXCEPTION 'Enter an unexpired release date'; END IF;
 UPDATE public.program_referrals SET release_until=p_until WHERE id=p_id AND to_org_id=public.current_org_id() AND scoped_consent AND (contact_ok OR destination_ok);
 IF NOT FOUND THEN RAISE EXCEPTION 'No authorized update scope'; END IF;
 RETURN public.set_program_referral_sharing_internal(p_id,true);
END $$;
REVOKE ALL ON FUNCTION public.set_program_referral_sharing(uuid,boolean),public.verify_program_release(uuid,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_program_referral_sharing(uuid,boolean),public.verify_program_release(uuid,date) TO authenticated;
COMMIT;
