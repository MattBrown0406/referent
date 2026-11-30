# Automatic deploys

**Status: built 2026-11-28 (Matt). The two secrets exist and the two old
changes are recorded (both done 2026-11-28), so it is live from the moment
this file's workflow is on `main`.** Before this, every database change was pasted by hand in
the Supabase SQL editor and every Edge Function was deployed from a laptop.

## What happens now

1. A pull request is merged into `main`.
2. The **Quality** workflow runs on `main`: type check, every test, both
   bundles, the Edge Function tests, all migrations replayed on a clean
   database, and the database tests.
3. Only if Quality passes, the **Deploy** workflow
   (`.github/workflows/deploy.yml`) runs on exactly the commit that was
   tested:
   - it reads the live database's history and stops if a person must look
     first (see "When it stops");
   - it deploys every Edge Function, every time (so a deploy that stopped
     half-way, or a merge that did not itself touch a function, never
     leaves an old function live beside a new database);
   - it applies the database changes that are waiting, oldest first;
   - it checks that nothing is left waiting.

You control when things go live by controlling the merge. Nothing is
deployed for a pull request, a branch, a failed Quality run, or a commit
that is no longer the tip of `main` (re-running an old Quality run deploys
nothing; the run for the newest commit deploys). A manual run (Actions,
Deploy, Run workflow) deploys `main`'s tip, and only if Quality passed on
it. "Passed" means the Quality workflow's own run
(`.github/workflows/quality.yml`) for a push of that exact commit to `main`
finished with success, read from the Actions API. A check named `verify`
on the commit is not enough: any workflow, or a pull request's run, can
report one.

The repository is public, so the logs of these runs are public. They never
print a secret. The two secrets are handed only to the steps that run the
Supabase CLI against the project (connect, the two history checks, the
functions, the push; the functions step gets the access token only), never
to the whole job, the checkout, the tip check or the setup actions. The
first step sees only whether each secret is set. A migration that fails prints the database's error, which
can quote a value from the row that failed: keep that in mind when a
migration rewrites real data.

Functions go before the database on purpose: every function here is written
to run on the database as it was before its migration, and says so in its
feature doc.

**Not covered:** the web app, the center portal and the website on Vercel
(still deployed by hand), secrets of the Edge Functions (set in Supabase),
App Store builds, and anything in the Supabase dashboard (Auth settings,
storage buckets made by hand).

## One-time setup (Matt)

1. **Record two old changes** that are in effect in the live database but
   were never written into its history (checked 2026-11-28: both functions
   are there). Paste this once in the Supabase SQL editor:

   ```sql
   INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES
     ('20260916170000', 'fix_directory_platform_rpcs'),
     ('20260918230000', 'free_launch_period')
   ON CONFLICT (version) DO NOTHING;
   ```

   Without this the deploy stops and says these two are out of order. It
   never applies them by itself.
2. **Add two secrets** in GitHub: the `referent` repository, Settings,
   Secrets and variables, Actions, New repository secret.
   - `DEPLOY_TOKEN`: a Supabase personal access token from
     supabase.com/dashboard/account/tokens (name it "GitHub deploy").
   - `DATABASE_PASSWORD`: the database password of the project
     (Supabase, Database, Settings). Resetting it there is safe:
     the app does not use it.
   Never paste either into a chat, an issue or a file.
3. Run it once by hand to see it work: GitHub, Actions, Deploy, Run
   workflow (branch `main`). The summary lists what it applied.

## When it stops (and what to do)

The check is `scripts/deploy-check.mjs` (tests in
`scripts/deploy-check-test.mjs`).

| It says | Meaning | Do |
| --- | --- | --- |
| "Automatic deploys are not set up yet" | A secret is missing | Add the secrets above |
| "The live database has changes this code does not have" | Someone changed the database by hand and recorded it, or `main` is behind | Add the missing migration file to the repo, or find out who ran it |
| "older than the newest one already in the database but were never recorded" | A migration file is in the repo, the database history does not list it, and newer ones are already applied | Check whether its effect is in the live database. If yes, record it with one `INSERT` like step 1. If no, give the file a new, later timestamp in a pull request |
| A migration fails while applying | Its SQL failed on the live data | Every migration is one transaction, so nothing of it was applied. Fix it in a new pull request; the next merge tries again |
| "Still not applied after the push" | The push reported success but the history disagrees | Look at the run's log before merging anything else |

A deploy that stopped never leaves a half-applied migration: each file is
one `BEGIN` / `COMMIT`.

## Rules for migrations (unchanged, now enforced by CI on every pull request)

- One file per change in `supabase/migrations/`, named
  `<UTC timestamp>_<name>.sql`, later than every file already there.
- One `BEGIN` / `COMMIT`, safe to run twice.
- Never edit a migration that has been applied; add a new one.
- A pgTAP test in `supabase/tests/` for anything with rules.
- Functions keep working on the database from before their migration.

## Pasting by hand is over

Once the secrets are in, do not paste migrations in the SQL editor any
more: a pasted change that is recorded makes the next deploy stop ("the
live database has changes this code does not have") unless the same file is
in `main`, and one that is not recorded gets applied a second time.
