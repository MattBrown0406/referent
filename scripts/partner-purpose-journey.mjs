// Run against the disposable 57421 stack and an Expo development web server on localhost:3375 (with local backend overrides).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright-core';

const workdir = process.env.REFERRALFIT_TEST_WORKDIR;
assert.ok(workdir, 'Set REFERRALFIT_TEST_WORKDIR to the disposable stack');
const config = JSON.parse(execFileSync('supabase',['status','-o','json','--workdir',workdir],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
assert.equal(config.API_URL,'http://127.0.0.1:57421');
const origin = 'http://localhost:3375';
const auth = {persistSession:false,autoRefreshToken:false};
const admin = createClient(config.API_URL,config.SERVICE_ROLE_KEY,{auth});
const val = ({data,error}) => { if (error) throw error; return data; };
const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath:process.env.CHROME_BIN} : {channel:'chrome'});
try {
  for (const mobile of [false,true]) {
    const account = createClient(config.API_URL,config.PUBLISHABLE_KEY || config.ANON_KEY,{auth});
    const email = randomUUID()+'@example.test', password = randomUUID()+'aA1!';
    const uid = val(await admin.auth.admin.createUser({email,password,email_confirm:true})).user.id;
    const page = await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1360,height:900},isMobile:mobile,hasTouch:mobile});
    page.setDefaultTimeout(45_000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const text = value => page.getByText(value,{exact:true});
    const button = name => page.getByRole('button',{name,exact:true});
    const reason = 'Send the updated workshop outline';
    const note = 'Ask how the January group is going';
    try {
      val(await account.auth.signInWithPassword({email,password}));
      const partner = randomUUID();
      const seed = 'Workshop planning call';
      const date = await page.evaluate(() => {const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');});
      val(await account.from('partners').insert({id:partner,owner_id:uid,name:'Jordan',organization:'Workshop Partner',phone:'2025550144'}));
      val(await account.from('follow_ups').insert({id:randomUUID(),owner_id:uid,kind:'touch',partner_id:partner,title:seed,due_on:date}));
      async function presence(title,status) { for(let i=0; i<35; i++) {const found=val(await account.from('follow_ups').select('status').eq('partner_id',partner).eq('title',title)); if(found.length===1 && found[0].status===status) return; await delay(130);} assert.fail('Missing '+status+' reminder: '+title); }
      await page.route('**/*', route => { const u = new URL(route.request().url()); return ['127.0.0.1','localhost'].includes(u.hostname) || u.protocol === 'data:' ? route.continue() : route.abort(); });
      await page.goto(origin);
      await page.getByPlaceholder('you@yourpractice.com').fill(email);
      await page.getByPlaceholder('Your password').fill(password);
      await page.getByPlaceholder('Your password').press('Enter');
      await text('Got it').click();
      await text(seed).click();
      await text('Log touch').click();
      await text('Meeting').click();
      const prompt = 'What would make your next call useful? (optional)';
      await page.getByLabel(prompt,{exact:true}).fill(reason);
      await text('I promised to do this').click();
      await page.getByLabel('Remind me on',{exact:true}).fill(date);
      const rpc = '**/rest/v1/rpc/record_outreach_sent';
      await page.route(rpc,route => route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'23514',message:'Synthetic fixture: reminder refused'})}),{times:1});
      await text('Save touch').click();
      await text('Not saved').waitFor();
      await text('OK').click();
      assert.equal(await page.getByLabel(prompt,{exact:true}).inputValue(), reason, 'a refused save retains the actual draft');
      assert.equal(val(await account.from('touches').select('id').eq('partner_id',partner)).length,0);
      await text('Save touch').click();
      await presence(reason,'open');
      await text(reason).first().waitFor();
      await page.getByLabel('Close partner profile',{exact:true}).click();
      await text('PROMISES TO PARTNERS').waitFor();
      await button('Call — '+reason).click();
      await text(reason).last().waitFor();
      await button('Call Jordan').click();
      await text('Not now').click();
      assert.equal(await text('How did the call go?').count(),0);
      await button('Call Jordan').click();
      await text('I called').click();
      await text('Left a voicemail').click();
      await text('Log the call').click();
      await text('Call logged').waitFor();
      await button('Done').last().click();
      await presence(reason,'open');
      await presence(seed,'open');
      assert.equal(val(await account.from('follow_ups').select('id').eq('partner_id',partner).eq('status','open')).length,2,'voicemail neither completes another task nor adds a duplicate reminder');
      await button('Call — '+reason).click();
      await button('Call Jordan').click();
      await text('I called').click();
      await text('We talked').click();
      const longReason='Ask about '+ 'x'.repeat(190);
      await page.getByLabel(prompt,{exact:true}).fill(longReason);
      await text('Log the call').click();
      await text('Use one sentence of 180 characters or less.').waitFor();
      assert.equal(await page.getByLabel(prompt,{exact:true}).inputValue(),longReason,'never silently cuts off a commitment');
      await page.getByLabel(prompt,{exact:true}).fill(note);
      await page.getByLabel('Remind me on',{exact:true}).fill('2027-02-30');
      await text('Log the call').click();
      await text('Choose today or a future date in YYYY-MM-DD format.').waitFor();
      await text('In 7 days').click();
      await text('Log the call').click();
      await presence(note,'open');
      await text('Call logged').waitFor();
      await button('Done').last().click();
      await page.reload();
      await text('PROMISES TO PARTNERS').waitFor();
      await button('Call — '+reason).waitFor();
      await text(reason).first().click();
      await button('Complete: '+reason).click();
      await presence(reason,'done');
      await presence(note,'open');
      assert.deepEqual(errors,[]);
      console.log('PASS '+(mobile?'phone-sized':'desktop')+' web: capture, call prep, cancel, voicemail, date validation, reload, independent completion.');
    } catch (error) {
      console.error('Local fixture screen:', (await page.locator('body').innerText()).slice(-2400));
      throw error;
    } finally {
      await page.close();
      val(await admin.auth.admin.deleteUser(uid));
    }
  }
} finally {await browser.close();}
