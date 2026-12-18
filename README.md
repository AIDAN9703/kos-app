# KOS Yachts

The website and back office of KOS Yachts, a yacht charter company: the public site
(search, boat pages, booking and paying), the guest's trips, and the admin, owner and
broker portals.

Next.js (App Router) and TypeScript, Postgres on Neon through Drizzle, Better Auth,
Stripe, Resend and Twilio, hosted on Vercel.

## Two branches

| Branch         | What it is                                                | Where it runs                                                                |
| -------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `redesign`     | The rebuilt app. **All new work goes here.**              | Every push rebuilds the dev site, `dev.kosyachts.com`, on the trial database |
| `clean-branch` | The app that is live today (the old code). Security fixes | Every push is a production deploy to `www.kosyachts.com`                     |

The rebuilt app replaces the live one in one planned night (`docs/APP-STATE.md`,
section 16). Until then the two branches are different apps on different database
shapes, so never merge one into the other by hand.

The names are leftovers. After that night they become `main` (the live site) and `dev`
(the shared work), in the order `docs/APP-STATE.md` 16.7 gives.

Vercel builds only these two branches (`git.deploymentEnabled` in `vercel.json`). That
is on purpose: the Vercel project's shared settings are production's, so a third
branch that did build would run on the live database. If a third branch needs a preview,
give it its own settings on Vercel first (APP-STATE 16.1). If the production branch is
ever renamed, add its new name to that list, or pushes to it stop deploying.

## Running it

Node 22 or newer, and npm.

```bash
npm ci
npm run dev
```

Settings live in `.env.local`, which is never in git. Get the trial settings from Aidan:
they point at the trial database, Stripe's test mode and the test inbox.

The dev site sits behind Vercel's sign-in, so you need to be a member of the Vercel team
to open it. In the app, sign in with a trial account.

To build or start a production build on your own machine, set `VERCEL_ENV=preview`
first. Without it the app picks the live Stripe keys and sends real email.

## Before you push

```bash
npm run check
```

It runs the type check, lint and the unit tests. GitHub runs the same three on every
push to `redesign` (`.github/workflows/checks.yml`).

- `npm run test:db` runs the database tests on a throwaway copy of the trial database.
  A full run takes about 80 minutes; the top of `test/db/setup.ts` says how to start
  one. Run it when you changed anything that reads or writes data.
- Format the files you changed (`npx prettier --write <file>`). Don't run
  `npm run format`: it rewrites hundreds of files nobody touched.
- This repository is public. No keys, passwords, database addresses or customer details
  in code, docs, tests or commit messages.
- Pull before you push (`git pull --rebase`), and keep each commit small enough to read.

## Changing the database

The tables are in `database/schema/` and the migrations in `database/migrations/`.
`docs/SCHEMA.md` section 6 has the rules for adding one. In short: change the schema,
generate the migration, read the SQL, apply it to the trial database, then run
`npm run db:schema-check`. Never edit a migration that has been applied anywhere.
Production is migrated only by the runbook.

## Where things are written down

`docs/README.md` lists every document and says which are current. Start with:

- `docs/WORKING-TOGETHER.md`: how two people work on this without tripping each other.
- `docs/APP-STATE.md`: how the app works today, and the go-live runbook (section 16).
- `docs/ARCHITECTURE.md`: how the code is laid out.
- `docs/SCHEMA.md`: every table.
- `docs/BUSINESS-RULES.md`: the rules the app is built on.
- `docs/BACKLOG.md`: what is left to do, in order.
- `AGENTS.md`: read by coding assistants. This Next.js version differs from older ones.
