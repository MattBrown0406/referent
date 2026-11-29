-- Focused coverage for 20261128130000_program_invites.sql: the domain rules
-- and their deny list, the automatic-approval decision and each reason,
-- website-change tracking, invitations (hashed tokens, limits, what the
-- email carries, opting out, bounces), codes (expiry, tries, limits), the
-- portal's claim calls, ReferralFit's queue reason, and every ACL.
-- Run after a local migration reset with: supabase test db
--
-- This file is never pasted into production.

BEGIN;
SELECT plan(145);

-- a1 is the platform admin. b1, b2 and b3 own practices (b3 has not confirmed
-- its own email). c1..c7 are program accounts, c8 already manages d6.
INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES
  ('a1000000-0000-0000-0000-0000000000f1', 'admin-f1@example.test', now()),
  ('b1000000-0000-0000-0000-0000000000f1', 'owner-b1@example.test', now()),
  ('b2000000-0000-0000-0000-0000000000f1', 'owner-b2@example.test', now()),
  ('b3000000-0000-0000-0000-0000000000f1', 'owner-b3@example.test', NULL),
  ('c1000000-0000-0000-0000-0000000000f1', 'ana.personal@gmail.com', now()),
  ('c2000000-0000-0000-0000-0000000000f1', 'kim@willow.example', now()),
  ('c3000000-0000-0000-0000-0000000000f1', 'c3@example.test', now()),
  ('c4000000-0000-0000-0000-0000000000f1', 'c4@example.test', now()),
  ('c5000000-0000-0000-0000-0000000000f1', 'c5@example.test', now()),
  ('c6000000-0000-0000-0000-0000000000f1', 'c6@example.test', now()),
  ('c7000000-0000-0000-0000-0000000000f1', 'c7@example.test', now()),
  ('c8000000-0000-0000-0000-0000000000f1', 'c8@harborhouse.example', now());
INSERT INTO public.platform_admins (user_id) VALUES ('a1000000-0000-0000-0000-0000000000f1');
SELECT set_config('test.org_b1', org_id::text, true) FROM public.org_members WHERE user_id = 'b1000000-0000-0000-0000-0000000000f1';
SELECT set_config('test.org_b2', org_id::text, true) FROM public.org_members WHERE user_id = 'b2000000-0000-0000-0000-0000000000f1';
SELECT set_config('test.org_b3', org_id::text, true) FROM public.org_members WHERE user_id = 'b3000000-0000-0000-0000-0000000000f1';
UPDATE public.orgs SET name = 'Brown Family Interventions' WHERE id = current_setting('test.org_b1')::uuid;

INSERT INTO public.global_partners (id, name, organization, types, city, state, status, website, email)
VALUES
  ('d1000000-0000-0000-0000-0000000000f1', 'Admissions', 'Juniper Ridge Recovery', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'https://www.juniperridge.example/', 'admissions@juniperridge.example'),
  ('d2000000-0000-0000-0000-0000000000f1', 'Intake', 'Cedar Hollow Detox', ARRAY['Detox'], 'Eugene', 'OR', 'active', 'https://www.facebook.com/cedarhollow', 'cedarhollow@gmail.com'),
  ('d3000000-0000-0000-0000-0000000000f1', 'Intake', 'Quiet Pines', ARRAY['Sober Living'], 'Salem', 'OR', 'active', NULL, 'quietpines@gmail.com'),
  ('d4000000-0000-0000-0000-0000000000f1', 'Dana Price', '', ARRAY['Interventionist'], 'Bend', 'OR', 'active', 'danaprice.example', 'dana@danaprice.example'),
  ('d5000000-0000-0000-0000-0000000000f1', 'Intake', 'New Leaf Recovery', ARRAY['Inpatient'], 'Bend', 'OR', 'pending', 'newleaf.example', 'hello@newleaf.example'),
  ('d6000000-0000-0000-0000-0000000000f1', 'Intake', 'Harbor House', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'harborhouse.example', 'info@harborhouse.example'),
  ('d7000000-0000-0000-0000-0000000000f1', 'Intake', 'Aspen Sober Living', ARRAY['Sober Living'], 'Bend', 'OR', 'active', 'aspen.example', 'info@aspen.example'),
  ('d8000000-0000-0000-0000-0000000000f1', 'Intake', 'Summit IOP', ARRAY['IOP / PHP'], 'Bend', 'OR', 'active', 'summitiop.example', 'admissions@summitiop.example'),
  ('d9000000-0000-0000-0000-0000000000f1', 'Intake', 'Willow Detox', ARRAY['Detox'], 'Bend', 'OR', 'active', 'https://willow.example', 'info@willow.example'),
  ('da000000-0000-0000-0000-0000000000f1', 'Intake', 'Maple Grove', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'maplegrove.example', 'info@maplegrove.example'),
  ('db000000-0000-0000-0000-0000000000f1', 'Intake', 'Birch Hollow', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'birchhollow.example', 'info@birchhollow.example');
INSERT INTO public.center_members (user_id, global_partner_id)
VALUES ('c8000000-0000-0000-0000-0000000000f1', 'd6000000-0000-0000-0000-0000000000f1');

-- b1's partners: e1..eb. b2's: f1 (the same program address as e1), fb. b3's: g8.
INSERT INTO public.partners (id, owner_id, org_id, name, organization, types, email, global_partner_id, global_listing_status)
VALUES
  ('e1000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Sarah', 'Juniper Ridge Recovery', ARRAY['Inpatient'], 'Intake@JuniperRidge.example', 'd1000000-0000-0000-0000-0000000000f1', 'active'),
  ('e2000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Cedar Hollow Detox', ARRAY['Detox'], 'cedarhollow@gmail.com', 'd2000000-0000-0000-0000-0000000000f1', 'active'),
  ('e3000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Not Listed Lodge', ARRAY['Inpatient'], 'hi@notlisted.example', NULL, 'active'),
  ('e4000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Dana Price', '', ARRAY['Interventionist'], 'dana@danaprice.example', 'd4000000-0000-0000-0000-0000000000f1', 'active'),
  ('e5000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'New Leaf Recovery', ARRAY['Inpatient'], 'hello@newleaf.example', 'd5000000-0000-0000-0000-0000000000f1', 'pending'),
  ('e6000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Harbor House', ARRAY['Inpatient'], 'info@harborhouse.example', 'd6000000-0000-0000-0000-0000000000f1', 'active'),
  ('e7000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'A friend', 'Aspen Sober Living', ARRAY['Sober Living'], 'friend@elsewhere.example', 'd7000000-0000-0000-0000-0000000000f1', 'active'),
  ('e8000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Summit IOP', ARRAY['IOP / PHP'], 'admissions@summitiop.example', 'd8000000-0000-0000-0000-0000000000f1', 'active'),
  ('e9000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Willow Detox', ARRAY['Detox'], '', 'd9000000-0000-0000-0000-0000000000f1', 'active'),
  ('ea000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Maple Grove', ARRAY['Inpatient'], 'info@maplegrove.example', 'da000000-0000-0000-0000-0000000000f1', 'active'),
  ('f1000000-0000-0000-0000-0000000000f1', 'b2000000-0000-0000-0000-0000000000f1', current_setting('test.org_b2')::uuid, 'Intake', 'Juniper Ridge Recovery', ARRAY['Inpatient'], 'intake@juniperridge.example', 'd1000000-0000-0000-0000-0000000000f1', 'active'),
  ('fb000000-0000-0000-0000-0000000000f1', 'b2000000-0000-0000-0000-0000000000f1', current_setting('test.org_b2')::uuid, 'Intake', 'Birch Hollow', ARRAY['Inpatient'], 'info@birchhollow.example', 'db000000-0000-0000-0000-0000000000f1', 'active'),
  ('08000000-0000-0000-0000-0000000000f1', 'b3000000-0000-0000-0000-0000000000f1', current_setting('test.org_b3')::uuid, 'Intake', 'Summit IOP', ARRAY['IOP / PHP'], 'admissions@summitiop.example', 'd8000000-0000-0000-0000-0000000000f1', 'active');

-- ===========================================================================
-- A. Domain rules and the deny list
-- ===========================================================================

SELECT is(public.program_registrable_domain('Mail.JuniperRidge.example'), 'juniperridge.example', 'a subdomain belongs to its registrable domain');
SELECT is(public.program_registrable_domain('www.example.co.uk'), 'example.co.uk', 'a country code with a generic second level keeps three labels');
SELECT is(public.program_registrable_domain('localhost') || '|' || public.program_registrable_domain('10.0.0.1') || '|' || public.program_registrable_domain('co.uk')
          || '|' || public.program_registrable_domain('bad host.example'), '|||', 'not a plain host name: no domain');
SELECT ok(ARRAY['gmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'proton.me', 'aol.com', 'wixsite.com', 'squarespace.com',
                'godaddysites.com', 'linktr.ee', 'facebook.com'] <@ public.program_claim_denied_domains(),
  'the deny list names the free-mail and shared-host domains');
SELECT ok(public.program_domain_denied('juniper.wixsite.com') AND public.program_domain_denied('sites.google.com')
          AND public.program_domain_denied('gmail.com') AND public.program_domain_denied('behavioral.county.gov')
          AND public.program_domain_denied('nursing.state.edu') AND public.program_domain_denied('clinic.bend.or.us')
          AND public.program_domain_denied('') AND public.program_domain_denied('localhost'),
  'free mail, site builders, government and school sites, locality names and non-hosts never match');
SELECT ok(NOT public.program_domain_denied('juniperridge.example') AND NOT public.program_domain_denied('www.example.co.uk')
          AND NOT public.program_domain_denied('newleaf.or.us'), 'a program''s own domain is not denied');
SELECT is(public.program_email_domain('  Ana@JuniperRidge.example ') || '|' || public.program_email_domain('a@b') || '|'
          || public.program_email_domain('a b@c.example') || '|' || public.program_email_domain('a@b@c.example'), 'juniperridge.example|||',
  'only a well-formed address has a domain');
SELECT is(public.program_email_masked('Ana@JuniperRidge.example'), 'a***@juniperridge.example', 'a code''s address is shown masked');
SELECT ok(public.program_email_at_website('juniperridge.example', 'juniperridge.example') AND public.program_email_at_website('mail.juniperridge.example', 'juniperridge.example')
          AND NOT public.program_email_at_website('juniperridge.example', 'recovery.juniperridge.example')
          AND NOT public.program_email_at_website('notjuniperridge.example', 'juniperridge.example')
          AND NOT public.program_email_at_website('bighospital.example', 'recovery.bighospital.example')
          AND NOT public.program_email_at_website('', 'juniperridge.example') AND NOT public.program_email_at_website('juniperridge.example', ''),
  'an address is at a website when its domain is the website''s host or under it, never the other way round');

-- ===========================================================================
-- B. The decision and its reasons
-- ===========================================================================

SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'juniperridge.example'), NULL,
  'an address at the listing''s website domain is approved without staff');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'mail.juniperridge.example'), NULL, 'and so is one at a subdomain of it');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'gmail.com'), 'free_mail', 'free mail waits for ReferralFit');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'juniperridge-admissions.example'), 'domain_mismatch', 'a look-alike domain waits');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', ''), 'no_work_email', 'no address waits');
SELECT is(public.program_claim_auto_reason('d2000000-0000-0000-0000-0000000000f1', 'facebook.com'), 'shared_website', 'a listing on a shared site waits, whatever the address');
SELECT is(public.program_claim_auto_reason('d3000000-0000-0000-0000-0000000000f1', 'quietpines.example'), 'no_website', 'a listing with no website waits');
SELECT is(public.program_claim_auto_reason('d4000000-0000-0000-0000-0000000000f1', 'danaprice.example'), 'listing_unavailable', 'a professional''s listing is never claimed this way');
SELECT is(public.program_claim_auto_reason('d5000000-0000-0000-0000-0000000000f1', 'newleaf.example'), 'listing_unavailable', 'nor a listing still under review');
SELECT is(public.program_claim_auto_reason('d6000000-0000-0000-0000-0000000000f1', 'harborhouse.example'), 'already_claimed', 'a claimed listing is never handed over');
INSERT INTO public.center_claim_requests (org_id, global_partner_id, requested_by)
VALUES (current_setting('test.org_b2')::uuid, 'd9000000-0000-0000-0000-0000000000f1', 'b2000000-0000-0000-0000-0000000000f1');
SELECT is(public.program_claim_auto_reason('d9000000-0000-0000-0000-0000000000f1', 'willow.example'), 'workspace_claim_waiting', 'a practice asking for the same listing sends it to ReferralFit');
DELETE FROM public.center_claim_requests WHERE global_partner_id = 'd9000000-0000-0000-0000-0000000000f1';

-- Website changes: staff (no signed-in user here) never hold a listing back.
SELECT is((SELECT count(*)::integer FROM public.listing_website_changes WHERE NOT by_staff), 0, 'websites set by ReferralFit are staff changes');
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
UPDATE public.global_partners SET website = 'https://www.aspen-new.example/home' WHERE id = 'd7000000-0000-0000-0000-0000000000f1';
UPDATE public.global_partners SET website = 'HTTPS://juniperridge.example' WHERE id = 'd1000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is((SELECT by_staff::text || ':' || (changed_by = 'b2000000-0000-0000-0000-0000000000f1')::text FROM public.listing_website_changes
            WHERE global_partner_id = 'd7000000-0000-0000-0000-0000000000f1'), 'false:true', 'a change by anyone else is recorded as theirs');
SELECT is((SELECT by_staff FROM public.listing_website_changes WHERE global_partner_id = 'd1000000-0000-0000-0000-0000000000f1'), true,
  'the same domain written another way is not a change');
SELECT is(public.program_claim_auto_reason('d7000000-0000-0000-0000-0000000000f1', 'aspen-new.example'), 'website_changed_recently',
  'a website changed by a non-staff edit holds the listing back');
UPDATE public.listing_website_changes SET changed_at = now() - interval '31 days' WHERE global_partner_id = 'd7000000-0000-0000-0000-0000000000f1';
SELECT is(public.program_claim_auto_reason('d7000000-0000-0000-0000-0000000000f1', 'aspen-new.example'), NULL, 'for 30 days');
UPDATE public.listing_website_changes SET changed_at = now() WHERE global_partner_id = 'd7000000-0000-0000-0000-0000000000f1';
SELECT ok(public.program_claim_reason_label('website_changed_recently') LIKE '%last 30 days%' AND public.program_claim_reason_label('nope') <> ''
          AND public.program_claim_reason_label('free_mail') LIKE '%free or shared%', 'every reason reads in plain words');

-- ===========================================================================
-- C. Inviting a partner program
-- ===========================================================================

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.send_program_invite('e1000000-0000-0000-0000-0000000000f1', false) $$, '42501', NULL, 'signed out cannot invite');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('e4000000-0000-0000-0000-0000000000f1', false) $$, '22023', NULL, 'an interventionist is not invited to claim');
SELECT throws_ok($$ SELECT public.send_program_invite('e3000000-0000-0000-0000-0000000000f1', false) $$, '22023', NULL, 'a partner not in the directory is submitted first');
SELECT throws_ok($$ SELECT public.send_program_invite('e6000000-0000-0000-0000-0000000000f1', false) $$, '22023', NULL, 'a claimed listing needs no invitation');
SELECT throws_ok($$ SELECT public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', false) $$, 'P0002', NULL, 'another practice''s partner is not found');
SELECT throws_ok($$ SELECT public.program_invite_state('f1000000-0000-0000-0000-0000000000f1') $$, 'P0002', NULL, 'nor is its invitation state');
SELECT throws_ok($$ SELECT * FROM public.program_invites $$, '42501', NULL, 'nobody reads the invitations table');
SELECT is((SELECT (s ->> 'listing') || ':' || (s ->> 'email') || ':' || coalesce(s ->> 'emailed_at', 'never') || ':' || coalesce(s ->> 'link_at', 'never')
             FROM public.program_invite_state('e1000000-0000-0000-0000-0000000000f1') s),
  'unclaimed:ok:never:never', 'before inviting: unclaimed, can be emailed, never invited');
SELECT is((SELECT string_agg(k || '=' || (public.program_invite_state(p) ->> 'listing') || '/' || (public.program_invite_state(p) ->> 'email'), ' ' ORDER BY k)
             FROM (VALUES ('e3', 'e3000000-0000-0000-0000-0000000000f1'::uuid), ('e5', 'e5000000-0000-0000-0000-0000000000f1'),
                          ('e6', 'e6000000-0000-0000-0000-0000000000f1'), ('e7', 'e7000000-0000-0000-0000-0000000000f1'),
                          ('e9', 'e9000000-0000-0000-0000-0000000000f1'), ('e2', 'e2000000-0000-0000-0000-0000000000f1')) AS t (k, p)),
  'e2=unclaimed/ok e3=none/not_live e5=pending/not_live e6=claimed/not_live e7=unclaimed/not_program_address e9=unclaimed/no_email',
  'each partner reads its own state: not listed, under review, claimed, an address that is not the program''s, no address, the listing''s own address');

-- A link to send by hand.
SELECT set_config('test.link1', public.send_program_invite('e1000000-0000-0000-0000-0000000000f1', false) ->> 'token', true);
SELECT ok(current_setting('test.link1') ~ '^[0-9a-f]{64}$', 'a link invitation returns its token once');
RESET ROLE;
SELECT ok((SELECT token_hash = extensions.digest(current_setting('test.link1'), 'sha256') AND email_hash IS NULL
             FROM public.program_invites WHERE channel = 'link'), 'only the token''s hash is kept');
SET LOCAL ROLE anon;
SELECT is(public.public_program_invite_open(current_setting('test.link1')) - 'expires_at',
  jsonb_build_object('listing_id', 'd1000000-0000-0000-0000-0000000000f1', 'listing_name', 'Juniper Ridge Recovery', 'city', 'Bend', 'state', 'OR',
                     'website', 'HTTPS://juniperridge.example', 'practice_name', 'Brown Family Interventions', 'status', 'open'),
  'the link opens signed out: the practice''s name, the program''s own listing, nothing else');
SELECT is(public.public_program_invite_open(repeat('0', 64)), NULL, 'an unknown link opens nothing');
SELECT is(public.public_program_invite_open('short'), NULL, 'nor does a cut-off one');
RESET ROLE;
SET LOCAL ROLE authenticated;

-- A listing still under review: the link only.
SELECT throws_ok($$ SELECT public.send_program_invite('e5000000-0000-0000-0000-0000000000f1', true) $$, '22023', NULL, 'no email while ReferralFit reviews the listing');
SELECT set_config('test.link5', public.send_program_invite('e5000000-0000-0000-0000-0000000000f1', false) ->> 'token', true);
SELECT is(public.public_program_invite_open(current_setting('test.link5')) ->> 'status', 'pending', 'its link says the listing is under review');

-- Email: only to the program's own address, only from a confirmed account.
SELECT throws_ok($$ SELECT public.send_program_invite('e7000000-0000-0000-0000-0000000000f1', true) $$, '22023', NULL, 'an address that is not the program''s is not emailed');
SELECT throws_ok($$ SELECT public.send_program_invite('e9000000-0000-0000-0000-0000000000f1', true) $$, '22023', NULL, 'no address, no email');
SELECT is(public.send_program_invite('e9000000-0000-0000-0000-0000000000f1', false) ->> 'emailed', 'false', 'but the link is still offered');
SELECT is(public.send_program_invite('e2000000-0000-0000-0000-0000000000f1', true) ->> 'token', NULL, 'the listing''s own address is emailed, and no token comes back');
SELECT is(public.send_program_invite('e1000000-0000-0000-0000-0000000000f1', true) ->> 'emailed', 'true', 'an address at the program''s domain is emailed');
SELECT throws_ok($$ SELECT public.send_program_invite('e1000000-0000-0000-0000-0000000000f1', true) $$, '54000', NULL, 'once per program every 30 days');
SELECT lives_ok($$ SELECT public.send_program_invite('e1000000-0000-0000-0000-0000000000f1', false) $$, 'the link can be copied again');
RESET ROLE;
SELECT is((SELECT array_agg(k ORDER BY k) FROM public.email_outbox o, jsonb_object_keys(o.data) k
            WHERE o.kind = 'program_invite' AND o.data ->> 'to' = 'intake@juniperridge.example'), ARRAY['invite_id', 'to'],
  'the waiting email holds the invitation and the address, nothing else');
SELECT is((SELECT count(*)::integer FROM public.program_invites WHERE channel = 'email' AND token_hash IS NULL AND email_domain <> ''), 2,
  'an emailed invitation has no token until its email is made ready');

SELECT set_config('request.jwt.claim.sub', 'b3000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('08000000-0000-0000-0000-0000000000f1', true) $$, '42501', NULL, 'an account that has not confirmed its own email cannot email invitations');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', true) $$, '54000', NULL, 'an address another practice emailed in the last 14 days is not emailed again');
SELECT set_config('test.link_b2', public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', false) ->> 'token', true);
SELECT is(public.public_program_invite_open(current_setting('test.link_b2')) ->> 'practice_name',
  'A practice on ReferralFit', 'a workspace still on its default name is not named');
RESET ROLE;
UPDATE public.orgs SET name = 'Cheap deals at www.evil.example' WHERE id = current_setting('test.org_b3')::uuid;
SELECT is(public.program_invite_practice_name(current_setting('test.org_b3')::uuid) || '|' || public.program_invite_practice_name(current_setting('test.org_b1')::uuid),
  'A practice on ReferralFit|Brown Family Interventions', 'nor is one whose name is really a link');

-- Ten emailed invitations a day per practice.
INSERT INTO public.program_invites (org_id, global_partner_id, channel, email_hash, email_domain)
SELECT current_setting('test.org_b1')::uuid, 'da000000-0000-0000-0000-0000000000f1', 'email', public.program_email_hash('fill' || n || '@fill.example'), 'fill.example'
  FROM generate_series(1, 8) n;
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('e8000000-0000-0000-0000-0000000000f1', true) $$, '54000', NULL, 'the eleventh email of the day waits for tomorrow');
RESET ROLE;
DELETE FROM public.program_invites WHERE email_domain = 'fill.example';

-- ===========================================================================
-- D. What the invitation email carries
-- ===========================================================================

SET LOCAL ROLE service_role;
CREATE TEMP TABLE invite_mail ON COMMIT DROP AS SELECT * FROM public.email_outbox_claim(20);
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM invite_mail WHERE kind = 'program_invite'), 2, 'both invitations are ready to send');
SELECT ok((SELECT email = 'intake@juniperridge.example' AND data ->> 'link_token' ~ '^[0-9a-f]{64}$' AND data ->> 'stop_token' ~ '^[0-9a-f]{64}$'
                  AND data ->> 'practice_name' = 'Brown Family Interventions' AND data ->> 'listing_name' = 'Juniper Ridge Recovery'
             FROM invite_mail WHERE data ->> 'to' = 'intake@juniperridge.example'),
  'to the program''s address: the practice''s name, the listing''s name, a link and an opt-out');
SELECT is((SELECT array_agg(k ORDER BY k) FROM invite_mail m, jsonb_object_keys(m.data) k WHERE m.data ->> 'to' = 'intake@juniperridge.example'),
  ARRAY['expires_at', 'invite_id', 'link_token', 'listing_name', 'practice_name', 'prepared', 'prepared_at', 'stop_token', 'to'],
  'and nothing about any client, family or case');
SELECT ok((SELECT i.token_hash = extensions.digest(m.data ->> 'link_token', 'sha256') FROM invite_mail m
             JOIN public.program_invites i ON i.id = (m.data ->> 'invite_id')::uuid WHERE m.data ->> 'to' = 'intake@juniperridge.example'),
  'the link''s token is made with the email and kept as a hash');
SELECT set_config('test.stop1', (SELECT data ->> 'stop_token' FROM invite_mail WHERE data ->> 'to' = 'intake@juniperridge.example'), true);
SET LOCAL ROLE service_role;
SELECT public.email_outbox_record((SELECT jsonb_agg(jsonb_build_object('id', id, 'provider_id', 're_invite_1')) FROM invite_mail WHERE data ->> 'to' = 'intake@juniperridge.example'));
SELECT public.email_outbox_record((SELECT jsonb_agg(jsonb_build_object('id', id, 'error', 'resend_422')) FROM invite_mail WHERE data ->> 'to' = 'cedarhollow@gmail.com'));
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.email_outbox o WHERE o.kind = 'program_invite'
            AND (o.data ? 'to' OR o.data ? 'link_token' OR o.data ? 'stop_token')), 0,
  'once sent or failed, the address, the link and the opt-out token leave the outbox');
SELECT is((SELECT string_agg(g.organization || ':' || (i.sent_at IS NOT NULL) || ':' || (i.failed_at IS NOT NULL), ' ' ORDER BY g.organization)
             FROM public.program_invites i JOIN public.global_partners g ON g.id = i.global_partner_id WHERE i.channel = 'email'),
  'Cedar Hollow Detox:false:true Juniper Ridge Recovery:true:false', 'the invitation records whether its email went');
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT (s ->> 'email_delivery') || ':' || (s ->> 'email') || ':' || ((s ->> 'next_email_at') IS NOT NULL)
             FROM public.program_invite_state('e1000000-0000-0000-0000-0000000000f1') s), 'sent:wait:true', 'the practice sees it was sent and when it can email again');
SELECT is((SELECT (s ->> 'email_delivery') || ':' || (s ->> 'email') FROM public.program_invite_state('e2000000-0000-0000-0000-0000000000f1') s),
  'failed:ok', 'a failed email is shown as failed and can be sent again');
RESET ROLE;

-- ===========================================================================
-- E. "Do not email me again", and bounces
-- ===========================================================================

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.public_program_email_stop(repeat('1', 64)) $$, 'P0002', NULL, 'an unknown opt-out link does nothing');
SELECT is(public.public_program_email_stop(current_setting('test.stop1')), true, 'the opt-out link works signed out');
SELECT is(public.public_program_email_stop(current_setting('test.stop1')), true, 'and twice');
RESET ROLE;
SELECT is((SELECT reason FROM public.program_email_suppressions WHERE email_hash = public.program_email_hash('INTAKE@juniperridge.example')), 'unsubscribed',
  'the address is kept only as a hash, marked unsubscribed');
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.program_invite_state('e1000000-0000-0000-0000-0000000000f1') ->> 'email', 'opted_out', 'the practice sees the address opted out');
RESET ROLE;
UPDATE public.program_invites SET created_at = created_at - interval '40 days' WHERE channel = 'email' AND global_partner_id = 'd1000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', true) $$, '22023', 'This address does not take email from ReferralFit. Copy the link and send it yourself.',
  'no practice can email an address that opted out, ever');
-- An address that opts out while its email waits: the email is dropped.
SELECT is(public.send_program_invite('fb000000-0000-0000-0000-0000000000f1', true) ->> 'emailed', 'true', 'b2 invites Birch Hollow by email');
RESET ROLE;
INSERT INTO public.program_email_suppressions (email_hash, reason) VALUES (public.program_email_hash('info@birchhollow.example'), 'unsubscribed');
SET LOCAL ROLE service_role;
SELECT is((SELECT count(*)::integer FROM public.email_outbox_claim(20) WHERE kind = 'program_invite'), 0, 'an email to an address that opted out is never sent');
RESET ROLE;
SELECT is((SELECT error FROM public.email_outbox WHERE kind = 'program_invite' AND error IS NOT NULL AND error <> 'resend_422'), 'suppressed', 'it says why');
DELETE FROM public.program_email_suppressions WHERE email_hash = public.program_email_hash('info@birchhollow.example');

-- A bounce reported by Resend.
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT public.send_program_invite('ea000000-0000-0000-0000-0000000000f1', true);
SELECT throws_ok($$ SELECT public.program_email_bounced('re_x', 'info@maplegrove.example', 'bounced') $$, '42501', NULL, 'clients cannot report a bounce');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.email_outbox_record((SELECT jsonb_agg(jsonb_build_object('id', id, 'provider_id', 're_invite_maple')) FROM public.email_outbox_claim(20) WHERE kind = 'program_invite'));
SELECT is(public.program_email_bounced('re_unknown', 'info@maplegrove.example', 'bounced'), false, 'a bounce for an email this feature did not send is ignored');
SELECT is(public.program_email_bounced('re_invite_maple', 'someone@else.example', 'bounced'), false, 'and one naming another address');
SELECT is(public.program_email_bounced('re_invite_maple', 'Info@MapleGrove.example', 'bounced'), true, 'a real bounce is recorded');
RESET ROLE;
SELECT is((SELECT s.reason || ':' || (i.failed_at IS NOT NULL) FROM public.program_email_suppressions s, public.program_invites i
            WHERE s.email_hash = public.program_email_hash('info@maplegrove.example') AND i.email_hash = s.email_hash), 'bounced:true',
  'the address is never invited again and the invitation reads failed');

-- ===========================================================================
-- F. Claiming with a code at the program's own domain
-- ===========================================================================

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.start_program_claim('d1000000-0000-0000-0000-0000000000f1', 'Ana', '', '', '', 'ana@juniperridge.example', NULL) $$,
  '42501', NULL, 'signed out cannot claim');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT (s ->> 'outcome') || ':' || (s ->> 'sent_to') FROM public.start_program_claim('d1000000-0000-0000-0000-0000000000f1', 'Ana Ruiz', 'Admissions', '', '',
             ' Ana@JuniperRidge.example ', NULL) s), 'code_sent:a***@juniperridge.example',
  'an account whose own email is free mail asks with its work address, and a code goes there');
SELECT is((SELECT (s ->> 'status') || ':' || (s ->> 'review_reason') || ':' || (s -> 'code' ->> 'tries_left') || ':' || (s ->> 'email_confirmed')
             FROM public.my_program_claim_progress() s), 'pending:code_not_confirmed:5:false', 'the portal reads where it stands');
SELECT throws_ok($$ SELECT public.program_claim_send_code('ana@juniperridge.example') $$, '54000', NULL, 'one code a minute');
SELECT throws_ok($$ SELECT * FROM public.program_claim_codes $$, '42501', NULL, 'nobody reads the codes table');
RESET ROLE;
SELECT ok((SELECT not_before > now() + interval '29 minutes' FROM public.email_outbox
            WHERE kind = 'claim_request' AND user_id = 'a1000000-0000-0000-0000-0000000000f1' AND sent_at IS NULL AND error IS NULL),
  'ReferralFit''s email is held while the code is out');
SELECT ok((SELECT code_hash IS NULL AND email = 'ana@juniperridge.example' FROM public.program_claim_codes), 'no code exists until its email is made ready');
SET LOCAL ROLE service_role;
CREATE TEMP TABLE code_mail ON COMMIT DROP AS SELECT * FROM public.email_outbox_claim(20);
RESET ROLE;
SELECT ok((SELECT email = 'ana@juniperridge.example' AND data ->> 'code' ~ '^[0-9]{8}$' AND data ->> 'listing_name' = 'Juniper Ridge Recovery'
                  AND data ->> 'stop_token' ~ '^[0-9a-f]{64}$' FROM code_mail WHERE kind = 'program_claim_code'),
  'the code email goes to the work address with eight digits and an opt-out');
SELECT is((SELECT array_agg(k ORDER BY k) FROM code_mail m, jsonb_object_keys(m.data) k WHERE m.kind = 'program_claim_code'),
  ARRAY['code', 'code_id', 'expires_at', 'listing_name', 'prepared', 'prepared_at', 'stop_token', 'to'], 'and carries nothing else');
SELECT ok((SELECT c.code_hash = extensions.digest(c.id::text || ':' || (m.data ->> 'code'), 'sha256') FROM code_mail m
             JOIN public.program_claim_codes c ON c.id = (m.data ->> 'code_id')::uuid WHERE m.kind = 'program_claim_code'), 'only the code''s hash is kept');
SELECT set_config('test.code1', (SELECT data ->> 'code' FROM code_mail WHERE kind = 'program_claim_code'), true);
SET LOCAL ROLE service_role;
SELECT public.email_outbox_record((SELECT jsonb_agg(jsonb_build_object('id', id, 'provider_id', 're_code_1')) FROM code_mail WHERE kind = 'program_claim_code'));
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.email_outbox WHERE kind = 'program_claim_code' AND (data ? 'code' OR data ? 'to')), 0, 'once sent, the code and the address leave the outbox');

SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_check_code('1234'), jsonb_build_object('outcome', 'wrong', 'tries_left', 4), 'a wrong code is counted');
SELECT is(public.program_claim_check_code(left(current_setting('test.code1'), 4) || ' ' || right(current_setting('test.code1'), 4)) ->> 'outcome', 'approved',
  'the right code, typed with a space, is approved at once');
SELECT throws_ok($$ SELECT public.program_claim_check_code('12345678') $$, 'P0002', NULL, 'there is nothing left to confirm');
SELECT is((SELECT (s ->> 'status') || ':' || (s ->> 'email_confirmed') || ':' || coalesce(s ->> 'code', 'none') FROM public.my_program_claim_progress() s),
  'approved:true:none', 'the portal reads approved');
RESET ROLE;
SELECT is((SELECT global_partner_id::text FROM public.center_members WHERE user_id = 'c1000000-0000-0000-0000-0000000000f1'),
  'd1000000-0000-0000-0000-0000000000f1', 'the account now manages the listing');
SELECT is((SELECT status || ':' || (decided_by IS NULL) || ':' || verified_by || ':' || verified_email FROM public.program_claim_requests
            WHERE user_id = 'c1000000-0000-0000-0000-0000000000f1'), 'approved:true:code:ana@juniperridge.example', 'approved by nobody, with the address that was proved');
SELECT ok((SELECT verified_at IS NOT NULL FROM public.global_partners WHERE id = 'd1000000-0000-0000-0000-0000000000f1'), 'the listing is stamped verified, like a claim code');
SELECT is((SELECT count(*)::integer FROM public.program_invites WHERE global_partner_id = 'd1000000-0000-0000-0000-0000000000f1' AND claimed_at IS NULL), 0,
  'every invitation for that listing reads claimed');
UPDATE public.email_outbox SET not_before = now() WHERE kind = 'claim_request';
SET LOCAL ROLE service_role;
SELECT is((SELECT string_agg(kind, ',' ORDER BY kind) FROM public.email_outbox_claim(20)), 'claim_decision', 'the program gets its "you now manage" email, and ReferralFit gets none');
RESET ROLE;
SELECT is((SELECT error FROM public.email_outbox WHERE kind = 'claim_request'), 'not_pending', 'ReferralFit''s held email is dropped');
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.program_invite_state('e1000000-0000-0000-0000-0000000000f1') ->> 'listing', 'claimed', 'the practice that invited them sees the listing is claimed');
RESET ROLE;

-- Tries, expiry and limits (c2, whose own email is at the program's domain).
SELECT set_config('request.jwt.claim.sub', 'c2000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d9000000-0000-0000-0000-0000000000f1', 'Kim', '', '', '', 'someone@gmail.com', NULL) - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'free_mail'), 'a free-mail address gets no code: ReferralFit will review');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.program_claim_codes WHERE user_id = 'c2000000-0000-0000-0000-0000000000f1'), 0, 'no code row, no email');
SELECT ok((SELECT not_before <= now() FROM public.email_outbox WHERE kind = 'claim_request' AND sent_at IS NULL AND error IS NULL),
  'and ReferralFit is told right away');
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_send_code('someone@yahoo.com') ->> 'reason', 'free_mail', 'another free-mail address changes nothing');
SELECT is(public.program_claim_send_code('kim@willow.example') ->> 'outcome', 'code_sent', 'then they give their address at the program, and a code goes');
SELECT is((SELECT string_agg(public.program_claim_check_code('0000000' || n) ->> 'outcome', ',' ORDER BY n) FROM generate_series(1, 6) n),
  'wrong,wrong,wrong,wrong,locked,locked', 'no code is ready yet, and five wrong tries lock it');
RESET ROLE;
UPDATE public.program_claim_codes SET created_at = created_at - interval '2 minutes' WHERE user_id = 'c2000000-0000-0000-0000-0000000000f1';
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_send_code('kim@willow.example') ->> 'outcome', 'code_sent', 'a new code can be asked for after a minute');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.program_claim_codes WHERE user_id = 'c2000000-0000-0000-0000-0000000000f1' AND expires_at > now()), 1,
  'which retires the old one');
UPDATE public.program_claim_codes SET expires_at = now() - interval '1 second' WHERE user_id = 'c2000000-0000-0000-0000-0000000000f1';
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_check_code('12345678') ->> 'outcome', 'expired', 'a code past its 30 minutes is refused');
RESET ROLE;
UPDATE public.program_claim_codes SET created_at = created_at - interval '2 minutes' WHERE user_id = 'c2000000-0000-0000-0000-0000000000f1';
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_send_code('kim@willow.example') ->> 'outcome', 'code_sent', 'a third code to the address today');
RESET ROLE;
UPDATE public.program_claim_codes SET created_at = created_at - interval '2 minutes' WHERE user_id = 'c2000000-0000-0000-0000-0000000000f1';
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.program_claim_send_code('kim@willow.example') $$, '54000', NULL, 'the fourth is refused: three codes per address a day');
SELECT is(public.my_program_claim_progress() ->> 'review_reason', 'code_not_confirmed', 'a refused resend leaves the request as it was');
SELECT is(public.cancel_program_claim_request(), true, 'the request can still be cancelled');
RESET ROLE;

-- Each reason, from the portal's call (c3 asks, cancels, asks again).
SELECT set_config('request.jwt.claim.sub', 'c3000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d9000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'lee@other.example', NULL) ->> 'reason', 'domain_mismatch', 'another domain: review');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('d2000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'cedarhollow@gmail.com', NULL) ->> 'reason', 'shared_website', 'a listing on Facebook: review');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('d3000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'lee@quietpines.example', NULL) ->> 'reason', 'no_website', 'no website: review');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('d9000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', '', NULL) ->> 'reason', 'no_work_email', 'no address: review');
SELECT throws_ok($$ SELECT public.start_program_claim('d1000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'lee@juniperridge.example', NULL) $$,
  '22023', NULL, 'the request''s own rules still hold: one waiting request, and never a claimed listing');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.program_claim_codes WHERE user_id = 'c3000000-0000-0000-0000-0000000000f1'), 0, 'none of them was sent a code');

-- A website changed by a non-staff edit: the address is still proved, then ReferralFit decides.
SELECT set_config('request.jwt.claim.sub', 'c4000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d7000000-0000-0000-0000-0000000000f1', 'Pat', 'Owner', '', '', 'pat@aspen-new.example', NULL) ->> 'outcome', 'code_sent',
  'a held listing still sends the code');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('test.code4', (SELECT data ->> 'code' FROM public.email_outbox_claim(20) WHERE kind = 'program_claim_code' AND email = 'pat@aspen-new.example'), true);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_check_code(current_setting('test.code4')) - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'website_changed_recently'), 'the right code proves the address, and the request goes to ReferralFit');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.center_members WHERE user_id = 'c4000000-0000-0000-0000-0000000000f1'), 0, 'nothing is handed over');
SELECT ok((SELECT o.not_before <= now() FROM public.email_outbox o JOIN public.program_claim_requests r ON r.id::text = o.data ->> 'claim_request_id'
            WHERE o.kind = 'claim_request' AND r.user_id = 'c4000000-0000-0000-0000-0000000000f1'), 'ReferralFit''s email is let go now');
UPDATE public.email_outbox SET claimed_at = NULL WHERE kind = 'claim_request' AND sent_at IS NULL AND error IS NULL;
SET LOCAL ROLE service_role;
CREATE TEMP TABLE admin_mail ON COMMIT DROP AS SELECT * FROM public.email_outbox_claim(20);
RESET ROLE;
SELECT is((SELECT string_agg((data ->> 'listing_name') || ':' || (data ->> 'email_confirmed') || ':' || ((data ->> 'review') LIKE '%last 30 days%'), ' ' ORDER BY data ->> 'listing_name')
             FROM admin_mail WHERE kind = 'claim_request'), 'Aspen Sober Living:true:true Willow Detox:false:false',
  'ReferralFit''s email says why each waiting request needs a person, and whether an address was proved');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT review_reason || '|' || verified_email || '|' || (review_label LIKE '%last 30 days%') FROM public.list_program_claim_requests()
            WHERE listing_name = 'Aspen Sober Living'), 'website_changed_recently|pat@aspen-new.example|true',
  'the queue shows why it needs a person and the address that was proved');
SELECT is((SELECT string_agg(review_reason, ',' ORDER BY review_reason) FROM public.list_program_claim_requests() WHERE listing_name = 'Willow Detox'),
  'no_work_email', 'and the reason for each other waiting request');
SELECT is(public.decide_program_claim_request((SELECT id FROM public.list_program_claim_requests() WHERE listing_name = 'Aspen Sober Living'), true, ''), 'approved',
  'ReferralFit approves it by hand, as before');
RESET ROLE;

-- An emailed invitation's link proves its address for seven days.
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT public.send_program_invite('e8000000-0000-0000-0000-0000000000f1', true);
SELECT set_config('test.link_maple', public.send_program_invite('ea000000-0000-0000-0000-0000000000f1', false) ->> 'token', true);
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT public.send_program_invite('fb000000-0000-0000-0000-0000000000f1', true);
RESET ROLE;
SET LOCAL ROLE service_role;
CREATE TEMP TABLE proof_mail ON COMMIT DROP AS SELECT * FROM public.email_outbox_claim(20);
SELECT public.email_outbox_record((SELECT jsonb_agg(jsonb_build_object('id', id, 'provider_id', 're_' || id)) FROM proof_mail WHERE kind = 'program_invite'));
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM proof_mail WHERE kind = 'program_invite'), 2, 'two more invitations went out');
SELECT set_config('test.proof8', (SELECT data ->> 'link_token' FROM proof_mail WHERE email = 'admissions@summitiop.example'), true);
SELECT set_config('test.proofb', (SELECT data ->> 'link_token' FROM proof_mail WHERE email = 'info@birchhollow.example'), true);
UPDATE public.program_invites SET created_at = now() - interval '8 days' WHERE global_partner_id = 'db000000-0000-0000-0000-0000000000f1' AND channel = 'email' AND sent_at IS NOT NULL;

SELECT set_config('request.jwt.claim.sub', 'c5000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d8000000-0000-0000-0000-0000000000f1', 'Sam', '', '', '', '',
            current_setting('test.proof8')) ->> 'outcome', 'approved',
  'the link from an emailed invitation, at the program''s domain, approves at once with no code');
RESET ROLE;
SELECT is((SELECT r.verified_by || ':' || r.verified_email || ':' || (i.claimed_at IS NOT NULL) FROM public.program_claim_requests r
             JOIN public.program_invites i ON i.id = r.invite_id WHERE r.user_id = 'c5000000-0000-0000-0000-0000000000f1'),
  'invite_link:@summitiop.example:true', 'the request records how it was proved and which invitation brought it');

SELECT set_config('request.jwt.claim.sub', 'c6000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('da000000-0000-0000-0000-0000000000f1', 'Rae', '', '', '', '', current_setting('test.link_maple')) ->> 'reason', 'no_work_email',
  'a link the practice copied proves nothing: the practice has it too');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT invited_by FROM public.list_program_claim_requests() WHERE listing_name = 'Maple Grove'), 'Brown Family Interventions',
  'the queue names the practice that invited them');
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', 'c7000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('db000000-0000-0000-0000-0000000000f1', 'Jo', '', '', '', '',
            current_setting('test.proofb')) ->> 'reason', 'no_work_email',
  'an emailed link older than seven days no longer proves the address');
RESET ROLE;
INSERT INTO public.program_email_suppressions (email_hash, reason) VALUES (public.program_email_hash('info@birchhollow.example'), 'unsubscribed');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.program_claim_send_code('info@birchhollow.example') $$, '54000', NULL, 'no code goes to an address that opted out');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('db000000-0000-0000-0000-0000000000f1', 'Jo', '', '', '', 'info@birchhollow.example', NULL) ->> 'reason', 'address_opted_out',
  'and a new request with it goes to ReferralFit');
SELECT is(public.program_claim_send_code('jo@birchhollow.example') ->> 'outcome', 'code_sent', 'another address at the program still works');
RESET ROLE;

-- Two accounts cannot both be bound to one listing.
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c6000000-0000-0000-0000-0000000000f1' AND status = 'pending')), NULL,
  'binding a waiting request hands the listing over');
SELECT set_config('request.jwt.claim.sub', 'c3000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT public.cancel_program_claim_request();
RESET ROLE;
INSERT INTO public.program_claim_requests (user_id, global_partner_id, contact_name) VALUES ('c3000000-0000-0000-0000-0000000000f1', 'da000000-0000-0000-0000-0000000000f1', 'Lee');
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c3000000-0000-0000-0000-0000000000f1' AND status = 'pending')),
  'already_claimed', 'a second request for it is not bound');
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c1000000-0000-0000-0000-0000000000f1')), 'listing_unavailable',
  'and a decided request is never bound again');

-- ===========================================================================
-- G. ACLs
-- ===========================================================================

SELECT is(
  (SELECT count(*)::integer FROM pg_class c
    WHERE c.oid IN ('public.program_invites'::regclass, 'public.program_claim_codes'::regclass, 'public.program_email_suppressions'::regclass,
                    'public.program_email_stop_tokens'::regclass, 'public.listing_website_changes'::regclass)
      AND c.relrowsecurity
      AND NOT has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
      AND NOT has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
      AND NOT has_table_privilege('service_role', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), 5,
  'the five tables: row security on, no client or service-role grant');
-- Every function this migration adds (by name), and who may run it.
SELECT is(
  (SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname ~ '^(program_(invite|invites|claim|email|mail|domain|registrable)_|send_program_invite|start_program_claim|public_program_|my_program_claim_progress|track_listing_website|email_outbox_program_mail)'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  ARRAY['my_program_claim_progress', 'program_claim_check_code', 'program_claim_send_code', 'program_invite_state', 'public_program_email_stop',
        'public_program_invite_open', 'send_program_invite', 'start_program_claim'],
  'signed-in clients run only the calls meant for them');
SELECT is(
  (SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname ~ '^(program_(invite|invites|claim|email|mail|domain|registrable)_|send_program_invite|start_program_claim|public_program_|my_program_claim_progress|track_listing_website|email_outbox_program_mail)'
      AND has_function_privilege('anon', p.oid, 'EXECUTE')),
  ARRAY['public_program_email_stop', 'public_program_invite_open'], 'signed out: only the two link pages');
SELECT ok(has_function_privilege('service_role', 'public.program_email_bounced(text, text, text)', 'EXECUTE')
          AND NOT has_function_privilege('service_role', 'public.program_claim_bind(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('service_role', 'public.program_claim_auto_reason(uuid, text)', 'EXECUTE'),
  'the service role reports bounces and nothing else');
SELECT ok((SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=public']) FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('send_program_invite', 'program_invite_state', 'start_program_claim', 'program_claim_send_code', 'program_claim_check_code',
                                'my_program_claim_progress', 'public_program_invite_open', 'public_program_email_stop', 'program_email_bounced',
                                'program_claim_bind', 'program_claim_verify', 'program_claim_auto_reason')),
  'definer functions with a fixed search_path');
SELECT lives_ok($$ SELECT public.program_invites_prune() $$, 'the daily clean-up runs');

SELECT * FROM finish();
ROLLBACK;
