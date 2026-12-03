// The web app (docs/WEB_APP.md): source checks for what makes the Expo app
// safe and usable in a browser. Runs in plain node.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAppSource } from './lib/app-source.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Alerts and Share are replaced before the app renders, only on the web.
const index = read('index.ts');
assert.ok(index.indexOf('installWebAlert();') < index.indexOf('registerRootComponent('), 'web alerts installed before the app starts');
assert.ok(index.indexOf('installWebShare();') < index.indexOf('registerRootComponent('), 'web share installed before the app starts');
assert.match(index, /registerRootComponent\(Platform\.OS === 'web' \? WebRoot : App\)/);
const alert = read('src/lib/web-alert.tsx');
assert.match(alert, /if \(Platform\.OS !== 'web' \|\| installed\) return;/);
assert.match(alert, /if \(!current \|\| handledRef\.current === current\.id\) return;/, 'a dialog runs one button action at most');
assert.match(alert, /button\.style !== 'cancel' && button\.style !== 'destructive'/, 'Enter never presses a destructive button');
assert.match(alert, /if \(current\.buttons\.length > 2\) return;/, 'a list of choices has no Enter default');
assert.ok(alert.includes('ref={main ? mainButtonRef : undefined}') && alert.includes("if (!dialog || dialog.prompt) return undefined;"), 'a two-button dialog opens with its main button focused (a prompt keeps its text field)');
assert.ok(alert.includes("window.addEventListener('keyup', onKey, true);") && alert.includes("event.key === ' ' || event.key === 'Spacebar'"), 'Space on a button the dialog focused by itself presses nothing');
assert.match(alert, /if \(event\.key === 'Tab'\) \{ tabbedRef\.current = true; return; \}[\s\S]{0,400}if \(onButton && tabbedRef\.current\) return;/,
  'Enter follows a focused button only when the person tabbed to it (never the dialog\'s own first focus)');
assert.match(read('src/lib/web-share.ts'), /if \(Platform\.OS !== 'web' \|\| installed\) return;/);

// A browser never logs a call or text it could not make.
const phone = read('src/lib/phone-actions.ts');
assert.match(phone, /if \(Platform\.OS === 'web'\) \{[\s\S]*?'I called' : 'I texted'/);
const app = readAppSource();
assert.equal((app.match(/Linking\.openURL\(`?(tel|sms):/g) || []).length, 0, 'profile and Today partner calls both use the prep and confirmation flow');
assert.ok(app.includes("openOutreachForPartner(selectedPartner, 'partner', undefined, 'call')"));
assert.ok(app.includes("openOutreachForCard(card, 'call')"));

// Signing out of a browser leaves none of the practice's data behind.
const signOut = app.slice(app.indexOf('function confirmSignOut()'), app.indexOf('\n  }\n', app.indexOf('function confirmSignOut()')));
assert.match(signOut, /if \(IS_WEB && userId\) \{(\s*\/\/[^\n]*\n)+\s*await flushWriteQueue\(userId\)\.catch\(\(\) => undefined\);\s*await wipeAccountDataWithoutSession\(\);/,
  'sign-out removes every account\'s data with no session needed, and says so if it cannot');
assert.ok(signOut.indexOf('wipeAccountDataWithoutSession()') < signOut.indexOf("supabase.auth.signOut({ scope: 'local' })"), 'data goes before the session');
const workspace = read('src/lib/WorkspaceScreen.tsx');
assert.ok(workspace.includes("await supabase.auth.signOut({ scope: 'others' });") && workspace.includes('Sign out other devices'), 'a remote sign-out stays possible: Sign out other devices');
assert.ok((app.match(/void confirmSessionStillValid\(/g) || []).length === 2, 'a device signed out from elsewhere follows at launch and on every return');
assert.match(app, /await refreshFromServer\('foreground'\);[\s\S]{0,600}\}\)\.finally\(\(\) => \{[\s\S]{0,200}if \(stillCurrent\(\)\) void confirmSessionStillValid\(\);/, 'on a return, after the refresh has sent the queue');
const authSession = read('src/lib/auth-session.ts');
assert.match(authSession, /export async function checkLinkToken\([\s\S]{0,600}fetch\(`\$\{SUPABASE_URL\}\/auth\/v1\/user`/, 'a link\'s token is read by a plain request, which never touches this device\'s session');
assert.ok(!app.includes('supabase.auth.signOut()'), 'signing out ends this device\'s session only, never the phone\'s');
// ...and a session that ended any other way does the same.
assert.match(app, /resetAccountState\(\);\s*(\/\/[^\n]*\n\s*)+if \(IS_WEB\) \{\s*(\/\/[^\n]*\n\s*)*removeBrowserAnthropicKeys\(userId\);\s*(\/\/[^\n]*\n\s*)*removeBrowserRecorderSignIns\(userId\);\s*void wipeAccountDataWithoutSession\(userId\)/,
  'signed out elsewhere, revoked, or another account: the browser keeps practice data, an Anthropic key and a Fieldy sign-in only for the account signed in now');
assert.match(app, /await wipeAccountDataWithoutSession\(\);\s*removeBrowserAnthropicKeys\(\);\s*removeBrowserRecorderSignIns\(\);/, 'Sign out removes every Anthropic key and Fieldy sign-in from this browser');

// Fieldy connects in the browser (Matt, 2026-11-21); Plaud stays phone-only.
const fieldy = read('src/lib/fieldy.ts');
assert.match(fieldy, /export const FIELDY_WEB_CLIENT_ID = '[A-Za-z0-9]{16,}';/, 'the web client registered on Matt\'s OK');
assert.match(fieldy, /'https:\/\/app\.referralfit\.com\/oauth\/fieldy'/);
assert.match(fieldy, /if \(recorder\.id !== 'fieldy' \|\| !clientId \|\| !origin\) return null;/, 'Plaud never connects in a browser');
assert.match(read('index.ts'), /captureFieldyReturn\(\);/, 'the return page leaves the code out of the address bar');
assert.match(read('scripts/register-fieldy-web-client.mjs'), /const send = process\.argv\.includes\('--send'\);/, 'the registration sends nothing without --send');
const outreachApi = read('src/lib/outreach-api.ts');
assert.match(outreachApi, /export const aiKeysSupported = [^;]*Platform\.OS === 'web'/, 'AI helps work in the browser, on a key kept in this browser (Matt, 2026-11-21)');
assert.match(outreachApi, /name\.startsWith\(KEY_PREFIX\) && name !== keep/, 'only the signed-in account keeps its key in this browser');
assert.match(outreachApi, /if \(Platform\.OS === 'web'\) \{\s*return new Promise<SendResult>[\s\S]{0,200}A browser can't place calls/, 'Follow up\'s Call shows the number in a browser');

// System notifications are never touched in a browser.
const notifications = read('src/lib/notifications.ts');
assert.match(notifications, /async function clearSystemNotifications\(\): Promise<void> \{\s*if \(Platform\.OS === 'web'\) return;/);

// Release builds always use production; only a development build reads the local-stack overrides.
const supabase = read('src/lib/supabase.ts');
assert.match(supabase, /const DEV_BUILD = typeof __DEV__ !== 'undefined' && __DEV__;/);
assert.match(supabase, /const LOCAL_URL = DEV_BUILD \? process\.env\.EXPO_PUBLIC_SUPABASE_URL : undefined;/);

// Hosting: one page app, never framed, not indexed.
const vercel = JSON.parse(read('vercel.json'));
assert.equal(vercel.outputDirectory, 'dist');
// Every page is the app, but a missing bundle file is a 404, never the page cached for a year.
assert.deepEqual(vercel.rewrites, [{ source: '/((?!_expo/|assets/).*)', destination: '/index.html' }]);
const headers = Object.fromEntries(vercel.headers.find((rule) => rule.source === '/(.*)').headers.map((h) => [h.key, h.value]));
assert.equal(headers['X-Frame-Options'], 'DENY');
assert.match(headers['Content-Security-Policy'], /frame-ancestors 'none'/);
// Only the app's own scripts run, and it talks only to its own servers (the Anthropic key and the Fieldy sign-in live in this browser).
assert.match(headers['Content-Security-Policy'], /script-src 'self';/);
assert.match(headers['Content-Security-Policy'], /connect-src 'self' blob: data: https:\/\/ovfafffvcpaahktvlsdm\.supabase\.co wss:\/\/ovfafffvcpaahktvlsdm\.supabase\.co https:\/\/api\.fieldy\.ai/);
const keyField = read('src/lib/AiDraftKey.tsx');
assert.match(keyField, /secureTextEntry=\{!KEY_IN_BROWSER\}\s*autoComplete="off"/, 'the key field in a browser is never a password field');
assert.match(read('src/lib/web-share.ts'), /export async function copyForSure/, 'a copy that did not happen is never reported as copied');
assert.match(read('src/lib/FamilyAssessmentSheet.tsx'), /sent\.link && Platform\.OS === 'web'\) \{\s*setWebLink/, 'the family link is shown in the browser, copied on its own tap');
assert.equal(headers['Referrer-Policy'], 'no-referrer');
assert.match(headers['X-Robots-Tag'], /noindex/);
assert.equal(JSON.parse(read('app.json')).expo.web.output, 'single');

console.log('web app checks: ok');
