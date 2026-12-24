# Working on the app together

For Aidan and Luke, and for the coding assistants each of you works with. It covers the
rebuilt app on branch `dev`. `README.md` has the commands; this file has the habits.

## Three places

| Where               | What it shows              | How it changes                                                                                   |
| ------------------- | -------------------------- | ------------------------------------------------------------------------------------------------ |
| Your own machine    | Your work in progress      | As you edit (`npm run dev`)                                                                      |
| `dev.kosyachts.com` | What is on `dev` on GitHub | About two minutes after anyone pushes                                                            |
| `www.kosyachts.com` | The live site              | A pull request from `dev` into `main`, merged by Aidan (since the switch-over night, 2026-12-22) |

Your machine and the dev site use the same trial database: test trips and test guests,
Stripe's test mode, and no real email or texts. Nothing you do there reaches a real guest
or the live site, with one exception: photos and files you upload land beside the live
site's photos, so upload only test files. To pay for a test trip, use Stripe's test card `4242 4242 4242 4242`
with any future date and any CVC.

## The loop

1. `git pull --rebase`, so you start from the other person's latest work.
2. Make one change. Small is better than big.
3. `npm run check`. It runs the type check, lint and the tests, and takes about two
   minutes. All three must pass.
4. Commit only the files you changed, with a message that says what changed and why.
5. `git pull --rebase` again, then `git push`.
6. Look at it on `dev.kosyachts.com`. GitHub runs the same checks on every push and shows
   a green tick or a red cross next to the commit.

## The rules

- **One branch, `dev`.** No other branches on GitHub. Vercel builds only `dev`
  and `main`, on purpose (README, "Two branches").
- **Never push to `main`.** It is the live site, and a push to it is a production
  deploy. It changes by a pull request from `dev`, which Aidan merges.
- **Never force-push.** If your push is refused, the other person pushed first: pull with
  `--rebase`, run the check again, push.
- **Never push tags** (`git push --tags` or `--mirror`). A tag on your machine is your
  own bookkeeping; GitHub has none and should stay that way.
- **Say what you are taking before you start,** and say so again before a change that
  touches many files. Two people in the same file is where the conflicts come from.
- **The database: one person at a time.** Both machines and the dev site run on the same
  trial database, so a table change reaches everyone the moment it is applied. Say you
  are changing tables. The migration is applied by Aidan: the runner has to rule out
  production first, and the trial settings file can't (README, "Changing the database"). Its code is pushed in the same sitting. A migration
  without its code, or code without its migration, breaks the dev site for both of you.
- **A change with a migration goes live in two steps.** A push to `main` deploys by
  itself, and the production migration runner needs `main` checked out. Merged together,
  the new code would run on a database that doesn't have its columns yet.
  1. The migration file is a commit of its own on `dev`, with its journal entry and
     snapshot and nothing else, before the table files and the code. The database is
     migrated first, from a **local** `main` that has moved to a commit holding the file.
     Nothing is pushed yet: the runner looks at the branch name on this Mac, not at
     GitHub. Aidan applies it with `npm run db:migrate:prod`, at a quiet minute (the
     hourly and 15-minute jobs start at :00, :15, :30 and :45). If it stops with "deadlock
     detected" or a lock timeout, nothing was changed: run it again. The code that is live
     must run on the new tables, so a migration only adds.
  2. Once the database is migrated, `main` is pushed to the code that needs it.

  The live database is at 0107 (2026-12-22). 0108 (the offers), 0109 (the campaigns) and
  0110 (the social posts) wait for it. The commits aren't in one line, so this is the order that works:
  1. Make a Neon branch of production, as the way back.
  2. Local `main` moves to `2df9695d`, which holds all three files, and isn't pushed. A dry
     check `--through 0107_booking_source` says there is nothing to apply. Then, one at a
     time and with a look at the live site after each: `--through 0108_marketing_offers`,
     `--through 0109_marketing_campaigns`, `--through 0110_marketing_social_posts`. The live
     code works with all three.
  3. `git push origin df2441f3:main`: the offers' code. Wait for Vercel, check the pages.
  4. `git push origin dev:main`: the rest. Wait, check again.

  Afterwards local `main` catches up with `git merge --ff-only origin/main`. Never push
  `2df9695d` (so no plain `git push origin main` in between): step 3 would be refused.
  Never push the end of `dev` before 0110 is applied: the prices read a setting 0109 adds, so
  no boat could be priced or booked, and Marketing's calendar reads 0110's table.

  **Going back.** Once any trip has a promo code, go back to `df2441f3` and no further:
  the code before it doesn't know a trip can have a discount. Don't undo the three
  migrations. After a rollback in Vercel, turn automatic deploys on again there, or later
  pushes won't go live.
- **If the dev site is broken, the last person to push fixes it or undoes the change**
  (`git revert`) the same day.
- **This repository is public.** No keys, passwords or database addresses, and no real
  names with money next to them: customers, owners, what a person earns. Those go in the
  private notes, not here.

## Who decides

- **How the business runs** is Luke's: the rules, the words and the numbers.
  `BUSINESS-RULES.md` is his to sign off, and the app follows it.
- **How it is built, and the live site,** is Aidan's: deploys, the runbook, accounts and
  keys.
- When a change needs both (a rule that needs a new table, say), agree the rule first and
  write it into `BUSINESS-RULES.md`, then build it.

## With a coding assistant

- The assistant reads `AGENTS.md`, which carries the rules above. Don't remove them.
- Give it the business rule, not the code change: "the balance is due one day before the
  trip" tells it more than "change the 7 to a 1".
- Have it run `npm run check` before it commits, and stage files by name.
- Have it update the document that describes what it changed. `docs/README.md` says which
  file is which.
- Read what it did before you push. `git diff` shows every line.

## What to work on

`BACKLOG.md` opens with the road from here, in order. Take the next thing on it, or agree
a different one. Finished work comes off the list in the same commit.

## Setting up a second machine (once)

1. Access, all from Aidan: a collaborator on the GitHub repository, a member of the
   Vercel team (the dev site sits behind Vercel's sign-in), and the trial settings file.
2. `git clone` the repository. It opens on `dev`. `main` is the live site: never work
   there.
3. `npm ci`
4. Put the trial settings file in the folder as `.env.local`. It is sent privately and is
   never committed. On purpose, `npm run db:migrate:dev`, `npm run db:figures` and
   `npm run test:db` refuse to run with it: for now Aidan
   applies the migrations.
5. `npm run dev`, open `http://localhost:3000`, and sign in with a trial account
   (`docs/TRIAL-GUIDE.md` section 1 says how; Luke uses his password, not a code).

Two settings on GitHub keep the live site safe, both in place since 2026-12-18:
`dev` is the repository's default branch, so a new clone opens on the right code,
and `main` has a protection rule, so nobody pushes to the live site by accident.
