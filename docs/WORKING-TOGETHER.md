# Working on the app together

For Aidan and Luke, and for the coding assistants each of you works with. It covers the
rebuilt app on branch `dev`. `README.md` has the commands; this file has the habits.

## Three places

| Where               | What it shows              | How it changes                                                                                   |
| ------------------- | -------------------------- | ------------------------------------------------------------------------------------------------ |
| Your own machine    | Your work in progress      | As you edit (`npm run dev`)                                                                      |
| `dev.kosyachts.com` | What is on `dev` on GitHub | About two minutes after anyone pushes                                                            |
| `www.kosyachts.com` | The live site              | A release: `npm run release`, run by Aidan or by Claude when he asks ("Going live", below)          |

Your machine and the dev site use the same trial database: test trips and test guests,
Stripe's test mode, and no real email or texts. Nothing you do there reaches a real guest
or the live site. Photos and files you upload go to a `dev` folder of their own, but in the
same ImageKit account as the live site's, so upload only test files. To pay for a test
trip, use Stripe's test card `4242 4242 4242 4242` with any future date and any CVC.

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
- **Never push to `main` by hand.** It is the live site, and a push to it is a production
  deploy. It changes by a release (`npm run release`), which is Aidan's to ask for.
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
- **Going live is one step: `npm run release`** (since 2026-12-30). Look at the change on
  `dev.kosyachts.com` first. The release then:
  1. shows what goes live: each change on `dev` that `main` doesn't have, and any
     migration among them;
  2. waits until GitHub's checks passed and the dev site built for the newest commit, and
     stops if either failed;
  3. asks you to type `release` (Claude passes `--yes`, and only when Aidan asked for a
     release in words);
  4. moves `main` forward to `dev` on GitHub. No branch is switched and the folder
     doesn't have to be clean: only what is pushed to `dev` goes live;
  5. waits for the live build and says when `www.kosyachts.com` has it.

  `npm run release -- --check` does steps 1 and 2 and changes nothing.

- **A migration needs no step of its own.** The live build applies what is pending before
  the new code serves a page (`build:deploy` in `vercel.json`, `migrate.ts deploy`; only
  the production build of `main` does, the dev site's build changes nothing). If a
  migration fails, the build fails and the live site stays on the version before. So for
  a few minutes the code that is live runs on the new tables, and that makes one rule:
  **a migration only adds** (a table, a column, an index, a looser rule). Taking
  something away, renaming it or tightening it is a later release, after the code that
  stopped using it is live. The release lists such statements under "TAKES AWAY" before
  it asks. A row a migration adds can need the new code too: 0114's three regions came
  switched off.

  The way back for the database is Neon's own history, a day long: restore `production`
  to a minute before the release. Before a release with a big migration, make a Neon
  branch of production as well, as on 2026-12-30 (`pre-update-20261230`).

  By hand, for the rare case (a migration held back with `--through`, a repair):
  `npm run db:migrate:prod -- --confirm-prod=<prod host>` from a checkout of `main` that
  holds the file, at a quiet minute (the timed jobs start at :00, :15, :30 and :45). That
  is how 0108 to 0110 went live on 2026-12-23 and 0111 to 0114 on 2026-12-30, before the
  release applied them itself. The live database is at 0114.

  **Going back.** Once any trip has a promo code, go back to `df2441f3` and no further:
  the code before it doesn't know a trip can have a discount. Don't undo a migration.
  After a rollback in Vercel, turn automatic deploys on again there, or later pushes won't
  go live.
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
