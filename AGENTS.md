## KOS Yachts: rules for this repository

- Work on branch `dev`. `main` is the live site: never commit to it, merge into it or push it by hand. It changes only by a release, `npm run release`, which moves `main` forward to what GitHub has on `dev`. Run one only when Aidan asks for a release in the conversation (`npm run release -- --check` shows what would go live and changes nothing).
- Before you commit, run `npm run check` (type check, lint, unit tests). All three must pass.
- Stage files by name. Never `git add -A` or `git add .`. Never force-push. Never push tags. Pull with `--rebase` before you push.
- This repository is public. Never write a key, password, database address or a customer's details into code, docs, tests or commit messages. Settings live in `.env.local`, which is not in git.
- A database change is a migration (`docs/SCHEMA.md` section 6). Never edit a migration that has been applied, and never run anything against the production database: a release applies its migrations there by itself.
- A release applies pending migrations to the live database a few minutes before the new code is live, so the code that is live has to work on the new tables. A migration therefore only adds (a table, a column, an index, a looser rule). Taking something away or renaming it is a later release, after the code that stopped using it is live (`docs/WORKING-TOGETHER.md`). Say so before you add a migration.
- For a local production build or start, set `VERCEL_ENV=preview`. Without it the app counts as production: it uses the live Stripe keys, sends real email and texts, and a Resend sync run from it pushes trial contacts into the live Resend lists.
- Format only the files you changed (`npx prettier --write <file>`). Never format the whole folder.
- When you change how something works, update the document that describes it. `docs/README.md` lists them.
- The full guide for people is `docs/WORKING-TOGETHER.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
