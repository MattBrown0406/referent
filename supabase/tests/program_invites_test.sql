-- Focused coverage for 20261128130000_program_invites.sql: the domain rules
-- and their deny list, the automatic-approval decision and each reason,
-- website tracking and staff confirmation, invitations (hashed tokens,
-- every limit, what the email carries, opting out, bounces), codes (expiry,
-- tries, limits), the portal's claim calls, ReferralFit's queue and its
-- staff actions (website confirmed, remove this manager, automatic claims
-- off and on), the notice of every automatic approval, the workspace-claim
-- guard, and every ACL.
-- Run after a local migration reset with: supabase test db
--
-- This file is never pasted into production.

BEGIN;
SELECT plan(251);

-- a1 is the platform admin. b1, b2 and b3 own practices a month old (b3 has
-- not confirmed its own email). b4's practice is new today. c1..c7 and
-- c9..cb are program accounts, c8 already manages d6.
INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES
  ('a1000000-0000-0000-0000-0000000000f1', 'admin-f1@example.test', now()),
  ('b1000000-0000-0000-0000-0000000000f1', 'owner-b1@example.test', now()),
  ('b2000000-0000-0000-0000-0000000000f1', 'owner-b2@example.test', now()),
  ('b3000000-0000-0000-0000-0000000000f1', 'owner-b3@example.test', NULL),
  ('b4000000-0000-0000-0000-0000000000f1', 'owner-b4@example.test', now()),
  ('c1000000-0000-0000-0000-0000000000f1', 'ana.personal@gmail.com', now()),
  ('c2000000-0000-0000-0000-0000000000f1', 'kim@willow.example', now()),
  ('c3000000-0000-0000-0000-0000000000f1', 'c3@example.test', now()),
  ('c4000000-0000-0000-0000-0000000000f1', 'c4@example.test', now()),
  ('c5000000-0000-0000-0000-0000000000f1', 'c5@example.test', now()),
  ('c6000000-0000-0000-0000-0000000000f1', 'c6@example.test', now()),
  ('c7000000-0000-0000-0000-0000000000f1', 'c7@example.test', now()),
  ('c8000000-0000-0000-0000-0000000000f1', 'c8@harborhouse.example', now()),
  ('c9000000-0000-0000-0000-0000000000f1', 'c9@example.test', now()),
  ('ca000000-0000-0000-0000-0000000000f1', 'ca@example.test', now()),
  ('cb000000-0000-0000-0000-0000000000f1', 'cb@example.test', now());
INSERT INTO public.platform_admins (user_id) VALUES ('a1000000-0000-0000-0000-0000000000f1');
SELECT set_config('test.org_b1', org_id::text, true) FROM public.org_members WHERE user_id = 'b1000000-0000-0000-0000-0000000000f1';
SELECT set_config('test.org_b2', org_id::text, true) FROM public.org_members WHERE user_id = 'b2000000-0000-0000-0000-0000000000f1';
SELECT set_config('test.org_b3', org_id::text, true) FROM public.org_members WHERE user_id = 'b3000000-0000-0000-0000-0000000000f1';
SELECT set_config('test.org_b4', org_id::text, true) FROM public.org_members WHERE user_id = 'b4000000-0000-0000-0000-0000000000f1';
UPDATE public.orgs SET name = 'Brown Family Interventions' WHERE id = current_setting('test.org_b1')::uuid;
UPDATE public.orgs SET created_at = now() - interval '30 days'
 WHERE id IN (current_setting('test.org_b1')::uuid, current_setting('test.org_b2')::uuid, current_setting('test.org_b3')::uuid);
-- b4 starts like any new account: with the sample workspace (it is only seeded into an empty one).
SELECT public.seed_sample_workspace(current_setting('test.org_b4')::uuid, 'b4000000-0000-0000-0000-0000000000f1');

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
  ('db000000-0000-0000-0000-0000000000f1', 'Intake', 'Birch Hollow', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'birchhollow.example', 'info@birchhollow.example'),
  ('dc000000-0000-0000-0000-0000000000f1', 'Intake', 'Cedar Ridge', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'cedarridge-old.example', 'info@cedarridge.example'),
  ('dd000000-0000-0000-0000-0000000000f1', 'Intake', 'Pine Flat', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'pineflat.example', 'info@pineflat.example'),
  ('de000000-0000-0000-0000-0000000000f1', 'Intake', 'Pine Flat West', ARRAY['IOP / PHP'], 'Bend', 'OR', 'active', 'https://west.pineflat.example', 'west@pineflat.example'),
  ('df000000-0000-0000-0000-0000000000f1', 'Intake', 'Path House', ARRAY['Sober Living'], 'Bend', 'OR', 'active', 'https://bighost.example/pathhouse', 'pathhouse@bighost.example');
INSERT INTO public.center_members (user_id, global_partner_id)
VALUES ('c8000000-0000-0000-0000-0000000000f1', 'd6000000-0000-0000-0000-0000000000f1');

-- b1's partners: e1..ee. b2's: f1 (the same mailbox as e1, with a +tag), f3, fb.
-- b3's: 08. b4's: 94.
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
  ('ec000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Cedar Ridge', ARRAY['Inpatient'], 'info@cedarridge.example', 'dc000000-0000-0000-0000-0000000000f1', 'active'),
  ('ed000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Pine Flat', ARRAY['Inpatient'], 'info@pineflat.example', 'dd000000-0000-0000-0000-0000000000f1', 'active'),
  ('ee000000-0000-0000-0000-0000000000f1', 'b1000000-0000-0000-0000-0000000000f1', current_setting('test.org_b1')::uuid, 'Intake', 'Pine Flat West', ARRAY['IOP / PHP'], 'west@pineflat.example', 'de000000-0000-0000-0000-0000000000f1', 'active'),
  ('f1000000-0000-0000-0000-0000000000f1', 'b2000000-0000-0000-0000-0000000000f1', current_setting('test.org_b2')::uuid, 'Intake', 'Juniper Ridge Recovery', ARRAY['Inpatient'], 'Intake+Promo@juniperridge.example', 'd1000000-0000-0000-0000-0000000000f1', 'active'),
  ('f3000000-0000-0000-0000-0000000000f1', 'b2000000-0000-0000-0000-0000000000f1', current_setting('test.org_b2')::uuid, 'Intake', 'Quiet Pines', ARRAY['Sober Living'], 'quietpines@gmail.com', 'd3000000-0000-0000-0000-0000000000f1', 'active'),
  ('94000000-0000-0000-0000-0000000000f1', 'b4000000-0000-0000-0000-0000000000f1', current_setting('test.org_b4')::uuid, 'Intake', 'Pine Flat', ARRAY['Inpatient'], 'info@pineflat.example', 'dd000000-0000-0000-0000-0000000000f1', 'active'),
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
SELECT ok(public.program_domain_denied('state.mn.us') AND public.program_domain_denied('k12.or.us') AND public.program_domain_denied('portland.or.us')
          AND public.program_domain_denied('newleaf.or.us') AND public.program_domain_denied('mn.us') AND public.program_domain_denied('clinic.nsn.us'),
  'a United States state or locality name is shared, with one label under the state or with many');
SELECT ok(NOT public.program_domain_denied('juniperridge.example') AND NOT public.program_domain_denied('www.example.co.uk')
          AND NOT public.program_domain_denied('newleaf.us') AND NOT public.program_domain_denied('recovery.newleaf.us'), 'a program''s own domain is not denied');
SELECT ok(public.program_website_is_page('https://bighost.example/pathhouse') AND public.program_website_is_page('bighost.example/?id=7')
          AND public.program_website_is_page('HTTP://www.bighost.example:8080/a/b#c') AND public.program_website_is_page('bighost.example?p=1'),
  'a website with a path or a query after its host is a page on a larger site');
SELECT ok(NOT public.program_website_is_page('https://www.juniperridge.example/') AND NOT public.program_website_is_page('juniperridge.example')
          AND NOT public.program_website_is_page('HTTPS://juniperridge.example/#about') AND NOT public.program_website_is_page(NULL)
          AND NOT public.program_website_is_page('juniperridge.example:8443//'), 'a home page is not, with or without a slash or a fragment');
SELECT is(public.program_email_domain('  Ana@JuniperRidge.example ') || '|' || public.program_email_domain('a@b') || '|'
          || public.program_email_domain('a b@c.example') || '|' || public.program_email_domain('a@b@c.example'), 'juniperridge.example|||',
  'only a well-formed address has a domain');
SELECT is(public.program_email_masked('Ana@JuniperRidge.example'), 'a***@juniperridge.example', 'a code''s address is shown masked');
SELECT ok(public.program_email_hash('Intake+Promo@JuniperRidge.example') = public.program_email_hash('intake@juniperridge.example')
          AND public.program_email_hash(' intake+a+b@juniperridge.example ') = public.program_email_hash('intake@juniperridge.example')
          AND public.program_email_hash('intake2@juniperridge.example') <> public.program_email_hash('intake@juniperridge.example')
          AND public.program_email_hash('intake@other.example') <> public.program_email_hash('intake@juniperridge.example'),
  'for the limits and the never-again list a +tag and capitals are the same mailbox');
SELECT ok(public.program_email_at_website('juniperridge.example', 'juniperridge.example') AND public.program_email_at_website('mail.juniperridge.example', 'juniperridge.example')
          AND NOT public.program_email_at_website('juniperridge.example', 'recovery.juniperridge.example')
          AND NOT public.program_email_at_website('notjuniperridge.example', 'juniperridge.example')
          AND NOT public.program_email_at_website('bighospital.example', 'recovery.bighospital.example')
          AND NOT public.program_email_at_website('', 'juniperridge.example') AND NOT public.program_email_at_website('juniperridge.example', ''),
  'an address is at a website when its domain is the website''s host or under it, never the other way round');

-- ===========================================================================
-- B. The decision and its reasons
-- ===========================================================================

SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'juniperridge.example', NULL), NULL,
  'an address at the listing''s website domain is approved without staff');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'mail.juniperridge.example', NULL), NULL, 'and so is one at a subdomain of it');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'gmail.com', NULL), 'free_mail', 'free mail waits for ReferralFit');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', 'juniperridge-admissions.example', NULL), 'domain_mismatch', 'a look-alike domain waits');
SELECT is(public.program_claim_auto_reason('d1000000-0000-0000-0000-0000000000f1', '', NULL), 'no_work_email', 'no address waits');
SELECT is(public.program_claim_auto_reason('d2000000-0000-0000-0000-0000000000f1', 'facebook.com', NULL), 'shared_website', 'a listing on a shared site waits, whatever the address');
SELECT is(public.program_claim_auto_reason('df000000-0000-0000-0000-0000000000f1', 'bighost.example', NULL), 'website_page',
  'a listing whose website is a page on a larger site waits, even for an address at that site');
SELECT is(public.program_claim_auto_reason('d3000000-0000-0000-0000-0000000000f1', 'quietpines.example', NULL), 'no_website', 'a listing with no website waits');
SELECT is(public.program_claim_auto_reason('d4000000-0000-0000-0000-0000000000f1', 'danaprice.example', NULL), 'listing_unavailable', 'a professional''s listing is never claimed this way');
SELECT is(public.program_claim_auto_reason('d5000000-0000-0000-0000-0000000000f1', 'newleaf.example', NULL), 'listing_unavailable', 'nor a listing still under review');
SELECT is(public.program_claim_auto_reason('d6000000-0000-0000-0000-0000000000f1', 'harborhouse.example', NULL), 'already_claimed', 'a claimed listing is never handed over');
INSERT INTO public.center_claim_requests (org_id, global_partner_id, requested_by)
VALUES (current_setting('test.org_b2')::uuid, 'd9000000-0000-0000-0000-0000000000f1', 'b2000000-0000-0000-0000-0000000000f1');
SELECT is(public.program_claim_auto_reason('d9000000-0000-0000-0000-0000000000f1', 'willow.example', NULL), 'workspace_claim_waiting', 'a practice asking for the same listing sends it to ReferralFit');
DELETE FROM public.center_claim_requests WHERE global_partner_id = 'd9000000-0000-0000-0000-0000000000f1';

-- The website: staff (no signed-in user here) set every one above.
SELECT is((SELECT count(*)::integer FROM public.listing_website_changes WHERE NOT by_staff), 0, 'websites set by ReferralFit are staff changes');
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
UPDATE public.global_partners SET website = 'https://www.aspen-new.example/' WHERE id = 'd7000000-0000-0000-0000-0000000000f1';
UPDATE public.global_partners SET website = 'https://cedarridge.example' WHERE id = 'dc000000-0000-0000-0000-0000000000f1';
UPDATE public.global_partners SET website = 'HTTPS://juniperridge.example' WHERE id = 'd1000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is((SELECT by_staff::text || ':' || (changed_by = 'b2000000-0000-0000-0000-0000000000f1')::text FROM public.listing_website_changes
            WHERE global_partner_id = 'd7000000-0000-0000-0000-0000000000f1'), 'false:true', 'a change by anyone else is recorded as theirs');
SELECT is((SELECT by_staff FROM public.listing_website_changes WHERE global_partner_id = 'd1000000-0000-0000-0000-0000000000f1'), true,
  'the same domain written another way is not a change');
SELECT is(public.program_claim_auto_reason('d7000000-0000-0000-0000-0000000000f1', 'aspen-new.example', NULL), 'website_unconfirmed',
  'a website set by someone outside ReferralFit holds the listing back');
UPDATE public.listing_website_changes SET changed_at = now() - interval '400 days' WHERE global_partner_id = 'd7000000-0000-0000-0000-0000000000f1';
SELECT is(public.program_claim_auto_reason('d7000000-0000-0000-0000-0000000000f1', 'aspen-new.example', NULL), 'website_unconfirmed',
  'however long ago: the hold never ends by itself');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
UPDATE public.global_partners SET website = 'https://aspen-new.example/' WHERE id = 'd7000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is(public.program_claim_auto_reason('d7000000-0000-0000-0000-0000000000f1', 'aspen-new.example', NULL), 'website_unconfirmed',
  'a staff save that leaves the domain as it was is not a confirmation');
-- A page that becomes a home page on the same domain is a change, the same page written another way is not.
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
UPDATE public.global_partners SET website = 'https://bighost.example' WHERE id = 'df000000-0000-0000-0000-0000000000f1';
SELECT is((SELECT by_staff::text || ':' || (changed_by = 'b2000000-0000-0000-0000-0000000000f1')::text FROM public.listing_website_changes
            WHERE global_partner_id = 'df000000-0000-0000-0000-0000000000f1'), 'false:true',
  'a practice turning a page on a larger site into that site''s home page is a change of website');
SELECT set_config('request.jwt.claim.sub', '', true);
UPDATE public.global_partners SET website = 'https://bighost.example/pathhouse' WHERE id = 'df000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
UPDATE public.global_partners SET website = 'HTTP://www.BigHost.example/PathHouse/#top' WHERE id = 'df000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is((SELECT by_staff FROM public.listing_website_changes WHERE global_partner_id = 'df000000-0000-0000-0000-0000000000f1'), true,
  'the same page written another way (capitals, http, www, a slash, a fragment) is not');
-- A claimant's proposed website that staff approve in the directory review queue stays the claimant's.
INSERT INTO public.global_partners (id, name, organization, types, city, state, status, website, email)
VALUES ('d0000000-0000-0000-0000-0000000000f1', 'Intake', 'Fir Lane', ARRAY['Inpatient'], 'Bend', 'OR', 'active', 'firlane.example', 'info@firlane.example');
INSERT INTO public.directory_review_requests (kind, global_partner_id, org_id, requested_by, proposed)
VALUES ('identity_edit', 'd0000000-0000-0000-0000-0000000000f1', current_setting('test.org_b2')::uuid, 'b2000000-0000-0000-0000-0000000000f1',
        jsonb_build_object('website', 'https://firlane-new.example'));
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SELECT is(public.resolve_directory_review_request((SELECT id FROM public.directory_review_requests WHERE global_partner_id = 'd0000000-0000-0000-0000-0000000000f1'), true),
  'approved', 'staff approve a claimant''s change of website');
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT is((SELECT by_staff::text || ':' || (changed_by = 'b2000000-0000-0000-0000-0000000000f1')::text FROM public.listing_website_changes
            WHERE global_partner_id = 'd0000000-0000-0000-0000-0000000000f1'), 'false:true',
  'the new website is recorded as the claimant''s: approving the request is not a check of the website');
SELECT is(public.program_claim_auto_reason('d0000000-0000-0000-0000-0000000000f1', 'firlane-new.example', NULL), 'website_unconfirmed',
  'so it holds claims until staff confirm it');
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.confirm_listing_website('d7000000-0000-0000-0000-0000000000f1', 'aspen-new.example') $$, '42501', NULL, 'a practice cannot confirm a website');
SELECT throws_ok($$ SELECT public.set_listing_auto_claims('d7000000-0000-0000-0000-0000000000f1', true) $$, '42501', NULL, 'nor change automatic claims');
SELECT throws_ok($$ SELECT public.remove_program_manager('d6000000-0000-0000-0000-0000000000f1', '') $$, '42501', NULL, 'nor remove a manager');
SELECT throws_ok($$ SELECT * FROM public.list_program_claim_activity() $$, '42501', NULL, 'nor read what staff review');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.confirm_listing_website('d7000000-0000-0000-0000-0000000000f1', 'https://aspen.example') $$, '22023', NULL,
  'staff cannot confirm a website that is no longer the one on the listing');
SELECT throws_ok($$ SELECT public.confirm_listing_website('d3000000-0000-0000-0000-0000000000f1', '') $$, '22023', NULL, 'nor a listing with no website');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT ok(public.program_claim_reason_label('website_unconfirmed') LIKE '%not by ReferralFit%' AND public.program_claim_reason_label('nope') <> ''
          AND public.program_claim_reason_label('free_mail') LIKE '%free or shared%' AND public.program_claim_reason_label('auto_claims_off') LIKE '%main number%'
          AND public.program_claim_reason_label('other_request_waiting') LIKE '%Another account%' AND public.program_claim_reason_label('website_page') LIKE '%larger site%',
  'every reason reads in plain words');
SELECT ok(public.program_claim_reason_holds('website_unconfirmed') AND public.program_claim_reason_holds('auto_claims_off')
          AND public.program_claim_reason_holds('other_request_waiting') AND public.program_claim_reason_holds('workspace_claim_waiting')
          AND NOT public.program_claim_reason_holds('free_mail') AND NOT public.program_claim_reason_holds('website_page') AND NOT public.program_claim_reason_holds(NULL),
  'four reasons hold a claim although the address is at the website');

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
                  || ':' || (s ->> 'email_message')
             FROM public.program_invite_state('e1000000-0000-0000-0000-0000000000f1') s),
  'unclaimed:ok:never:never:', 'before inviting: unclaimed, can be emailed, never invited');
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
SELECT is((SELECT string_agg(site_domain, ',' ORDER BY site_domain) FROM public.program_invites WHERE channel = 'email'), ',juniperridge.example',
  'it remembers the listing''s website domain for the limit per website, and nothing for a shared host');

SELECT set_config('request.jwt.claim.sub', 'b3000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('08000000-0000-0000-0000-0000000000f1', true) $$, '42501', NULL, 'an account that has not confirmed its own email cannot email invitations');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', true) $$, '54000', 'ReferralFit cannot email this address. Send them the link yourself.',
  'a mailbox another practice emailed in the last 14 days is not emailed again, +tag or not, and the practice is not told why');
SELECT is((SELECT (s ->> 'email') || '|' || (s ->> 'email_message') FROM public.program_invite_state('f1000000-0000-0000-0000-0000000000f1') s),
  'cannot_email|ReferralFit cannot email this address. Send them the link yourself.', 'its card says the same and no more');
SELECT set_config('test.link_b2', public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', false) ->> 'token', true);
SELECT is(public.public_program_invite_open(current_setting('test.link_b2')) ->> 'practice_name',
  'A practice that uses ReferralFit', 'a workspace still on its default name is not named');
RESET ROLE;
CREATE FUNCTION pg_temp.shown_name(p_name text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.orgs SET name = p_name WHERE id = current_setting('test.org_b3')::uuid;
  RETURN public.program_invite_practice_name(current_setting('test.org_b3')::uuid);
END $$;
SELECT is((SELECT count(*)::integer FROM (VALUES ('Cheap deals at www.evil.example'), ('Call 541-555-0100 today'), ('Hope 5415550100'), ('1-800-GET-HELP Interventions'),
                                               ('Best.Deals Interventions'), ('visit evil dot example or evil.example'), ('ReferralFit Support'), ('The Referral Fit Team'),
                                               ('a@b'), ('x/y'), ('https://x')) AS t (n)
            WHERE pg_temp.shown_name(t.n) <> 'A practice that uses ReferralFit'), 0,
  'nor one whose name carries a link, a dotted word, a phone number or ReferralFit''s own name');
SELECT is(pg_temp.shown_name('St. Mary''s Family Interventions 24') || '|' || public.program_invite_practice_name(current_setting('test.org_b1')::uuid),
  'St. Mary''s Family Interventions 24|Brown Family Interventions', 'an ordinary name is shown as it is');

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
SELECT is((SELECT string_agg(g.organization || ':' || (i.sent_at IS NOT NULL) || ':' || (i.failed_at IS NOT NULL) || ':' || i.failure, ' ' ORDER BY g.organization)
             FROM public.program_invites i JOIN public.global_partners g ON g.id = i.global_partner_id WHERE i.channel = 'email'),
  'Cedar Hollow Detox:false:true:resend_422 Juniper Ridge Recovery:true:false:', 'the invitation records whether its email went, and why not');
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT (s ->> 'email_delivery') || ':' || (s ->> 'email') || ':' || ((s ->> 'next_email_at') IS NOT NULL)
             FROM public.program_invite_state('e1000000-0000-0000-0000-0000000000f1') s), 'sent:wait:true', 'the practice sees it was sent and when it can email again');
SELECT is((SELECT (s ->> 'email_delivery') || ':' || (s ->> 'email') FROM public.program_invite_state('e2000000-0000-0000-0000-0000000000f1') s),
  'failed:ok', 'a failed email is shown as failed and can be sent again');
RESET ROLE;

-- Ten emailed invitations a day per practice, and a failed one counts.
INSERT INTO public.program_invites (org_id, global_partner_id, channel, email_hash, email_domain)
SELECT current_setting('test.org_b1')::uuid, 'da000000-0000-0000-0000-0000000000f1', 'email', public.program_email_hash('fill' || n || '@fill.example'), 'fill.example'
  FROM generate_series(1, 8) n;
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('e8000000-0000-0000-0000-0000000000f1', true) $$, '54000', 'You have emailed 10 invitations today. Try again tomorrow, or copy the link.',
  'the eleventh email of the day waits for tomorrow, and the one that failed is among the ten');
RESET ROLE;
DELETE FROM public.program_invites WHERE email_domain = 'fill.example';

-- ===========================================================================
-- E. "Do not email me again", bounces, and the other limits
-- ===========================================================================

SET LOCAL ROLE anon;
SELECT throws_ok($$ SELECT public.public_program_email_stop(repeat('1', 64)) $$, 'P0002', NULL, 'an unknown opt-out link does nothing');
SELECT is(public.public_program_email_stop(current_setting('test.stop1')), true, 'the opt-out link works signed out');
SELECT is(public.public_program_email_stop(current_setting('test.stop1')), true, 'and twice');
RESET ROLE;
SELECT is((SELECT reason FROM public.program_email_suppressions WHERE email_hash = public.program_email_hash('INTAKE@juniperridge.example')), 'unsubscribed',
  'the address is kept only as a hash, marked unsubscribed');
SELECT ok(public.program_email_suppressed(public.program_email_hash('intake+anything@juniperridge.example')), 'a +tag does not get around it');
UPDATE public.program_invites SET created_at = created_at - interval '40 days' WHERE channel = 'email' AND global_partner_id = 'd1000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT (s ->> 'email') || '|' || (s ->> 'email_message') FROM public.program_invite_state('e1000000-0000-0000-0000-0000000000f1') s),
  'cannot_email|ReferralFit cannot email this address. Send them the link yourself.', 'the practice sees only that the address cannot be emailed');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', true) $$, '54000', 'ReferralFit cannot email this address. Send them the link yourself.',
  'no practice can email an address that opted out, ever, and none is told that it did');
RESET ROLE;
-- The opt-out also ends invitation emails about that listing, to any address, from any practice.
SELECT ok(public.program_listing_invites_off('d1000000-0000-0000-0000-0000000000f1') AND NOT public.program_listing_invites_off('d2000000-0000-0000-0000-0000000000f1'),
  'the opt-out is remembered for the listing the email was about');
UPDATE public.partners SET email = 'director@juniperridge.example' WHERE id = 'f1000000-0000-0000-0000-0000000000f1';
SELECT ok(NOT public.program_email_suppressed(public.program_email_hash('director@juniperridge.example'))
          AND public.program_invite_address_ok('d1000000-0000-0000-0000-0000000000f1', 'director@juniperridge.example'), 'another address at the program is not on the never-again list');
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', true) $$, '54000', 'ReferralFit cannot email this address. Send them the link yourself.',
  'but no practice can email another address at a program that opted out');
SELECT lives_ok($$ SELECT public.send_program_invite('f1000000-0000-0000-0000-0000000000f1', false) $$, 'the link is still theirs to send');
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
SELECT is((SELECT s.reason || ':' || (i.failed_at IS NOT NULL) || ':' || i.failure FROM public.program_email_suppressions s, public.program_invites i
            WHERE s.email_hash = public.program_email_hash('info@maplegrove.example') AND i.email_hash = s.email_hash), 'bounced:true:bounced',
  'the address is never invited again and the invitation reads failed');
SELECT ok(NOT public.program_listing_invites_off('da000000-0000-0000-0000-0000000000f1'), 'a bounce is about the address, not the listing');

-- Two undelivered emails in 30 days (one refused, one bounced): the link only.
SET LOCAL ROLE authenticated;
SELECT is((SELECT (s ->> 'email') || '|' || ((s ->> 'email_message') LIKE 'Two of your invitation emails could not be delivered%')
             FROM public.program_invite_state('e8000000-0000-0000-0000-0000000000f1') s), 'link_only|true',
  'a practice whose emails failed or bounced twice in 30 days is told to send the link itself');
SELECT throws_ok($$ SELECT public.send_program_invite('e8000000-0000-0000-0000-0000000000f1', true) $$, '54000', NULL, 'and ReferralFit emails nothing for it');
SELECT is(public.send_program_invite('e8000000-0000-0000-0000-0000000000f1', false) ->> 'emailed', 'false', 'its link still works');
RESET ROLE;
UPDATE public.program_invites SET failed_at = failed_at - interval '31 days' WHERE failure = 'resend_422';
SET LOCAL ROLE authenticated;
SELECT is(public.program_invite_state('e8000000-0000-0000-0000-0000000000f1') ->> 'email', 'ok', 'until 30 days have passed');
RESET ROLE;

-- A practice must be a week old with work of its own before ReferralFit emails for it.
SELECT set_config('request.jwt.claim.sub', 'b4000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT (s ->> 'email') || '|' || ((s ->> 'email_message') LIKE '%at least 7 days%case or three partners%')
             FROM public.program_invite_state('94000000-0000-0000-0000-0000000000f1') s), 'practice_new|true',
  'a practice made today is told why ReferralFit does not email for it yet');
SELECT throws_ok($$ SELECT public.send_program_invite('94000000-0000-0000-0000-0000000000f1', true) $$, '42501', NULL, 'its email is refused');
SELECT is(public.send_program_invite('94000000-0000-0000-0000-0000000000f1', false) ->> 'emailed', 'false', 'and its link is not');
RESET ROLE;
UPDATE public.orgs SET created_at = now() - interval '8 days' WHERE id = current_setting('test.org_b4')::uuid;
SELECT ok((SELECT count(*) FROM public.cases WHERE org_id = current_setting('test.org_b4')::uuid AND is_sample) >= 1
          AND (SELECT count(*) FROM public.partners WHERE org_id = current_setting('test.org_b4')::uuid AND is_sample) >= 3
          AND (SELECT count(*) FROM public.partners WHERE org_id = current_setting('test.org_b4')::uuid AND NOT is_sample) = 1,
  'it has the sample cases and programs, and one partner of its own');
SELECT ok(NOT public.program_invite_practice_ready(current_setting('test.org_b4')::uuid), 'a week later that is still not enough: sample rows do not count');
INSERT INTO public.cases (owner_id, org_id, title) VALUES ('b4000000-0000-0000-0000-0000000000f1', current_setting('test.org_b4')::uuid, 'A first case');
SET LOCAL ROLE authenticated;
SELECT is(public.program_invite_state('94000000-0000-0000-0000-0000000000f1') ->> 'email', 'ok', 'with one case of its own, ReferralFit emails for it');
RESET ROLE;
UPDATE public.orgs SET created_at = now() WHERE id = current_setting('test.org_b4')::uuid;
SELECT ok(NOT public.program_invite_practice_ready(current_setting('test.org_b4')::uuid), 'a case on the first day is not enough either');

-- Two emailed invitations per listing, and per website, in 14 days, across all practices.
INSERT INTO public.program_invites (org_id, global_partner_id, channel, email_hash, email_domain)
VALUES (current_setting('test.org_b2')::uuid, 'dd000000-0000-0000-0000-0000000000f1', 'email', public.program_email_hash('a@pineflat.example'), 'pineflat.example'),
       (current_setting('test.org_b3')::uuid, 'dd000000-0000-0000-0000-0000000000f1', 'email', public.program_email_hash('b@pineflat.example'), 'pineflat.example');
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.program_invite_state('ed000000-0000-0000-0000-0000000000f1') ->> 'email', 'cannot_email',
  'a listing two practices emailed in the last 14 days is not emailed by a third');
SELECT throws_ok($$ SELECT public.send_program_invite('ed000000-0000-0000-0000-0000000000f1', true) $$, '54000', 'ReferralFit cannot email this address. Send them the link yourself.',
  'in the same words as every other reason about the program');
SELECT is(public.program_invite_state('ee000000-0000-0000-0000-0000000000f1') ->> 'email', 'ok', 'another listing is not held back by that');
RESET ROLE;
UPDATE public.program_invites SET site_domain = public.program_invite_site_domain(global_partner_id) WHERE global_partner_id = 'dd000000-0000-0000-0000-0000000000f1';
SELECT is(public.program_invite_site_domain('de000000-0000-0000-0000-0000000000f1') || '|' || public.program_invite_site_domain('d2000000-0000-0000-0000-0000000000f1')
          || '|' || public.program_invite_site_domain('d3000000-0000-0000-0000-0000000000f1'), 'pineflat.example||', 'a website''s registrable domain, and none for a shared host or no website');
SET LOCAL ROLE authenticated;
SELECT is(public.program_invite_state('ee000000-0000-0000-0000-0000000000f1') ->> 'email', 'cannot_email',
  'unless it is at the same website: two per website domain too');
RESET ROLE;
DELETE FROM public.program_invites WHERE global_partner_id = 'dd000000-0000-0000-0000-0000000000f1' AND channel = 'email';

-- Where ReferralFit emails: the listing decides, never the partner row.
SELECT ok(public.program_invite_address_ok('d7000000-0000-0000-0000-0000000000f1', 'info@aspen.example')
          AND NOT public.program_invite_address_ok('d7000000-0000-0000-0000-0000000000f1', 'anyone@aspen-new.example'),
  'for a website a practice set: the listing''s own address, but no other address at that website');
SELECT ok(public.program_invite_address_ok('d1000000-0000-0000-0000-0000000000f1', 'anyone@juniperridge.example')
          AND NOT public.program_invite_address_ok('d1000000-0000-0000-0000-0000000000f1', 'anyone@juniperridge-admissions.example')
          AND NOT public.program_invite_address_ok('df000000-0000-0000-0000-0000000000f1', 'anyone@bighost.example')
          AND NOT public.program_invite_address_ok('d2000000-0000-0000-0000-0000000000f1', 'anyone@facebook.com'),
  'for a website ReferralFit stands behind: any address at it, never a look-alike, a page on a larger site or a shared host');
UPDATE public.global_partners SET email = 'x@bad_host..example' WHERE id = 'df000000-0000-0000-0000-0000000000f1';
SELECT ok(NOT public.program_invite_address_ok('df000000-0000-0000-0000-0000000000f1', 'x@bad_host..example')
          AND NOT public.program_invite_address_ok('d1000000-0000-0000-0000-0000000000f1', 'x@10.0.0.1'),
  'and never an address whose mail domain is not a plain host name, even the one on the listing');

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
CREATE TEMP TABLE approved_mail ON COMMIT DROP AS SELECT * FROM public.email_outbox_claim(20);
RESET ROLE;
SELECT is((SELECT string_agg(kind, ',' ORDER BY kind) FROM approved_mail), 'claim_auto_approved,claim_decision',
  'the program gets its "you now manage" email, and ReferralFit is told of the automatic approval');
SELECT is((SELECT (email = 'admin-f1@example.test')::text || '|' || (data - 'prepared_at' - 'claim_request_id')::text FROM approved_mail WHERE kind = 'claim_auto_approved'),
  'true|' || jsonb_build_object('listing_name', 'Juniper Ridge Recovery', 'city', 'Bend', 'state', 'OR', 'verified_by', 'code',
                                'proved_domain', 'juniperridge.example', 'prepared', true)::text,
  'it goes to staff with the listing, how the address was proved, and only the domain of that address');
SELECT is((SELECT error FROM public.email_outbox WHERE kind = 'claim_request'), 'not_pending', 'ReferralFit''s held "a program asked" email is dropped');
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
SELECT is(public.program_claim_send_code('Kim+2@willow.example') ->> 'outcome', 'code_sent', 'a third code to the mailbox today, this time with a +tag');
RESET ROLE;
UPDATE public.program_claim_codes SET created_at = created_at - interval '2 minutes' WHERE user_id = 'c2000000-0000-0000-0000-0000000000f1';
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.program_claim_send_code('kim+3@willow.example') $$, '54000', NULL, 'the fourth is refused: three codes per mailbox a day, whatever the +tag');
SELECT is(public.my_program_claim_progress() ->> 'review_reason', 'code_not_confirmed', 'a refused resend leaves the request as it was');
SELECT is(public.cancel_program_claim_request(), true, 'the request can still be cancelled');
RESET ROLE;

-- Limits that a few free accounts cannot use to stop a program, or everybody, from claiming by code.
-- Accounts 71..77 each have a (cancelled) request, and pg_temp.lim_code stands for a code sent for one.
INSERT INTO auth.users (id, email, email_confirmed_at)
SELECT ('7' || n || '000000-0000-0000-0000-0000000000f1')::uuid, 'lim' || n || '@example.test', now() FROM generate_series(1, 7) n;
INSERT INTO public.program_claim_requests (user_id, global_partner_id, contact_name, status)
SELECT ('7' || n || '000000-0000-0000-0000-0000000000f1')::uuid, 'dd000000-0000-0000-0000-0000000000f1', 'Lim', 'cancelled' FROM generate_series(1, 7) n;
CREATE FUNCTION pg_temp.lim(p_n integer) RETURNS uuid LANGUAGE sql AS $$ SELECT ('7' || p_n || '000000-0000-0000-0000-0000000000f1')::uuid $$;
CREATE FUNCTION pg_temp.lim_code(p_n integer, p_listing uuid, p_email text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.program_claim_codes (request_id, user_id, global_partner_id, email, email_hash)
  SELECT r.id, r.user_id, p_listing, p_email, public.program_email_hash(p_email) FROM public.program_claim_requests r WHERE r.user_id = pg_temp.lim(p_n)
$$;
SELECT pg_temp.lim_code(1, 'dd000000-0000-0000-0000-0000000000f1', m || '@pineflat.example') FROM unnest(ARRAY['a', 'b', 'c']) m;
SELECT is(public.program_claim_code_problem(pg_temp.lim(1), 'dd000000-0000-0000-0000-0000000000f1', 'd@pineflat.example'), 'too_many_codes',
  'one account gets three codes a day for one listing, whatever the addresses');
SELECT is(public.program_claim_code_problem(pg_temp.lim(1), 'de000000-0000-0000-0000-0000000000f1', 'e@west.pineflat.example'), NULL,
  'and can still ask for another listing (five a day in all)');
SELECT pg_temp.lim_code(n, 'dd000000-0000-0000-0000-0000000000f1', 'x' || n || '@pineflat.example') FROM generate_series(2, 5) n;
SELECT is(public.program_claim_code_problem(pg_temp.lim(6), 'dd000000-0000-0000-0000-0000000000f1', 'y6@pineflat.example'), 'too_many_codes',
  'codes for one listing go to at most five accounts a day, however few codes each asked for');
SELECT is(public.program_claim_code_problem(pg_temp.lim(2), 'dd000000-0000-0000-0000-0000000000f1', 'y2@pineflat.example'), NULL,
  'an account already counted for the listing keeps its own limits');
UPDATE public.program_claim_codes SET bounced_at = now() WHERE user_id = pg_temp.lim(5);
SELECT is(public.program_claim_code_problem(pg_temp.lim(6), 'dd000000-0000-0000-0000-0000000000f1', 'y6@pineflat.example'), NULL,
  'an account whose code bounced (a made-up address) does not count against the listing');
SELECT is(public.program_claim_code_problem(pg_temp.lim(5), 'de000000-0000-0000-0000-0000000000f1', 'z5@west.pineflat.example'), 'code_bounced',
  'and gets no more codes for any listing');
SET LOCAL ROLE service_role;
SELECT is(public.program_email_bounced('re_code_1', 'Ana@JuniperRidge.example', 'bounced'), true, 'Resend reports that a code email bounced');
RESET ROLE;
SELECT is((SELECT public.program_claim_code_problem(c.user_id, 'd9000000-0000-0000-0000-0000000000f1', 'ana2@willow.example') || ':' || (c.bounced_at IS NOT NULL)::text
             FROM public.program_claim_codes c WHERE c.user_id = 'c1000000-0000-0000-0000-0000000000f1'), 'code_bounced:true',
  'the code reads bounced, and the account that asked for it gets no more codes');
SELECT ok(public.program_claim_reason_label('code_bounced') LIKE '%bounced%no more codes%', 'staff read why in plain words');
-- Everybody: past 300 codes a day an account gets at most two, past 1,000 nobody gets one.
INSERT INTO public.program_claim_codes (request_id, user_id, global_partner_id, email, email_hash)
SELECT r.id, r.user_id, 'd2000000-0000-0000-0000-0000000000f1', 'f' || n || '@fill.example', public.program_email_hash('f' || n || '@fill.example')
  FROM public.program_claim_requests r, generate_series(1, 300) n WHERE r.user_id = pg_temp.lim(7);
SELECT is(public.program_claim_code_problem(pg_temp.lim(6), 'de000000-0000-0000-0000-0000000000f1', 'q1@west.pineflat.example'), NULL,
  'a busy day does not stop an account''s first code');
SELECT pg_temp.lim_code(6, 'de000000-0000-0000-0000-0000000000f1', 'q' || n || '@west.pineflat.example') FROM generate_series(1, 2) n;
SELECT is(public.program_claim_code_problem(pg_temp.lim(6), 'de000000-0000-0000-0000-0000000000f1', 'q3@west.pineflat.example'), 'too_many_codes',
  'but past 300 codes in a day an account gets at most two');
INSERT INTO public.program_claim_codes (request_id, user_id, global_partner_id, email, email_hash)
SELECT r.id, r.user_id, 'd2000000-0000-0000-0000-0000000000f1', 'g' || n || '@fill.example', public.program_email_hash('g' || n || '@fill.example')
  FROM public.program_claim_requests r, generate_series(1, 700) n WHERE r.user_id = pg_temp.lim(7);
SELECT is(public.program_claim_code_problem('c9000000-0000-0000-0000-0000000000f1', 'de000000-0000-0000-0000-0000000000f1', 'r@west.pineflat.example'), 'too_many_codes',
  'and past 1,000 nobody gets one');
DELETE FROM public.program_claim_codes WHERE user_id IN (SELECT pg_temp.lim(n) FROM generate_series(1, 7) n);

-- Each reason, from the portal's call (c3 asks, cancels, asks again).
SELECT set_config('request.jwt.claim.sub', 'c3000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d9000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'lee@other.example', NULL) ->> 'reason', 'domain_mismatch', 'another domain: review');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('d2000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'cedarhollow@gmail.com', NULL) ->> 'reason', 'shared_website', 'a listing on Facebook: review');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('d3000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'lee@quietpines.example', NULL) ->> 'reason', 'no_website', 'no website: review');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('df000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'lee@bighost.example', NULL) ->> 'reason', 'website_page',
  'a page on a larger site: review, and no code to an address at that site');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('d9000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', '', NULL) ->> 'reason', 'no_work_email', 'no address: review');
SELECT throws_ok($$ SELECT public.start_program_claim('d1000000-0000-0000-0000-0000000000f1', 'Lee', '', '', '', 'lee@juniperridge.example', NULL) $$,
  '22023', NULL, 'the request''s own rules still hold: one waiting request, and never a claimed listing');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.program_claim_codes WHERE user_id = 'c3000000-0000-0000-0000-0000000000f1'), 0, 'none of them was sent a code');

-- A website a practice set: no code goes to its domain until ReferralFit has checked it.
SELECT set_config('request.jwt.claim.sub', 'c4000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d7000000-0000-0000-0000-0000000000f1', 'Pat', 'Owner', '', '', 'pat@aspen-new.example', NULL) - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'website_unconfirmed'),
  'a listing whose website a practice set sends no code to that domain: the request goes to ReferralFit');
SELECT is(public.program_claim_send_code('pat@aspen-new.example') - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'website_unconfirmed', 'kept', true), 'asking again sends nothing either');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.program_claim_codes WHERE user_id = 'c4000000-0000-0000-0000-0000000000f1'), 0,
  'no code row, so no email to a domain only a practice vouches for');
SELECT is((SELECT count(*)::integer FROM public.center_members WHERE user_id = 'c4000000-0000-0000-0000-0000000000f1'), 0, 'nothing is handed over');
SELECT ok((SELECT o.not_before <= now() FROM public.email_outbox o JOIN public.program_claim_requests r ON r.id::text = o.data ->> 'claim_request_id'
            WHERE o.kind = 'claim_request' AND r.user_id = 'c4000000-0000-0000-0000-0000000000f1'), 'ReferralFit''s email is let go now');
UPDATE public.email_outbox SET claimed_at = NULL WHERE kind = 'claim_request' AND sent_at IS NULL AND error IS NULL;
SET LOCAL ROLE service_role;
CREATE TEMP TABLE admin_mail ON COMMIT DROP AS SELECT * FROM public.email_outbox_claim(20);
RESET ROLE;
SELECT is((SELECT string_agg((data ->> 'listing_name') || ':' || (data ->> 'email_confirmed') || ':' || (data ->> 'verified_by') || ':' || (data ->> 'website_unconfirmed')
                             || ':' || ((data ->> 'review') LIKE '%not by ReferralFit%'), ' ' ORDER BY data ->> 'listing_name')
             FROM admin_mail WHERE kind = 'claim_request'), 'Aspen Sober Living:false::true:true Willow Detox:false::false:false',
  'ReferralFit''s email says why each waiting request needs a person, that nothing was proved, and that the website is not confirmed');
SELECT is((SELECT count(*)::integer FROM admin_mail WHERE kind = 'claim_request' AND data ? 'email_matches_website'), 0,
  'and nothing about the account''s unconfirmed sign-in email');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT review_reason || '|' || verified_email || '|' || verified_by || '|' || website_unconfirmed || '|' || auto_claims_off || '|' || (review_label LIKE '%not by ReferralFit%')
             FROM public.list_program_claim_requests() WHERE listing_name = 'Aspen Sober Living'), 'website_unconfirmed|||true|false|true',
  'the queue shows why it needs a person, that no address was proved, and that the website is not confirmed');
SELECT is((SELECT string_agg(review_reason || '/' || verified_by || '/' || website_unconfirmed, ',' ORDER BY review_reason) FROM public.list_program_claim_requests() WHERE listing_name = 'Willow Detox'),
  'no_work_email//false', 'and the reason for each other waiting request, with nothing proved');
SELECT is((SELECT count(*)::integer FROM public.list_program_claim_requests() q WHERE q.email_matches_website IS DISTINCT FROM false), 0,
  'the queue never vouches for the unconfirmed sign-in email: the column older builds read is always false');
-- Staff: Website confirmed.
SELECT is(public.confirm_listing_website('d7000000-0000-0000-0000-0000000000f1', 'https://aspen-new.example/'), true, 'staff confirm the website they looked at');
SELECT is((SELECT review_reason || '|' || website_unconfirmed || '|' || (review_label LIKE 'You confirmed the listing''s website%')
             FROM public.list_program_claim_requests() WHERE listing_name = 'Aspen Sober Living'), 'website_confirmed|false|true',
  'the waiting request says so and still waits for staff');
RESET ROLE;
SELECT ok(public.program_listing_website_trusted('d7000000-0000-0000-0000-0000000000f1')
          AND public.program_invite_address_ok('d7000000-0000-0000-0000-0000000000f1', 'anyone@aspen-new.example')
          AND (SELECT confirmed_by = 'a1000000-0000-0000-0000-0000000000f1' AND NOT by_staff FROM public.listing_website_changes WHERE global_partner_id = 'd7000000-0000-0000-0000-0000000000f1'),
  'from then on ReferralFit stands behind that website: for claims and for where it emails');
SELECT is(public.program_claim_auto_reason('d7000000-0000-0000-0000-0000000000f1', 'aspen-new.example', 'c4000000-0000-0000-0000-0000000000f1'), NULL,
  'a person who proves an address there is approved without staff');
SELECT set_config('request.jwt.claim.sub', 'c4000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_send_code('pat@aspen-new.example') ->> 'outcome', 'code_sent', 'and the waiting program can now ask for a code');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'b2000000-0000-0000-0000-0000000000f1', true);
UPDATE public.global_partners SET website = 'https://aspen-third.example' WHERE id = 'd7000000-0000-0000-0000-0000000000f1';
SELECT is(public.program_claim_auto_reason('d7000000-0000-0000-0000-0000000000f1', 'aspen-third.example', NULL), 'website_unconfirmed',
  'a new website from outside ReferralFit clears the confirmation');
UPDATE public.global_partners SET website = 'https://aspen-new.example' WHERE id = 'd7000000-0000-0000-0000-0000000000f1';
UPDATE public.program_claim_codes SET created_at = created_at - interval '2 minutes' WHERE user_id = 'c4000000-0000-0000-0000-0000000000f1';
SELECT set_config('request.jwt.claim.sub', 'c4000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_send_code('pat@aspen-new.example') - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'website_unconfirmed', 'kept', true), 'and from then on no more codes go there');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.decide_program_claim_request((SELECT id FROM public.list_program_claim_requests() WHERE listing_name = 'Aspen Sober Living'), true, ''), 'approved',
  'ReferralFit approves it by hand, as before');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.email_outbox o JOIN public.program_claim_requests r ON r.id::text = o.data ->> 'claim_request_id'
            WHERE o.kind = 'claim_auto_approved' AND r.user_id = 'c4000000-0000-0000-0000-0000000000f1'), 0, 'an approval by staff is not reported as automatic');

-- An emailed invitation's link proves its address for seven days, once.
SELECT set_config('request.jwt.claim.sub', 'b1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT public.send_program_invite('e8000000-0000-0000-0000-0000000000f1', true);
SELECT is(public.send_program_invite('ec000000-0000-0000-0000-0000000000f1', true) ->> 'emailed', 'true',
  'a listing whose website a practice set is still emailed at the address on the listing');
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
SELECT is((SELECT count(*)::integer FROM proof_mail WHERE kind = 'program_invite'), 3, 'three more invitations went out');
SELECT set_config('test.proof8', (SELECT data ->> 'link_token' FROM proof_mail WHERE email = 'admissions@summitiop.example'), true);
SELECT set_config('test.proofb', (SELECT data ->> 'link_token' FROM proof_mail WHERE email = 'info@birchhollow.example'), true);
SELECT set_config('test.proofc', (SELECT data ->> 'link_token' FROM proof_mail WHERE email = 'info@cedarridge.example'), true);
UPDATE public.program_invites SET created_at = now() - interval '8 days' WHERE global_partner_id = 'db000000-0000-0000-0000-0000000000f1' AND channel = 'email' AND sent_at IS NOT NULL;

SELECT set_config('request.jwt.claim.sub', 'c5000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d8000000-0000-0000-0000-0000000000f1', 'Sam', '', '', '', '',
            current_setting('test.proof8')) ->> 'outcome', 'approved',
  'the link from an emailed invitation, at the program''s domain, approves at once with no code');
RESET ROLE;
SELECT is((SELECT r.verified_by || ':' || r.verified_email || ':' || (i.claimed_at IS NOT NULL) || ':' || (i.proof_user_id = r.user_id) FROM public.program_claim_requests r
             JOIN public.program_invites i ON i.id = r.invite_id WHERE r.user_id = 'c5000000-0000-0000-0000-0000000000f1'),
  'invite_link:@summitiop.example:true:true', 'the request records how it was proved and which invitation brought it');
SELECT is((SELECT count(*)::integer FROM public.email_outbox o JOIN public.program_claim_requests r ON r.id::text = o.data ->> 'claim_request_id'
            WHERE o.kind = 'claim_auto_approved' AND r.user_id = 'c5000000-0000-0000-0000-0000000000f1' AND o.user_id = 'a1000000-0000-0000-0000-0000000000f1'), 1,
  'and staff are told of this automatic approval too');
SELECT is((SELECT (d ->> 'verified_by') || ':' || (d ->> 'proved_domain') FROM public.email_claim_details('claim_auto_approved', (SELECT jsonb_build_object('claim_request_id', r.id)
             FROM public.program_claim_requests r WHERE r.user_id = 'c5000000-0000-0000-0000-0000000000f1')) d), 'invite_link:summitiop.example',
  'with how it was proved and the domain');

-- Staff: Remove this manager. It sticks.
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT string_agg(kind || ':' || listing_name || ':' || verified_by || ':' || proved_domain || ':' || still_managed, ' ' ORDER BY listing_name)
             FROM public.list_program_claim_activity()),
  'auto_approved:Juniper Ridge Recovery:code:juniperridge.example:true auto_approved:Summit IOP:invite_link:summitiop.example:true',
  'staff see every claim approved without them, with how it was proved');
SELECT is(public.remove_program_manager('d8000000-0000-0000-0000-0000000000f1', ''), 1, 'staff remove the manager of a listing');
SELECT throws_ok($$ SELECT public.remove_program_manager('d8000000-0000-0000-0000-0000000000f1', '') $$, '22023', NULL, 'there is nobody left to remove');
SELECT is((SELECT string_agg(kind || ':' || listing_name || ':' || still_managed, ' ' ORDER BY listing_name) FROM public.list_program_claim_activity()),
  'auto_approved:Juniper Ridge Recovery:true auto_off:Summit IOP:false', 'the listing now reads: automatic claims off');
RESET ROLE;
SELECT is((SELECT (SELECT count(*) FROM public.center_members m WHERE m.global_partner_id = r.global_partner_id) || ':' || r.status || ':' || (r.decided_by = 'a1000000-0000-0000-0000-0000000000f1')
                  || ':' || (r.decision_note LIKE 'ReferralFit removed this account%') FROM public.program_claim_requests r WHERE r.user_id = 'c5000000-0000-0000-0000-0000000000f1'),
  '0:declined:true:true', 'nobody manages it, and the account''s request reads declined with the reason');
SELECT is((SELECT (d ->> 'approved') || ':' || ((d ->> 'decision_note') LIKE '%Reply to this email%') FROM public.email_claim_details('claim_decision',
             (SELECT o.data FROM public.email_outbox o JOIN public.program_claim_requests r ON r.id::text = o.data ->> 'claim_request_id'
               WHERE o.kind = 'claim_decision' AND r.user_id = 'c5000000-0000-0000-0000-0000000000f1' AND o.sent_at IS NULL AND o.error IS NULL LIMIT 1)) d),
  'false:true', 'the account is emailed that it no longer manages the listing');
SELECT is(public.program_claim_auto_reason('d8000000-0000-0000-0000-0000000000f1', 'summitiop.example', NULL), 'auto_claims_off',
  'no claim of that listing is approved without staff any more');
SELECT set_config('request.jwt.claim.sub', 'c5000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d8000000-0000-0000-0000-0000000000f1', 'Sam', '', '', '', '', current_setting('test.proof8')) - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'no_work_email'), 'the same account with the same emailed link does not get it back: the link is spent');
SELECT is(public.program_claim_send_code('sam@summitiop.example') ->> 'outcome', 'code_sent', 'it can still prove an address');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('test.code5', (SELECT data ->> 'code' FROM public.email_outbox_claim(20) WHERE kind = 'program_claim_code' AND email = 'sam@summitiop.example'), true);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_check_code(current_setting('test.code5')) - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'auto_claims_off'), 'and with the address proved it still waits for staff');
SELECT public.cancel_program_claim_request();
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM public.center_members WHERE global_partner_id = 'd8000000-0000-0000-0000-0000000000f1'), 0, 'the listing stays unmanaged');
SELECT set_config('request.jwt.claim.sub', 'cb000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('d8000000-0000-0000-0000-0000000000f1', 'Eve', '', '', '', '', current_setting('test.proof8')) ->> 'reason', 'no_work_email',
  'nor does another account that was passed the link');
SELECT public.cancel_program_claim_request();
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.set_listing_auto_claims('d8000000-0000-0000-0000-0000000000f1', true), true, 'staff turn automatic claims back on');
SELECT is((SELECT count(*)::integer FROM public.list_program_claim_activity() WHERE kind = 'auto_off'), 0, 'and the listing leaves the list');
RESET ROLE;
SELECT is(public.program_claim_auto_reason('d8000000-0000-0000-0000-0000000000f1', 'summitiop.example', NULL), NULL, 'a proved address is approved again');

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
SELECT throws_ok($$ SELECT public.program_claim_send_code('info+claim@birchhollow.example') $$, '54000', 'We could not send a code to that address. Use another address at your program.',
  'no code goes to a mailbox that opted out, +tag or not');
SELECT public.cancel_program_claim_request();
SELECT is(public.start_program_claim('db000000-0000-0000-0000-0000000000f1', 'Jo', '', '', '', 'info@birchhollow.example', NULL) ->> 'reason', 'address_opted_out',
  'and a new request with it goes to ReferralFit');
SELECT is(public.program_claim_send_code('jo@birchhollow.example') ->> 'outcome', 'code_sent', 'another address at the program still works');
RESET ROLE;

-- One emailed link, two accounts, and a website a practice set (Cedar Ridge).
SELECT set_config('request.jwt.claim.sub', 'c9000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('dc000000-0000-0000-0000-0000000000f1', 'Xan', '', '', '', '', current_setting('test.proofc')) - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'website_unconfirmed'),
  'an emailed link for a listing whose website a practice set proves the mailbox and still waits for staff');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'ca000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.start_program_claim('dc000000-0000-0000-0000-0000000000f1', 'Yve', '', '', '', '', current_setting('test.proofc')) ->> 'reason', 'no_work_email',
  'a second account that brings the same link proves nothing with it');
RESET ROLE;
SELECT is((SELECT string_agg(r.contact_name || ':' || r.verified_by || ':' || r.verified_email, ' ' ORDER BY r.contact_name) FROM public.program_claim_requests r
            WHERE r.global_partner_id = 'dc000000-0000-0000-0000-0000000000f1'), 'Xan:invite_link:@cedarridge.example Yve::',
  'the link stands as proof for the first account only');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.confirm_listing_website('dc000000-0000-0000-0000-0000000000f1', 'cedarridge.example'), true, 'staff confirm Cedar Ridge''s website');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'ca000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_send_code('yve@cedarridge.example') ->> 'outcome', 'code_sent', 'the second account proves an address by code');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('test.codea', (SELECT data ->> 'code' FROM public.email_outbox_claim(20) WHERE kind = 'program_claim_code' AND email = 'yve@cedarridge.example'), true);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT is(public.program_claim_check_code(current_setting('test.codea')) - 'request_id',
  jsonb_build_object('outcome', 'review', 'reason', 'other_request_waiting'),
  'with another account already waiting for the listing, a proved address is not approved automatically');
RESET ROLE;
SELECT is((SELECT string_agg(r.contact_name || ':' || r.status || ':' || r.review_reason, ' ' ORDER BY r.contact_name) FROM public.program_claim_requests r
            WHERE r.global_partner_id = 'dc000000-0000-0000-0000-0000000000f1'), 'Xan:pending:website_confirmed Yve:pending:other_request_waiting',
  'neither request is declined: both wait for ReferralFit');
SELECT is((SELECT count(*)::integer FROM public.center_members WHERE global_partner_id = 'dc000000-0000-0000-0000-0000000000f1'), 0, 'and nobody manages the listing yet');

-- Binding: only with proof, only by the decision, never two accounts.
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c6000000-0000-0000-0000-0000000000f1' AND status = 'pending')), 'no_work_email',
  'a request that proved nothing is never bound');
UPDATE public.program_claim_requests SET verified_by = 'code', verified_email = 'rae@gmail.com' WHERE user_id = 'c6000000-0000-0000-0000-0000000000f1' AND status = 'pending';
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c6000000-0000-0000-0000-0000000000f1' AND status = 'pending')), 'free_mail',
  'nor one whose proved address is not at the listing''s website');
UPDATE public.program_claim_requests SET verified_email = 'rae@maplegrove.example' WHERE user_id = 'c6000000-0000-0000-0000-0000000000f1' AND status = 'pending';
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c6000000-0000-0000-0000-0000000000f1' AND status = 'pending')), NULL,
  'binding a request with a proved address at the website hands the listing over');
SELECT set_config('request.jwt.claim.sub', 'c3000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT public.cancel_program_claim_request();
RESET ROLE;
INSERT INTO public.program_claim_requests (user_id, global_partner_id, contact_name, verified_by, verified_email)
VALUES ('c3000000-0000-0000-0000-0000000000f1', 'da000000-0000-0000-0000-0000000000f1', 'Lee', 'code', 'lee@maplegrove.example');
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c3000000-0000-0000-0000-0000000000f1' AND status = 'pending')),
  'already_claimed', 'a second request for it is not bound');
SELECT is(public.program_claim_bind((SELECT id FROM public.program_claim_requests WHERE user_id = 'c1000000-0000-0000-0000-0000000000f1')), 'listing_unavailable',
  'and a decided request is never bound again');

-- A workspace claim never lands on a listing a program account manages.
INSERT INTO public.center_claim_requests (org_id, global_partner_id, requested_by)
VALUES (current_setting('test.org_b2')::uuid, 'd6000000-0000-0000-0000-0000000000f1', 'b2000000-0000-0000-0000-0000000000f1');
SELECT set_config('request.jwt.claim.sub', 'a1000000-0000-0000-0000-0000000000f1', true);
SET LOCAL ROLE authenticated;
SELECT throws_ok($$ SELECT public.approve_center_claim_request((SELECT id FROM public.center_claim_requests WHERE global_partner_id = 'd6000000-0000-0000-0000-0000000000f1')) $$,
  '22023', 'A program account already manages this listing; reject the claim instead',
  'staff cannot approve a workspace claim on a listing a program account already manages');
RESET ROLE;
SELECT is((SELECT (g.owner_org_id IS NULL)::text || ':' || (SELECT c.status FROM public.center_claim_requests c WHERE c.global_partner_id = g.id)
             FROM public.global_partners g WHERE g.id = 'd6000000-0000-0000-0000-0000000000f1'), 'true:pending', 'the listing keeps its one manager and the claim still waits to be rejected');
UPDATE public.center_claim_requests SET global_partner_id = 'd3000000-0000-0000-0000-0000000000f1' WHERE global_partner_id = 'd6000000-0000-0000-0000-0000000000f1';
SET LOCAL ROLE authenticated;
SELECT is(public.approve_center_claim_request((SELECT id FROM public.center_claim_requests WHERE global_partner_id = 'd3000000-0000-0000-0000-0000000000f1')),
  'd3000000-0000-0000-0000-0000000000f1'::uuid, 'a workspace claim on a listing nobody manages is approved as before');
RESET ROLE;
SELECT ok((SELECT has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
             FROM pg_proc p WHERE p.oid = 'public.approve_center_claim_request(uuid)'::regprocedure), 'with the grants it had');

-- A listing nobody manages any more: automatic claims go off, and only staff turn them back on.
SELECT ok(NOT public.program_listing_auto_claims_off('d3000000-0000-0000-0000-0000000000f1') AND NOT public.program_listing_auto_claims_off('d6000000-0000-0000-0000-0000000000f1'),
  'a managed listing has automatic claims on');
UPDATE public.global_partners SET owner_org_id = NULL WHERE id = 'd3000000-0000-0000-0000-0000000000f1';
DELETE FROM public.center_members WHERE user_id = 'c8000000-0000-0000-0000-0000000000f1';
SELECT ok(public.program_listing_auto_claims_off('d3000000-0000-0000-0000-0000000000f1') AND public.program_listing_auto_claims_off('d6000000-0000-0000-0000-0000000000f1'),
  'once its workspace lets it go, or its last program account leaves, automatic claims for it are off');

-- ===========================================================================
-- G. ACLs
-- ===========================================================================

SELECT is(
  (SELECT count(*)::integer FROM pg_class c
    WHERE c.oid IN ('public.program_invites'::regclass, 'public.program_claim_codes'::regclass, 'public.program_email_suppressions'::regclass,
                    'public.program_email_stop_tokens'::regclass, 'public.listing_website_changes'::regclass, 'public.program_listing_controls'::regclass)
      AND c.relrowsecurity
      AND NOT has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
      AND NOT has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
      AND NOT has_table_privilege('service_role', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')), 6,
  'the six tables: row security on, no client or service-role grant');
-- Every function this migration adds (by name), and who may run it.
SELECT is(
  (SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname ~ '^(program_(invite|invites|claim|email|mail|domain|registrable|listing|website)_|send_program_invite|start_program_claim|public_program_|my_program_claim_progress|track_listing_website|email_outbox_program_mail|confirm_listing_website|set_listing_auto_claims|remove_program_manager|list_program_claim_activity)'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  ARRAY['confirm_listing_website', 'list_program_claim_activity', 'my_program_claim_progress', 'program_claim_check_code', 'program_claim_send_code',
        'program_invite_state', 'public_program_email_stop', 'public_program_invite_open', 'remove_program_manager', 'send_program_invite',
        'set_listing_auto_claims', 'start_program_claim'],
  'signed-in clients run only the calls meant for them (the four staff calls check for a platform admin themselves)');
SELECT is(
  (SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname ~ '^(program_(invite|invites|claim|email|mail|domain|registrable|listing|website)_|send_program_invite|start_program_claim|public_program_|my_program_claim_progress|track_listing_website|email_outbox_program_mail|confirm_listing_website|set_listing_auto_claims|remove_program_manager|list_program_claim_activity)'
      AND has_function_privilege('anon', p.oid, 'EXECUTE')),
  ARRAY['public_program_email_stop', 'public_program_invite_open'], 'signed out: only the two link pages');
SELECT ok(has_function_privilege('service_role', 'public.program_email_bounced(text, text, text)', 'EXECUTE')
          AND NOT has_function_privilege('service_role', 'public.program_claim_bind(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('service_role', 'public.program_claim_auto_reason(uuid, text, uuid)', 'EXECUTE')
          AND NOT has_function_privilege('service_role', 'public.remove_program_manager(uuid, text)', 'EXECUTE')
          AND NOT has_function_privilege('service_role', 'public.confirm_listing_website(uuid, text)', 'EXECUTE'),
  'the service role reports bounces and nothing else');
SELECT ok((SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=public']) FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('send_program_invite', 'program_invite_state', 'start_program_claim', 'program_claim_send_code', 'program_claim_check_code',
                                'my_program_claim_progress', 'public_program_invite_open', 'public_program_email_stop', 'program_email_bounced',
                                'program_claim_bind', 'program_claim_verify', 'program_claim_auto_reason', 'program_claim_settle', 'confirm_listing_website',
                                'set_listing_auto_claims', 'remove_program_manager', 'list_program_claim_activity', 'program_invite_email_block',
                                'approve_center_claim_request')),
  'definer functions with a fixed search_path');
SELECT is((SELECT count(*)::integer FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND p.proname IN ('program_claim_auto_reason', 'program_email_new_stop_token', 'confirm_listing_website', 'approve_center_claim_request')), 4,
  'one version of each function whose arguments changed');
SELECT lives_ok($$ SELECT public.program_invites_prune() $$, 'the daily clean-up runs');

SELECT * FROM finish();
ROLLBACK;
