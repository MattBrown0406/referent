// The automated deploy's safety check (scripts/deploy-check.mjs, docs/DEPLOY.md).
// Run with: node scripts/deploy-check-test.mjs

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deployPlan, parseMigrationList } from './deploy-check.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
let checks = 0;
const check = (name, fn) => { try { fn(); checks += 1; } catch (error) { console.error(`FAILED: ${name}`); throw error; } };

const list = (rows) => [
  '',
  '   Local          | Remote         | Time (UTC)          ',
  '  ----------------|----------------|---------------------',
  ...rows.map(([local, remote]) => `   ${(local || '').padEnd(14)} | ${(remote || '').padEnd(14)} | 2026-11-01 00:00:00 `),
  '',
].join('\n');

check('the list is read row by row, headers and rules ignored', () => {
  const rows = parseMigrationList(list([['20260101000000', '20260101000000'], ['20260201000000', '']]));
  assert.deepEqual(rows, [
    { version: '20260101000000', local: true, remote: true },
    { version: '20260201000000', local: true, remote: false },
  ]);
  assert.deepEqual(parseMigrationList('Connecting to remote database...\nnothing here'), []);
});

check('the list is read in every form the CLI prints it', () => {
  const expected = [
    { version: '20260101000000', local: true, remote: true },
    { version: '20260201000000', local: true, remote: false },
    { version: '20260301000000', local: false, remote: true },
  ];
  // JSON: what the workflow asks for (--output-format json), and what CLI 2.110.0 prints by itself under CI.
  const json = JSON.stringify({ migrations: [
    { local: '20260101000000', remote: '20260101000000', time: '2026-01-01 00:00:00' },
    { local: '20260201000000', remote: '', time: '2026-02-01 00:00:00' },
    { local: '', remote: '20260301000000', time: '2026-03-01 00:00:00' },
  ], message: 'Migrations listed' });
  assert.deepEqual(parseMigrationList(json), expected);
  assert.deepEqual(parseMigrationList(`Connecting to remote database...\n${json}\n`), expected, 'a line before the JSON does not hide it');
  // A piped table: every cell in backticks (the form that the first version of this check could not read).
  const piped = [
    '| Local | Remote | Time (UTC) |',
    '|-|-|-|',
    '| `20260101000000` | `20260101000000` | `2026-01-01 00:00:00` |',
    '| `20260201000000` | `` | `2026-02-01 00:00:00` |',
    '| `` | `20260301000000` | `2026-03-01 00:00:00` |',
  ].join('\n');
  assert.deepEqual(parseMigrationList(piped), expected);
  // A terminal table.
  assert.deepEqual(parseMigrationList(list([['20260101000000', '20260101000000'], ['20260201000000', ''], ['', '20260301000000']])), expected);
  // Broken JSON is never read as "up to date".
  assert.deepEqual(parseMigrationList('{"migrations":[{"local":"2026'), []);
  assert.equal(deployPlan(parseMigrationList('{"migrations":[]}')).ok, false);
});

check('a history with nothing applied is not trusted', () => {
  const plan = deployPlan(parseMigrationList(list([['20260101000000', ''], ['20260201000000', '']])));
  assert.equal(plan.ok, false);
  assert.match(plan.problem, /no applied changes/);
});

check('newer changes waiting are applied', () => {
  const plan = deployPlan(parseMigrationList(list([['20260101000000', '20260101000000'], ['20260201000000', ''], ['20260301000000', '']])));
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.pending, ['20260201000000', '20260301000000']);
});

check('nothing waiting is fine', () => {
  const plan = deployPlan(parseMigrationList(list([['20260101000000', '20260101000000']])));
  assert.deepEqual([plan.ok, plan.pending], [true, []]);
});

check('a change only in the database stops the deploy', () => {
  const plan = deployPlan(parseMigrationList(list([['20260101000000', '20260101000000'], ['', '20260115000000'], ['20260201000000', '']])));
  assert.equal(plan.ok, false);
  assert.match(plan.problem, /20260115000000/);
  assert.deepEqual(plan.pending, [], 'nothing is offered for applying');
});

check('an old change never recorded stops the deploy (it would run out of order)', () => {
  const plan = deployPlan(parseMigrationList(list([['20260101000000', '20260101000000'], ['20260115000000', ''], ['20260201000000', '20260201000000'], ['20260301000000', '']])));
  assert.equal(plan.ok, false);
  assert.match(plan.problem, /20260115000000/);
  assert.match(plan.problem, /older than the newest/);
});

check('an unreadable list stops the deploy', () => {
  assert.equal(deployPlan([]).ok, false);
});

check('the workflow runs only after Quality passed on main, checks before and after, and never without its secrets', () => {
  const workflow = read('.github/workflows/deploy.yml');
  assert.match(workflow, /workflow_run:\s*\n\s*workflows: \[Quality\]\s*\n\s*types: \[completed\]\s*\n\s*branches: \[main\]/);
  assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'/);
  assert.match(workflow, /github\.event\.workflow_run\.event == 'push'/, 'never from a pull request run');
  assert.match(workflow, /cancel-in-progress: false/, 'a deploy under way is never cut off');
  assert.match(workflow, /ref: \$\{\{ github\.event\.workflow_run\.head_sha/, 'exactly the commit that was tested');
  assert.match(workflow, /supabase migration list --linked --output-format json > \/tmp\/before\.txt\s*\n\s*node scripts\/deploy-check\.mjs < \/tmp\/before\.txt/, 'the history is asked for in one explicit form');
  assert.match(workflow, /node scripts\/deploy-check\.mjs --expect-none < \/tmp\/after\.txt/);
  assert.ok(workflow.indexOf('deploy-check.mjs < /tmp/before.txt') > 0 && workflow.indexOf('deploy-check.mjs < /tmp/before.txt') < workflow.indexOf('supabase functions deploy') && workflow.indexOf('supabase functions deploy') < workflow.indexOf('supabase db push'), 'the check comes before anything is deployed or pushed');
  // Every function, every time: never skipped because this merge's own commit did not touch them.
  assert.doesNotMatch(workflow, /git diff --name-only HEAD\^1/, 'functions are not skipped by a diff of the last commit');
  assert.match(workflow, /for fn in \$FUNCTIONS; do\s*\n\s*supabase functions deploy "\$fn"/);
  // Only the tested tip of main.
  assert.match(workflow, /tip="\$\(git ls-remote origin refs\/heads\/main \| cut -f1\)"\s*\n\s*if \[ "\$sha" != "\$tip" \]; then\s*\n\s*echo "current=false"/, 'an older commit is never deployed');
  assert.match(workflow, /select\(\.name == "verify" and \.conclusion == "success"\)/, 'a manual run still needs Quality to have passed on that commit');
  const gated = workflow.split('- uses: actions/setup-node@')[1];
  assert.equal((gated.match(/if: steps\.setup\.outputs\.configured == 'true' && steps\.tip\.outputs\.current == 'true'/g) || []).length, (gated.match(/\n      - /g) || []).length + 1, 'every step after the tip check waits for it');
  assert.match(workflow, /configured=false/, 'without the secrets it does nothing and says so');
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.DEPLOY_TOKEN \}\}\s*\n\s*SUPABASE_DB_PASSWORD: \$\{\{ secrets\.DATABASE_PASSWORD \}\}/, 'the two repository secrets, under the names they were saved with');
  assert.doesNotMatch(workflow, /echo.*SUPABASE_(ACCESS_TOKEN|DB_PASSWORD)\b(?!.*secrets)/, 'no secret is printed');
});

check('every Edge Function in the repo is on the deploy list', () => {
  const workflow = read('.github/workflows/deploy.yml');
  const listed = /FUNCTIONS: >-\n((?:\s{10,}\S+\n)+)/.exec(workflow)?.[1].split('\n').map((line) => line.trim()).filter(Boolean) ?? [];
  const quality = read('.github/workflows/quality.yml');
  const typeChecked = [...quality.matchAll(/supabase\/functions\/([a-z-]+)\/index\.ts/g)].map((match) => match[1]);
  assert.ok(listed.length >= 10);
  assert.deepEqual([...listed].sort(), [...new Set(typeChecked)].sort(), 'the deploy list and the type-checked list are the same functions');
});

console.log(`deploy-check: ${checks} checks passed`);
