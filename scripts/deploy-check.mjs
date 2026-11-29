// Reads the output of `supabase migration list --linked` and decides whether
// the automated deploy (.github/workflows/deploy.yml, docs/DEPLOY.md) may
// apply the pending database changes on its own.
//
//   supabase migration list --linked | node scripts/deploy-check.mjs [--expect-none]
//
// It stops (exit 1) when a person has to look:
//   - the live database has a change this code does not have (someone
//     changed the database by hand, or the branch is behind);
//   - a change in the code that is NOT yet in the database is older than
//     the newest one that is. Applying it now would run it out of order,
//     over newer definitions.
// Otherwise it prints the changes waiting to be applied (exit 0). With
// --expect-none (after the push) anything still waiting is a failure.

/** One row per migration version: is it in the code, is it in the database. */
export function parseMigrationList(output) {
  const rows = [];
  for (const line of output.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 2) continue;
    const [local, remote] = cells;
    const isVersion = (value) => /^\d{14}$/.test(value);
    if (!isVersion(local) && !isVersion(remote)) continue;
    const version = isVersion(local) ? local : remote;
    rows.push({ version, local: isVersion(local), remote: isVersion(remote) });
  }
  return rows.sort((a, b) => a.version.localeCompare(b.version));
}

/** What the deploy may do with this history. */
export function deployPlan(rows) {
  if (!rows.length) return { ok: false, pending: [], problem: 'No migrations were listed: the database could not be read.' };
  const onlyInDatabase = rows.filter((row) => row.remote && !row.local).map((row) => row.version);
  if (onlyInDatabase.length) {
    return { ok: false, pending: [], problem: `The live database has changes this code does not have (${onlyInDatabase.join(', ')}). Nothing was applied.` };
  }
  const applied = rows.filter((row) => row.remote).map((row) => row.version);
  const newestApplied = applied.length ? applied[applied.length - 1] : '';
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

if (import.meta.url === `file://${process.argv[1]}`) await main();
