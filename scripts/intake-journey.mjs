// Release smoke for the two family forms, using a disposable local Supabase stack.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright-core';

const config = JSON.parse(execFileSync('supabase', ['status', '-o', 'json', ...(process.env.REFERRALFIT_TEST_WORKDIR ? ['--workdir',process.env.REFERRALFIT_TEST_WORKDIR]:[])], { encoding: 'utf8' }));
assert.ok(['http://127.0.0.1:55421','http://127.0.0.1:57421'].includes(config.API_URL), 'Run against a disposable local referent test stack');
const key = config.PUBLISHABLE_KEY || config.ANON_KEY;
const auth = { persistSession: false, autoRefreshToken: false };
const admin = createClient(config.API_URL, config.SERVICE_ROLE_KEY, { auth });
const practice = createClient(config.API_URL, key, { auth });
// Metro binds the address localhost resolves to, including ::1 on Ubuntu.
const appOrigin = 'http://localhost:3320';
const siteOrigin = 'http://127.0.0.1:3310';
const functionBase = process.env.REFERRALFIT_TEST_LOCAL_EDGE === '1' ? 'http://127.0.0.1:57425/functions/v1/intake' : config.API_URL + '/functions/v1/intake';
const website = process.argv[2];
const servers = [];

async function start(cwd, cli, args, env, origin) {
  const server = spawn(process.execPath, [resolve(cwd, cli), ...args], {
    cwd, env: { ...process.env, CI: '1', BROWSER: 'none', ...env }, stdio: 'inherit',
  });
  servers.push(server);
  for (let attempt = 0; attempt < 120; attempt++) {
    assert.equal(server.exitCode, null, `Could not start ${origin}`);
    const response = await fetch(origin, { signal: AbortSignal.timeout(3000) }).catch(() => null);
    if (response) {
      await response.body?.cancel();
      if (response.ok) return;
    }
    await sleep(500);
  }
  throw new Error(`Timed out starting ${origin}`);
}

function data(result) {
  if (result.error) throw result.error;
  return result.data;
}

const id = randomUUID();
const email = `intake-${id}@example.test`;
const password = randomUUID() + 'aA1!';
const caller = 'Release check ' + id.slice(0, 8);
let browser;
let signedIn = false;
try {
  data(await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  data(await practice.auth.signInWithPassword({ email, password }));
  signedIn = true;
  const org = data(await practice.from('orgs').select('id,intake_token').single());
  await start('.', 'node_modules/expo/bin/cli',
    ['start', '--web', '--localhost', '--port', '3320', '--max-workers', '2'],
    { EXPO_OFFLINE: '1', EXPO_PUBLIC_SUPABASE_URL: config.API_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key }, appOrigin);
  if (website) {
    await start(website, 'node_modules/next/dist/bin/next', ['dev', '--hostname', '127.0.0.1', '--port', '3310'],
      { NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_INTAKE_BASE_URL: functionBase }, siteOrigin);
  }

  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' });
  const mobile=process.env.REFERRALFIT_TEST_LAYOUT==='phone';
  const viewport=mobile?{width:390,height:844}:{width:1440,height:960};
  const family = await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile});
  family.setDefaultTimeout(90_000);
  await family.goto((website ? siteOrigin + '/intake' : functionBase) + '/' + org.intake_token);
  await family.getByLabel('Your name', { exact: true }).fill(caller);
  await family.getByLabel('Your phone number').fill('2025550146');
  await family.getByLabel(/Best time to call/i).fill('After 4 Pacific');
  await family.locator('select[name="voicemail"]').selectOption('No voicemail');
  await family.getByRole('button', { name: /to call me/i }).click();
  await family.getByRole('heading', { name: /Thank you/i }).waitFor();
  await family.close();

  // Read as the practice, after the Edge Function's transaction has committed.
  const leads = data(await practice.from('cases').select('id,title,lead_channel,callback_preference').eq('org_id', org.id));
  assert.equal(leads.length, 1, 'Exactly one lead in the new workspace');
  assert.equal(leads[0].title, caller);
  assert.equal(leads[0].lead_channel, 'intake_link');
  assert.equal(leads[0].callback_preference, 'After 4 Pacific · No voicemail');
  const contacts = data(await practice.from('case_contacts').select('name,is_primary,phone').eq('case_id', leads[0].id));
  assert.deepEqual(contacts, [{ name: caller, is_primary: true, phone: '2025550146' }]);
  const calls = data(await practice.from('follow_ups').select('kind,status').eq('case_id', leads[0].id));
  assert.deepEqual(calls, [{ kind: 'first_call', status: 'open' }]);

  const app = await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile});
  const pageErrors=[];
  app.on('pageerror',error=>pageErrors.push(error.message));
  app.on('console',message=>{if(message.type()==='error' && message.text().includes('two children with the same key'))pageErrors.push('Duplicate list key');if(message.type()==='error')console.error('Browser diagnostic:',message.text().replace(/eyJ[A-Za-z0-9._-]+/g,'[token]').slice(0,300));});
  app.setDefaultTimeout(60_000);
  await app.goto(appOrigin);
  await app.getByPlaceholder('you@yourpractice.com').fill(email);
  await app.getByPlaceholder('Your password').fill(password);
  await app.getByPlaceholder('Your password').press('Enter');
  await app.getByText('Got it', { exact: true }).click();
  // Refused contact logs must not advance New Leads or offer a note for an unsaved call.
  await app.route('**/rest/v1/rpc/log_contact_activity',route=>route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'23514',message:'Synthetic fixture: contact refused'})}),{times:1});
  await app.getByRole('button',{name:'Call — '+caller,exact:true}).click();
  await app.getByText('I called',{exact:true}).click();
  await app.getByText('Talked',{exact:true}).click();
  await app.getByText('Not saved',{exact:true}).waitFor();
  await app.getByText('OK',{exact:true}).click();
  await app.getByText('⚡ NEW LEADS',{exact:true}).waitFor();
  assert.equal(await app.getByText('Skip',{exact:true}).count(),0);
  assert.equal(data(await practice.from('cases').select('first_touch_at').eq('id',leads[0].id).single()).first_touch_at,null);
  // A real click also catches any second onboarding sheet covering Today.
  await app.getByRole('button', { name: 'Call — ' + caller, exact: true }).click();
  await app.getByText('I called', { exact: true }).click();
  await app.getByText('Other', {exact:true}).click();
  await app.getByText('No answer', {exact:true}).click();
  await app.getByText('Tried, still haven’t reached',{exact:true}).waitFor();
  assert.equal(data(await practice.from('cases').select('first_reached_at').eq('id',leads[0].id).single()).first_reached_at,null);
  await app.getByText('Skip',{exact:true}).click();
  await app.getByRole('button',{name:caller+' · After 4 Pacific · No voicemail',exact:true}).click();
  // The case-file route likewise advances actual contact only after a durable save.
  await app.route('**/rest/v1/rpc/log_contact_activity',route=>route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'23514',message:'Synthetic fixture: contact refused'})}),{times:1});
  async function callFromCase() {
    await app.getByLabel('Call '+caller,{exact:true}).click();
    await app.getByText('I called',{exact:true}).click();
    await app.getByText('Talked',{exact:true}).click();
  }
  await callFromCase();
  await app.getByText('Contact not logged',{exact:true}).waitFor();
  await app.getByText('OK',{exact:true}).click();
  assert.equal(data(await practice.from('cases').select('first_reached_at').eq('id',leads[0].id).single()).first_reached_at,null);
  await callFromCase();
  await app.getByText('Skip',{exact:true}).click();
  assert.ok(data(await practice.from('cases').select('first_reached_at').eq('id',leads[0].id).single()).first_reached_at);
  await app.getByText('Add engagement',{exact:true}).click();
  await app.getByLabel('Family goal',{exact:true}).fill('Agree on a weekly check-in');
  await app.getByLabel('Sessions purchased',{exact:true}).fill('4');
  await app.getByText('Save engagement',{exact:true}).click();
  await app.getByText('Coaching · Active · Agree on a weekly check-in',{exact:true}).waitFor();
  await app.getByText('Add admission plan',{exact:true}).click();
  await app.getByLabel('Selected program',{exact:true}).fill('Test program');
  await app.getByLabel('Confirmed by',{exact:true}).fill('Intake staff');
  await app.getByLabel(/Program time zone/).fill('America/Denver');
  await app.getByLabel(/Latest arrival/).fill('2026-12-08 14:30');
  await app.getByText('Confirm and save',{exact:true}).click();
  await app.getByText(/Test program · confirmed by Intake staff/).waitFor();
  assert.equal(data(await practice.from('case_admission_plans').select('arrival_by').single()).arrival_by,'2026-12-08T21:30:00+00:00');
  assert.ok(await app.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'No horizontal overflow at the tested width');
  assert.deepEqual(pageErrors,[],'No uncaught browser errors');
  console.log('Engagement and admission plan persisted through the practice UI.');
  console.log('Family submission committed one lead, one primary contact and one first call accessible from Today.');
} finally {
  await browser?.close();
  for (const server of servers) server.kill('SIGTERM');
  if (signedIn) data(await practice.rpc('delete_own_account'));
}
