-- Dec 3 audit (round 2): a lead taken with no signal kept on the phone and
-- saved later was stamped lead_captured_at = the moment it reached the
-- server, so the NEW LEADS clock, speed-to-lead and the first-call push all
-- ran from the late save. The app now sends captured_at (when the lead was
-- taken). Honoured for app leads only, never in the future and never more
-- than 7 days back; anything else falls back to now() as before. Older
-- builds send no captured_at and are unchanged.
BEGIN;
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
  v_captured timestamptz := v_now;
BEGIN
  IF p_channel = 'app' AND coalesce(p_lead ->> 'captured_at', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+(Z|[+-][0-9:]+)$' THEN
    v_captured := least(v_now, greatest(v_now - interval '7 days', (p_lead ->> 'captured_at')::timestamptz));
  END IF;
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
    left(coalesce(p_lead ->> 'callback_preference',''),180), v_captured, p_channel, v_lead ->> 'urgency'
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
REVOKE ALL ON FUNCTION public.create_lead_internal(uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
