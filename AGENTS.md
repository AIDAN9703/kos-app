## KOS Yachts: rules for this repository

- Work on branch `dev`. Never commit to, merge into or push `main`: it is the live site, and a push to it is a production deploy.
- Before you commit, run `npm run check` (type check, lint, unit tests). All three must pass.
- Stage files by name. Never `git add -A` or `git add .`. Never force-push. Never push tags. Pull with `--rebase` before you push.
- This repository is public. Never write a key, password, database address or a customer's details into code, docs, tests or commit messages. Settings live in `.env.local`, which is not in git.
- A database change is a migration (`docs/SCHEMA.md` section 6). Never edit a migration that has been applied, and never run anything against the production database.
- A push to `main` deploys by itself, and the production migration runner needs `main` checked out. So a change with a migration goes live in two steps: the migration file first, then, once Aidan has migrated the database, the code that needs it (`docs/WORKING-TOGETHER.md`). Say so before you add a migration.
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
