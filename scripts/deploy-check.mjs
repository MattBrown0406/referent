// Reads the output of `supabase migration list --linked` and decides whether
// the automated deploy (.github/workflows/deploy.yml, docs/DEPLOY.md) may
// apply the pending database changes on its own.
//
//   supabase migration list --linked --output-format json | node scripts/deploy-check.mjs [--expect-none]
//
// It stops (exit 1) when a person has to look:
//   - the live database has a change this code does not have (someone
//     changed the database by hand, or the branch is behind);
//   - a change in the code that is NOT yet in the database is older than
//     the newest one that is. Applying it now would run it out of order,
//     over newer definitions;
//   - the list could not be read at all.
// Otherwise it prints the changes waiting to be applied (exit 0). With
// --expect-none (after the push) anything still waiting is a failure.
//
// The CLI prints this list three ways depending on where it runs: JSON
// (asked for with --output-format json, and by itself under CI), a table
// with each cell in backticks (piped), and a plain table (a terminal). All
// three are read; the workflow asks for JSON.

import { pathToFileURL } from 'node:url';

const VERSION = /\d{14}/;

function fromJson(output) {
  const start = output.indexOf('{');
  if (start < 0) return null;
  let parsed;
  try {
    parsed = JSON.parse(output.slice(start));
  } catch {
    return null;
  }
  if (!parsed || !Array.isArray(parsed.migrations)) return null;
  return parsed.migrations.map((row) => {
    const local = VERSION.exec(String(row?.local ?? ''))?.[0] ?? '';
    const remote = VERSION.exec(String(row?.remote ?? ''))?.[0] ?? '';
    return { version: local || remote, local: Boolean(local), remote: Boolean(remote) };
  }).filter((row) => row.version);
}

function fromTable(output) {
  const rows = [];
  for (const line of output.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    // A markdown table starts each line with a bar: drop that empty edge cell.
    // (A plain table does not, and there an empty first cell means "not in the code".)
    if (line.startsWith('|')) cells.shift();
    if (cells.length < 2) continue;
    // Each cell is exactly a version (bare or in backticks) or empty: never the time column.
    const version = (cell) => /^`?(\d{14})`?$/.exec(cell)?.[1] ?? '';
    const local = version(cells[0]);
    const remote = version(cells[1]);
    if (!local && !remote) continue;
    rows.push({ version: local || remote, local: Boolean(local), remote: Boolean(remote) });
  }
  return rows;
}

/** One row per migration version: is it in the code, is it in the database. */
export function parseMigrationList(output) {
  const rows = fromJson(output) ?? fromTable(output);
  return rows.sort((a, b) => a.version.localeCompare(b.version));
}

/** What the deploy may do with this history. */
export function deployPlan(rows) {
  if (!rows.length) return { ok: false, pending: [], problem: 'No migrations were listed: the database history could not be read. Nothing was applied.' };
  const onlyInDatabase = rows.filter((row) => row.remote && !row.local).map((row) => row.version);
  if (onlyInDatabase.length) {
    return { ok: false, pending: [], problem: `The live database has changes this code does not have (${onlyInDatabase.join(', ')}). Nothing was applied.` };
  }
  const applied = rows.filter((row) => row.remote).map((row) => row.version);
  if (!applied.length) {
    return { ok: false, pending: [], problem: 'The live database lists no applied changes at all: its history could not be read. Nothing was applied.' };
  }
  const newestApplied = applied[applied.length - 1];
  const pending = rows.filter((row) => row.local && !row.remote).map((row) => row.version);
  const outOfOrder = pending.filter((version) => version < newestApplied);
  if (outOfOrder.length) {
    return { ok: false, pending, problem: `These changes are older than the newest one already in the database (${newestApplied}) but were never recorded there: ${outOfOrder.join(', ')}. A person must check whether they are already in effect and record them (docs/DEPLOY.md). Nothing was applied.` };
  }
  return { ok: true, pending, problem: '' };
}

async function main() {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const expectNone = process.argv.includes('--expect-none');
  const plan = deployPlan(parseMigrationList(input));
  if (!plan.ok) {
    console.error(`::error::${plan.problem}`);
    process.exit(1);
  }
  if (expectNone && plan.pending.length) {
    console.error(`::error::Still not applied after the push: ${plan.pending.join(', ')}`);
    process.exit(1);
  }
  console.log(plan.pending.length ? `Database changes to apply: ${plan.pending.join(', ')}` : 'The database is up to date.');
}

// Run only as a script (never when a test imports it). Compared as URLs so a
// path with a space or other encoded character still matches.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
