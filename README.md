# KOS Yachts

The website and back office of KOS Yachts, a yacht charter company: the public site
(search, boat pages, booking and paying), the guest's trips, and the admin, owner and
broker portals.

Next.js (App Router) and TypeScript, Postgres on Neon through Drizzle, Better Auth,
Stripe, Resend and Twilio, hosted on Vercel.

## Two branches

| Branch | What it is                                             | Where it runs                                                                |
| ------ | ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `dev`  | Where all work lands. **All new work goes here.**      | Every push rebuilds the dev site, `dev.kosyachts.com`, on the trial database |
| `main` | The live site. It changes by `npm run release`         | Every push is a production deploy to `www.kosyachts.com`                     |

Since the switch-over night of 2026-12-22 both branches are the same app, the rebuilt
one, on the same database shape (`docs/APP-STATE.md`, section 16). The old app is gone
from `main`; it is still in the history before `b82d1fe8`.

Until 2026-12-18 `main` was called `clean-branch` and `dev` was called `redesign`.
Commit messages from before that day use the old names.

Vercel builds only these two branches (`git.deploymentEnabled` in `vercel.json`). That
is on purpose: the Vercel project's shared settings are production's, so a third
branch that did build would run on the live database. Both branches carry that
`vercel.json`, so a branch cut from either builds nothing. If a third branch needs a
preview, give it its own settings on Vercel first (APP-STATE 16.1), then add its name to
that list. A renamed production branch needs its new name in that list first, or pushes
to it stop deploying.

## Running it

Node 22 or newer, and npm.

```bash
npm ci
npm run dev
```

Settings live in `.env.local`, which is never in git. Get the trial settings from Aidan:
they point at the trial database, Stripe's test mode and the test inbox. Uploads are the
exception: they land beside the live site's photos, so upload only test files.

These names are read by the app and listed nowhere else (names only; values never go in
this repository): `TWILIO_ACCOUNT_SID`, `TWILIO_PHONE_NUMBER`,
`TWILIO_VERIFY_SERVICE_SID`, `IMAGEKIT_PRIVATE_KEY`, `NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY`,
`NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`,
`GOOGLE_PLACES_API_KEY`, `GOOGLE_PLACE_ID`, `RESEND_FROM_NAME`, `BUFFER_API_KEY`,
`BUFFER_ORGANIZATION_ID` (only when the key sees more than one Buffer organization),
`STRIPE_LIVE_WEBHOOK_SECRET` and `STRIPE_CONNECT_WEBHOOK_SECRET`. Never set
`NEXT_PUBLIC_IMAGEKIT_PRIVATE_KEY`: the app ignores it, because a name that starts
`NEXT_PUBLIC_` is one the browser may see.

The dev site sits behind Vercel's sign-in, so you need to be a member of the Vercel team
to open it. In the app, sign in with a trial account.

To build or start a production build on your own machine, set `VERCEL_ENV=preview`
first. Without it the app counts as production: it picks the live Stripe keys, sends real
email and texts, and a Resend sync run from it pushes trial contacts into the live Resend
lists.

## Before you push

```bash
npm run check
```

It runs the type check, lint and the unit tests. GitHub runs the same three on every
push to `dev` (`.github/workflows/checks.yml`).

- `npm run test:db` runs the database tests on a throwaway copy of the trial database.
  A full run takes about 80 minutes; the top of `test/db/setup.ts` says how to start
  one. Run it when you changed anything that reads or writes data. It needs the neon CLI
  signed in, and for now only Aidan's setup can run it: ask him.
- Format only the files you changed (`npx prettier --write <file>`). The command that
  formatted the whole folder was removed, because it rewrites hundreds of files nobody
  touched.
- This repository is public. No keys, passwords, database addresses or customer details
  in code, docs, tests or commit messages.
- Pull before you push (`git pull --rebase`), and keep each commit small enough to read.

## Changing the database

The tables are in `database/schema/` and the migrations in `database/migrations/`.
`docs/SCHEMA.md` section 6 has the rules for adding one. In short: change the schema,
generate the migration, read the SQL, apply it to the trial database, then run
`npm run db:schema-check`. Never edit a migration that has been applied anywhere.
Production is migrated by the release itself: the live build applies what is pending
before the new code is live (`docs/WORKING-TOGETHER.md`, "Going live"), so a migration
only adds. `npm run db:migrate:prod` from `main` stays for the rare by-hand case.

Applying a migration (`npm run db:migrate:dev`) and `npm run db:figures` check that
they are not on production before they run, and the trial settings file can't do that
check on purpose. So for now Aidan applies migrations;
on a second machine, ask him.

## Where things are written down

`docs/README.md` lists every document and says which are current. Start with:

- `docs/WORKING-TOGETHER.md`: how two people work on this without tripping each other.
- `docs/APP-STATE.md`: how the app works today, and the go-live runbook (section 16).
- `docs/ARCHITECTURE.md`: how the code is laid out.
- `docs/SCHEMA.md`: every table.
- `docs/BUSINESS-RULES.md`: the rules the app is built on.
- `docs/BACKLOG.md`: what is left to do, in order.
- `AGENTS.md`: read by coding assistants. This Next.js version differs from older ones.
