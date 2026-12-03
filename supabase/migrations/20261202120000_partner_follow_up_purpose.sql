-- A partner topic or personal commitment is never completed by a generic touch.
ALTER TABLE public.follow_ups DROP CONSTRAINT follow_ups_kind_check;
ALTER TABLE public.follow_ups ADD CONSTRAINT follow_ups_kind_check CHECK (kind IN
  ('follow_up','first_call','promised_call','waiting_on','consult','touch','check_in','referral_handshake','partner_topic','partner_promise'));
ALTER TABLE public.follow_ups ADD CONSTRAINT follow_ups_partner_purpose_check CHECK (
  kind NOT IN ('partner_topic','partner_promise') OR
  (partner_id IS NOT NULL AND case_id IS NULL AND referral_id IS NULL AND contact_id IS NULL AND
   length(btrim(title)) BETWEEN 1 AND 180 AND title !~ '[[:cntrl:]]'));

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
  IF p_next ->> 'kind' IN ('partner_topic','partner_promise') AND
    (v_has_event OR NOT v_has_touch OR nullif(p_touch ->> 'partner_id','') IS NULL
     OR p_touch ->> 'partner_id' IS DISTINCT FROM p_next ->> 'partner_id'
     OR nullif(p_next ->> 'case_id','') IS NOT NULL OR nullif(p_next ->> 'referral_id','') IS NOT NULL
     OR nullif(p_next ->> 'contact_id','') IS NOT NULL) THEN
    RAISE EXCEPTION 'Partner reminders must belong to the partner contacted' USING ERRCODE = '22023';
  END IF;
  IF v_has_touch AND coalesce(p_touch ->> 'kind', '') NOT IN ('call', 'text', 'email')
     AND NOT (coalesce(p_next ->> 'kind','') IN ('partner_topic','partner_promise') AND
              p_completed_id IS NULL AND p_touch ->> 'kind' IN ('meeting','other')) THEN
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
