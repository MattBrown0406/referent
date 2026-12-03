-- ReferralFit: December 3 audit fixes for the 2026-12-02 migrations (which
-- are applied, so every change is here). Each section names what it fixes.
--
--   1. Joining a practice failed for anyone whose personal workspace had a
--      service, admission plan, balance decision or receipt assignment: the
--      (case_id, org_id) links could not follow the case to the practice,
--      and practice_row_version refused the change of workspace.
--   2. Deleting a case with a contact-linked follow-up failed: the case link
--      clears case_id before the contact link clears contact_id, and the
--      CHECK (contact_id IS NULL OR case_id IS NOT NULL) refused it.
--   3. record_outreach_sent: a promised call with no contact (every promise
--      made before 12/02 and by the 1.4.0 / 1.5.0 builds) could no longer be
--      closed by outreach. It is closed as it was before 12/02; a promise
--      tied to a contact keeps the same-contact, "talked" rule.
--   4. A logged family reply ('Confirmed two-way contact: family replied')
--      is a confirmation, not outreach: it no longer stamps first_touch_at.
--   5. case_engagements: an open-ended service (purchased = 0) can record
--      sessions used.
--   6. Program releases: one day of slack for the server's UTC date, as in
--      schedule_placement_check_ins, so a release valid through today keeps
--      working (and can be entered) during a US evening.

BEGIN;

-- ===========================================================================
-- 1. The four practice tables follow their case to another workspace
-- ===========================================================================

-- Same as 20261202110000 except the workspace may change: org_id follows its
-- case when a workspace moves (ON UPDATE CASCADE below). The (case_id,
-- org_id) link keeps it equal to the case's, and the row-level rule keeps a
-- client inside its own workspace. The case itself still cannot change.
CREATE OR REPLACE FUNCTION public.practice_row_version() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.case_id<>OLD.case_id THEN RAISE EXCEPTION 'Case cannot change'; END IF;
  NEW.version=OLD.version+1; RETURN NEW;
END $$;

-- Like case_assessments (20261104150000): the move in org_move_workspace_rows
-- updates cases.org_id and these rows follow. DEFERRABLE as the other case
-- links are, so accept_org_invite's SET CONSTRAINTS ALL DEFERRED covers them.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['case_engagements','case_admission_plans','case_balance_decisions','case_receipt_assignments'] LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t, t || '_case_id_org_id_fkey');
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (case_id, org_id) REFERENCES public.cases (id, org_id)'
                   ' ON UPDATE CASCADE ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE', t, t || '_case_id_org_id_fkey');
  END LOOP;
END $$;

-- ===========================================================================
-- 2. A follow-up's contact goes with its case
-- ===========================================================================

ALTER TABLE public.follow_ups DROP CONSTRAINT follow_ups_check;

-- A follow-up with no case has no case contact. Clearing the case (the case
-- was deleted, or the step was moved off it) clears the contact with it.
CREATE FUNCTION public.follow_ups_contact_needs_case() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.case_id IS NULL THEN NEW.contact_id := NULL; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.follow_ups_contact_needs_case() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER follow_ups_contact_needs_case BEFORE INSERT OR UPDATE OF case_id, contact_id ON public.follow_ups
  FOR EACH ROW EXECUTE FUNCTION public.follow_ups_contact_needs_case();

-- ===========================================================================
-- 3. record_outreach_sent: a promise with no contact closes as before 12/02
-- ===========================================================================

-- Same as 20261202130000 except the promised_call clause for a case event:
-- a promise with no contact (contact_id IS NULL) is closed by the outreach as
-- it was before 12/02; one tied to a contact still needs a "talked" call to
-- that contact. A partner's promised call has no contact either, so it is
-- closed as before too.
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

  -- The same queued operation may arrive after someone revised or reopened the
  -- original task. Claim the stable next-step ID before applying any effects.
  -- A surviving touch/event is also a receipt if the next step was removed.
  IF (v_has_touch AND EXISTS (SELECT 1 FROM public.touches WHERE org_id=v_org_id AND id=(p_touch->>'id')::uuid))
     OR (v_has_event AND EXISTS (SELECT 1 FROM public.case_events WHERE org_id=v_org_id AND id=(p_event->>'id')::uuid)) THEN RETURN; END IF;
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
  IF NOT FOUND THEN RETURN; END IF;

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
         (kind='promised_call' AND contact_id IS NULL) OR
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

END
$$;

-- ===========================================================================
-- 4. A logged family reply does not stamp first_touch_at
-- ===========================================================================

-- Same as 20261001120000 except the app's "Log a reply" event (a text with
-- exactly this body) is skipped: it records that the family answered, not
-- that the practice reached out. It still marks the family reached
-- (mark_family_reached, 20261202100000).
CREATE OR REPLACE FUNCTION public.case_events_set_first_touch()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.kind IN ('call', 'text', 'email', 'meeting')
     AND NOT (NEW.kind = 'text' AND NEW.body = 'Confirmed two-way contact: family replied') THEN
    UPDATE public.cases
       SET first_touch_at = NEW.occurred_at
     WHERE id = NEW.case_id
       AND org_id = NEW.org_id
       AND first_touch_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION public.case_events_set_first_touch() FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 5. An open-ended service can record sessions used
-- ===========================================================================

-- 20261202110000 wrote CHECK(used BETWEEN 0 AND purchased) on the column
-- (named case_engagements_check, as it names two columns).
ALTER TABLE public.case_engagements DROP CONSTRAINT case_engagements_check;
ALTER TABLE public.case_engagements ADD CONSTRAINT case_engagements_used_check
  CHECK (used >= 0 AND (purchased = 0 OR used <= purchased));

-- ===========================================================================
-- 6. Program releases: one day of slack for the server's UTC date
-- ===========================================================================

-- Same as 20261202100000 except release_until >= the latest US date (Honolulu): never a UTC date ahead of the practice's own day, and at most a few hours past it.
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
    CROSS JOIN LATERAL (SELECT (pr.contact_ok OR pr.destination_ok) AND pr.share_progress AND (NOT pr.scoped_consent OR pr.release_until >= (now() AT TIME ZONE 'Pacific/Honolulu')::date) AND m.closed IS NOT NULL AS shared) s
   WHERE pr.from_global_partner_id = p_from
$$;

-- Same as 20261202100000 except release_until >= the latest US date (Honolulu): never a UTC date ahead of the practice's own day, and at most a few hours past it.
CREATE OR REPLACE FUNCTION public.case_program_referral(p_case_id uuid)
RETURNS TABLE (id uuid, from_display text, share_progress boolean, created_at timestamptz,
               in_network boolean, logged boolean, can_log boolean, contact_ok boolean, destination_ok boolean, authorized_by text, scoped_consent boolean, release_until date)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pr.id, pr.from_display, pr.share_progress AND (NOT pr.scoped_consent OR coalesce(pr.release_until>=(now() AT TIME ZONE 'Pacific/Honolulu')::date,false)), pr.created_at,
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

-- Same as 20261202100000 except a date before the latest US date (Honolulu) is expired.
CREATE OR REPLACE FUNCTION public.verify_program_release(p_id uuid,p_until date) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_until IS NULL OR p_until<(now() AT TIME ZONE 'Pacific/Honolulu')::date THEN RAISE EXCEPTION 'Enter an unexpired release date'; END IF;
 UPDATE public.program_referrals SET release_until=p_until WHERE id=p_id AND to_org_id=public.current_org_id() AND scoped_consent AND (contact_ok OR destination_ok);
 IF NOT FOUND THEN RAISE EXCEPTION 'No authorized update scope'; END IF;
 RETURN public.set_program_referral_sharing_internal(p_id,true);
END $$;

COMMIT;
