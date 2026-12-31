# KOS Yachts architecture

_Status: **Built (rebuild complete on branch dev, 2026-10-23)**. It began as the
DRAFT of 2026-10-22, which replaced the ON HOLD plan of 2026-10-21. It follows
`docs/BUSINESS-RULES.md` (with the defaults in its section 16), `docs/DATA-MODEL.md` and
`docs/GAP-ANALYSIS.md`. The exact tables, constraints and the data migration are in
`docs/SCHEMA.md`. Together the two files were the contract for the agents that built
the rebuild. They now describe what was built: where the build differed from the plan,
the text was changed to match the code, and section 11 lists the contract changes.
`docs/APP-STATE.md` says what the app does, in plain words. Production has run it since
the switch-over night (2026-12-22, SCHEMA §13)._

**How to read it**
- Sections 1–10 say how the code is built.
- Section 11 is the module contract: exact TypeScript signatures. Wave 2 starts by
  writing every one of them as a stub, so parallel agents build against it.
- Section 12 is the build plan, with exact file ownership.
- Section 13 lists risks and open questions. Each has the default the build uses.
- "Rule 8.1" means `docs/BUSINESS-RULES.md` rule 8.1. "SCHEMA §4" means
  `docs/SCHEMA.md` section 4.

**Where it runs**
- The folder `/Users/aidan/kos-app`, branch `dev`.
- Its `.env.local` `DATABASE_URL` is the Neon `dev` branch. That was checked on
  2026-10-22: its host differs from `PROD_DATABASE_URL`, which is also in that file. The
  runner's guard (12.1) exists because of that second line.
- Before the rebuild the dev branch held 5 bookings, 224 boats (223 under the house
  account) and 548 rates (544 with no owner net). So the migration was tested mostly on
  fixtures (SCHEMA §11), and on 2026-12-18 on copies of production (APP-STATE 16.1).
  Counted on the `dev` database on 2026-12-19: 229 boats, 223 of them under KOS fleet,
  and 12 trips.

---

## 0. The choices, in one table

| Choice | What it means | Why |
|---|---|---|
| **The trip is the core** | `customer`, `inquiry`, `trip`, `trip_boat`, `trip_line`, `trip_cost`, `event`, `payment` (keyed by trip), `refund`, `dispute`, `owner_payout` (keyed by trip boat), `busy_time`, `region`, `boat_rate`, settings, `broker` and `commission` | Today one `booking` row does five jobs |
| **Old ids are kept** | `trip_boat.id` = `booking.id`. `trip.id` = the group id, or the booking id. Inquiries, owner payouts, rates and events keep their ids. | Links, payouts and history carry over with no remapping |
| **Two old tables are renamed, not copied around** | `payment` → `legacy_payment`, `owner_payout` → `legacy_owner_payout`. The new tables take the real names. | One schema tree. Old code keeps compiling through 7 alias imports. |
| **New value lists are `text` + CHECK** | Typed from `shared/domain/values.ts`. No new pg enums. | No `ALTER TYPE … ADD VALUE` ordering trap, so the whole rebuild can run in one transaction |
| **The rebuild migrates in one transaction** | 0084–0087 carry a `-- kos:tx-group rebuild` header, and the runner applies a group as one transaction, checks included | Prod gets all of it or none of it |
| **Explicit transactions** | `runUseCase(useCase, input, actor)` opens one transaction. Write queries take `tx: Tx`. Effects (Stripe, email) run after COMMIT. | You can see what is inside a transaction. A write without `tx` doesn't compile. |
| **One home per business event** | A use case in `features/<area>/use-cases/`. Admins, guests, Stripe and cron all call the same one. | Stops the copies that drifted apart |
| **One money module** | `shared/money`: pure, integer cents, tested | Totals, paid, balance and owner shares are worked out in one place |
| **One calendar the database guards** | `busy_time` with one exclusion constraint. `busy_until = ends_at + turnaround` is stored, and every kind is padded. | Rules 10.1 and 10.2. `timestamptz + interval` isn't IMMUTABLE, so it can't be computed inside the constraint. |
| **One Stripe fulfill path** | The webhook, the trip page's return and the sweeper all call `fulfillCheckoutFlow`. Instant Book uses it too. | Rule 5, and GAP section 7 |
| **Messages are rows** | A `message` row per email or text, with a dedupe key. Failed sends are retried by a job. | Rule 14.4. No job sends twice. |
| **Every money action is an `event` row** | Written in the same transaction as the change | Rule 13.1 |
| **Corrections are new rows** | Refund kind `CORRECTION`. A voided Zelle payout is a new negative payout row. | DATA-MODEL: never edit what succeeded |
| **No two-factor sign-in** | Removed 2026-11-02. Its table and columns were dropped in 0094 (2026-11-04). | Rule 13.2: not required for anyone (Luke) |

---

## 1. Layers and folders

### 1.1 The layers

| Layer | Files | Does | May import | May not import |
|---|---|---|---|---|
| **Pure** | `shared/domain/**`, `shared/money/**`, `features/*/domain/**`, `features/messaging/templates/**` | Rules and math: data in, data out | other pure modules, `date-fns`, `date-fns-tz`, `zod`, `@/shared/lib/errors`, `@/shared/lib/auth/permissions` | the database, queries, use cases, doors, services, `server-only`, `react`, `next/*` |
| **Queries** | `features/*/queries/*.reads.ts`, `features/*/queries/*.writes.ts` | SQL. Reads take `q: Queryable`. Writes take `tx: Tx` and never open a transaction. | `@/database/schema`, types from `@/database/client`, pure modules, errors | use cases, doors, services, messaging, `@/shared/lib/use-case`, any value import of `@/database/client` |
| **Use cases** | `features/*/use-cases/*.ts`, `features/history/log.ts` | One business event, as `UseCase<I, O>` run inside `ctx.tx` | <ul><li>queries (any feature), pure modules</li><li>`@/shared/lib/use-case` (types, `trySavepoint`)</li><li>other use cases, `features/history/log`</li><li>flows and `features/messaging/*`, but only to pass to `ctx.after` as effects</li></ul> | `@/database/client`, schema, doors, actions, components, `react`, `next/*`, services, `features/*/stripe/*` |
| **Flows** | `features/*/use-cases/*.flow.ts`, `features/jobs/**` (not `jobs.data.ts`), `features/messaging/{send,alerts,recipients}.ts`, `features/inquiries/marketplace-email.ts`, `features/marketing/*.flow.ts`, `features/blog/*.flow.ts` | An event with an outside call between transactions (Stripe, Twilio, ImageKit, an LLM, Resend) | everything a use case may, plus `runUseCase`, `inTransaction`, `db` (reads only), `features/*/stripe/*`, `shared/lib/services/*`, kept services | schema, doors, actions, components |
| **Doors** | `features/**/*.data.ts`, `features/*/*-access.ts` | Who is asking (`assertCan`, a signature, `CRON_SECRET`), zod, then one use case or flow (writes), or reads, then a view model | `db` (reads only), reads, use-case barrels, flows, `runUseCase`, auth utils, actor, pure modules, `*.validation.ts`, `*.types.ts` | writes, schema, services, components |
| **UI** | `app/**`, `features/**/*.tsx`, `features/**/*.actions.ts`, `features/**/actions/**`, `features/**/hooks/**`, `features/**/components/**`, `shared/components/**`, `shared/admin/**`, `proxy.ts` | Pages call door reads. Client components call `"use server"` actions, which call doors. Routes call doors. | doors, actions, pure modules, `*.types.ts`, UI kits, pg enum value lists from `@/database/schema` | `@/database/client`, queries, use cases, flows, `@/shared/lib/use-case`, services, `features/*/stripe/*` |
| **Integrations** | `shared/lib/services/**`, `features/*/stripe/*`, `features/owner-payouts/stripe-connect.ts`, `features/marketing/resend-marketing.service.ts` | Stripe, Resend, Twilio and ImageKit clients and thin wrappers | npm SDKs, config, pure modules | `@/database/*`, queries, use cases, `@/shared/lib/use-case`, doors, actions, UI, kept services (which reach the database) |

**Who calls whom**
- UI → door → use case or flow → queries and pure rules.
- Reads skip the use-case layer: door → reads.
- A use case calls another use case with the **same** `ctx`. That's one transaction and
  one effects queue. A use case never opens a second transaction.
- A flow calls `runUseCase` once per transaction. Between them it calls Stripe.
- Kept CRUD areas (blog, add-on catalog, boat makes and models, media, users, profiles)
  keep their `*.service.ts` + `*.data.ts` style. A service there is their query layer.
  Wave 4 switched them from `@/database/db` to `@/database/client`. A kept service may
  open `inTransaction`, but never runs a use case (lint, 1.5).

### 1.2 Folders (final state)

```
database/
  client.ts                 pool, db, Db, Tx, Queryable                         (new)
  schema/{columns.ts, enums/**, tables/**, index.ts}
  types.ts                  row and enum types inferred from the schema
  migrations/               0000 to the latest + meta (the rebuild's own start at 0084)
  scripts/{migrate.ts, schema-sync.ts, set-super-admin.ts, clear-trial-test-data.ts,
           trip-figures.ts, migrate.rules.ts, target.rules.ts, set-super-admin.rules.ts
           (+ *.test.ts)}   `migrate.ts deploy` is the live build's own run (the
                            production build of main migrates before the new code is
                            live; scripts/release.ts at the top level puts dev live);
                            the switch-over's one-time scripts (rehearsal, fixtures, report,
                            checks, pre-rebuild and pre-drop fixes, after-rebuild,
                            cutover-stripe) were removed after the night of 2026-12-22;
                            they are in git history up to 4c18893d
shared/
  domain/                   values.ts, policy.ts, local-time.ts, zone.ts, when-words.ts, trip-dates.ts, period.ts, csv.ts, contact.ts, trip-ref.ts, event-types.ts, terms.ts   (pure, client-safe)
  money/                    types, cents, lines, rates, paid, cash, schedule, refunds, refund-split, owner, revenue, commission, receipt, trip-money, figures, company, margin, money-card, method-words (+ *.test.ts)
  lib/use-case.ts           Ctx, UseCase, runUseCase, inTransaction, trySavepoint            (server)
  lib/realtime.ts           getRealtime: Neon Realtime's sealing server, or null (7.1)       (server)
  lib/errors.ts             + SlotTakenError, StageError, RuleError, ConflictError, pg helpers
  lib/auth/                 auth.ts (+emailOTP), auth-client.ts, permissions.ts, actor.ts (new), session-user.ts, code-limit.ts, try-limit.ts
  lib/services/             stripe.service.ts, twilio.service.ts, resend.client.ts (new), email-transport.ts (new), imagekit-server.ts
features/
  customers/  inquiries/  trips/  payments/  availability/  owner-payouts/  history/
  messaging/  reports/    commissions/  jobs/                                        (new or rebuilt)
  people/  money/  settings/  pipeline/  crew/                                       (new in PORTALS waves 1–2; see 11.18)
  chat/                                                                              (messages on a trip, guest and team; 7.1, 11.19)
  offers/                                                                            (discount codes, 2026-12-23; 11.20)
  boats/  app-settings/  owner-accounts/                                             (kept, plus new queries/ and use-cases/)
  admin/  profile/  owner-dashboard/  owner-listing/  search/  boat-page/  marketing/
  users/  profiles/  auth/  blog/  add-ons/  boat-catalog/  media/  _marketing/   (kept, rewired)
Deleted in wave 4 (W4-1): features/bookings/**, features/booking-groups/**, the old payment,
  settlement, payout and availability services, shared/lib/utils/{ops-revenue,payment-display,pricing-utils}.ts,
  shared/lib/services/email.service.ts, database/db.ts, database/transaction.ts, @neondatabase/serverless
```

### 1.3 A feature folder

```
features/<area>/
  domain/*.ts                  pure rules (+ *.test.ts)
  queries/<thing>.reads.ts     SELECTs. First argument q: Queryable.
  queries/<thing>.writes.ts    INSERT, UPDATE, DELETE, row locks. First argument tx: Tx.
  use-cases/<event>.ts         export const <event>: UseCase<I, O>
  use-cases/<event>.flow.ts    export async function <event>Flow(input, actor): Promise<O>
  use-cases/index.ts           barrel: the use cases and flows that doors may call
  <screen>.data.ts             doors
  <screen>.actions.ts          "use server" wrappers that return ActionResponse
  <screen>.types.ts            view models (client-safe)
  <thing>.validation.ts        zod schemas
  components/**
```

### 1.4 Who writes which table

- The SQL that writes a table lives only in its owning feature's `*.writes.ts`.
- Any use case may call those write functions: `cancelTrip` calls
  `paymentWrites.cancelOpenCheckouts`, for example.
- Reads may join anything.

| Owner | Tables |
|---|---|
| customers | `customer` |
| inquiries | `inquiry`, `inbound_email.inquiry_id` |
| offers | `marketing.offer`, `marketing.offer_guest`, only through `features/offers/queries/offers.writes.ts`. `trip.offer_id` is the trips' (`updateTrip`, called by `claimOffer` and `removeOffer`), and so is `trip_line.offer_id` (`replacePricedLines`). `marketing_campaign.offer_id` is marketing's (`campaigns.writes.ts`). |
| marketing | `marketing_campaign` (`features/marketing/queries/campaigns.writes.ts`), `marketing.social_post` (`features/marketing/queries/social-posts.writes.ts`), `marketing.social_post_share` (`social-shares.writes.ts`), `marketing.idea` and `app_setting.brand_voice` (`studio.writes.ts`) |
| ai | `ai_use` (`features/ai/queries/ai-use.writes.ts`) |
| trips | `trip`, `trip_boat`, `trip_boat_crew`, `trip_line` (all kinds except `REFUND_CREDIT`), `trip_cost`, `legacy_quote_link` (only 0087 writes it; the app reads it) |
| payments | `payment`, `refund`, `dispute`, `trip_line` of kind `REFUND_CREDIT`, `stripe_event` |
| availability | `busy_time`, `boat_external_calendar`, `boat_external_calendar_event` |
| owner-payouts | `owner_payout`, the payout columns of `owner_account` |
| owner-accounts | `owner_account` (other columns), `owner_account_member`, `owner_account_invite`, `boat.owner_account_id` |
| history | `event` |
| messaging | `message` |
| chat | `chat_conversation`, `chat_message` |
| jobs | `job_run`, written only by `runJob` (section 8) and the Resend sync, which claims one so only one runs at a time |
| boats | `boat` (other columns), `boat_rate`, `boat_add_on` |
| app-settings | `app_setting` |
| settings | `region`, only through `features/settings/queries/regions.writes.ts` (Settings > Regions) |
| commissions | `broker`, `commission` |
| money | `trip_figures`, written only by `refreshTripFigures` (`features/money/queries/trip-figures.writes.ts`; section 2); `company_entry`, `company_recurring` |
| profiles | `captain_profile`, `crew_profile`: the status Stop being a captain or crew sets inside its use case (`features/profiles/queries/profiles.writes.ts`, `setJobStatus`, since 2026-11-06). Make a captain, Make crew and Captain details still write through the kept services (`captain-profile.service.ts`, `crew-profile.service.ts`) with `db`: lint keeps kept services off `*.writes.ts`. |
| shared/lib/auth (Better Auth) | `user`, `session`, `account`, `auth_verification`, `rate_limit`. One exception: the delete doors lock and delete a `user` row inside their transaction (`features/users/queries/logins.writes.ts`; its sessions and accounts cascade, as Better Auth's own delete leaves them) |

### 1.5 Lint (`eslint.config.mjs`)

This is the final config, after wave 4 and the cleanup that followed it. The file is the
source; this section says what it does. See `eslint.config.mjs` for the full rules.

**How the config works**
- **The rule.** `@typescript-eslint/no-restricted-imports`, with `allowTypeImports`, so a
  type-only import is always allowed. Core ESLint 9's `no-restricted-imports` rejects
  that option, so every block turns the core rule off. The plugin is loaded by
  `eslint-config-next/typescript`.
- **Overlaps.** Flat config doesn't merge a rule's options. The **last** block that
  matches a file wins. So the blocks run from broad to specific, and every layer block
  carries the whole ban list for that layer.
- **Relative paths.** A pattern matches the import as written. So each `@/…` pattern has
  a `**/…` twin, which catches the same file reached by a relative path
  (`./queries/trip.writes`).
- **`ban(groups, message, extra, paths)`** builds one layer's rules. A `!` pattern, last in
  the list, lets one module back in. `paths` bans single exports of a module.
- **Three syntax rules.** Together they keep `db.transaction` to `runUseCase` and
  `inTransaction` (2, rule 1).
  - `noDbTransaction`: no `db.transaction` (use `inTransaction`, which adds the
    `select 1` guard). Block 1 gives it to every file, and the infrastructure and
    kept-service blocks set it again.
  - `noDbWrites`: no `db.transaction`, `db.insert`, `db.update` or `db.delete`. For doors
    and flows.
  - Use cases and queries ban any `.transaction` member. A use case uses
    `trySavepoint`.

  Block 6 turns the rule off for `shared/lib/use-case.ts`, the one file in the app that
  opens a transaction, and for `database/scripts/trip-figures.ts`, which opens its own
  (tsx can't load the runner: it imports `server-only`). Infrastructure, kept services, doors and flows may import the database
  client, so these rules are what stop them opening a transaction. Every other layer
  bans the client import. `test/db/**` imports the client too, and no layer block covers
  it (nor `database/scripts/**`), so block 1's `noDbTransaction` is what covers them.

The two rules that §2 leans on, as the file has them:

```js
// 2, rule 1: only runUseCase and inTransaction call db.transaction.
const noDbTransaction = {
  "no-restricted-syntax": ["error", {
    selector: "MemberExpression[object.name='db'][property.name='transaction']",
    message: "Open a transaction with inTransaction (@/shared/lib/use-case): it adds the select 1 guard.",
  }],
};
// A kept service may open inTransaction, never run a use case.
{ files: KEPT_SERVICES, ignores: INTEGRATIONS,
  rules: ban([G.writes, G.useCases, G.doors, G.actions, G.services, G.messaging, G.components, G.legacy],
    msg.services, noDbTransaction,
    [{ name: "@/shared/lib/use-case", importNames: ["runUseCase"], message: msg.services, allowTypeImports: true }]) },
```

**The import groups**

| Group | What it covers |
|---|---|
| `client` | `@/database/client` |
| `schema` | `@/database/schema` and its files |
| `writes` | `features/*/queries/*.writes` |
| `queries` | `features/*/queries/*` |
| `useCases` | `features/*/use-cases` and its files |
| `runner` | `@/shared/lib/use-case` |
| `doors`, `actions` | `features/**/*.data`, `features/**/*.actions` |
| `services` | the integrations: `shared/lib/services/*`, `features/*/stripe/*`, `features/owner-payouts/stripe-connect`, `features/marketing/resend-marketing.service` |
| `keptServices` | the kept CRUD areas' query layer: `features/**/*.service`, `features/search/services/*` |
| `messaging` | `features/messaging/*` and its use cases |
| `components` | `features/**/components/*` |
| `ui` | `components`, plus `react`, `react-dom`, `next` and `next/*` |
| `legacy` | the deleted old model: `features/bookings/**`, `features/booking-groups/*`, the old payment, settlement, refund-allocation, stripe-event and payout services and doors, `features/availability/services/*`, `claim-guest-bookings.service`, `@/database/db`, `@/database/transaction`, `shared/lib/utils/{ops-revenue,payment-display,pricing-utils}`, `shared/lib/services/email.service` |

**The blocks, in order** (a later match wins)

| # | Files | Banned | Message |
|---|---|---|---|
| 1 | Every file | `legacy`, plus `noDbTransaction` (a later block may set a stricter syntax rule) | `legacy` |
| 2 | `features/**` and `shared/**`: the code no later block claims (types, validation, helpers, `shared/lib/**`) | `client`, `writes`, `useCases`, `runner`, `keptServices`, `services`, `legacy` | `helpers` |
| 3 | Tests in `features/**` and `shared/**` | `client`, `legacy` | `client` |
| 4 | UI: `app/**`, `features/**/*.tsx`, `*.actions.ts`, `actions/**`, `hooks/**`, `components/**`, `shared/components/**`, `shared/admin/**`, `proxy.ts` | `client`, `queries`, `useCases`, `runner`, `services`, `keptServices`, `legacy`. `@/database/schema` stays allowed: kept components read pg enum lists. | `ui` |
| 5 | Infrastructure: `features/messaging/*.ts`, `shared/lib/use-case.ts`, `shared/lib/auth/{actor,auth}.ts`, `database/client.ts` (actions keep block 4) | `doors`, `actions`, `ui`, `legacy`, plus `noDbTransaction` | `flows` |
| 6 | `shared/lib/use-case.ts`, `database/scripts/trip-figures.ts` | The syntax rule is off: the runner is the one place in the app that opens a transaction, and the figures script opens its own (section 2, rule 1) | — |
| 7 | Integrations: `features/*/stripe/**`, `features/owner-payouts/stripe-connect.ts`, `features/marketing/resend-marketing.service.ts`, `shared/lib/services/**` | `keptServices` (a kept service reaches the database), `client`, `schema`, `queries`, `useCases`, `runner`, `doors`, `actions`, `ui`, `legacy`. `keptServices`' `**/*.service` also matches the integrations named `*.service` (`stripe`, `twilio`, `resend-marketing`), so they're let back in, before the other groups. | `integrations` |
| 8 | Kept services: `features/**/*.service.ts`, `features/search/services/**` (integrations excluded) | `writes`, `useCases`, `doors`, `actions`, `services`, `messaging`, `components`, `legacy`, the `runUseCase` export, plus `noDbTransaction` | `services` |
| 9 | Doors: every `features/**/*.data.ts` and `features/*/*-access.ts` | `schema`, `writes`, `services`, `components`, `legacy`, plus `noDbWrites`. A door may use React's `cache()` and `next/headers`. No door is let back in to an integration: one that needs Stripe, Twilio or ImageKit calls a flow. | `doors` |
| 10 | Flows: `features/*/use-cases/*.flow.ts`, `features/jobs/**/*.ts` (not `jobs.data.ts`), `features/messaging/{send,alerts,recipients}.ts`, `features/inquiries/marketplace-email.ts`, `features/marketing/*.flow.ts`, `features/blog/*.flow.ts` | `schema`, `doors`, `actions`, `ui`, `legacy`, plus `noDbWrites` | `flows` |
| 11 | Use cases: `features/*/use-cases/*.ts` and `features/history/log.ts` (not flows, not jobs) | `client`, `schema`, `doors`, `actions`, `services`, `keptServices`, `ui`, `legacy`, and any `.transaction` | `useCases` |
| 12 | Queries: `features/*/queries/**` | `client`, `useCases`, `runner`, `doors`, `actions`, `services`, `keptServices`, `messaging`, `ui`, `legacy`, and any `.transaction` | `queries` |
| 13 | Pure: `shared/domain/**`, `shared/money/**`, `features/*/domain/**`, `features/messaging/templates/**` | `client`, `schema`, `queries`, `useCases`, `runner`, `doors`, `actions`, `services`, `keptServices`, `server-only`, `ui`, `legacy` | `pure` |
| 14 | Ignored: `.next/**`, `node_modules/**`, `public/**`, `coverage/**` (written by `npm test`) | — | — |

The one other rule: `@typescript-eslint/no-unused-vars` warns, and ignores rest siblings
and names that start with `_`.

**How it differs from the plan.** The plan's blocks covered only the new folders until
wave 4. The final file:
- has no `NEW_FEATURES` or `REBUILT` lists: the layer blocks cover every feature folder,
  and the door block every `*.data.ts`
- drops today's two core-rule blocks, and bans `legacy` in every file instead
- gives every file `noDbTransaction`, so `test/db/**` and the scripts can't open a
  transaction either (all but `trip-figures.ts`, block 6)
- adds the helper, test, integration and kept-service blocks
- lets no door back in to an integration. The three doors that made one outside call
  each now call a flow: the billing portal (`openBillingPortalFlow`), the texted sign-in
  code (`sendPhoneCodeFlow`, `verifyPhoneCodeFlow`, `completePhoneSignUpFlow`) and the
  image upload (`uploadImageFlow`)
- lets doors use React's `cache()` and `next/headers` (they ban `components`, not `ui`)
- adds the relative-path twins

---

## 2. Transactions

```ts
// shared/lib/use-case.ts
import "server-only";
import { sql } from "drizzle-orm";
import { db, type Tx } from "@/database/client";
import { refreshTripFigures } from "@/features/money/queries/trip-figures.writes";
import type { Actor } from "@/shared/lib/auth/actor";

export interface Ctx {
  readonly tx: Tx;
  readonly actor: Actor;
  readonly now: Date;
  /** Runs once, after COMMIT, in order. A failing effect is logged and never undoes the event. */
  after(effect: () => Promise<unknown>): void;
}
export type UseCase<I, O> = (ctx: Ctx, input: I) => Promise<O>;

/** One business event = one transaction. */
export async function runUseCase<I, O>(uc: UseCase<I, O>, input: I, actor: Actor, opts: { now?: Date } = {}): Promise<O> {
  const effects: Array<() => Promise<unknown>> = [];
  const now = opts.now ?? new Date();
  const result = await db.transaction(async (tx) => {
    const out = await uc({ tx, actor, now, after: (e) => void effects.push(e) }, input);
    // The guard: a swallowed query error fails here, not as a silent ROLLBACK at COMMIT. It also
    // names the trips this transaction locked or made (lockTrip and the column default stamp
    // figures_stale_at with the transaction's time); their figures are worked out after COMMIT.
    const found = await tx.execute<{ id: string }>(sql`select id from trip where figures_stale_at = now()`);
    return { out, marked: (found?.rows ?? []).map((r) => r.id) };
  });
  await refreshAfterCommit(result.marked);
  for (const effect of effects) {
    try { await effect(); } catch (error) { console.error("[after-commit]", error); }
  }
  return result.out;
}

/** Reports' copy of the money: its failure is logged and never undoes or fails the event. */
async function refreshAfterCommit(tripIds: string[]): Promise<void> {
  for (let i = 0; i < tripIds.length; i += 100) {
    try { await inTransaction((tx) => refreshTripFigures(tx, tripIds.slice(i, i + 100))); }
    catch (error) { console.error("[trip-figures]", error); }
  }
}

/**
 * A step that may fail without failing the event: a savepoint. It has its own effects queue,
 * handed to the event's only when the step succeeds: a failure undoes its writes, so its
 * effects go too.
 */
export async function trySavepoint<T>(ctx: Ctx, work: (sp: Ctx) => Promise<T>):
  Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  const effects: Array<() => Promise<unknown>> = [];
  let value: T;
  try { value = await ctx.tx.transaction((sp) => work({ ...ctx, tx: sp, after: (e) => void effects.push(e) })); }
  catch (error) { return { ok: false, error }; }
  for (const effect of effects) ctx.after(effect);
  return { ok: true, value };
}

/** Infrastructure writes with no actor (message claims, job runs, Stripe event claims). */
export function inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> { /* db.transaction + select 1 */ }
```

**A use case**

```ts
// features/payments/use-cases/record-manual-payment.ts
export const recordManualPayment: UseCase<RecordManualPaymentInput, { paymentId: string; reserve: ReserveOutcome }> =
  async (ctx, input) => {
    requireActorCan(ctx.actor, { payment: ["record-manual"] });
    const trip = await tripWrites.lockTrip(ctx.tx, input.tripId);           // 1. lock the trip first, always
    if (trip.hiddenUntilPaid) throw new StageError(trip.stage, trip.stage, "This trip is still in checkout.");
    const payment = await paymentWrites.insertManualPayment(ctx.tx, {      // 2. ON CONFLICT (idempotency_key) DO NOTHING
      ...input, recordedByUserId: actorFields(ctx.actor).actorUserId!, receivedAt: input.receivedAt });
    if (!payment.created) return { paymentId: payment.id, reserve: "unchanged" };
    await logEvent(ctx, { tripId: trip.id, type: EVENT_TYPES.PAYMENT_RECORDED, summary: `Payment recorded: ${formatCents(input.amountCents)} by ${input.method}`,
      after: { amountCents: input.amountCents, method: input.method, reference: input.reference }, data: { paymentId: payment.id } });
    const reserve = await reserveIfPaid(ctx, { tripId: trip.id, via: "manual_payment" });   // 3. same ctx: same transaction
    const sessions = await paymentWrites.cancelOpenCheckouts(ctx.tx, trip.id);              // the amount owed changed
    ctx.after(() => expireCheckoutSessionsFlow(sessions));                                  // 4. Stripe after COMMIT (a flow)
    ctx.after(() => sendReceiptFlow({ paymentId: payment.id }));
    ctx.after(() => maybeInviteGuestFlow({ tripId: trip.id }));                             // rule 2.2
    return { paymentId: payment.id, reserve };
  };
```

**A flow** (Stripe between two transactions)

```ts
// features/payments/use-cases/start-checkout.flow.ts
export async function startCheckoutFlow(input: { tripId: string; option: CheckoutOption; terms: TermsAgreed | null }, actor: GuestActor) {
  await refuseSpentCode(input.tripId, actor);                                // its own tx: a code used meanwhile comes off, and nothing opens (rule 4.9)
  await ensureStripeCustomerFlow({ tripId: input.tripId });                  // Stripe customer created once, stored by its own tx
  const prep = await runUseCase(prepareCheckout, input, actor);              // tx1: lock, hold, PENDING row
  await expireSessions(prep.expireSessionIds);                               // never throws
  await closeSameCodeCheckoutsFlow(prep);                                    // the guest's other checkouts with this code; one paid meanwhile refuses this one
  if (prep.reuseUrl) return { url: prep.reuseUrl };
  const session = await createCheckoutSession(prep);                         // Stripe, idempotencyKey checkout-<paymentId>
  await runUseCase(attachCheckoutSession, { paymentId: prep.paymentId, sessionId: session.id, url: session.url }, actor); // tx2
  return { url: session.url };
}
```

Use cases never import `features/*/stripe/*` or `shared/lib/services/*`. An outside call
they need goes into `ctx.after` as a flow (`expireCheckoutSessionsFlow`,
`splitGuestPaymentFlow`, `sendMessage`).

**The rules**
1. **Only `runUseCase` and `inTransaction` call `db.transaction`.** Both live in
   `shared/lib/use-case.ts`, and lint bans the call everywhere else (1.5): every file gets
   `noDbTransaction` (`test/db/**` and `database/scripts/**` included), doors and flows
   `noDbWrites`, and use cases and queries may not touch `.transaction` at all. A kept
   service may use `inTransaction`, but never `runUseCase`. One exception:
   `database/scripts/trip-figures.ts` opens its own transactions, one per page of trips,
   on its own pool, because tsx can't load the runner (`server-only`). It only calls
   `refreshTripFigures`, as the runner's drain does.
2. **Write queries take `tx: Tx`.** Drizzle's transaction type has `rollback()` and `Db`
   doesn't, so passing `db` to a write doesn't compile.
3. **Never `Promise.all` on one `tx`.** One connection runs one query at a time.
4. **Lock order.**
   1. `lockTrip` (`SELECT … FOR UPDATE`).
   2. The trip's `trip_boat` rows, in id order.
   3. Payments.
   4. Owner payouts.
   5. The trip's commission rows (`lockTripCommissions`, in id order), after their trip.
      `payCommissions` pays across trips, so it locks those trips first, in id order
      (PORTALS wave 5).
   6. `busy_time` rows are written in `boat_id` order.
   7. Captain checks take `pg_advisory_xact_lock(hashtext('captain:' || user_id))` after the
      trip lock; putting crew on a boat (`setCrew`, each person added, in id order) and
      Stop being crew take `'crew:' || user_id` the same way (`lockCrewMember`).

   This is what serializes every money event on a trip.

   **A discount code's offer** is locked between steps 2 and 3, and only when the code goes
   on a trip (`claimOffer`) or a checkout with it opens (`closeSameCodeCheckoutsFlow`, which
   then locks payments, in id order, and no trip). Its uses are counted in the next statement, so
   two people never both take the last one. A new booking claims before it writes `busy_time`. The lock is
   `FOR NO KEY UPDATE`, not `FOR UPDATE`: writing a code's line checks its foreign key with a
   `KEY SHARE` lock on the offer, and adding, swapping or moving a boat writes that line after
   the dates. With `FOR UPDATE`, that edit and a guest booking the same boat with the same
   code could each wait for the other.
5. **Outside calls happen after COMMIT, in `ctx.after`, or in a flow.**
   - The Stripe pattern: write our row `PENDING`, commit, call Stripe with an
     idempotency key made from our row id, then record the result in a second
     transaction.
   - `reconcileStripeFlow` (daily) settles anything left `PENDING`.
6. **Never catch a database error inside a transaction**, except with `trySavepoint`.
   As built, it's used where a step may fail without failing the event:
   - claiming busy time (`claimSlot`), so a clash (23P01) can be read back on a healthy
     transaction and turned into `SlotTakenError`
   - holding dates after money has landed: `reserveIfPaid`, and a bank debit's
     `PAYMENT_CLEARING` hold in `recordCheckoutPayment`
   - extending a checkout hold (`attachCheckoutSession`)
   - re-padding blocks after a boat's turnaround changes (`repadBoatBlocks`)
   - the batch jobs `completeEndedTrips` and `loseExpiredTrips`: one savepoint per
     trip, so one that fails is counted and left for the next run. Each batch is one
     transaction, so every trip's lock is held until it commits.
7. **`ctx.now` is the clock.** Use cases never call `new Date()`, so tests can pin time.
8. **The old style is gone.** `withTransaction`, `withSavepoint`, the AsyncLocalStorage
   proxy, `database/db.ts` and `database/transaction.ts` were deleted in wave 4.
   Better Auth keeps `transaction: true`. Its after-hooks run after commit and write
   through `runUseCase` (linking the customer) or `inTransaction` (the first sign-in,
   an infrastructure write with no actor).

**The trip's figures (`trip_figures`, 2026-11-18)**

Each trip's money as `shared/money` works it out (`figuresFor`: `moneyStanding`,
`tripEconomics` with no broker rate, `keptCents`, the fleet flag, when it sails) is kept
in `trip_figures`, one row per trip, so reports add trips up in SQL. It is a copy for
reports; the facts stay the record.
- **The stamp.** `lockTrip` sets `trip.figures_stale_at` to `now()` (the transaction's
  start) unless this transaction already did, so the stamp commits or rolls back with
  the money. A new trip is stamped by the column's default. A stamp made inside a failed
  `trySavepoint` is undone with it. Writers of a money input that don't take `lockTrip`
  stamp in the same transaction: `markFiguresStaleForBoat` (a boat's region changes; its
  closed trips with no region of their own take their zone from it), called by
  `updateBoatBookingSettings`, which locks the boat's open trips first, in id order, and
  gives them the region (`features/boats/use-cases/region-move.ts`),
  and `after-rebuild.ts`, which stamps every trip as its last statement (skipped, and
  said, before 0105 adds the column: its default stamps every trip).
- **The refresh.** `runUseCase`'s guard reads the trips stamped `now()`, and after
  COMMIT, before the effects, `refreshTripFigures` works them out again, 100 per
  transaction. It locks them in id order (`FOR NO KEY UPDATE SKIP LOCKED`, never
  waiting: a trip in use is refreshed by whoever holds it), writes only the rows that
  are missing or differ, and clears the stamp. Its failure is logged and never fails the
  event. `inTransaction` doesn't refresh: no app code calls `lockTrip` in one.
- **Catching up.** A trip can be left behind: a refresh skipped because the holder rolled
  back, the process dying after COMMIT, a trip that can't be worked out. The `tick` job's
  `trip-figures` step refreshes every trip that is behind (stamped, no row, or a
  `rules_version` older than `FIGURES_VERSION`), and `daily`'s `trip-figures-audit`
  compares every trip under its lock and fails when an unmarked one differed (section 8).
  Where no cron runs (the trial, a rehearsal, the cut-over), `npm run db:figures` does
  the same (`--all` audits, `--check` audits and rolls back).
- **When a rule changes.** A change to `shared/money` that alters a stored figure bumps
  `FIGURES_VERSION`; every older row then counts as behind until it's refreshed. No
  migration. `shared/money/figures.test.ts` checks a golden file against the version.
- **R1: the row reports, it never decides.** Nothing that sends, pays, refunds, releases or
  reminds reads `trip_figures`: those load the trip's facts under its lock. A candidate
  filter built on it for such a path also takes the trips that are behind, so a stale row
  can only add candidates (the balance reminders, `tripsNeedingWork("balance")`).
- **Reads.** Sums inner-join `trip_figures`, and every finance door returns how many
  trips are behind (`figuresBehind`), which the page prints. A per-trip list treats a
  trip with no row as not worked out yet, never as $0 (the Dashboard's Performance says
  how many trips are still being worked out). No read repairs a row.
- **What holds it.** `shared/lib/money-writes.test.ts` scans the source: the nine money
  tables are written only by the six write files, whose callers hold `lockTrip`;
  `trip_figures` has one writer; only `*.reads.ts` files import it; and no use case, job
  or flow imports a read of it (only the reads that never touch it, and
  `tripsNeedingWork`). Every DB test file ends by checking that each trip it made is
  unstamped and that a fresh refresh, rolled back, changes nothing (`test/db/setup.ts`).
  A test that writes a money table directly calls `refigure(tripId)`.
- **The gap.** A write that skips `lockTrip` and doesn't stamp (a hand edit in psql)
  leaves a wrong row with no flag until the daily audit, or until `db:figures -- --check`
  on the trial.

---

## 3. The money module (`shared/money`)

Pure and integer-only.
- `assertCents` throws on anything that isn't a safe integer.
- Rounding is half up, on integers.
- Nothing reads the clock: `today` (a region-local `LocalDate`) is passed in.
- Reports read a kept copy, `trip_figures` (section 2). `figuresFor` says what it holds,
  and a change here that alters a stored figure bumps `FIGURES_VERSION`.

Signatures are in 11.3. These are the rules:

| Figure | Rule |
|---|---|
| **Total** | Σ `trip_line.amount_cents`, refund credits included |
| **Fee base** | Σ `CHARTER`, `CLEANING`, `ADD_ON`, `OTHER`, `DISCOUNT`, floored at 0 (Luke #4: after the discount). `TAX` and `REFUND_CREDIT` are outside it. |
| **Service fee** | One `SERVICE_FEE` line = round(fee base × `trip.service_fee_bps` / 10000). It is rebuilt whenever priced lines change, and a refund credit never changes it. Marketplace trips (source `BOATSETTER`, `GETMYBOAT` or `BACH`) are priced with 0 bps. |
| **Received** | Σ `SUCCEEDED` payments − Σ `SUCCEEDED` refunds of kind `CORRECTION`. A payment entered by mistake and corrected was never received. |
| **Paid** | received − Σ `SUCCEEDED` refunds of kind `REFUND` − Σ `LOST` disputes. An open dispute still counts as paid (DATA-MODEL). Pending refunds don't count yet. |
| **Clearing** | Σ `PROCESSING` payments. It isn't paid yet. A balance it covers (`balanceIsClearing`) isn't overdue, and nobody is chased for it. |
| **Balance** | max(0, total − paid). It is 0 once the trip is `LOST` or `CANCELLED`. |
| **Refund due** | max(0, paid − total) for open and completed trips. This is the "overpaid" attention flag. |
| **Deposit** | min(total, round(total × `deposit_bps` / 10000)) |
| **Due date** | `trip.balance_due_on` (a staff override), else the first boat's start date in the region's time zone minus `balance_due_days` |
| **Needed to reserve** | The deposit before the due date, or the total from the due date on (rule 8.1). Nothing when the total is 0: a comped trip is reserved only by "pay later". |
| **Checkout options** | <ul><li>`QUOTED` before the due date: `DEPOSIT` (deposit − paid, if > 0) and `FULL` (total − paid)</li><li>`QUOTED` from the due date: `FULL` only</li><li>`RESERVED`, `CONFIRMED` and `COMPLETED`: `BALANCE` (total − paid), if > 0</li><li>`REQUESTED`, `LOST`, `CANCELLED`: none</li></ul> |
| **Payment status** | Checked in this order:<ol><li>received = 0 → `UNPAID`</li><li>paid ≤ 0 → `REFUNDED`</li><li>paid > total → `OVERPAID`</li><li>refunds of kind `REFUND` > 0 → `PARTLY_REFUNDED`</li><li>paid = total → `PAID`</li><li>paid ≥ deposit → `DEPOSIT_PAID`</li><li>otherwise `PARTLY_PAID`</li></ol> |
| **Refund credit suggestion** | clamp(refund − max(0, paid before − total before), 0, refund). Giving back money paid twice lowers nothing (rule 9.1). |
| **Owner shares at payment** | <ul><li>For each eligible boat: due = round(owner pay × min(1, paid ÷ total)) − covered.</li><li>If Σ due is more than this payment, the payment is split proportionally (largest remainder).</li><li>A transfer never exceeds its charge.</li></ul> |
| **Owner pay after cancelling or dropping (9.3, 7.5)** | Suggested as round(owner pay × kept ÷ total before credits). Staff confirm or change it. |
| **Payout hold** | Checked in this order:<ol><li>`DISPUTE_OPEN` (9.8)</li><li>`CANCELLED_AWAITING_DECISION`: the trip is `CANCELLED` and owner pay was set before `closed_at`</li><li>`DROPPED_AWAITING_DECISION`: the boat has `removed_at`, and owner pay was set before it</li><li>`REFUNDED_BEFORE_TRIP`: paid ≤ 0, the last refund came before the boat's end, and owner pay was set before that refund. This is phase 0's semantics.</li><li>`NOT_BOOKED`: `REQUESTED`, `QUOTED` or `LOST`</li></ol>"Set" means `trip_boat.owner_pay_set_at`. Saving owner pay again, even at the same amount, is a decision and lifts the hold. |
| **KOS keeps and KOS net (15.2, 15.3; PORTALS 2.2, 8.2)** | <ul><li>gross (what the guest pays): total; paid when `CANCELLED`; 0 when `LOST`</li><li>KOS keeps = gross − tax − Σ owner pay − Σ captain cost − Σ add-on `kos_cost_cents` − Σ `trip_cost`</li><li>commission = Σ commissions (not `CANCELLED`), each its frozen rate of its `basis` (`commissionBases`: the trip price, gross − tax, since 0099; KOS keeps on older rows); with none recorded, the assigned broker's rate of the trip price when the caller passes it (`commissionEstimated`)</li><li>KOS net = KOS keeps − commission − Σ Stripe fees</li></ul> |
| **Low margin (PORTALS 8.5)** | KOS keeps × 10000 < what the guest pays × `LOW_MARGIN_BPS` (800): under 8%, exactly 8% isn't |
| **Guest price from net (3.2)** | ceil(net × (100 + markup) / 100) to the next `price_rounding_cents`, in integers: `((net × (100 + m) + 100·r − 1) / (100·r)) × r` |
| **All-in "from" price (4.1)** | The cheapest active rate + the cleaning fee + the service fee on both |
| **Charter from rates** | <ul><li>An exact `HOUR` rate for the length → quantity 1.</li><li>Otherwise whole days with a `DAY` rate → quantity = days.</li><li>Otherwise whole weeks with a `WEEK` rate → quantity = weeks.</li><li>Otherwise none: staff price it by hand.</li></ul>Owner pay suggestion = the rate's net × quantity. A house boat has none. |

---

## 4. Stripe

### 4.1 Checkout, one at a time per trip
- **`prepareCheckout`** (one transaction):
  1. Lock the trip. Check the stage (`QUOTED`, `RESERVED`, `CONFIRMED` or `COMPLETED`) and
     that the option is among `checkoutOptions`. A trip whose guest hasn't agreed to the
     terms yet (`terms_accepted_at` null: one staff made) needs the trip page's tick
     (`TERMS_NOT_AGREED` without it) and records it (`recordTermsAccepted`, BUSINESS-RULES
     8.7); after that the page doesn't ask.
  2. If the trip isn't reserved yet, claim or extend `CHECKOUT_HOLD` with
     `holdTripDates`. A 23P01 becomes `SlotTakenError`: "These dates were just taken",
     and staff are alerted (6.6).
  3. Reuse an open `PENDING` payment for the same option and amount that has more than
     5 minutes left. Otherwise insert a new `PENDING` row, and return the old session
     ids so they can be expired after commit.
- **`createCheckoutSession`** (Stripe, after commit):
  - `mode: "payment"`, `customer` = `customer.stripe_customer_id` (created once, stored)
  - one line item, "KOS-1042 · Deposit (50%)", "· Balance" or "· Full payment", for the
    amount from the money module. The receipt itemizes.
  - `client_reference_id = trip.id`
  - `metadata` and `payment_intent_data.metadata` = `{ trip_id, payment_id, trip_ref }`
  - `payment_intent_data.description` = "KOS-1042 · {boat} · {date}"
  - `expires_at` = the later of the prepared expiry (now + `RULES.checkoutHoldMinutes`)
    and now + 31 minutes (`MIN_SESSION_MS` in `stripe/checkout.ts`: Stripe's 30-minute
    minimum plus a minute), in practice now + 31 minutes
  - `success_url` = `/profile/trips/{tripId}?paid={CHECKOUT_SESSION_ID}`,
    `cancel_url` = `/profile/trips/{tripId}`
  - `idempotencyKey` = `checkout-<paymentId>`
  - The payment methods come from `STRIPE_PAYMENT_METHOD_CONFIGURATION`, if set. That's a
    Stripe payment method configuration: card, Apple Pay and Google Pay. Affirm and
    Klarna are off in it (Luke #13), and US bank debit since 2026-12-26 (rule 8.3). If it
    isn't set, the Dashboard default applies. Quotes and Instant Book use the same configuration.
  - Which methods the page offers is Stripe's setting, so the code checks the answer:
    `createCheckoutSession` returns `slowMethods`, the session's `payment_method_types`
    that take days to clear (`SLOW_PAYMENT_METHODS`, by the name Stripe's settings
    show). `openNewSession` then alerts the team (`checkout_slow_method`, once a team
    day, `alertSlowMethods`). It never throws: the checkout opens either way.
- **`attachCheckoutSession`** (second transaction) stores the session id, its URL and
  `checkout_expires_at`.

### 4.2 One fulfill path
`fulfillCheckoutFlow(sessionOrId, source)` is called by:
- the webhook (`checkout.session.completed`, `checkout.session.async_payment_succeeded`)
- the trip page return (`?paid=`)
- the legacy `/bookings/payment-success?session_id=`
- the `expire-checkouts` sweeper

What it does:
1. **Outside any transaction.** Retrieve the session with
   `expand: ["payment_intent.latest_charge.balance_transaction"]`. Map it to
   `StripeFacts` (pure): outcome `paid`, `processing` or `failed`, intent, charge, fee,
   method (`CARD`, `BANK_DEBIT` or `BNPL`), and the Stripe method type.
2. **Find the payment** by `stripe_checkout_session_id`, else by `metadata.payment_id`.
   If none is found, it's an unknown session: alert the team with the amount and email,
   and return `{ kind: "unknown_session" }`.
3. **Session `expired`** → `expireCheckout`. **Session `open`** → `{ kind: "open" }`.
4. **`recordCheckoutPayment`** (one transaction):
   1. Lock the trip, then the payment.
   2. Already `SUCCEEDED` → return `already`. That keeps it idempotent: exactly one call
      records and announces.
   3. Outcome `processing` → state `PROCESSING`, method `BANK_DEBIT`. The busy row
      becomes `PAYMENT_CLEARING`, `hidden_until_paid` becomes false, and an event is
      written.
   4. Outcome `paid` → state `SUCCEEDED`, with `received_at`, the intent, charge,
      method, `stripe_method_type` and `stripe_fee_cents`. Then `reserveIfPaid` runs.
   5. **Real money is never refused.** It is recorded even on a `LOST` or `CANCELLED`
      trip, or when the date was taken. The problem is raised with an event and a team
      alert. Money that takes an open trip past its total (`refundDueCents > 0`, read
      with `moneyNow` after it's settled) adds "This trip is now paid more than its
      total. Refund the extra from the trip page." to the alert (KOS-1054).
5. **After commit**, only when this call made the change:
   - the receipt (`guest.payment_receipt`, or `guest.payment_clearing`)
   - a team alert
   - `splitGuestPaymentFlow` (paid only)
   - `syncRefundsFlow(intent)`, for refunds that arrived early

**`reserveIfPaid`** (trips use case) runs when stage is `REQUESTED` or `QUOTED`, and
either paid ≥ needed to reserve or pay later is set. Then:
1. Claim `TRIP` busy rows for every active boat, inside `trySavepoint`.
2. If the slot was taken, return `slot_taken`. The trip stays `QUOTED` and paid, and
   it is flagged and alerted.
3. Otherwise set stage `RESERVED` and `hidden_until_paid = false`, and write the event.
4. Check imported calendars. A clash is flagged, never refused.
5. `onTripReserved` (owner-answer-steps): every owner's boat with no answer is asked now
   (unless an ask is running or they said no), and owners who said yes, or whose ask is
   still running, get `owner.new_booking` (with `answerBy` for a running ask). Nothing is recorded on its own (since 2026-11-10, BUSINESS-RULES
   6.3): a KOS fleet boat waits on staff's call. Then `confirmIfReady`.

`confirmIfReady` (`trip-helpers.ts`) runs after whatever fills the last gap: a payment, the
owner's yes, assigning a captain, dropping a boat. It checks every captain first
(`captainClashesOnTrip`). One who is on another trip at the time keeps the trip `RESERVED`,
and the team gets `captain_clash` (`queueCaptainClashAlert`), once per boat and captain:
when it's reserved, and again when that's the only thing left. Until it's sorted out the
trip's next step is Change the captain, and the not-confirmed alert names it
(`captainClashTripBoatIds`).
Once that's sorted out on either trip, the tick confirms this one (`confirm-ready`,
section 8).

### 4.3 Failed and expired checkouts
- **`checkoutPaymentFailed`** (`async_payment_failed`):
  - The payment becomes `FAILED`.
  - If the trip is still `QUOTED`, its `PAYMENT_CLEARING` row is released (deleted).
  - The team is alerted, and the guest gets `guest.payment_failed` (try again from the
    trip page). With nothing left to pay (`balanceCents` 0 after the failure: the money
    came another way while it cleared) the guest is told there's nothing more to pay,
    and the alert ends "the guest wasn't asked to pay again". Both read the balance.
    With less left than what failed, the guest is asked for what's left.
- **`expireCheckout`** (`checkout.session.expired`, or the sweeper):
  - The `PENDING` payment becomes `CANCELLED`.
  - A hidden Instant Book trip with nothing paid or in flight is deleted
    (`deleteAbandonedInstantBook`).
  - Otherwise `revertCheckoutHold` sets `CHECKOUT_HOLD` back to `QUOTE_HOLD` if
    `expires_at` is still ahead, or deletes it.
  - The trip's history says a checkout closed unpaid ("Checkout closed without a payment:
    $1,150.00", `payment.checkout_expired`, `data.paymentId`), once per payment. Not when
    its Stripe session was never made, another checkout is still open, or the trip was
    deleted.
  - Stripe's event for a session whose payment we had already cancelled changes nothing.

### 4.4 Instant Book
`startInstantBookFlow`:
1. `createInstantBookTrip` (one transaction, guest actor):
   - checks: `checkBoatWindow` in guest mode, a rate for the length, owner net set for a
     non-house boat, imported calendars refuse
   - finds the customer (`customerForGuest`)
   - creates the trip: `QUOTED`, `booked_via = INSTANT_BOOK`, `hidden_until_paid = true`,
     with the guest's terms tick (`recordTermsAccepted`; request to book records it the
     same way)
   - claims the guest's code, if they sent one (`claimOffer`, 11.20)
   - prices it from rates, with owner pay from the net, and refuses the booking when the
     total isn't the one on the guest's screen (`expectedTotalCents`, `PRICE_CHANGED`;
     rule 4.9). Request to book does both the same way.
   - claims `CHECKOUT_HOLD`
   - inserts a `PENDING` payment for the chosen option
   - A taken slot fails the whole transaction (`SlotTakenError`), so nothing is left
     behind.
2. `ensureStripeCustomerFlow`, then Stripe, as in 4.1.
3. `attachCheckoutSession`.

It uses the same schedule (rule 8.2) and the same fulfill path. A hidden trip appears in
no list, report or calendar except as a busy time. Every list query filters
`hidden_until_paid = false`, and a DB test checks this.

### 4.5 Manual payments (staff)
`recordManualPayment` handles Zelle, cash, check, wire, marketplace payout or other:
- It needs `payment:record-manual`, and the form's `idempotency_key` stops a double
  click from recording twice.
- The guest gets the receipt.
- If the customer has no account, they get `guest.account_invite`: "see your trip:
  sign in with your email" (rule 2.2).
- While a bank payment is clearing on the trip (a `PROCESSING` payment), it throws the
  warning `PAYMENT_CLEARING` until `acknowledgeWarnings`: the guest has already paid, and
  the same money recorded again is a refund once it lands (KOS-1054). The trip page asks
  "Continue anyway" and sends it again. It's never refused: it may be other money.
- An amount above what's left to pay (`moneyNow` under the trip's lock) on an open trip
  with a price throws `PAYMENT_OVER_BALANCE` the same way: the form's figures may be old.
  Both warnings go in one list, so one "Continue anyway" answers both. A request whose
  `idempotencyKey` is already on one of the trip's payments is asked neither: it records
  nothing. A `LOST` or `CANCELLED` trip isn't asked about the amount (its balance is 0),
  only about a bank payment still clearing; its money is raised by the closed-trip alert
  instead.

A mistake is fixed with `correctPayment` (admin):
- It writes a refund row of kind `CORRECTION`, `SUCCEEDED`, for the full amount.
- The payment row itself is never edited.
- A `CORRECTION` doesn't count as "refunded" in the payment status or on receipts.

### 4.6 Refunds
- **In the app** (`refundPaymentFlow`, super admin, `payment:refund`):
  1. tx1 `prepareRefund`:
     - Lock the trip.
     - Check the amount ≤ refundable (the amount − live refunds and corrections).
     - Insert the refund: `PENDING` for Stripe, or `SUCCEEDED` for a manual method,
       where staff send the Zelle back themselves.
     - If staff chose a credit, insert the `REFUND_CREDIT` line. The default is the
       suggestion.
     - Write the event.
  2. Stripe `refunds.create({ payment_intent, amount, metadata: { refund_id, trip_id } },
     { idempotencyKey: "refund-<id>" })`.
  3. tx2 `recordRefundResult`: store the Stripe id and status. On failure the refund
     becomes `FAILED`, the credit line is deleted and the team is alerted.
- **From Stripe** (`syncRefundsFlow(intentId)` on `charge.refunded` and `refund.*`):
  1. List Stripe's refunds for the intent, outside the transaction.
  2. `applyRefundList` (one transaction, trip locked) upserts by `stripe_refund_id` or
     `metadata.refund_id`. Status only moves forward: `PENDING` → `SUCCEEDED` →
     `FAILED`/`CANCELLED`. So a stale list can't undo a newer one.
  3. A Dashboard refund arrives with `decided_by_user_id = null` and
     `needs_review = true`, and the suggested credit line is added. The team gets
     "decide whether this lowers the price".
  4. A refund that fails or is cancelled loses its credit line.
- **Refunds and the trip.** A refund never changes the stage, not even a full one
  (rule 9.2). A full refund on a trip that's still on alerts the team once.
- **The credit line is the decision.** "Does this refund lower the price?" is answered
  by the `REFUND_CREDIT` line with that `refund_id` (0 to the refund's amount).
  `classifyRefund` sets it and clears `needs_review`.

### 4.7 Disputes
`syncDispute` (on `charge.dispute.created`, `.updated` and `.closed`) upserts by
`stripe_dispute_id`.
- **Status.** `needs_response`, `under_review`, `warning_needs_response` and
  `warning_under_review` → `OPEN`. `won`, `warning_closed` and `prevented` → `WON`.
  `lost` → `LOST`.
- **Fields.** It records `evidence_due_at`, writes events, and after commit alerts the
  team with the deadline, on the team's clock with its zone named. An open dispute's alert
  carries the guest's terms acceptance ("Terms accepted": when, on the same clock, which
  terms, the address), or "Not recorded".
- **Evidence.** Nothing is sent to Stripe from the app: the team responds in the
  Dashboard. Stripe's evidence fields for it are `customer_purchase_ip`, the
  acceptance time in `uncategorized_text` (or the terms disclosure), and the
  `/terms-of-service` and `/cancellation-policy` pages, from `trip.terms_*`. Submitting
  evidence through the API (`stripe.disputes.update`) isn't built.
- **Payouts.** An open dispute holds the owner's waiting pay (9.8). A lost one is
  absorbed by KOS (Luke #14). Nothing is clawed back automatically.

### 4.8 Connect payouts (the engine, re-keyed to `trip_boat`)
The engine is moved from `features/owner-accounts/owner-payouts.service.ts` to
`features/owner-payouts/**`. These parts are kept as they are:
- split at payment: transfers with `source_transaction` = the charge, held as `HELD`
  rows, idempotency `owner-payout-<rowId>`
- the daily release: `payouts.create` on the connected account, idempotency
  `owner-release-<key>`, made up from KOS's balance when short
- reversals: idempotency `owner-reverse-<rowId>-<reversedSoFar>`. Two attempts worked out
  from the same recorded state share the key, so the second one replays the first (same
  amount) or is refused (a different amount). It never pulls back twice.
  `reverseTransfer` returns how much Stripe now says is reversed in all, which the caller
  records, so a replay is never counted twice. It returns null when Stripe refused or
  didn't answer, and the daily run tries again from fresh numbers.
- `settleStuckTransfers`, `retryReclaims`, `depositAlreadyMade`, `handleBankPayoutFailed`
  (moves `PAID` back to `HELD`, because the money is back in the owner's Stripe
  balance), `direct_deposit_since`, and the house account never being paid

What changes:
- **Re-keyed.** Every row is keyed by `trip_boat_id`. The owed amount is
  `trip_boat.owner_pay_cents`, and the holds come from `payoutHold` (section 3).
- **A row lock replaces the old guard.** The "insert only if uncovered" SQL is replaced
  by locking the `trip_boat` row inside a short transaction.
- **Gone.** `booking_ops.sent_to_owner_cents` (now derived) and `PAYOUTS_TRACKED_FROM`.
  History is in `OUTSIDE_APP` rows (0083).
- **Corrections are new rows.** A Zelle or `OUTSIDE_APP` payout entered by mistake is
  voided by a **new** row: negative amount, `voids_payout_id` set, status `PAID`, same
  method. The mistaken row is never edited or deleted.
- **After a decision.** `settleTripBoatPayoutFlow(tripBoatId)` runs after owner pay
  changes. It reverses held money above the new amount right away. A gap is made up by
  the daily run.
- **A boat changes owner (11.8).** `changeBoatOwner` (a sale) moves the upcoming open
  trip boats. `correctBoatOwner` (a correction) moves every trip boat. Both then call
  `reclaimFromPreviousOwnersFlow`. A moved trip boat loses its Release (`NO_RELEASE`), as
  a swap to another owner's boat does: the new owner waits for their own. Since it moves
  who is asked and paid, every move, a sale or a correction, needs `owner:move-boats`
  (admins and super admins; section 9).
- **Released by a super admin (B37, Batch 9, 0099).** `trip_boat.owner_pay_released_at`
  and `_by_user_id` record the Release (`releaseOwnerPay`). It stands while
  `owner_pay_set_at` isn't later (`standingRelease`), so any later decision on owner pay
  needs a new one. The daily run skips a line with no standing Release (no alert: Needs
  you and Money > To release list it) and makes nothing up from KOS's balance for it;
  reversals of money held above the pay still run (`retryReversals`). A line the run
  doesn't pay (`autoPaid` false: Zelle, or direct deposit set up again after the trip)
  still has what's held in the owner's Stripe balance released to their bank
  (`bankPartCents`, needing `bankApproved`); a Zelle line with nothing held is left to
  Mark sent.
- **Approved by a super admin (B39, 0099).** `owner_account.approved_zelle_contact`,
  `approved_stripe_account_id`, `approved_bank_last4`, `payout_approved_at` and
  `_by_user_id` are what a super admin approved last (`approvePayoutAccount`). A Zelle is
  approved while it equals the approved one; a bank while the Stripe account and its last
  four equal them (`zelleApproval`, `bankApproval`). Approve copies only what waits
  (`approvedSnapshot`), so a bank Stripe can't pay out to yet, which the super admin isn't
  shown, isn't approved with it. Nothing records who changed details
  apart from the event log (`owner_account.payout_details_changed`), and nothing is held
  pending: the details save at once, and payouts to them wait. A released line whose bank
  changed after the Release isn't sent, and the team hears why in the run's alert.

### 4.9 Webhook
- **The route.** `app/api/webhook/stripe/route.ts` → `handleStripeWebhook(body, signature)`
  (door). It verifies against all five secrets, as today, and checks `livemode` against
  the deployment.
- **`handleStripeEventFlow`.** It claims `stripe_event`, dispatches, then marks the event
  processed or failed. Throwing returns 500, so Stripe retries.

Subscriptions needed, live and test:

| Events | Handler |
|---|---|
| `checkout.session.completed`, `checkout.session.async_payment_succeeded` | `fulfillCheckoutFlow` |
| `checkout.session.async_payment_failed` | `checkoutPaymentFailed` |
| `checkout.session.expired` | `expireCheckout` |
| `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed` | `syncRefundsFlow` |
| `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed` | `syncDispute` |
| Connect: `account.updated`, `account.application.deauthorized`, `payout.failed` | the owner-payouts handlers |

### 4.10 Reconcile (daily `stripe-reconcile`)
It catches up on what the webhooks and the success page may have missed:
- backfill `stripe_fee_cents`, `stripe_charge_id` and `stripe_method_type` on Stripe
  payments, and correct `method` from Stripe's facts. These are Stripe-owned facts, the
  one allowed edit of a succeeded payment.
- `PROCESSING` payments older than 7 days: re-read them from Stripe
- `PENDING` refunds with no Stripe id: retry `refunds.create` with the same key
- disputes with `legacy:` ids: `disputes.list({ payment_intent })`
- open disputes: refresh their status
- stuck owner transfers

---

## 5. Availability

### 5.1 The calendar the database guards
`busy_time` has one row per busy period. Its exclusion constraint is
`EXCLUDE USING gist (boat_id WITH =, tstzrange(starts_at, busy_until, '[)') WITH &&)`
(SCHEMA §4).
- `busy_until` = `ends_at` + the boat's turnaround, written by the app, for **every**
  kind. Blocks are padded too (rule 10.1).
- Only the end is padded, so two rows never double the gap.
- Holds, payments clearing, trips and blocks all go through it, so the advisory locks
  of phase 0 go away.

**One row per trip boat, whose kind changes.** A trip can never clash with its own hold.

| Event | Stage after | Busy row for each active trip boat |
|---|---|---|
| Guest request, or a staff draft | `REQUESTED` | none |
| Quote sent | `QUOTED` | `QUOTE_HOLD`, `expires_at` = now + `quote_hold_hours` (staff can extend) |
| Guest opens checkout | `QUOTED` | `CHECKOUT_HOLD`, `expires_at` = greatest(`expires_at`, session expiry + 5 min). Re-inserted if it had lapsed. |
| Checkout expires | `QUOTED` | `QUOTE_HOLD` if `expires_at` is still ahead, else deleted |
| Bank debit submitted | `QUOTED` | `PAYMENT_CLEARING`, no expiry |
| Bank debit fails | `QUOTED` | deleted |
| Paid enough, or pay later | `RESERVED` | `TRIP` |
| Paid, but the date was taken | `QUOTED` | none. The trip is paid, not reserved, and flagged. |
| Every boat confirmed | `CONFIRMED` | `TRIP` |
| Boat or time changed | `RESERVED` (6.4) | Times rewritten in place. A boat swap moves the row through the composite FK (`ON UPDATE CASCADE`), and the constraint re-checks it. |
| Boat dropped | unchanged | that row deleted |
| Lost or cancelled | `LOST` / `CANCELLED` | rows deleted |
| Trip ended | `COMPLETED` | `TRIP` row kept until `busy_until` passes, so the turnaround after it stays guarded. Then the sweeper deletes it. |
| Instant Book checkout starts | `QUOTED`, hidden | `CHECKOUT_HOLD` |
| Instant Book checkout expires | trip deleted | deleted by cascade |
| Staff or owner block | — | `OWNER_USE`, `MAINTENANCE`, `WEATHER` or `BLOCK` |

### 5.2 Holds
- **One writer.** `holdTripDates(ctx, { tripId, kind, expiresAt, imports })` is the only
  code that writes trip busy rows. For each active trip boat, in `boat_id` order, it:
  1. deletes expired holds on that boat (`expires_at < ctx.now`)
  2. checks imported events, if asked
  3. upserts by `trip_boat_id`
  4. turns a 23P01 into `SlotTakenError` with the clashing rows read back
- **The others.** `releaseTripDates` deletes rows. `moveTripBoatBusy` rewrites times,
  boat and `busy_until`, keeping the kind. `revertCheckoutHold` is described in 4.3.
- **The sweeper.** `sweepExpiredHolds` runs every 15 minutes. It deletes expired holds
  (logging `trip.hold_expired`) and rows whose `busy_until < now`.
- **Abandoned Instant Book.** `expire-checkouts` asks Stripe about each stale hidden
  trip's session: complete → `fulfillCheckoutFlow`, otherwise `expireCheckout`.

### 5.3 Imported calendars
Imported events stay in `boat_external_calendar_event`. The hourly iCal import is kept;
it can safely re-run.

| Where | A clash with an imported event |
|---|---|
| Guest flows (Instant Book, request to book) | Refused: "Not available" |
| Staff flows (send quote, reschedule, add or swap a boat) | A warning (`RuleError`, code `IMPORTED_CLASH`, not hard). Staff resubmit with `acknowledgeWarnings: true`. Never refused (rule 10.2). |
| A payment landing | Flagged: an event and a team alert |
| After each sync | `flagImportClashes` alerts once per (event `uid`, start, trip boat). Event ids change on every re-sync, so they can't be the key. |

The import (`features/availability/ical.ts`) reads a time with no zone, or with a zone name
it can't make out, in the calendar's own zone (`X-WR-TIMEZONE`), else the boat's. An
all-day event covers whole local days on the boat's calendar.

### 5.4 Server checks (rules 3.5–3.7)
`checkBoatWindow` (pure) runs on every create, change, quote and Instant Book.

| Code | Guest | Staff |
|---|---|---|
| `BAD_RANGE`, `IN_PAST`, `INACTIVE`, `NO_REGION`, `REGION_MISMATCH`, `OVER_CAPACITY` ⚖️, `INSURANCE_EXPIRED` | hard | hard |
| `BELOW_MIN_HOURS`, `OUTSIDE_HOURS`, `INSIDE_NOTICE` | hard | warning |
| `NOT_INSTANT_BOOK`, `NO_RATE`, `NO_OWNER_NET` | hard (Instant Book only) | — |
| `IMPORTED_CLASH` | hard | warning |

For `BELOW_MIN_HOURS` and `OUTSIDE_HOURS`, a day is 24 hours or the same clock time the next
day, so a night the clocks change counts as one (`lastsHours`,
`features/trips/domain/booking-time.ts`).

### 5.5 Captains (rule 12.2)
`assignCaptain` runs under the captain's advisory lock.

| Check | Effect |
|---|---|
| The login holds the captain role and isn't deactivated (`NOT_A_CAPTAIN`, `CAPTAIN_DEACTIVATED`; added 2026-10-30) | hard |
| `captain_profile.status = ACTIVE` | hard |
| License expiry ≥ the trip's local date (the expiry is a calendar day, stored at 12:00 UTC so it reads the same day in every region) | hard |
| No overlapping trip boat in `RESERVED`, `CONFIRMED` or `QUOTED` | hard |
| `max_passengers` (when set) ≥ the guest count | warning |

The overlap is checked again when the trip is reserved and when it's confirmed
(`captainClashesOnTrip`, 4.2): it never refuses the money, and it stops the confirmation.

`setCrew` checks each person added: the crew role and not deactivated (`NOT_CREW`,
`CREW_DEACTIVATED`). The captain picker lists only logins `assignCaptain` accepts.

Make a captain asks for notes only (since 2026-11-06). The license (type, number and
expiry) is added in Captain details on their page, and the expiry check above is what
keeps a captain with none off a trip ("…license expiry isn't on file"); the picker says
"No license expiry on file". Stop being a captain or crew (`endJob`, section 9) takes them
off their upcoming trips, sets the profile `INACTIVE` and removes the role, so neither
`assignCaptain`, `setCrew` nor the pickers take them after.

### 5.6 Feeds and public availability
- **The export feed** (`/api/calendar/feed.ics`) carries busy times only, labelled
  "Busy" (rule 10.5). Each one ends at `busy_until` (the end plus the turnaround), so a
  platform reading the feed keeps the turnaround free too (rule 10.1). `getFeedBusy`
  returns `busyUntil` for that. Imported events are left out, so a feed never echoes a
  calendar back to where it came from.
- **Feed tokens.** They now include `boat.feed_token_version`, so staff can revoke a
  link by bumping it.
- **The boat page** reads `listBusyWindows`: live busy rows (to `busy_until`) and
  imported events (their end padded by the turnaround), merged into plain windows, with
  no names, kinds or notes.
- **Operating hours aren't busy time.** A charter of a day or more runs through the
  night, so the hours a boat is closed can't be windows. They limit when a trip may
  start and end instead. The boat page reads them from the boat
  (`getBoatCalendarFacts`) and greys out times outside them, and `checkBoatWindow`
  refuses them (`OUTSIDE_HOURS`).

---

## 6. The event log

- **One writer.** `logEvent(ctx, input)` fills the actor from `ctx`, writes in the same
  transaction, and returns the id.
- **Before and after.** Money and edit events carry `before`/`after` (lines, totals,
  owner pay) per rule 13.1.
- **What gets logged.** Every money action:
  - price changes
  - owner pay set
  - payments: received, clearing, failed, recorded, corrected, and a checkout closed unpaid
  - refunds: issued, synced, credit changed
  - disputes
  - payouts: split, made up, released, recorded, voided, reversed, failed
  - pay later and its reason
  - a discount, and whether the team gave it or it was kept
  - settings changes (a region added, changed, or turned on or off among them) and role
    changes
- **Also logged:** stage changes, edits, notes, contact logs, holds, alerts, a trip whose
  region changed with its boat (`trip.details_changed`, `data.boatId`), and a
  guest's broker (`customer.broker_set`, before and after). Since 2026-11-06: a broker
  added through Add person > Broker (`user.roles_changed` and a `broker.changed` "Broker
  added at 10%", both on their login), a broker record deactivated or reactivated
  (`broker.changed`, on the admin who did it, with `data.brokerId`), and Stop being a
  captain or crew (`user.roles_changed` "removed Captain", plus each trip's own captain
  or crew line). Since 2026-11-18: other income and overhead added, removed or changed
  (`company.entry_added`, `company.entry_voided`, `company.recurring_changed`), each on
  the super admin who did it. Since 2026-12-22: a campaign sent, scheduled, its schedule
  cancelled, or a draft deleted (`campaign.sent`, `campaign.scheduled`,
  `campaign.unscheduled`, `campaign.deleted`), each on the staff member who did it
  (`subject_user_id`; campaigns have no event column), with `data.campaignId` and
  `data.name`. A send Resend didn't answer is still logged, with `resendAnswered: false`.
  The campaign page's "Sent by" reads the latest send or schedule (`campaignSender`); the
  hourly job's own status changes aren't logged, but for one Resend sent to nobody
  (`campaign.failed`, on whoever sent it, with `data.due`: `listCampaigns` and
  `getCampaign` read it into `failedSend`). No timeline lists them, and
  `EVENT_NEEDS` gives them no money. Like any event on a login, they stop it being
  deleted. Since 2026-12-23: an offer made (`offer.created`), or changed, turned off or
  on, or deleted (`offer.changed`), the same way: on the staff member who did it, with
  `data.offerId` and `data.code`, never KOS's margin or a guest's name. A code put on or
  taken off a trip is in that trip's `trip.priced` (`data.offer`), or a
  `trip.details_changed` while it has no price. Also since 2026-12-23, for the Mailing
  list: people added (`marketing.people_added`: one line per batch of a file on the staff
  member, with the list and how many; on the person when added by hand), the list
  downloaded (`marketing.list_exported`: on the staff member, the filters and how many),
  someone who said yes again put back on Resend's list by the sync
  (`marketing.resubscribed`, so the same yes never lifts a later unsubscribe), and a
  guest's record joined with the list's record of them (`customer.list_record_joined`).
  The two on a staff member never hold an address. The welcome email turned on or off, or
  its offer or content changed (`marketing.welcome_changed`), is on the staff member too, with
  the code, or with the old words and the new, and so is a changed brand voice
  (`marketing.voice_changed`), with the voice before and after.
- **Deletes** (`person.deleted`, since 2026-11-06). Deleting a guest record, a login or
  a broker record with no login writes one event on whoever did it (`subject_user_id`
  is the admin; `data` holds the kind, the ids and the name, never an email or phone).
  It can't go on the deleted record: its own events go with it (`event.customer_id` and
  `subject_user_id` cascade) and `event_has_subject` needs a subject that stays. No
  timeline shows it yet: `listTimeline({ subjectUserId })` reads only a login's own
  access and details types (`LOGIN_EVENT_TYPES`).
- **Type names.** They live in `shared/domain/event-types.ts`. Migrated `booking.*`
  types render through their `summary`, and so do the older types nothing writes any
  more: who brought a trip in, from before 0095, which brokers never see.
- **Updates in the trip's messages** (since 2026-11-07). `logEvent` hands every event to
  `postTripUpdate` (features/chat), in the same transaction and at the event's time: the
  few the guest should hear about post a line into the trip's messages (7.1, the one
  mapping in `domain/trip-updates.ts`). The event stays the record; the line is what the
  guest reads.
- **The timeline.** `listTimeline` merges `event` and `message` rows for a trip, an
  inquiry, a customer or an owner, by time (rule 14.4). A broker has no subject column:
  their edits are `broker.changed` events carrying `data.brokerId` (on their login, or on
  the admin who made them), and `listTimeline({ brokerId })` reads those. The person page
  merges them into its timeline.

---

## 7. Messaging

- **The gate.** `features/messaging/send.ts` is the only place mail and texts leave from,
  test copies of the automated emails apart (Settings > Automated emails,
  `features/messaging/test-copy.flow.ts`). A test copy is made of sample details, has no
  message row and starts its subject with "[Test]". Off the live site it goes only where
  team email may, or to an `@resend.dev` address, and is refused for any other.

**Sending: `sendMessage(m: OutgoingMessage)`**. It is called from `ctx.after` or a job
and never throws.
1. **Claim the row.**
   - The claim:
     ```sql
     INSERT INTO message … ON CONFLICT (dedupe_key) DO UPDATE
       SET attempts = message.attempts + 1, status = 'SENDING', updated_at = now()
       WHERE message.status = 'FAILED' OR (message.status = 'SENDING' AND message.updated_at < now() - interval '10 minutes')
       RETURNING id
     ```
   - No row back means it's already sent or in flight.
   - The row stores the template `data`, so a retry re-renders it.
2. **Check consent.**
   - A text needs `customer.sms_consent_at` and no `sms_opted_out_at` (rule 14.1).
   - A marketing email sent through here is held back only by an unsubscribe
     (`consentSkipReason`, rule 14.2, since 2026-12-23). Who else is left out is for whoever
     picks the people, with `mailableSql` (11.14). `guest.welcome` is the only one: campaigns
     are Resend broadcasts.
   - Since 2026-12-22 (`requiredConsent`, `deliver.ts`), a text to a guest or an owner
     always needs the text agreement and no STOP, whatever `requireConsent` says. A text to
     crew or the team is checked as before. Offers by text (rule 14.9, 2026-12-24) ask for
     `sms_marketing`: the yes from its own box, for the number they have now, and no STOP.
     Trip agreement and marketing email don't count for it, and it is skipped anywhere but
     the live site, `ALLOW_REAL_SMS=1` included.
   - Otherwise the row becomes `SKIPPED` with the reason.
3. **Render.** `renderEmail` and `renderSms` are pure.
4. **Deliver.**
   - Email goes through `email-transport.ts` (Resend, `idempotencyKey` = message id). A
     template that gives `oneClickUnsubscribe` goes as marketing mail: the campaigns' sender
     and reply address, and the `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
   - Texts go through `twilio.service.sendSms`, which adds "Reply STOP to opt out"
     (`shared/domain/sms.ts`). It says whether Twilio took it, refused it, may have taken it
     (no answer), or the number can't get texts. One Twilio may have taken is never sent
     again. On the live site each asks for a status callback (`textStatusUrl`).
5. **Mark** `SENT` (with the provider id), `SKIPPED` or `FAILED` (with the error).

**Retries and the auth exception**
- The `retry-messages` job re-sends `FAILED` rows with `attempts < 5`, and stale
  `SENDING` rows.
- Auth emails (the codes: sign in, confirm, change email; the password emails) go through `sendNow`. It
  writes a message row but sends synchronously and has no dedupe.

**Safety outside production** (`resolveDelivery`, one rule for everything)
- `VERCEL_ENV !== "production"`, or `NODE_ENV` locally, counts as "not production".
- **Guest and owner email.** It goes to `delivered@resend.dev` unless
  `ALLOW_REAL_EMAIL=1`. `message.redirected_to` records the swap.
- **Team email.** It goes as it is only to `ADMIN_ALERT_EMAIL`'s addresses; any other
  team address (an assignee, a super admin's access alert) goes to the test inbox. It
  never falls back to the company inbox.
- **Texts.** They go out only in production or with `ALLOW_REAL_SMS=1`. Otherwise they
  are logged and marked `SKIPPED`.
- **Texted sign-in codes** (Twilio Verify) follow the same test, in
  `shared/lib/services/twilio.service.ts`. Outside production, without
  `ALLOW_REAL_SMS=1`, no code is sent or checked, and the sign-in page says to use email.
- This replaced the old email service's gate and `mailIsLive` in the old payout service.
  `twilio.service.ts` keeps its own test as well, which is the one Verify's codes pass
  through, since they never go through `sendMessage`.

**Team alerts.** `alertTeam(a)` sends one email to the trip's or inquiry's staff owner
plus `ADMIN_ALERT_EMAIL`, never to whoever made it (`madeBy`). A staff owner who is a
broker and not an admin gets only the kinds in `BROKER_ALERTS` (a lead or request to
answer, a late balance). A trip a broker adds alerts the team (`broker_trip`, "New trip
from {broker}"); a lead they add is the team's `new_inquiry`, with an Added by line.
With a `dedupeKey`, it sends once.
Team alerts carry no amounts (staff roles spec 11): whoever gets one, the figures are on
the page it links to. `alertTeam` and the `team.alert` template both pass the alert
through `withoutAmounts` (`features/messaging/alert-figures.ts`): a line that is only a
figure goes, an amount inside a sentence (a guest's message) reads "an amount", and the
mail ends with where to look ("Open the trip to see the figures.", from `figures`: trip,
lead, boat, owner or admin). The callers send no amount lines in the first place; the
template's pass also cleans an older stored alert when it is sent again.

**Access alerts (2026-12-22, BUSINESS-RULES 13.14).** After any change to a staff or
broker login's access, `alertAccessChange(change)` (`features/messaging/access-alerts.ts`)
emails every super admin. It isn't `alertTeam`: no assignee, no `ADMIN_ALERT_EMAIL`, and
the one who made the change is told too.
- **Who:** `superAdminEmails` (`features/messaging/queries/messages.reads.ts`: logins
  whose roles hold `team:manage`, not banned, lowercased, read after the change), and
  only those: `accessAlertRecipients` (`recipients.ts`) never adds the login changed, so
  a super admin taken off or deactivated isn't told who did it. On an email change, the
  old address is `oldAddress` and gets its own copy, never both, only when it was
  confirmed (`oldEmailConfirmed`, from the login's `emailVerified`).
- **What:** `team.alert` messages, kind `access_changed`, words built in
  `features/messaging/access-change.ts`: `accessAlert` (subject "Access change: …", who
  did it, to whom, `accessWords` before → after, the time on `TEAM_TIMEZONE`, a link to
  `ADMIN_MEMBERS_HREF`) and `oldAddressAlert` (the new address, who and when, call KOS
  Yachts at `KOS_CONTACT_PHONE`, no link, and `eyebrow: "KOS Yachts"`: `TeamAlert.eyebrow`
  replaces the team layout's "KOS admin" over the heading, as it may reach a broker). No
  amounts. `needsAccessAlert` sends nothing
  for a login that's neither staff nor broker before or after, a level or Broker saved
  again, or an email saved in other capitals.
- **How:** through `sendMessage` as team mail (`audience: "team"`), so `resolveDelivery`
  applies: off production a super admin's address not in `ADMIN_ALERT_EMAIL` goes to the
  test inbox. Each row is keyed `team:access_changed:<login id>:<uuid>:to:<address>`, so
  every change is its own email. It never throws.
- **Callers:** `features/users/user.data.ts` (`tellSuperAdmins`, after the save:
  `inviteToTeam`, `setTeamAccess`, `setBrokerAccess`, `withdrawTeamInvite`,
  `updateUserDetails` on an email change, `setUserDeactivated`, `deleteUser`) and
  `addBroker` (`features/commissions/brokers.data.ts`), and `deleteGuest`
  (`features/customers/customers.data.ts`), whose Delete can take a staff or broker
  login with its guest record (`assertMayDeleteLogin` returns the login's
  `{ email, name, roles }` before the delete). Where a log step follows the save, the
  alert goes in a `finally`, so it goes even when that step fails.
- **Not covered:** your own email changed in Account settings, and terminal scripts run
  with database access (`database/scripts/set-super-admin.ts`, `pre-drop-fix.ts`'s
  deactivate), which write `user` directly; whoever runs them tells the other founder.

**Inbound texts.** `/api/webhook/twilio` checks the `X-Twilio-Signature` HMAC with
`TWILIO_AUTH_TOKEN` (`features/customers/sms-webhook.data.ts`).
- STOP, STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT, OPT OUT → `sms_opted_out_at`, and any yes to
  offers for that number is cleared (`setSmsOptOutByPhone`)
- "Please stop texting me" and the like → the same, and the team reads it too
- START, UNSTOP → `sms_opted_out_at` cleared. Offers stay off
- HELP is answered by Twilio
- A send failing with Twilio error 21610 also sets the opt-out
- Anything else is for the team (2026-12-24): `recordInboundText` (`features/pipeline`) puts
  it on the owner's account, the open trip's Messages (`receiveTextMessage`, `features/chat`,
  `chat_message.by_text`), the open lead, or a new lead. Once per `MessageSid`. An answer
  typed in a trip's Messages goes back as a text while the guest's last message was one.

**What became of a text** (2026-12-24). `/api/webhook/twilio/status?m=<message id>`, signed
the same way, calls `recordTextStatus`: `delivered` sets `message.delivered_at`, `failed` and
`undelivered` make the row `FAILED` with Twilio's reason and no attempts left, and 21610 records
a STOP. Reports come in any order: delivered is never undone.

**Offers by text** (rule 14.9, 2026-12-24).
- **Who:** `whyNotTextedSql` (`features/marketing/queries/textable-sql.ts`), the one place it's
  asked: the counts, the Mailing list's filter and the sender all read it.
- **What:** `campaignText` (`domain/campaign-text.ts`) writes the text for the preview, the test
  and the send. `textProblem` stops one that can't go, on the page and again at the send.
- **When:** `recordCampaignBroadcast` sets `text_due_at` once Resend has the campaign
  (`textDueAt`). The `campaign-texts` step sends them: each run up to 100, only after Resend
  says the broadcast is `sent`, checking the campaign and the person again before each one, and
  it sets `text_finished_at` when everyone was tried or the day's hours end. It stops the run
  on a refusal that isn't the person's number, so a wrong key or an empty Twilio balance costs
  one failed text, not the whole list.
- **Once each:** `message.campaign_id` with the customer is unique, and the dedupe key is the
  campaign and the phone's digits.
- **Off** until `TWILIO_MESSAGING_SERVICE_SID` is set (`offerTextsAvailable`): the draft then
  says SMS isn't connected yet.

**Templates** (`features/messaging/templates/`, pure):

| Audience | Keys |
|---|---|
| Guest | `guest.inquiry_received`, `guest.request_received`, `guest.trip_link`, `guest.payment_receipt`, `guest.payment_clearing`, `guest.payment_failed`, `guest.trip_confirmed`, `guest.balance_changed`, `guest.balance_reminder`, `guest.balance_due`, `guest.trip_details`, `guest.thank_you`, `guest.trip_cancelled`, `guest.refund_issued`, `guest.account_invite`, `guest.reply`, `guest.request_declined`, `guest.trip_rescheduled`, `guest.new_message` (7.1), `guest.campaign_text` and `guest.offer_texts_on` (rule 14.9, text only), `guest.welcome` (marketing, drawn by the campaigns' `renderCampaignEmail`) |
| Auth | `auth.sign_in_code` (purpose: sign in, confirm email, approve or make an email change), `auth.reset_password` (kind: setup, choose-password or reset, chosen when it's sent; section 9, Signing in) |
| Owner | `owner.paid`, `owner.invite`, `owner.insurance_expiring`, `owner.monthly_statement`, `owner.confirm_request`, `owner.confirm_reminder`, `owner.new_booking`, `owner.trip_cancelled`, `owner.answer_recorded`, `owner.date_released`, `owner.payout_details_changed` |
| Captain | `captain.trip_assigned`, `captain.trip_tomorrow`, `captain.trip_cancelled` |
| Team | `team.alert` (one layout: subject, heading, label/value lines, a note and a link) |

What the templates must say:
- **Receipts (rule 8.6):** paid today, paid in total, what's left, and the due date.
- **Trip details (rule 14):** where (the dock, how to board, parking), when, what to
  bring, and that gratuity isn't included (rule 4.3). The dock and parking are in a
  message's data only once the trip is booked (`getTripEmailData`).
- **Times:** a trip's time, to a guest, an owner or a captain, is on the trip's clock with
  its zone named ("2:00 PM CST"). A deadline in a team alert is on the team's clock.
- **Prices (rule 4.1):** the full price, service fee included, called a "Service fee"
  (4.2).

**Dedupe keys**

| Message | Key |
|---|---|
| Inquiry received | `inquiry_received:<inquiryId>` |
| Request received | `request_received:<tripId>` |
| Quote | `trip_link:<tripId>:<eventId>` (every staff send is deliberate) |
| Receipt | `receipt:<paymentId>` |
| Clearing / failed | `payment_clearing:<paymentId>`, `payment_failed:<paymentId>` |
| Confirmed | `trip_confirmed:<tripId>:<confirmedAt ISO>` |
| Balance changed | `balance_changed:<tripId>:<eventId>` |
| Reminder / due | `balance_reminder:<tripId>:<dueDate>`, `balance_due:<tripId>:<dueDate>` |
| Trip details | `trip_details:<tripBoatId>:<startsAt ISO>` (a reschedule sends again) |
| Thank you | `thank_you:<tripId>` |
| Welcome (rule 14.6) | `welcome:<customerId>` |
| Cancelled | `trip_cancelled:<tripId>` |
| Refund | `refund_issued:<refundId>` |
| Account invite | `account_invite:<customerId>` |
| New message (7.1) | `chat_nudge:<conversationId>:<guest\|team>:<run time ISO>` |
| Owner paid | `owner_paid:<ownerAccountId>:<sha1 of payout ids>` |
| Insurance | `insurance:<boatId>:<expiry date>:<owner\|team>` |
| Monthly statement | `owner_statement:<ownerAccountId>:<yyyy-mm>` |
| Team alerts | `team:<kind>:<subject id>[:<date>]`, e.g. `team:not_confirmed:<tripId>:<startsAt>`, `team:overdue:<tripId>:<dueDate>`, `team:reply_due:<inquiryId>`, `team:import_clash:<uid>:<start>:<tripBoatId>`, `team:captain_clash:[ready:]<tripBoatId>:<captainUserId>` (`ready:` once nothing else is missing) |

A message to several recipients adds `:to:<address>` to the key.

### 7.1 Chat: messages on a trip, live with Neon Realtime

`features/chat` is each trip's conversation between its guest and the KOS team, with the
trip's key updates in the same thread (PORTALS 3.6, 5.1, 9.3). It is separate from the
email and text `message` rows above: a chat line is its own record, written once, never
edited or deleted, with no event row of its own.

**Tables (SCHEMA §14, 0097).**
- `chat_conversation`: one per trip for now (`trip_id` unique, cascade). Made with the
  trip's first line, whichever comes first: a message from either side or an update
  (`ensureConversation`). A second thread on a trip later (a captain and the guest, say)
  is a `kind` column and a unique (`trip_id`, `kind`): the code finds a trip's
  conversation in one place (`conversationIdFor`, `ensureConversation`). It holds
  `last_message_at` (the inboxes' order), each side's read mark (`guest_read_at`,
  `team_read_at`) and when each side was last emailed (`guest_nudged_at`,
  `team_nudged_at`).
- `chat_message`: `sender` is `GUEST`, `TEAM` or `UPDATE`. A message's `author_user_id`
  is its writer (set null when the login is deleted); an update has none. `body` is
  trimmed, 1 to 4,000 characters (zod and a CHECK); an update's words are stored as
  posted, so the thread reads the same later. The browser makes a message's id, so the
  row it shows while sending is the saved one; a replayed send writes nothing.
- The keys in the TS schema are the snake_case column names (only these tables): a live
  row carries Postgres's names, so the server's rows and the live ones have one shape.
  A live query selects another table's column under its column name (`number`,
  `starts_at`) and aliases anything computed.

**The one rule** (`domain/chat-access.ts`). A side is the page someone is on: the guest's
(their profile) or the team's (the admin and broker portals).
- `chatAccess(viewer, side, trip)`: the team's side is staff who see every trip
  (`portal:admin` and `trip:view-all`: admins, super admins, Operations, Finance) on any
  trip, and a broker on the trips assigned to them (their own clients', BUSINESS-RULES
  13.3); anyone else asking for it gets "Only the KOS team can do that." (403). The
  guest's side is the login the trip's customer is linked to, on that trip only. A trip
  the rule keeps someone from, one that isn't there, or an Instant Book trip still in
  checkout is not found (404), so trip ids can't be probed.
- `inboxAccess(viewer, inbox)`: everyone signed in has their own guest inbox; every
  trip's (`team`) is for staff who see every trip; the trips assigned to the viewer
  (`assigned`, the broker portal's) are staff's or a broker's.
- Every door applies it first (`chat.data.ts`); the use cases check their actor's side
  again (`chatAuthor`). On the team's side writing and marking read also need
  `trip:send` (admins, super admins, Operations, brokers): Finance read it only, so
  `getThread` returns `writes: false`, the thread shows no composer and never marks it
  read. Called directly, their write or mark-read is refused with "You can read these
  messages, not write here." (`chatWriteRefusal`, since 2026-12-22: they are the KOS
  team); anyone else the use case refuses hears "Only the KOS team can do that." Sealed
  live queries are built only after it, and the renewal route applies it again.
- **Other brokers' messages** (rule 13.4): read as a broker (not an admin), a thread and
  an inbox's last line leave out the team's messages whose writer isn't an admin and
  isn't the reader, in the SQL (`seenByBroker`), so it holds for live rows too. A trip a
  super admin moves from one broker to another shows the new one the guest's messages,
  the admins' and the updates, never what the old one wrote.

**Unread** (`domain/unread.ts`). The guest has their own read mark; the team shares one,
so any admin or the trip's broker opening or answering a thread clears it for the whole
team, and admins don't each carry every trip's count. A side's unread lines are the other
side's posted after its mark: for the guest, the team's messages and the updates; for
the team, the guest's messages only. The inbox and count queries count the same in SQL.
Opening a thread, each line that arrives while it's open, and writing in it move the
side's mark (never back). A team inbox lists a trip once someone has written on it;
updates alone don't. A broker's goes by the lines they see (rule 13.4): a trip moved to
them that only the old broker wrote on isn't listed, and a row's last line and time are
the newest they see. An inbox lists the newest 100 conversations; the rest stay on their
trips' pages. Each row also carries the trip's stage, its first boat's photo, who wrote
the last line (`last_sender`, "UPDATE" for an update) and who wrote the newest message
(`last_writer`, updates aside, by the same broker filter). The team awaits a reply while
that's the guest (`awaitingReply` on a thread's rows): an update after the guest's
message, a payment say, isn't an answer.

**Updates** (`domain/trip-updates.ts`, `tripUpdateLine`): the one mapping from the event
log to the thread. `logEvent` hands every event to `postTripUpdate`, in the event's
transaction and at the event's own time (so a payment's line comes before "Booking
confirmed", and a write that rolls back leaves no line). Only these post, read with the
trip as it is after the change (`tripUpdateFacts`): `trip.quote_sent` ("Quote sent:
$1,039.90"), `trip.priced` when the total moved and the trip is Quoted, Reserved or
Confirmed ("New price: …"), `payment.received` and `payment.recorded` ("Payment
received: …"), `payment.corrected` ("Payment removed: … (recorded by mistake)", since
lines are never edited or deleted), `trip.stage_changed` to Confirmed or Cancelled
("Booking confirmed", "Trip cancelled"), `trip.rescheduled` ("New time: …", on the trip's
clock with its zone, in the screen form with no spaces around the dash, naming the boat on
a trip with several), `trip.boat_swapped` ("New boat: …") and `trip.captain_assigned` when
a captain is put on ("Your captain: {first name}"). Nothing posts while an Instant Book trip is
still in checkout, nor for a write where the team unticked "Tell the guest" (the event's
`data.notifyGuest` is false: Cancel and refund, or a booked trip's new price in the price
editor), so the guest hears of it neither by email nor here. Any other event type costs
no read.

**Doors** (`features/chat/chat.data.ts`): `getThread(tripId, side)`, `getInbox(inbox)`,
`getChatRoot(inbox)` (a frame's unread count and the Realtime address; never throws),
`sendMessage(raw)`, `markRead(raw)`, `renewLive(raw)` and `readFeed(raw)` (the page's
query sealed again, or read again; both re-check the session and the rule). Use cases: `sendChatMessage`
(starts the conversation, saves the message, moves `last_message_at` and the writer's
side's mark, returns the txid), `markChatRead`, `claimChatNudge`, and `postTripUpdate`
(logEvent's). Actions: `sendChatMessageAction`, `markChatReadAction`; both revalidate
`/admin`, `/brokers` and `/profile`.

**Screens.** One `ThreadView` serves both sides: the staff trip page's Messages panel
(`TripMessagesPanel`, capped at 440px, reading the same live rows for its "Awaiting
reply"), the team's Messages and the guest's. Both Messages are the same panes (docs/DESIGN.md,
the Airbnb/Boatsetter split view): the list, the open thread under a `ThreadHeader`, and
from 1280px the trip's details in a rail (below that, a chip in the header opens them in
`TripDetailsSheet`). The team's is `TeamMessages` (`/admin/messages`, `/brokers/messages`
and their `[tripId]` pages, in one glass panel: All, Awaiting reply and Unread over
`TeamInboxRow`s, the trip from the conversation's row; the list page never opens a
thread). The guest's is `GuestInboxList` (`/profile/messages`, All and Unread over
`InboxRow`s; on a computer it opens the newest) with `GuestConversation` and
`TripDetailsRail` (`/profile/messages/[tripId]`, full screen on a phone). The guest's trip
page shows a `MessagesCard`: the newest message and
how many are new, live, with a link into Messages; it writes nothing and marks nothing
read. `ChatRoot` wraps the admin, broker and profile layouts: the page's Realtime client
and the person's unread count (`unreadQuery`: one row, one aggregate), which every count
in the frame shows (`UnreadCount`: the Messages circle, the avatar and its menu, the
profile rail).

**Whose clock** (`readerClock`, `components/chat-words.ts`). The team reads every line's
day and time on its own clock, wherever the boat is. The guest reads them on the trip's,
with the zone named beside the time.

**The nudge emails** (`features/jobs/jobs/chat-nudges.ts`, the `tick` job's
`chat-nudges` step). For each side, the conversations with a line that side hasn't seen
posted since it was last emailed and in the last 48 hours (`nudgeCandidates`; the
lookback keeps a first run from mailing history). `nudgeDue` decides: the oldest such
line has waited 10 minutes, and the side wasn't emailed about the trip in the last hour.
So a line read in time sends nothing, and a run of lines sends one email. The job claims
the nudge first (`claimChatNudge`: the side's nudge time, unless it was set within the
hour), then sends, keyed `chat_nudge:<conversationId>:<side>:<run time>`; a failed send is
retried by `retry-messages`.
- **The guest:** `guest.new_message` to the customer's email, "You have a new message
  about your trip KOS-1005", with Read the message linking `/profile/messages/[tripId]`,
  which opens that conversation and signs a guest with no session in by code first
  (`callbackUrl`). Off production it goes to Resend's test inbox, as all guest mail. No
  email, no nudge (texts are later, BACKLOG).
- **The team:** `team.alert` "New message about KOS-1005" to the trip's assignee (an
  admin, or the broker, whose link goes to the broker portal), else every
  ADMIN_ALERT_EMAIL address, else in production the company inbox (`assigneeOrTeam`).

**Live updates.** The browser holds one WebSocket to Neon's Live SQL API; our server only
seals queries and writes rows. No Neon Functions, no LISTEN/NOTIFY.
1. **Seal.** A door reads a live query (`threadQuery`, `inboxQuery`, `unreadQuery` in
   `queries/chat.reads.ts`: Drizzle selects, built once, awaited for the rows and sealed
   as they are) and, after the rule, seals the same builder for that person
   (`shared/lib/realtime.ts`: `createRealtime` with `drizzleAdapter`,
   `NEON_REALTIME_SECRET`, the database from `DATABASE_URL`). Sealing is local
   encryption, no network call. The page gets `{ rows, feed, userId, live }` (`live`:
   the sealed query).
2. **Subscribe.** `ChatRoot` holds the page's one Realtime client (`LiveRoot`,
   `drizzleParsers`, so times stay Dates). `Live` renders the rows: with `live`, through
   `useLiveQuery` with the server's rows as `initialData`, keeping the first sealed query
   (each server render sends a new object for the same query). Once the stream has been
   live its rows lead, kept while it reconnects. Until then, if it never comes up (an
   origin Realtime doesn't allow stays "connecting" with no error), and once it stops for
   good, it shows the server's latest rows instead; the thread and the lists then say
   "Live updates stopped." with a Reload link (`LiveStopped`).
3. **Renew.** A sealed query lasts 60 seconds. The hook renews it through
   `POST /api/chat/live` (a Route Handler: Next runs server actions one at a time), which
   calls `renewLive`: the session must be the person the page was loaded for (else 401),
   and the rule is applied again, so losing access (a trip given to another broker) ends
   a page's live updates within a minute. A 401, 403 or 404 reloads the page, which drops
   its rows. The response is `Cache-Control: private, no-store`: a sealed query is a
   bearer token.
4. **Write.** Sending is a normal server action. The message shows at once
   (`useOptimistic`, faded) and, while the stream's rows lead, waits up to 10 seconds for
   the send's transaction id (`pg_current_xact_id()` in the insert's `RETURNING`) to come
   back on the live query (`awaitTxId`). The send and the read mark also revalidate the
   portals: with a stream that's a wasted read of the same rows, kept on purpose so a page
   whose stream isn't up is never behind for the person who wrote.

**One switch.** `getRealtime()` is null where `NEON_REALTIME_URL` or
`NEON_REALTIME_SECRET` is unset (other branches, the tests, a build): doors return
`live: null`, `ChatRoot` holds no client, and `Live` shows the rows as read, refreshed by
each write's revalidation. With `poll`, it also reads that one query again while the page
is on screen, and as soon as it's back on screen: an open thread or list every 8 seconds,
a frame's count every minute. It asks `POST /api/chat/rows` (`readFeed`: the same session
and rule checks as a renewal, a 401, 403 or 404 reloads the page, superjson keeps the
times as Dates), so nothing else on the page is read again: not the trip page's other
reads, nor a guest's `?paid=` return, which would ask Stripe each time. Nothing else
differs.

**Safety.** Realtime is a beta. Enabling it on a branch turns on logical replication
project-wide (one compute restart everywhere, `wal_level` stays `logical`), so it was
Aidan's call (2026-11-07). It also needs Postgres 18, and the KOS project is on 17 with no
in-place upgrade, so the trial polls until it moves to a Postgres 18 project (the KOS
roadmap; the Neon organization's owner creates it). Our migrations build the whole schema
on Postgres 18 (checked 2026-11-07, after `CREATE EXTENSION postgis, btree_gist`). Allowed
origins: `neon realtime enable --allowed-origin http://localhost:3000`; a missing origin
leaves a subscription connecting, never an error. `database/client.ts` logs a dropped
idle connection (`pool.on("error")`) instead of crashing, which that restart, or any
compute restart, would otherwise cause. The iPhone app (`/api/v1`) has no chat yet; its
doors would be the same `getThread`, `getInbox` and `sendMessage` on the guest's side.

---

## 8. Scheduled jobs

- **The route.** `app/api/cron/[job]/route.ts` → `runScheduledJob(name, authorization)`
  (door, `features/jobs/jobs.data.ts`).
  - It checks `CRON_SECRET` first, in constant time, so a stranger learns nothing about
    which jobs exist. Without the secret set, production refuses to run anything, and a
    local build runs jobs unasked, so they can be tried by hand.
  - An unknown name is a 404. Then it calls `runJob(name, now)`.
  - The door writes nothing of its own.
- **`runJob` is the only writer of a job's `job_run` rows.**
  - It claims the run first, in its own small transaction. If another run of the same
    job is still going (started less than 14 minutes ago and not finished), this run is
    recorded as skipped, does nothing, and returns `skipped: "already_running"`.
  - After each step it saves the results so far. At the end it stores ok, the results,
    how long each step took, and the errors.
  - A failure to write `job_run` is logged and never fails the run.
- **Isolation.** Each step inside a group runs in its own try/catch, so one failing never
  stops the others. A step that is one use case runs in one transaction as the `CRON`
  actor named after the step. It is not ok when it counts items that `failed` (a batch's
  savepoints).
- **Idempotency.** Every job is safe to repeat: state checks plus message dedupe keys.
- **Lookback windows.** Every message job has one, so its first run never mails out
  history.

| `job` (vercel.json) | Schedule | Steps, in order |
|---|---|---|
| `tick` | `*/15 * * * *` | <ol><li>`sweep-holds`</li><li>`expire-checkouts`: stale `PENDING` Stripe payments past `checkout_expires_at` + 15 min, and hidden Instant Book trips</li><li>`complete-trips`: `RESERVED`/`CONFIRMED` trips whose active boats have all ended → `COMPLETED` (6.5)</li><li>`lose-expired`: `REQUESTED`/`QUOTED` trips with nothing received whose first start has passed → `LOST`/`NO_ANSWER` (6.6). Paid ones are flagged, not closed.</li><li>`confirm-ready`: `RESERVED` trips not started, with every owner's OK and captain, that a captain's other trip held back → `CONFIRMED` once that's sorted out (4.2). One transaction per trip</li><li>`trip-figures`: every trip whose `trip_figures` row is behind (stamped, missing, or from older rules) is worked out again, 100 per transaction. Not ok while a trip can't be worked out; `left` counts what is still behind (section 2)</li><li>`reply-alerts`: `NEW` inquiries and `REQUEST` trips still `REQUESTED`, 20–48 hours old (5.3)</li><li>`not-confirmed-alerts`: `RESERVED` trips starting within `not_confirmed_alert_hours` (6.3)</li><li>`owner-asks`: every open ask to an owner on a trip that hasn't started: the text held through quiet hours, the reminder from halfway through the window, and "no answer" with a team alert at the deadline (PORTALS 7.7)</li><li>`owner-declines`: an owner's no that nobody has acted on within 4 working hours goes to every admin, once per no (PORTALS 7.7.6)</li><li>`trip-details`: trips starting within 48 hours, after 9:00 region-local</li><li>`balance-reminders`: `balance_reminder_days` before the due date and on the day, after 9:00 local, with a staff alert the day after (8.1)</li><li>`thank-you`: completed trips (not no-shows) that ended 1–3 days ago, after 10:00 local</li><li>`welcome-email` (rule 14.6): while it's on and the mailing address is filled in, `peopleToWelcome`'s accounts, 1 hour to 3 days old, up to 50 a run, each asked about again right before its send. A failed one is tried again here with fresh words, not by `retry-messages`</li><li>`chat-nudges`: a trip's guest or team with a message line unread for 10 minutes, at most hourly per trip and side (7.1)</li><li>`retry-messages`</li><li>`campaign-texts` (rule 14.9, 2026-12-24): the text that says someone is signed up, then the texts of campaigns whose email Resend has sent, up to 100 a run, noon to 8 PM in Miami (2 PM on Sundays). Does nothing off the live site or without `TWILIO_MESSAGING_SERVICE_SID`</li><li>`publish-news`: news posts whose publish date has come go up (`publishDuePostsFlow`)</li></ol> |
| `daily` | `0 13 * * *` | <ol><li>`insurance-reminders`: expiry within 30 days, to staff and owner (3.7)</li><li>`stripe-reconcile` (4.10)</li><li>`monthly-statements`: on days 1 to 3 (`STATEMENT_DAYS`), once last month is over in every active region (`statementMonth`), its trips, owner pay and payouts per owner (11.6), once per owner, month and recipient. Not the house account.</li><li>`captain-tomorrow`: the captain of each captained boat on a booked trip that starts tomorrow, local, gets the trip sheet, once per boat, captain and start</li><li>`close-stale-leads`: `NEW` and `REPLIED` leads with nothing on them for 21 days, or whose fixed date has passed, are closed as `NO_ANSWER`</li><li>`clear-old-sessions`: sessions that expired more than 30 days ago are deleted, at most 1,000 a run</li><li>`trip-figures-audit`: every trip's stored figures compared with its facts under its lock, 200 per transaction. A trip that wasn't stamped but had no row or one that differed is drift: it is repaired, named with its columns, and the step fails (section 2). Last, after `stripe-reconcile` has filled late Stripe fees</li></ol> |
| `calendar-sync` | `0 * * * *` | iCal import, then `flagImportClashes` |
| `marketing-sync` | `30 * * * *` | Since 2026-12-22, first `followCampaignsFlow`: up to 50 campaigns with a broadcast (`campaignsToFollow`: `SCHEDULED` ones whose time has passed, and since 2026-12-23 `SENT` ones of the last 7 days with no results yet), each asked of Resend (`broadcasts.get`, `scheduledOutcome`): `sent` → `SENT` at Resend's `sent_at`; no broadcast → `DRAFT` with the broadcast cleared; `draft` or `canceled` → `DRAFT` only an hour or more after its time (`OUTCOME_GRACE_MS`: Resend may call a schedule it hasn't started "draft" too, and the job runs the moment a :30 schedule falls due); `failed` (Resend took it and sent it to nobody, as when the plan is full) → `DRAFT` after the same hour, logged as `campaign.failed`; one that stopped (`draft`, `canceled`, `failed`) after any email left (`reachedAnyone`) → `SENT`; `queued`, `scheduled`, a `draft` within the hour, or anything new waits. Only `failed` changes a campaign that is already `SENT`. A failed one makes that run a problem (the bell shows it to admins until the next good run). A rate limit or outage stops that check, one refusal is noted and the rest go on, and its failure never stops the contact sync; its counts are prefixed `campaigns` (`campaignsChecked`, `campaignsSent`, `campaignsBackToDraft`, `campaignsNotSent`, `campaignsWaiting`, `campaignsFailed`). Then bring Resend up to date with who gets marketing email (`resendAction`, 11.14), up to 1,000 customers a run, the ones coming off first: since 2026-12-23 everyone who gets it goes on the lists, new guests included; unsubscribes are passed on; whoever the rule now leaves out comes off, never marked unsubscribed. Counts: `pushed`, `takenOff`, `unsubscribedInResend`, `changedMeanwhile`, `deleted`, `failed`, `left`. Then a second step, `campaign-results` (2026-12-23): Resend's counts for every campaign sent in the last 30 days (`refreshRecentResultsFlow`, 11.14), up to 100 a call. Counts: `campaigns`, `updated`, `failed`. Last, a third, `buffer-posts` (2026-12-24, `followBufferPostsFlow`): what became of each post in Buffer. It never creates one, and does nothing without a Buffer key or off the live site. |
| `owner-payouts` | `0 15 * * *` | `runDailyPayoutsFlow` (route `maxDuration = 300`) |

Every-15-minute crons need Vercel Pro. The project already runs hourly crons, which
Hobby doesn't allow, so it's on Pro. W3-7 deleted the three old cron routes and switched
`vercel.json` to the five `/api/cron/<job>` paths in the same commit.

---

## 9. Permissions (rule 13)

```ts
// shared/lib/auth/permissions.ts
export const statement = {
  ...defaultStatements,
  portal: ["admin"],   // may open the admin portal (staff roles; brokers have their own)
  inquiry: ["view", "view-all", "create", "edit", "claim", "assign"],
  customer: ["view", "view-all", "edit", "delete"],   // delete: a guest record added by mistake
  trip: ["view", "view-all", "create", "draft", "edit", "price", "send", "claim", "assign", "confirm",
         "mark-lost", "cancel-paid", "discount", "pay-later", "set-schedule", "owner-pay", "view-economics"],
  payment: ["record-manual", "refund", "correct"],
  payout: ["view", "manage"],
  owner: ["view", "edit", "members",   // members: who is on an owner's team (invite, role, remove), a staff login on one
          "move-boats"],   // move boats between owners (who is asked and paid moves with them)
  commission: ["view-own", "view-all", "manage"],
  boat: ["view", "edit", "delete", "block",
         "edit-rates"],   // what sets KOS's margin and the rate card: rates and nets, markup, cleaning fee, add-on prices, costs and vendors
  blog: ["edit"], marketing: ["send"], settings: ["view", "edit"],
  team: ["manage"],   // who holds a staff role or broker, and changes to those logins
  company: ["view", "manage"],   // money not tied to a trip (other income, overhead) and the company take
  // The old `booking` statement was removed in wave 4.
} as const;
roles.broker = ac.newRole({
  inquiry: ["view", "create", "edit"], customer: ["view", "edit"],
  trip: ["view", "create", "draft", "price", "send"], boat: ["view"], commission: ["view-own"],
});
// Since 2026-12-22 the admin's Better Auth set is written out (ADMIN_USER), not adminAc.statements:
// set-role kept (captain and crew on any login), no impersonate or set-password, no session statements.
roles.admin = ac.newRole({ user: ["list", "get", "create", "update", "set-email", "set-role", "ban", "delete"],
  portal: ["admin"], /* every KOS statement above except: */
  payment: ["record-manual", "correct"], payout: ["view"], commission: ["view-own", "view-all"],
  settings: ["view"] /* and no team or company */ });
roles.superadmin = ac.newRole({ /* the admin's, plus */ ...adminAc.statements /* Better Auth's whole admin set */,
  payment: ["refund"], payout: ["manage"],
  commission: ["manage"], settings: ["edit"], team: ["manage"], company: ["view", "manage"] });
// The department roles (2026-12-21), each written out in full, never from the admin's:
roles.ops = ac.newRole({ portal: ["admin"], user: ["list", "get", "create", "update"],
  inquiry: ["view", "view-all", "create", "edit", "claim", "assign"], customer: ["view", "view-all", "edit"],
  trip: ["view", "view-all", "create", "draft", "edit", "price", "send", "claim", "assign", "confirm",
         "mark-lost", "set-schedule"],
  owner: ["view", "edit"], boat: ["view", "edit", "block"], settings: ["view"] });
roles.finance = ac.newRole({ portal: ["admin"], user: ["list", "get"], customer: ["view", "view-all"],
  inquiry: ["view", "view-all"], trip: ["view", "view-all", "view-economics"], owner: ["view"],
  payment: ["record-manual", "correct"], payout: ["view"],   // no boat statement since 2026-12-22
  commission: ["view-all"], company: ["view"], settings: ["view"] });
roles.marketing = ac.newRole({ portal: ["admin"], marketing: ["send"], blog: ["edit"] });
```

**Admin and super admin (2026-11-02)**
- Super admins (Aidan and Luke for now) are stored with admin, `"admin,superadmin"`, so
  every admin door lets them in. `SessionUser.isAdmin` is true for either role, and
  `isSuperAdmin` for the second; both are labels only (the chips, the Access row).
  Better Auth's `adminRoles` is `PORTAL_ROLES` (below): it refuses a role it doesn't know.

**The admin door by permission (staff roles, 2026-12-21)**
- Who may be in the admin portal is the permission, not the Admin label:
  `SessionUser.isStaff` is `holdsAdminPortal(roles)` (one of the roles holds
  `portal:admin`). The proxy, the admin layout (`requireStaffPortal`), `staffActor`,
  `assertTripAccess`, the Calendar, Find a free boat, the broker's search, the trip
  page's old links and composer, chat and `/api/admin/*` all ask `isStaff`.
  `requireAdmin` is gone. Admins and super admins keep the doors they had
  (`admin-permissions.test.ts`).
- Role lists come from the role table, never from role names in code or SQL:
  `rolesHolding(request)` in `permissions.ts`, with `PORTAL_ROLES` (`portal:admin`) and
  `TRIP_CLAIM_ROLES` (`trip:claim`). A query names roles with
  `holdsAnyRoleSql(column, list)` (`shared/lib/auth/role-sql.ts`), each role passed as
  a value. `PORTAL_ROLES`: the staff who are never brokers who earn (`isBrokerSql`,
  `loginIsAdmin`, Settings > Workspace members' list (`listStaffLogins`), a chat line's writer,
  `brokerOnlyAddresses`).
  `TRIP_CLAIM_ROLES`: who a trip or lead can be given to (`getTripTakers`,
  `getAssigneeFacts().takesWork`, the person page's assigned trips) and who "every
  admin" is (`activeAdminEmails`).
- `requirePage(...anyOf)` (`auth-utils.ts`) opens an admin page for staff holding any
  one of the requests; staff who hold none go to `/admin/not-for-your-role` (in the
  admin shell, with a way back to their own first page), anyone else to `/403`. Each
  page's list is in `features/admin/page-access.ts` (`ADMIN_PAGE_ACCESS`), the
  permission its main door checks. The page is the courtesy; the door is the protection.
- **Screens follow permissions.** Each shell entry carries its `access` (a list of
  requests, any one enough), taken from `ADMIN_PAGE_ACCESS` or its door:
  `ADMIN_NAV_ITEMS`, `ADMIN_SETTINGS_TABS`, `ADMIN_MARKETING_SECTIONS` and `ADMIN_QUICK_ACTIONS` in
  `shared/lib/constants/navigation-data.ts`, the bar's pages in
  `shared/admin/components/command-bar/commands.ts`, `ADMIN_BELL_ACCESS` (`trip:view`)
  and `ADMIN_MESSAGES_ACCESS` (Messages' page). Pure filters take a `MayDo` (the
  viewer's `can`): `adminNavFor`, `settingsTabsFor`, `marketingSectionsFor`,
  `settingsHomeFor`, `marketingHomeFor`, `quickActionsFor`, `adminCommandPagesFor`, `asksKos`; none of them
  offers anything outside `portal:admin`. The admin layout asks `can()` on the server for the bell,
  Messages (and skips the team chat read without it) and the gear, and hands the roles
  to `AdminAccessProvider` (`shared/admin/components/AdminAccess.tsx`), whose
  `useAdminCan()` lets client parts (pills, +, the command bar, the section rails, the
  Directory's +, a Mailing list row opening its person, New owner, Set owner, a boat's ⋯)
  ask the same table. A button that would only
  be refused is hidden this way or by a flag from its door (`startsTrips` on the
  Calendar, `canCreate` on Trips, `canBuild` on a lead, `canEditPrices` on the add-on
  catalog).
- **Section rails (Settings and Marketing):** an area made of sections is an
  `AdminSectionArea` (its label and its `AdminSection` list, in the rail's order):
  `ADMIN_SETTINGS_AREA` (Business rules, Workspace members, Add-ons, Regions, Automations,
  Automated emails, under `/admin/settings`) and `ADMIN_MARKETING_AREA` (Calendar, Idea
  Studio, Campaigns, Offers, Mailing list, Blog, under `/admin/marketing`).
  `sectionsFor(sections, may)` gives the ones the
  viewer opens; `activeSectionHref(sections, path)` lights the longest section path the
  page sits under (an editor lights its section; anything else under `/admin/settings`
  lights Business rules, whose path is Settings' own). `SectionFrame`
  (`shared/admin/components/section-frame/`) draws an area, the rail from lg and a
  `SegmentedNav` row below; each section's page renders it inside its own `GlassPage` and
  keeps its own `requirePage`, so it isn't a layout. A unit test checks every entry has its
  page under `app/(protected)`.
- **The Marketing pill:** its `access` is any one of its sections', and `navHrefFor`
  (used by `adminNavFor` and the command bar) sends it to the viewer's first section;
  `alsoActiveFor: ["/admin/marketing"]` lights it on every Marketing page.
  `/admin/marketing` itself only redirects, to the viewer's first section
  (`marketingHomeFor`), the Calendar. The gear
  goes to the first settings section (`settingsHomeFor`): Marketing have none, so no
  gear.
- **Old addresses:** People became the Directory (`/admin/directory`) on 2026-12-21, and its
  Mailing list view its own page, now Marketing > Mailing list
  (`/admin/marketing/mailing-list`, `ADMIN_PAGE_ACCESS.mailingList`, `marketing:send`). The redirect pages at `/admin/people/**` and the older
  ones (users, customers, owners) all go through
  `features/people/domain/old-addresses.ts`, one hop each, keeping the query string (the
  old Users and Customers lists keep what still means something: the search and the view as
  a pill); the
  Directory page sends its own old `?list=email` and `?role=staff` on the same way
  (`movedOutOfDirectory`). `shared/lib/admin-addresses.test.ts` fails if any other code
  names `/admin/people`, since a missed link or `revalidatePath` gives no error. It does
  the same for the addresses Marketing's sections had before `/admin/marketing`
  (`/admin/settings/campaigns`, `/admin/settings/blog`, `/admin/settings/mailing-list`,
  `/admin/blog`), whose redirect pages went on 2026-12-23. `/admin/settings/team`
  has no redirect either (Settings > Team, renamed Settings > Workspace
  members at `/admin/settings/members`, `ADMIN_MEMBERS_HREF`, on 2026-12-22 before it was
  pushed): the test fails if any code names it.
- **Landing per role:** `adminHomeFor(may)` is the Dashboard when the role opens it
  (`ADMIN_PAGE_ACCESS.dashboard`, `trip:view-all`), else its first pill or settings
  section (Marketing: the Marketing pill, on its Calendar). `staffHomeHref(roles)` (`features/auth/landing.ts`) gives
  signing in, the proxy (which redirects `/admin` there) and the Dashboard page (which
  redirects a role without it) the same answer.
- **Search per kind:** `searchAdmin` asks `searchScopesFor(can)`
  (`features/admin/search-access.ts`, `SEARCH_SCOPE_ACCESS`) and reads only those kinds:
  trips (`trip:view-all`), leads (`inquiry:view-all`), guests and people (the person
  page's, read apart by `searchPeople`'s `guests`/`logins`), owners (the owner page's),
  boats (`boat:edit`). No kind, no read: it answers nothing.
- The KOS Agent (`/admin/assistant` and its route) needs `USE_ASSISTANT`: the portal,
  `trip:view-all` and `trip:view-economics`, since it reads money. Its campaign results and
  offers also need `marketing:send` (`READ_MARKETING`), so Finance don't get those two.
- Only a super admin:
  - refunds (`payment:refund`): Refund and its review on the trip page, Mark sent on a
    guest's hand refund, and any refund in Cancel and refund. An admin cancels a paid
    trip with nothing back, and a super admin refunds it afterwards from the payment's ⋯;
  - pays owners (`payout:manage`): **Release** on a trip boat's direct deposit
    (`releaseOwnerPay`, B37; the daily run sends only released pay), **Approve** on an
    owner's new or changed Zelle or bank (`approvePayoutAccount`, B39; nothing is released
    or recorded as a Zelle to one that isn't approved), and Mark sent and Void on a Zelle
    payout. Any admin (`owner:edit`) and the account's Owners may enter or change a Zelle
    (`updateOwnerAccount`, `saveZelle`): it waits for a super admin's Approve;
  - sets a broker's rate and Zelle (the person page's Broker panel), marks commissions
    paid, and deactivates, reactivates or deletes a broker record with no login
    (`commission:manage`);
  - moves a trip or lead to or from a broker, and moves a client to another broker or
    unlinks them (`commission:manage` too, since both decide who earns): `checkAssignee`
    and `setClientBroker` (below);
  - changes settings (`settings:edit`): Business rules, Regions and the mailing address.
    Admins read them (`settings:view`), and Automations is read-only for everyone;
  - manages the team (`team:manage`): Settings > Workspace members' doors (`inviteToTeam`,
    `setTeamAccess`, `withdrawTeamInvite`; below), Broker on the Access row
    (`setBrokerAccess`), adding a broker
    (`addBroker`, Add person > Broker, which needs `commission:manage` too), and someone
    else's staff or broker login: its email, phone and name, a password email,
    deactivating and deleting (`assertMayChangeLogin` in `features/users/user.data.ts`,
    the rule in `loginLockedFor`, `features/users/login-guard.ts`). These doors and
    the captain and crew ones take a login id only as the database writes it, in lower
    case (`isLoginId`): the database matches a uuid in any case, but password links,
    locks and "your own" don't; `isOwnLogin` compares in one case behind it. The login
    of someone on an owner's team needs `owner:members` instead (admins hold it; a delete leaves an
    owner's team to its own "remove them there first"). Making someone a captain or
    crew, or stopping it (`promoteToCaptain`, `promoteToCrew`, `endJob`), needs
    `CREW_JOBS` (`user:create`, `user:update`, `trip:confirm`; admins, super admins and
    Operations), not `user:set-role`: the app writes only the captain or crew role
    itself (`addUserRole`/`removeUserRole`), and `recordRoleChange` asks `CREW_JOBS`
    for a change of captain or crew only, `user:set-role` for any other, and for an
    unchanged broker (`roleChangeNeeds`, `features/users/user-roles.constants.ts`).
    Someone without `user:set-role` (Operations) may do it only on a login
    `crewJobsLockedFor` leaves them: never their own, a staff or broker login, or one
    on an owner's team (`assertMayGiveJobs`, `features/profiles/profiles.data.ts`;
    `can.crewJobs` on the person page follows it). Admins and super admins hold
    `user:set-role` (admins kept it on 2026-12-22 for this, and for the broker record
    `recordRoleChange` keeps on a broker's login), so they may on any login;
  - sees and enters money not tied to a trip (`company:view`, `company:manage`): other
    income, overhead and the company take. An admin has neither.
- **Money behind money permissions (2026-12-21, staff roles spec):** what shows or
  hands over an owner's money asks for the permissions, not for "is an admin", so a
  staff role without them (Operations, Marketing) can't reach it. Admins hold every one
  of these. The shared requests live in `features/owner-accounts/domain/staff-access.ts`.
  - "Open as owner" needs `OPEN_AS_OWNER` (`owner:view`, `trip:view-economics`,
    `payout:view`) in both `startOwnerView` and `viewedOwner` (the cookie reader is the
    real gate), and the view's `canSeeMoney` is `OWNER_MONEY`, never `true`;
    `assertMyOwnerRole` asks for `canSeeMoney` too.
  - An owner's team (`owner:members`, `membershipNeedsOwnerMembers`): inviting or
    promoting anyone to the Owner role, and any role for a login that holds
    `portal:admin`, in `inviteToOwner`, `resendOwnerInvite`, `setOwnerMemberRole`, and
    the invites of `createOwnerAccount` and `setBoatOwner` (checked before anything is
    saved). `acceptOwnerInvite` lets a `portal:admin` login join only with
    `owner:members` of its own or of whoever sent the invite (an Owner's invite from
    the portal never lets staff in); `startListing` refuses such a login without it.
    Taking someone out of the Owner role (`setOwnerMemberRole` to Manager,
    `removeOwnerMember`) needs it too (`memberChangeNeedsOwnerMembers`). Each staff
    invite, role change and removal, and such a join, is logged on the owner
    (`recordOwnerTeamChange`: `owner_account.member_invited`, `member_role_changed`,
    `member_removed`, `member_joined`).
  - Where an owner's pay mail goes: while nobody in its Owner role can be emailed, the
    contact email and phone get the pay emails and texts (`ownerPayRecipients`,
    `pickOwnerRecipients`; `contactGetsOwnerPay`). Then `updateOwnerAccount` changing
    the contact, `setOwnerTextsAgreed` ticking texts, and a new owner's contact in
    `createOwnerAccount` and `setBoatOwner` need `owner:members` (`assertMayRoutePay`;
    `setOwnerTextsAgreed` checks again). Every staff contact change is logged on the
    owner (`recordOwnerContactChange`: `owner_account.contact_changed`). A new owner's
    Zelle in those two doors is saved only with `payout:view`, as in
    `updateOwnerAccount`.
  - Moving boats between owners needs `owner:move-boats` (admins and super admins), every
    move, whatever its trips carry (since 2026-12-21; BUSINESS-RULES 13.10): the owner
    page's `moveBoatsToOwner` and the boat page's `setBoatOwner` (`MOVE_BOATS`), and in
    the use cases `requireMayMoveBoats` (`moveBoats`, and `setBoatOwner` before it makes
    a new owner).
  - A new email to sign in with needs `user:set-email` as well as `user:update`
    (`updateUserDetails`; the person page's `editLoginEmail`), and is never your own
    (since 2026-12-22): `updateUserDetails` refuses it with `OWN_EMAIL_REFUSAL`
    ("Change your own email in Account settings, where it's confirmed with a code."),
    `editLoginEmail` is false on your own page, and `OwnEmailNote`
    (`features/people/components/PersonRows.tsx`) links to `/profile/settings#personal`.
  - Deleting a guest record needs `customer:delete` (`deleteGuest`, door and use case).
  - KOS's economics, KOS-wide (spec items 4, 6, 8, 9, 10, 13). The requests live in
    `shared/lib/auth/money-access.ts` (`SEE_ECONOMICS`, `EDIT_RATES`, `EDIT_MARGIN`,
    `EDIT_CAPTAIN_COST`, `SEE_PAYOUTS`, `SEE_COMMISSIONS`); doors ask with `can(me, …)`.
    A field a door blanks keeps its stored value when that viewer saves: the door drops
    it from the save, or refuses a change asked for on purpose.
    - A boat: without `trip:view-economics`, `getBoatRatesEditor` and `getBoatDetail`
      blank the owner's nets and the markup (`rateFor`, `features/boats/domain/boat-money.ts`;
      `hasOwnerNet` keeps Can't be quoted and To go live right), add-on costs and vendors
      (`withoutCosts`, `features/add-ons/add-on-costs.ts`), and `getBoatPageExtras` its
      KOS keeps this year. The cleaning fee stays: guests pay it.
    - Changing the margin needs `boat:edit-rates`: `saveBoatRates` and the `setBoatRates`
      use case (with the economics too, `EDIT_MARGIN`: the editor saves every net),
      `saveBoatBookingSettings` and its use case for the markup and cleaning fee
      (`touchesRateSettings`). Without `EDIT_MARGIN`, `updateBoat` leaves each offered
      add-on's cost out (`offeredSaveFor`; the service keeps the stored one), the catalog's
      `createAddOn`/`updateAddOn` leave the cost and vendor out (`catalogSaveFor`), and
      `setBoatOwner` sends no nets. An add-on's guest price is the rate card the floor
      checks against (`resolveAddOns`), so without `EDIT_RATES` the same helpers leave out
      the catalog's `defaultPriceCents` and an offer's `priceCents` and `isComplimentary`
      (kept on an update; a new offer is the catalog's price, charged).
    - Add-ons: `listAddOns`, `listActiveAddOns`, `createAddOn` and `updateAddOn` answer
      with costs blank without the economics (`addOnFor`); `canEditCosts` and
      `canEditPrices` tell the form. `deleteAddOn` needs `boat:delete` (`DELETE_ADD_ON`,
      as deleting a boat; it was `boat:edit` until 2026-12-22), and `listAddOns`'
      `canDelete` (passed page > `AdminAddOnsTable` > `AddOnFormModal`) hides Delete
      without it.
    - A captain's usual trip cost: blank on the person page without the economics
      (`captainTripCost`, `PersonCaptain.tripCost`), and `updateCaptainDetails` refuses
      it without `EDIT_CAPTAIN_COST` (`trip:edit` and `trip:view-economics`, as
      `setTripCosts`).
    - Brokers: the Directory's Rate, Owed and Paid this year (`brokerInfoFor`) and the person
      page's Broker panel's rate, Zelle, owed and paid (`brokerPanelFor`, `money: false`)
      need `commission:view-all`; `features/people/domain/people-money.ts`.
    - Owners: `getOwnerAccount`'s `payoutSetup` (how they're paid, the Zelle, bank last 4,
      what waits for approval), and the Directory's Owners pill's `ownerInfo.paidBy`, are null
      without `payout:view`; `updateOwnerAccount` then
      leaves the Zelle out; `refreshOwnerDirectDeposit` needs `payout:view` and answers
      only `stripeReady`. The owner page loads its payouts (`getOwnerPayouts`) and Kept by
      KOS (`getKeptByKosThisMonth`) only with their permissions, so a missing one leaves
      its block out and the page stands.
    - Timelines (spec 7): the trip page, the lead, the person page and the owner page
      build their timeline through one helper, `timelineForViewer(items, lens, {
      ownBrokerId })` in `features/history/domain/timeline-for-viewer.ts`. The lens is
      `moneyLens(holds)` (`shared/lib/auth/money-access.ts`: economics, payouts,
      commissions, company; the trip page asks `portalCan`, so an admin in `/brokers`
      reads a broker's). A viewer with the economics, `payout:view` and
      `commission:view-all` (admins, Finance) gets the timeline as it is, less `company.*`
      without `company:view`. Anyone else gets an allow-list: `EVENT_NEEDS` (keyed by every
      `EVENT_TYPES` value, so a new type won't compile until someone says what it needs)
      and `MESSAGE_NEEDS` (every template) name the money each line needs, and an
      unlisted or `null` type never shows. Off it: `owner_payout.*` and owner pay
      emails (economics and payouts), payout details (payouts), `commission.*` (but a
      broker's own), `broker.changed` and `trip.brought_by_set` (commissions),
      `boat.rates_changed`, `boat.owner_rates_changed` and a markup change in
      `boat.settings_changed` (economics), `company.*`, `settings.changed`,
      `team.alert`, an old-app "Financials captured" row. On it, the data goes (a message
      keeps its channel), an owner-pay note goes, an owner's own words
      (`trip.owner_confirmed`, `trip.owner_declined`, `trip.owner_reported_problem`) lose their dollar
      figures without the economics and a no for the price loses its note
      (`ownerWordsFor`, `features/trips/domain/owner-words.ts`, which the trip page's
      owner line uses on `ownerConfirmationNote` too), and a message to an owner reads as
      its template's label ("Email to sam@…: Their pay was sent"). The trip page's
      `forViewer` (owner names, other brokers, other trips) runs after it. No boat
      timeline exists yet; one would use the same helper.
    - Money: each tab loads, and shows, only with its door's permission
      (`MONEY_TAB_ACCESS`, `features/money/domain/money-tabs.ts`).
    - The Dashboard (PORTALS 9.1, BUSINESS-RULES 13.12): `getMoneyView()` (every trip;
      `allowed` = the economics, `hidden` = the `kos_hide_money` cookie, read only when
      allowed, `shown` = allowed and not hidden) and the pure `blocksFor(view)`
      (`features/reports/domain/dashboard-plan.ts`) decide which blocks the page mounts;
      a money block not mounted never calls its door. The money doors
      (`getDashboardPerformance`, `getDashboardBrokers` with `commission:view-all`;
      `getCashPosition` and `getOwnerPayouts` were removed 2026-12-27) keep their
      permission as the security line and never read the cookie. The mixed doors
      (`getUpcomingTrips`, `getDashboardSources`, `getDashboardTrips`) ask `getMoneyView`
      themselves and, when money isn't shown, answer with no amount: chip words
      (`readinessChips(…, { amounts: false })`), `sourceCounts` (gross zeroed before
      ranking) and `TripSlot`s. `setHideMoney` needs the economics. The cookie
      (`features/reports/hide-money.ts`, path `/admin`) is a display preference: it only
      removes money, and `/api/admin/assistant` never receives it.
    - Warnings and flags a money-free viewer sees name the problem without amounts: the
      trip page and Needs you already drop the owner-pay flags and "Use $480" without the
      economics, and the boat page's rate notices count, never price. A trip's flags sent
      to the browser (the trip page's `attention`, the person page's trips and assigned
      trips) go through `flagsForViewer` (`features/trips/domain/attention.ts`).
**Operations, Finance and Marketing (2026-12-21, staff roles spec "The roles")**
- Three department roles, `ops`, `finance` and `marketing`, written out in full in
  `permissions.ts` (above; never a spread of the admin's). None holds `owner:members`,
  `owner:move-boats`, `boat:edit-rates`, `payout:manage`, `team:manage`,
  `customer:delete`, or Better Auth's `user:set-role`, `set-email`, `delete`, `ban`,
  `impersonate` or `set-password`. Since 2026-12-22 admins hold none of `impersonate`,
  `set-password` or the session statements either (only `list`, `get`, `create`,
  `update`, `set-email`, `set-role`, `ban`, `delete`); super admins keep Better Auth's
  whole admin set. `shared/lib/auth/staff-roles.test.ts` pins every
  role against every action. All three hold `portal:admin`, so they are in
  `PORTAL_ROLES` (staff, never brokers who earn) and `isTeamLogin`; `ops` holds
  `trip:claim`, so it is in `TRIP_CLAIM_ROLES` (given and claims trips, "every admin"
  in the team's emails). With `trip:view-all`, Operations and Finance see every trip's
  team chat (`chatViewer`) and may post there; Marketing doesn't. Since 2026-12-22
  `recordConsent` takes `marketing:send` for `MARKETING_EMAIL`, so Marketing unsubscribe
  someone on the Mailing list (a past guest or lead included); `SMS` still needs
  `customer:edit`. Since 2026-12-23 adding contacts and exporting the list are
  `marketing:send` too, and Unsubscribe on a person's page is `customer:edit` with
  `customer:view-all` (`unsubscribePerson`), so Operations have it and brokers don't.
- **Offers** (2026-12-23). The pages open for `marketing:send` or `trip:discount`
  (`ADMIN_PAGE_ACCESS.offers`); making, changing, turning off and deleting one is
  `trip:discount` (`editOffer`, and every write in `offers.data.ts`). `getOfferPage`
  leaves out what the viewer may not have: the money needs `trip:view-economics`, the
  guests' trips `trip:view-all`, the specific customers `trip:discount`. So Marketing get the
  offers and their two counts. Putting an existing code on a trip is `trip:price`, not a
  discount (the table below).
- One per login: `departmentClash` (`features/users/user-roles.constants.ts`) refuses
  two of them, or one with any other assignable role, in `assignableRolesSchema` (every
  door that sets roles checks it again), "Operations, Finance and Marketing each stand
  alone: pick one, without Admin, Super admin or Broker." Settings > Workspace members gives one level
  per login (`TEAM_ACCESS`, `rolesForTeamAccess`: Super admin is `admin,superadmin`;
  `teamAccessOf` reads it back). Giving or taking one is `team:manage` (`inviteToTeam`,
  `setTeamAccess`), so only a super admin.
- **Settings > Workspace members** (`features/team/`, at `/admin/settings/members`,
  `ADMIN_MEMBERS_HREF`; since 2026-12-21, called Settings > Team at `/admin/settings/team`
  until 2026-12-22). The screens say workspace member and Members; the code keeps the
  team's names (`features/team`, `TEAM_ACCESS`, `team:manage`, `teamStatus`,
  `TEAM_REFUSALS`). Every door refreshes it with `revalidatePath("/admin/settings/members")`
  (`refreshPeople`, `features/users/user.actions.ts`). `getTeamPage` (`team.data.ts`,
  `user:list`) lists every staff login (`listStaffLogins`: roles holding `PORTAL_ROLES`,
  deactivated too) with its level, status (`teamStatus`: Deactivated, else Invited while
  `signInState` is "never", else Active), open trips and leads (`staffNumbers`), and when
  and by whom it joined (`joinedTeam` over `user.roles_changed`: the latest change from no
  portal role to one; no migration). `canManage` is `team:manage`. The doors are in
  `features/users/user.data.ts`, each `team:manage` plus its `user` permission.
  `assertManagesTeam(needs)` asks `team:manage` first ("Only a super admin can change
  someone's access."), then the Better Auth statements the door's calls need (`needs`),
  so an admin or Operations hears why, not a bare "not allowed". Every save is then
  emailed to the super admins (`alertAccessChange`, section 7):
  - `inviteToTeam`: a new email makes the login with the level's roles
    (`userService.createUser`), logs the change (`recordRoleChange`), then sends the
    set-up email in a try/catch (`email: "failed"` leaves the invite standing). An email
    that has a login returns `exists` and changes nothing; with `existing` it's given the
    level (`setAssignableRoles`, captain and crew kept), emailed only if it never signed
    in. `teamGrantRefusal` refuses a workspace member's login ("They're already a
    workspace member."), a broker's and a deactivated one.
  - `setTeamAccess(id, level | null)`: the level replaces every assignable role, so an
    older staff-and-broker login loses Broker (its record retired); null takes them off
    the team. Refused: a level for a broker or a deactivated login, null for one off the
    team, and your own super admin (checked before any read).
  - `setBrokerAccess(id, on)`: the Access row. On is refused for a team login and for a
    deactivated one (an active broker record nobody can sign in to); off is always
    allowed and keeps the level.
  - `withdrawTeamInvite`: `deleteLogin` (`user:delete`), only when `mayWithdrawInvite`
    holds: never signed in, no other role, no guest record, no owner team, no history
    (`loginHasNoRecords`). It passes `bareInviteOnly`, so `releaseLogin` reads the login
    again after `lockLogin` and refuses unless `isBareInvite` still holds: a sign-in
    leaves only rows that go with the login, and a role grant only a `roles_changed`
    event, which the history check doesn't count.
  - What each level can and can't do (the Access levels panel and the level cards, under
    the level's `PersonRoleChip`) is one table, `TEAM_ACCESS_LISTS`
    (`features/team/domain/access-levels.ts`, since 2026-12-22): each line is
    `{ words, check }`, its check a list of proofs, each a permission request run through
    `rolesCan(rolesForTeamAccess(level), …)` or an `ADMIN_PAGE_ACCESS` key (any one of its
    list, as `requirePage`). `access-levels.test.ts` runs every proof for its level: all
    hold on a Can line, none on a Can't line, and Super admin's empty Can't is checked
    against every KOS statement. It replaced the cards' paragraphs (the descriptions in
    `ASSIGNABLE_ROLE_LABELS`, which now holds names only; Broker's line is
    `BROKER_DESCRIPTION`) and the "Opens …" line (`teamAccessOpens`). A line that only
    names a page uses the page's name ("the Directory", not "people", since Marketing's
    Mailing list names guests too). The panel lists the levels in `TEAM_ACCESS`'s order,
    most access first; the level cards in `LEVEL_CARD_ORDER`, Super admin last, since
    neither sheet asks again before giving a level.
- Operations add a guest, captain or crew with `user:create`: Add person's `createUser`
  takes no roles (`createUserSchema` has none since 2026-12-22, so a role sent with it
  is dropped) and `userService.createUser` passes Better Auth no `role` when there is
  none to give (it then needs no `user:set-role`). The job is given after (`CREW_JOBS`,
  above). `getAddPersonChoices`
  answers `null` without `customer:edit` and `customer:view-all` (Finance, Marketing):
  the Directory shows no + and no sheet. The person page's ⋯ shows Make a captain, Make crew and
  Stop only with `CREW_JOBS` (`can.crewJobs`), and Deactivate only with `user:ban`
  (`can.deactivate`).
- An owner's team from the staff side (`inviteToOwner`, `resendOwnerInvite`,
  `cancelOwnerInvite`, `setOwnerMemberRole`, `removeOwnerMember`, `deleteOwnerAccount`)
  needs `OWNER_TEAM` (`owner:edit` and `owner:members`,
  `features/owner-accounts/domain/staff-access.ts`), so Operations change an owner's
  contact details (within `assertMayRoutePay`) but not its team; the owner page's Team
  is read-only without it. Admins hold both.
- Recording and correcting a Zelle, cash or check payment (`recordManualPayment`,
  `correctPayment`, `features/payments/staff-payments.data.ts`) open the trip with
  `assertTripAccess(tripId, "view")` and then ask the payment's own permission
  (`assertMoneyDoor`: staff without it get AccessDenied's own "You don't have access to
  that.", as at every other door; a broker "Only the KOS team can do that."), so Finance
  record and correct without `trip:edit`; the use cases check it again. Refunds keep
  the trip's "edit" (super admins).
- **Better Auth.** The admin plugin's `adminRoles` is `PORTAL_ROLES`, so it includes the
  three. With a custom access control it is read in one place only: impersonating a
  login holding one of those roles needs `user:impersonate-admins`, which no role holds
  (the plugin also checks at start-up that every name in it is a role). It grants
  nothing. Every `/admin/*` endpoint of the plugin is in `disabledPaths` (`auth.ts`), so
  none is reachable over HTTP; the app calls `auth.api.createUser` (`user:create`, plus
  `user:set-role` when a role is passed), `setRole` (Access, `user:set-role`) and
  `banUser`/`unbanUser` (`user:ban`) from its own doors, each checked by Better Auth
  against the same roles. `setRole` and `createUser` with a role are only reached
  through doors that check `team:manage` first (super admins). No migration: roles are
  words in `user.role`.

- Nobody can take away their own super admin or deactivate their own login, so a super
  admin is always left. The first ones come from
  `database/scripts/set-super-admin.ts <email>` (`--remove` takes it away and refuses the
  last super admin; `--dry-run` shows who would change). Giving it takes off Operations,
  Finance or Marketing (they stand alone on a login) and says so. It refuses the prod host unless
  run with `--prod --confirm-prod=<prod host>` from `main`, as `db:figures`.
- The screens follow the doors: Needs you's refund and owner payout rows read "Waiting
  for a super admin" with no button (`waitingForSuperAdmin`); Money's To pay reads "A
  super admin sends it" in place of Mark sent; Commissions has no Mark paid, Settings
  says Read-only (Broker rates is read-only for everyone since 2026-11-06: the rate is
  set on the broker's page); a staff or broker person page has no Access pencil,
  login pencils, password email, Deactivate or Delete; Trips' Next reads "Super admin ·
  refund $120"; a guest's Broker row has no ⋯; a broker's trip or lead reads "Only a
  super admin can move a broker's trip." (`assignLock` in
  `features/pipeline/domain/assign-picker.ts`). Since 2026-11-06 a broker's Broker
  panel reads "A super admin sets broker rates." for an admin, with no pencils, and a
  broker record with no login has no ⋯ for an admin.

**Outside brokers (2026-11-03)**
- A broker quotes for their own clients. They add a client, a lead or a trip, price it
  from the rate card plus add-ons, change it until it's booked, send the quote and the
  pay link, reply to the guest, and see their own commission and the boats.
- `trip:draft` is a broker's change to their own trip while it's Requested or Quoted:
  details, boats, notes (`assertMayChangeTrip` in the use case, which also lets
  `trip:edit` and the system through). Pricing follows the same stage rule.
- Everything else is the team's. `trip:edit` covers no-show, reopen, cancel, costs and
  the payment doors. `trip:confirm` covers the owner's yes, Ask again, captain and crew.
  `trip:claim`, `trip:mark-lost`, `inquiry:claim` and `payment:record-manual` are the
  team's too. A refused door says "Only the KOS team can do that." to a broker; staff
  without the action (Finance on a trip write or a lead's claim, assign or edit,
  Operations asking for pay later) get "You don't have access to that." from
  `assertTripAccess` and `assertInquiryAccess` (since 2026-12-22: they are the KOS
  team). A login's Delete refuses staff without `user:delete` at its door with the
  same words; "Only an admin can delete a login." in `assertMayDeleteLogin` and
  `deleteLogin` is only a backstop behind it.
- A broker's new guest is their client, and their new trips and leads are assigned to
  them (below). Every broker signs in (since 2026-11-06). A super admin adds one with
  Add person > Broker (`addBroker` in `features/commissions/brokers.data.ts`):
  1. An email that's already a login's is refused before anything is made
     (`EmailHasLogin`, an `InvalidFields` on email carrying that person's id, so the sheet
     links their page). A login whose email isn't confirmed is said so ("once they've
     signed in, open their page and turn on Broker in Access").
  2. Better Auth makes the login with the broker role in the same call, so the set-up
     email, worded when it's sent, says "as a broker".
  3. One use case, `addBrokerLogin`: the record (`ensureBrokerForUser` with
     `takeOverByEmail`), the role change in the log (`recordRoleChange`) and the rate
     (required), logged as `broker.changed` on the login with what a takeover changed on
     the record (active again, name, email, phone).
  4. The set-up email, only once that committed. If it didn't, the login stays with no
     record, nothing is sent, and the result says `accessIncomplete` ("Added, but their
     broker record and rate didn't save, and no email went. On their page, turn Broker off
     and on again in Access, set their rate in the Broker panel, then send the set-up
     email from ⋯.").
- `ensureBrokerForUser` runs whenever the broker role is granted (Add person > Broker,
  or Broker on a non-staff login's Access row, `setBrokerAccess`). A login that has a
  record keeps it.
  Else an outside record with no login and the login's email (normalized) is taken over
  (`reused`: one conditional UPDATE matching `user_id IS NULL`, so two logins can't both
  get it): linked, active again, named as the login (its phone kept when the login has
  none), its rate, Zelle, notes and commissions kept. Only when the login's email is
  confirmed (`email_verified`), or from Add person > Broker (`takeOverByEmail`: a super
  admin typed the address, and only that inbox can sign in): sign-up doesn't need a
  confirmed email, so otherwise someone could sign up with an old broker's address and be
  handed their clients. Never a team record, never one with a login. Else a new outside
  record. One login can't be an admin and a broker (`assignableRolesSchema` refuses it:
  "Admins don't earn commission: pick Admin or Broker, not both."), and Broker is never
  a team level (`teamAccessSchema`). An older admin's record is a team record.
- Brokers never see owners' names: they read "the owner". `is_team` marks a team
  record, which never has clients or earns; its older commissions were paid through
  payroll.
- Needs you and the bell give a broker only `BROKER_TYPES`: lead and request replies, a
  quote about to lapse, a late balance. Team alert emails reach a broker who is the
  trip's or lead's staff owner only for the same jobs (`BROKER_ALERTS` in
  `features/messaging/alerts.ts`); the rest go to `ADMIN_ALERT_EMAIL` alone.
- The screens follow the doors, and show nothing (not a disabled button) for what the
  viewer can't do:
  - Trips in `/brokers` has no whose pills, no Assigned column and no Claim: every row is
    their own. A broker's stale `?scope=` or `?staff=` is ignored (`getPipeline`).
  - The trip page reads `TripViewer`'s flags (`canEdit`, `canConfirm`, `canMarkLost`,
    `canDiscount`, the payment ones) through `pageRights`
    (`features/trips/components/trip-page/trip-page-rules.ts`): `canSend` for the team or
    the trip's broker, `canChange` for the team or the trip's broker until it's booked
    (`mayChangeTrip` in `features/trips/domain/staff-scope.ts`).
    A broker's booked trip keeps Email and Text in the reply box, without Log a call or
    Note. Trips' Next cell reads the same rights (`RowRights` in
    `features/pipeline/pipeline-rows.ts`): a step that isn't theirs reads
    "KOS team · {verb}".
  - The composer hides Discount, Assigned to and "I already have the owner's OK" behind
    its viewer flags. Its guest box says "pick one of your clients" (`ownClientsOnly`,
    the user's own `customer:view-all`), and shows the guest refusal in place: the words
    are `ALREADY_A_GUEST` in `features/customers/domain/guest-box.ts`, which
    `findOrCreateCustomer` throws.
  - The Clients pill shows only for a broker who adds clients (`showsClients` in
    `features/customers/clients.data.ts`, by `addsClients`, Add client's own rule): an
    admin in `/brokers` doesn't get it.

**A guest's broker, and who a trip is assigned to (rules 2.6, 5.2, 13.3; 2026-11-05)**
- A broker is an outside broker record (`is_team` false) whose login isn't an admin's
  (`isBrokerSql` in `features/commissions/queries/brokers.reads.ts`). The team, admins
  included, never has clients and never earns.
- `customer.broker_id` says whose client a guest is; null is KOS's own guest.
  - It's set when a broker makes a new guest, from Add client or the guest box
    (`findOrCreateCustomer`, linking to `getOwnBrokerRecord`). The team's work on a
    trip never sets it.
  - Only a super admin changes it: `setClientBroker`
    (`features/customers/use-cases/set-client-broker.ts`, `commission:manage`), from the
    person page's Broker row, to a broker who takes clients now, or to null. The
    guest's trips and leads already made don't move.
  - A broker is never their own client: when a broker's login is linked to their own
    client's record, `linkCustomerToUser` clears the link.
  - Each change is a `customer.broker_set` event on the guest, before and after.
- A broker takes work (`getClientBroker` and `WorkingBroker` in
  `features/customers/queries/customers.reads.ts`) while their record is active and
  their login holds the broker role and isn't deactivated. A client whose broker doesn't
  (retired, deactivated, or the login deleted) stays linked, and their new trips and
  leads go to the team.
- `trip.staff_user_id` and `inquiry.staff_user_id` (Assigned to) are the only person on
  a trip or lead: an admin, or the guest's own broker. `checkAssignee` in
  `features/pipeline/use-cases/assignee.ts` decides it on every path that sets it.
  - **New** (`assigneeForNew`): the client's broker while they take work, from any
    source, except a marketplace (Boatsetter, GetMyBoat and Bach are KOS's) and, on a
    public path, a guest matched by phone alone (only a login or an email counts).
    Otherwise staff keep it or give it to an admin, and a form, an email or a website
    booking leaves it Unassigned. A lead's trip keeps the lead's assignee while they may
    still have it (`keepsLeadTrip`: an admin, or the guest's broker now); otherwise it
    goes where a new one would.
  - **Moving** one to or from a broker moves its commission, so it needs
    `commission:manage` (super admins). Admins move KOS's among themselves and
    Unassigned. A broker's trip stays theirs while admins record payments, confirm, ask
    the owner and assign captains.
  - A marketplace lead goes to the admin who last worked the guest (`adminAssignee`).
  - The team's picker (`getAssignChoices` in `features/trips/trips-board.data.ts`, words
    in `features/pipeline/domain/assign-picker.ts`) offers the admins, and for a super
    admin the guest's broker. The admin lists tag a broker "Broker"; the broker portal
    never gets these fields.
- **Commission** follows the assignee: `syncTripCommission` takes the outside record of
  `trip.staff_user_id` (`getCommissionTrip`). Assigning or claiming a trip runs it, so a
  move away cancels the old broker's unpaid row.

**Stopping a job, and deleting people (2026-11-06)**
- **Stop being a captain / Stop being crew.** `endJob(raw)` in
  `features/profiles/profiles.data.ts` (`CREW_JOBS` and `assertMayGiveJobs`: admins and
  super admins on any login, themselves included; Operations not on their own, a staff
  or broker login, or one on an owner's team, section 9; `endJobAction` in
  `features/users/promote-user.actions.ts`):
  1. `takeOffUpcoming` (`features/trips/use-cases/take-off-upcoming.ts`), one
     transaction. It lists their upcoming trip boats (`listUpcomingJobBoats` in
     `features/trips/queries/trip-boats.reads.ts`: an open stage, Requested to
     Confirmed; not hidden until paid; not started; the boat still on the trip), locks
     those trips in id order and their boats (and the person's advisory lock, a
     captain's or a crew member's), lists again, and takes them off: a captain through `takeCaptainOff` (exported from
     `assign-captain.ts`: the same email, event and nulling as a manual removal), crew
     through `replaceCrew` and `trip.crew_changed`. A boat on a trip it didn't lock is
     "They were just put on another trip: try again." (409). Then `setJobStatus(tx,
     userId, job, "INACTIVE")`; the license and notes stay.
  2. `removeUserRole` in `features/users/user-access.service.ts` (Better Auth, outside
     the transaction): reads the roles fresh and removes only that one.
  3. `recordRoleChange` logs "Roles changed: removed Captain".
  Make a captain and Make crew follow the role and the profile
  (`canPromoteToCaptain(status, hasRole)` in `promote-eligibility.ts`); the services
  refuse only while the role is held and the profile is Active, On leave or Suspended,
  so making them again after a stop works.
- **Deleting.** Three doors, each with one use case that checks again under row locks
  and logs one `person.deleted` (section 6). A login goes in that same transaction
  (`releaseLogin`: the broker advisory lock and record, then `lockLogin`, the login's row
  `FOR UPDATE`, then the checks, then `deleteLoginRow` in
  `features/users/queries/logins.writes.ts`; its sessions and sign-in methods cascade, as
  Better Auth's `removeUser` would). Anything about to point at the login (a captain or
  crew assignment, a trip assigned to them, an event about them) takes a key-share lock
  on that row, so it either commits before the check reads it or fails on the missing row
  after; nothing is lost with the login.

  | What | Door | Who | Refused when |
  |---|---|---|---|
  | A guest record (customer) | `deleteGuest(raw)`, `features/customers/customers.data.ts` → `use-cases/delete-guest.ts` | Admins (`customer:edit`, `customer:view-all` and `customer:delete`). A broker's client: a super admin (`commission:manage`); an admin reads "They're X's client: a super admin can delete them." | A trip or lead (hidden ones too), an email or text sent, an unsubscribe or a STOP, a yes to texts, or their login on an owner's team that isn't KOS fleet (`guestDeleteBlock` in `features/customers/domain/guest-delete.ts`, from `guestHistory`). Since 2026-12-23 being on the mailing list doesn't block it: after COMMIT `forgetInResendFlow` removes their Resend contact. With a login, the login goes too (`user:delete`; below) |
  | A login | `deleteUser(id)`, `features/users/user.data.ts` → `deleteGuest` with its guest record, else `use-cases/delete-login.ts` | Admins (`user:delete`); a staff or broker login, a super admin (`assertMayDeleteLogin`); never your own | `loginHasNoRecords` is false (below), or it's on an owner's team (`onOwnerTeam`). Its empty broker record is deleted first (`releaseLogin`), since `broker.user_id` is set null when the login goes |
  | A broker record with no login | `deleteBrokerRecord(raw)`, `features/commissions/brokers.data.ts` → `use-cases/delete-broker.ts` | Super admins (`commission:manage`) | Commissions of any status, or clients (`brokerHistory`); a record with a login ("They sign in: …") |

- **The page offers Delete** only where the door would let it through (`mayDelete` in
  `features/people/people.data.ts`, `can.delete`). When the only thing keeping someone
  is something a person can lift, the ⋯ menu says it in Delete's place
  (`can.deleteBlockedBy`): "They're on an owner's team: remove them there first." (the one
  owner-team rule, `onOwnerTeamSql` in `login-history.reads.ts`, which `guestHistory`
  reads too) or, to an admin, "They're X's client: a super admin can delete them."
  (`liftableGuestBlock`).
- **What counts as a login's history** is `loginHasNoRecords`
  (`features/users/queries/login-history.reads.ts`; `userService.hasNoRecords` wraps it
  for the page): trips or leads as a guest, trips or leads assigned to them, a boat they
  captained or crewed, a payment they recorded, their broker record's
  commissions or clients, and any event they did or that's about them, except their
  own access and details lines on nothing but the login, `broker.changed` about their own
  (then empty) record, and, with `apartFromCustomer`, their guest record's own rows. So a
  broker added by mistake (roles and rate logged) can still be deleted, with the empty
  record. `database/scripts/clear-trial-test-data.ts`, the trial's one-off clean-up,
  copies this SQL: change both together.
- **Deactivating a broker record with no login** (`setBrokerRecordActive(raw, active)`,
  super admins): `is_active` off or on, logged as `broker.changed` on the admin. Off, it
  is marked deactivated (and leaves Broker rates, where it shows only while owed); anything
  owed stays payable on Commissions; Add person > Broker with its email reactivates it.
- **Deactivating a broker's login** changes nothing about their trips: the dialog lists
  their open trips (the person page's Assigned rows), which stay assigned to them, and
  reassigning is the team's. Commission and assignee reads have no ban check: a
  deactivated broker's trips still earn when they sync.
- **Tests.** Unit: `features/customers/domain/guest-delete.test.ts`,
  `features/commissions/broker.validation.test.ts`, `brokers.data.test.ts`,
  `use-cases/brokers.test.ts`, `domain/{broker-rates,broker-changes,commission-words}.test.ts`,
  `features/users/user.validation.test.ts`, `user.data.test.ts`,
  `features/profiles/{profiles.data,promote-eligibility,upcoming-jobs,captain-details.validation}.test.ts`
  and `features/trips/use-cases/take-off-upcoming.test.ts`. Database (`test/db`):
  `add-broker.test.ts` (Add person > Broker through the real Better Auth: the login, the
  record at the rate, the set-up email, taking over an older record, refusals),
  `broker-panel.test.ts` (the panel's figures equal Commissions' and Earnings', the Zelle
  write path, Broker rates' list), `person-page.test.ts` (the panel, the Stop items'
  trips and Delete per viewer), `delete-people.test.ts` (every delete and refusal, and
  the `person.deleted` lines), `crew-jobs.test.ts` (Make a captain with notes only, Stop
  and Make again, the crew page), and `broker-leaks.test.ts` (a broker is refused every
  people door: no person page or Broker panel, no adding, stopping or deleting).

**Which rows**
- Admins see everything.
- A broker sees only what is assigned to them (`staff_user_id` = them): trips, leads,
  search, the Calendar's guests, Needs you, and which Earnings rows open. That is their
  clients' work from the day each guest became theirs; KOS's older trips with the same
  guest stay KOS's. A trip or lead nobody has yet is "not found" to them, like anyone
  else's.
- Customers: a broker reaches only their own clients, the customers whose `broker_id` is
  their broker record (`clientOf` in `features/customers/queries/customers.reads.ts`;
  `customer:view-all` for everyone else). A login with no broker record has none. The
  composer's guest search and Clients find only them. An email or phone that is anyone
  else's, a login's included, is refused ("Already a KOS guest. Ask the team.") before
  anything is made, filled in or shown (`refuseOthersGuests` in
  `features/customers/use-cases/broker-clients.ts`). A broker changes a client's details
  only while the client has no login, and a new email or phone gets the same check.
- The Calendar shows a broker their own trips and those trips' holds; everything else is
  "Busy" with its hours and nothing more, not even its row's id (`scopeGridItem` in
  `features/availability/domain/calendar-scope.ts`). Find a free boat says only "Busy"
  to them (`unavailableReason` without `detailed`).
- A broker's lead that became a trip they can't open (the guest moved to another broker
  or to KOS before it was built, or the trip was moved since) reads only: no trip id
  (`assertInquiryAccess` leaves `convertedTripId` out, by the trip's own rule), no trip
  line on its timeline, and "This lead became a trip the KOS team handles now." Their
  old lead for a guest who isn't their client now can't be built ("This guest isn't
  your client any more. Ask the team.").
- An old `/admin/bookings` or `/brokers/deals` link resolves only to a trip or lead the
  viewer can open; anyone else's is not found (`resolveLegacyAdminLink`).
- A broker's trip and lead pages have no team alerts and no event data (a message keeps
  its channel), only their own commission's events, and no trace of who brought a trip
  in before 0095 (`timelineForViewer`, section 9's money block). Another broker who had it reads "another broker" (`hideOtherBrokers`
  in `features/trips/domain/hide-brokers.ts`). No other trip's KOS number or imported
  event title reaches them, in a write's error or warnings or on the trip's timeline
  (`features/trips/domain/hide-trip-refs.ts`: `ownTripsOnly` on the doors,
  `hideTripRefsInText` in the trip page's `forViewer`).
- This is enforced in `assertTripAccess` and `assertInquiryAccess`, the customer use
  cases, and every list and report's WHERE (`tripsInScope` in
  `features/trips/queries/trips.reads.ts`, `leadsInScope` in
  `features/inquiries/queries/inquiries.reads.ts`).

**Rules that depend on the data** are checked inside the use case with
`requireActorCan`:

| Rule | Needs |
|---|---|
| Cancelling a trip that received money. Closing with nothing received is `markTripLost` (`trip:mark-lost`). | `trip:cancel-paid` |
| Any discount, or a charter, cleaning or catalog add-on typed under its listed price. A discount the team gave may stay while a broker reprices the rest, as long as its share doesn't grow; so may an add-on already on the trip, at its price. A code isn't a hand discount: `checkDiscount` compares lines without an `offerId`. A charter for a length the boat has no rate for (`charterUnderRate`). A trip a broker moves is priced from the rate for its new length (`updateTripDetails`). | `trip:discount` |
| A marketplace source (Boatsetter, GetMyBoat, Bach: no service fee), unless the lead came in by it | `trip:discount` |
| Changing a trip once it's booked | `trip:edit` (a broker's `trip:draft` stops at booking) |
| Pay later | `trip:pay-later` |
| Owner pay on a trip | `trip:owner-pay`. Brokers price from rates, which set owner pay from the rate's net. |
| Refunds (super admins) | `payment:refund` |
| Corrections | `payment:correct` |

Brokers never see economics or owner pay. Views drop those fields without
`trip:view-economics`.

**Other actors**
- `STRIPE`, `CRON` and `SYSTEM` pass `actorCan` always.
- **Owners** go through the existing membership checks (`getMyOwnerContext`). Managers
  see no owner pay, payouts or earnings (11.5).
- **What owners see** (Luke's A2, since 2026-11-09): date, time, boat, guest count and
  occasion, and the guest's name, email and phone and the price KOS charged (the trip's
  total, `tripTotalCents` of its lines), for Owners and Managers alike, on charters the
  owner is part of (`ownerOnCharter`: asked or answered, or booked).
  - `OwnerAskFacts` carries the guest and the price; `ownerCharterView` takes `seesPay`
    (the Owner role) and `seesGuest` (the portal, on the owner's charters). The answer
    link (`/o/[token]`) passes `seesGuest: false`: the guest's first name only, no
    contact or price, since it works without signing in and can be forwarded.
  - The owner emails (`ownerCharterNote`) carry the guest and the price to every
    recipient; texts don't show them. The charter list and the boat calendar name the
    guest; the calendar never names one on a charter of the boat's earlier owner.
- **Guests.** `assertMyTrip(tripId)` passes when `customer.user_id` = the user. It also
  passes when the customer has no user, `customer.email` = the user's email, and the
  user's email is verified. Then it links them on the spot (`linkCustomerToUser`).

**No two-factor sign-in (rule 13.2, since 2026-11-02)**
- Luke: not required for anyone. Better Auth's `twoFactor` plugin, the admin step-up,
  `/admin/two-factor`, the authenticator step after a password sign-in and the
  two-factor emails are gone. `REQUIRE_ADMIN_2FA` is never set.
- The `two_factor` table, `user.two_factor_enabled` and `session.two_factor_verified_at`
  were dropped in 0094 (2026-11-04), with `user.username`, which `auth.ts` no longer
  sets. Better Auth's schema check, which every auth call waits on, passes against the
  Drizzle tables without them (`auth.test.ts`); a column it writes leaves `auth.ts` and
  the table together (SCHEMA §6, rule 8).

**Signing in (rules 2.2 and 2.4; 2026-11-06)**
- **Where it lands.** `landingFor(user)` in `features/auth/landing.ts` (pure, no "use
  client") is the person's own area, `{ href, label }`: the first of their places in one
  order (`areasFor` and `AREA_LINKS` in `shared/lib/constants/navigation-data.ts`, which
  start from `portalsFor`), else their profile.

  | Who | Lands on |
  |---|---|
  | Super admin, admin | `/admin`, "Admin" |
  | Broker | `/brokers`, "Broker portal" |
  | Owner or Manager of an owner account that isn't KOS fleet's (`isOwner`) | `/owner`, "Owner portal" |
  | Captain | `/profile/captain`, "Captain dashboard". The page sends one with no captain profile on to `/profile`. |
  | Crew (since 2026-11-06) | `/profile/crew`, "Crew trips": their booked trips (Reserved, Confirmed) from now, as the captain dashboard lists them (`getMyCrewTrips` in `features/profile/profile.data.ts`) |
  | Guest | `/profile`, "Your profile" |

  Someone with several goes to the first: admin, then broker, then owner, then captain,
  then crew.
- **A guest gives a name and a phone number first.** `afterSignInPath` sends a guest
  whose account lacks either (`mustCompleteAccount`: no area of their own, and
  `missingDetails` in `shared/lib/auth/account-details.ts`) to `/complete-account`,
  keeping the callback. `app/complete-account/page.tsx` shows `CompleteAccountForm`,
  which saves only what's missing (`completeAccountDetails` → `finishMyDetails` in
  `profile.data.ts`) and goes back through `/after-sign-in`. `missingDetails` is the one
  rule: the booking page and the save read it too. There is no gate elsewhere, so a
  session that predates the rule is asked at its next sign-in or booking.
- **A page they asked for wins.** `afterSignInPath(user, callbackUrl)` keeps the
  `?callbackUrl=` that `explicitCallback` (`features/auth/client/safe-redirect.ts`)
  accepts, else it's `landingFor`. `explicitCallback` takes `safeRedirectPath`'s
  same-site path, then refuses "/", anything off the site once decoded, and the sign-in
  pages (`/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/after-sign-in`,
  `/complete-account`,
  matched by whole path segment, decoded, in any case). So the booking page, trip
  emails, a page the proxy sent to sign-in, the owner invite and List your boat come
  back where they were, and the header's Sign in, which has no callback, lands in the
  area. The home page stays the home page.
- **One set of ways in.** `SignInWays` (`features/auth/components`) is the email code,
  the text code, Google and the password form, and takes `onSignedIn`. The sign-in page's
  card (`SignInPanel`) moves on to `/after-sign-in`; the booking page's pop-up
  (`AccountDialog`) stays where it is and lets the browser's session move it from step
  to step (sign in, confirm the email, the missing details), then carries on with the
  booking. `/sign-up` is gone; `next.config.ts` redirects it to `/sign-in`.
- **Every way in finishes at `/after-sign-in`** (`afterSignInHref(callbackUrl)`): an
  email or text code, a password, Google (its `callbackURL`; `errorCallbackURL` is
  `/sign-in` keeping the callback), List your boat's password sign-up and its Later, and
  a new password from a set-up or reset link. `app/after-sign-in/page.tsx` sits outside the (auth)
  group, is noindex and is left out of the sitemap with `/403`. It only reads the
  session: with one, it redirects to `afterSignInPath`; with none, to `/sign-in` keeping
  the callback. `signIn.email` still gets no `callbackURL` (Better Auth would answer with
  a redirect of its own).
- **Signed in already.** The (auth) layout (sign in, forgot password) sends a
  signed-in visitor to `afterSignInPath` with the request's own `?callbackUrl=`
  (`currentRequestParam` in `shared/lib/utils/auth-utils.ts`). It must give the same
  answer as `/after-sign-in`: a text code is checked in a server action that sets the
  cookie, so Next renders this layout again in the action's answer while the panel
  moves on (`app/(auth)/layout.test.tsx`). No server action on an (auth) page may set a
  cookie unless that still holds.
- **The wrong door.** `requireBrokerPortal`, `requireCaptain`, `requireCrew` and `requireOwnerPortal`
  send someone who doesn't belong to their own area (`wrongDoorPath`), or to `/profile`
  when their own area is that door, so a guard never sends anyone back to itself.
  `requireBrokerPortal` lets in brokers and staff whose role sees trips (`trip:view`);
  Marketing go to their own first page (Marketing's Calendar).
  `/admin` still sends them to `/403` (the proxy and `requireStaffPortal`). The 403 page reads
  the session: signed in, "You don't have access to that page." with one button to
  `landingFor` (its label) and a quiet View the website; signed out, Sign in. It's
  noindex.
- **The menus follow the same order** (`areasFor`). The site's avatar menu and the
  profile rail list Admin, Broker portal, Owner portal and Captain dashboard, as held,
  and Crew trips for crew who aren't captains (the captain dashboard lists a captain's
  crew trips too; `profileAreasFor`).
  The portals' `AccountMenu` has Your profile (`YourProfileLink`; Back to admin instead
  in Open as owner), then "Switch to …" for the other portals, then Captain dashboard
  for a captain or Crew trips for crew (UI-GUIDE, Top bar).
- **Set-up and reset links** open `/reset-password`, in its own route group,
  `app/(password-link)`, with the sign-in frame (`AuthFrame`) and no signed-in redirect,
  so a new staff member who signed in by code first can still choose a password.
  - Before the reset, the page asks the door `getResetLink(token)`
    (`features/auth/reset-link.data.ts`) whose link it is: the email, and whether it's a
    set-up. It reads Better Auth's own row through `internalAdapter` without spending
    the token, and answers null for a wrong, used or expired one, or a deactivated
    login's.
  - The browser then calls `authClient.resetPassword`, then `authClient.signIn.email`
    with the new password, so both keep their rate limits, and goes to `/after-sign-in`
    (`finishLink` in `ResetPasswordForm.tsx`). No server action sets a cookie there, and
    no email goes in an address.
  - Finishing a link signs that browser in as the link's owner, whoever was signed in
    there (accepted). When someone else is signed in, the page says so above the form:
    "You're signed in here as X. Choosing a password signs you in as Y instead." A dead
    link keeps its message, plus "Sign in with a code instead". Links last one hour (one
    Better Auth setting for every reset).
- **The password emails** (`sendResetPassword` in `auth.ts`, template
  `auth.reset_password`) are chosen when they're sent, by `passwordEmailFor` in
  `features/users/sign-in-state.ts` (pure):
  - **Set-up** for a login an admin made that has never signed in (`signInState`
    "never": no first sign-in recorded, no account row of any kind, and neither the
    email nor the phone confirmed). The first sign-in, any way in, is recorded once on
    the login (`user.first_signed_in_at`, 0096): `markFirstSignInHook`, Better Auth's
    `session.create.after` hook in `auth.ts`, writes it when the first session is made,
    skips a session someone else opened as them (`impersonatedBy`), and never fails a
    sign-in. Nothing clears it, so a code-only guest whose confirmed email or phone is
    changed, with no session left, still reads as signed in. The other marks still
    count, should that write ever fail. One read, `loginMarksOf`
    (`features/auth/queries/login-marks.reads.ts`), gives the password emails, the reset
    link's page and the person page the same marks. Subject "You've been added to
    KOS Yachts". It says what they were added as, from `user.role` when it's sent ("an
    admin" for admin or super admin, "a broker", "a captain", "crew"; several joined
    plainly; nothing for none), and to enter their address on the sign-in page for a
    code. The button is "Sign in with a code" (`/sign-in`, no email in the address);
    "Or choose a password" is a smaller link (the reset link). Nothing about who added
    them, Google or the app.
  - **Choose a password** for any other login with no password (a code, Google or text):
    "Choose a password for your KOS Yachts account". Never "created for you".
  - **Reset** for a login with a password.
  - None for a deactivated login. Forgot password answers the same for every address.
  - In development the link is printed: `[auth] account setup link for …`,
    `first password link`, `password reset link`.
- **Who gets the set-up email.** Settings > Workspace members > Invite member sends it from `inviteToTeam`
  once the login and its role change are saved (since 2026-12-21; a failed send leaves
  the invite, and Resend invite is `sendUserPasswordEmail`), and Add person > Broker from
  `addBroker` once the broker record and rate are saved (since 2026-11-06): both set the
  roles inside `auth.api.createUser`, so the words are right. Giving an existing login
  that never signed in a level sends it too. Add person > Captain or Crew sends nothing at create. The page then
  opens Make a captain or Make crew (`?promote=`), and saving it sends the email
  (`promoteToCaptain` and `promoteToCrew` with `setUpEmail`) if the login still hasn't
  signed in, so it names the role. A failed send never fails the save. Someone who
  already has a login and is given a role later gets no email.
- **The admin's side uses the same rule.** The person page's ⋯ sends whichever email
  fits now (`sendUserPasswordEmail`): "Send set-up email", "Send a link to choose a
  password" or "Send password reset email". It's hidden for a deactivated login, and the
  door refuses one ("They're deactivated, so they can't be sent one. Reactivate them
  first."). Login details' How they sign in reads "Not signed in yet" for a login that
  never has.
- **Deactivated.** One message, whichever way in: "This account has been deactivated. If
  you think that's a mistake, contact us at contact@kosyachts.com." (`DEACTIVATED_MESSAGE`
  in `features/auth/deactivated.ts`, no "use client"). It's the admin plugin's
  `bannedUserMessage`; the code stays `BANNED_USER`. Each web form maps the code, never
  the server's text: an email code (`email-code.ts`), a password (`email-auth.ts`),
  Google (`googleErrorMessage` in `features/auth/client/google-error.ts`, shown by
  `SignInPanel`, from `?error=BANNED_USER`; `error_description` is never
  shown), a text code (`phone-account.flow.ts` passes `BANNED_USER` through) and the
  reset form's sign-in. Codes still go to every address and number, and sign-up and
  Forgot password still answer the same, so only whoever reads that inbox or phone
  learns the account is deactivated. Deactivating also deletes the login's set-up and
  reset links (`userService.setDeactivated`), which would still set a password. The
  iPhone app keeps its own words.
- **Who may ask for an emailed code** (2026-12-30; `answeredWithoutSending`, first in
  `beforeAuthHook` after the redirect check, so a refusal counts nothing). From
  2026-12-26 programs asked for sign-in codes for lists of strangers' addresses, about
  100 a day, each from its own connection and once per address, so no count per caller
  or per address stopped them; the emails bounced or were marked as spam.
  - **A browser on our pages** carries Vercel BotID's proof: `instrumentation-client.ts`
    starts it (`initBotId`, package `botid`) for
    `POST /api/auth/email-otp/send-verification-otp` (`shared/lib/auth/code-send.ts`),
    and `sentByBot` (`shared/lib/auth/bot-check.ts`) reads BotID's answer on the server.
    A request without the proof, or one BotID calls a bot, is refused: 403
    `NOT_A_BROWSER`, worded by the forms (`features/auth/not-a-browser.ts`,
    `codeErrorMessage`).
  - **Only on Vercel** (the live site and dev.kosyachts.com). The server checks nothing
    without `VERCEL`, and the browser starts nothing without `NEXT_PUBLIC_ON_VERCEL`
    (set from `VERCEL` at build, `next.config.ts`): BotID's script is served by Vercel,
    so a production build run on a computer would wait for a script that isn't there.
  - **When BotID can't answer** (an outage, or OIDC switched off in the Vercel project)
    the request goes on and the error is logged: sign-in never closes because the check
    broke. When the browser can't make the proof (the script was blocked), the request
    fails before it leaves and the form says no code was sent (`askForCode`).
  - **The level** (Basic, or Deep Analysis at $1 per 1,000 checks on Pro) is the Vercel
    project's setting (Firewall > Rules); the code names none, so switching it needs no
    release.
  - **The iPhone app** can't carry the proof, and anything can send its Origin
    (`fromMobileApp`). Through that door only an address that already has a login is sent
    a code; any other gets the same `{ success: true }` and no email (MOBILE.md, phase 2).
  - **Not behind it:** the website's question forms and the news sign-up (their own
    limits and the news form's hidden field), and a code by text.
  - Tests: `shared/lib/auth/bot-check.test.ts`, and "who may ask for an emailed code" in
    `email-proof.test.ts`.
- **Code limits** (`shared/lib/auth/code-limit.ts`):
  - **Email codes:** 3 per address per 10 minutes, sign-in and confirm-email codes
    alike (`limitCodesPerAddress`, at the top of `beforeAuthHook`, before
    `confirmByCodeOnly`). A confirm-email code counts only when it will go, asked for
    signed in as that address; `confirmByCodeOnly` refuses the rest and sends nothing.
    The address is trimmed, lowercased and checked before it's counted. The count is a
    `rate_limit` row keyed `code-send:email:<sha256>`, written through Better Auth's
    adapter, so every server shares it: a fixed window from the first send; a refusal
    adds nothing; two servers can't both take the last place. The refusal is Better
    Auth's own 429, "Too many requests. Please try again later.", with `X-Retry-After`.
  - **Per caller** (Better Auth's key is the IP and the path), a looser backstop for an
    office or a phone carrier: 20 code sends and 30 code sign-ins per 10 minutes.
    Guessing stays bounded per address: 3 codes of 5 tries.
  - **Text codes** (`sendSignInCode`): 10 per caller, then 3 per number, per 10 minutes,
    in the same table. A caller over its limit doesn't use up the number's.
  - **Tries at what a stranger can reach** (`takeTry`, `shared/lib/auth/try-limit.ts`)
    count there too, under a hash of who or what is trying: checking a text code (8 per
    number per 10 minutes), finishing a phone sign-up, the owner invite, the website's
    forms (5 per form and caller, 3 per email address), the news sign-up and Tell KOS.
    When the database can't be read, this server's own count stands in.
  - No window is longer than an hour: Better Auth deletes `rate_limit` rows older than its
    longest rule (`/sign-up/email`).
- **Sign-up** (`signUpSchema`, shared by the owner invite and List your
  boat): first and last name, 1 to 50 characters each, trimmed; email; password; a phone
  only if they give one (empty, or a valid number). `accountDetailsSchema` beside it is
  Complete your account's: the same name rule and a phone that must be a number. The iPhone app's
  `profileUpdateSchema` is a separate schema. Nothing about marketing is asked or
  recorded: `EmailOffersLine` by the button says that offers and news come by email (rule
  14.2, since 2026-12-23). The iPhone app doesn't show the line yet (BACKLOG section 7).
- **Tests.** Unit: `features/auth/landing.test.ts`, `safe-redirect.test.ts`,
  `app/after-sign-in/page.test.ts`, `app/(auth)/layout.test.tsx`,
  `app/(auth)/sign-in/page.test.ts`, `auth-utils.test.ts`, `navigation-data.test.ts`,
  `features/profile/profile.nav.test.ts`, `app/(root)/(misc)/403/page.test.ts`,
  `app/no-index-pages.test.ts`, `features/auth/client/email-auth.test.ts` (Google's
  `callbackURL`), the browser's hand-offs to `/after-sign-in`
  (`features/auth/hooks/useAuth.test.ts`, `components/SignInWays.test.ts`,
  `components/ResetPasswordForm.test.ts`), `features/users/sign-in-state.test.ts`,
  `features/auth/deactivated.test.ts`, `phone-account.flow.test.ts`, `templates.test.ts`,
  `shared/lib/auth/code-limit.test.ts`, `email-proof.test.ts` (the per-address limit, in
  Better Auth's memory store with a `rateLimit` table), `phone-sign-in.data.test.ts`,
  `validations.test.ts` and `app/metadata-titles.test.ts` (UI-GUIDE, tab titles). The
  "no `use client`" guards in `landing.test.ts` and `deactivated.test.ts` follow every
  import (`test/module-graph.ts`). Database: `test/db/sign-in-landing.test.ts` (real
  sign-ins for every role and two-role logins, callbacks, the (auth) layout, the
  reset-link door, and a set-up link that ends signed in), `account-emails.test.ts`
  (who gets which email; deactivated logins and their links; an impersonated session
  isn't a first sign-in), `code-limit.test.ts`, `sign-in-http.test.ts` (signing in end
  to end over `/api/auth`: every role by password, a deactivated login by password,
  email code and text code, a set-up link to the area, Forgot password answering the
  same, the per-address 429; every way in records the first sign-in, and later ones
  change neither it nor `updated_at`) and `first-sign-in-backfill.test.ts` (0096's
  backfill, as written, on one login per old mark, rolled back).

**Sign-in safety (2026-10-30, from the night's auth review)**
- **Better Auth's admin endpoints are off over HTTP.** All 15 of the admin plugin's paths
  in 1.7.7 are in `disabledPaths`: `/admin/set-role`, `get-user`, `create-user`,
  `update-user`, `list-users`, `list-user-sessions`, `ban-user`, `unban-user`,
  `impersonate-user`, `stop-impersonating`, `revoke-user-session`,
  `revoke-user-sessions`, `remove-user`, `set-user-password` and `has-permission`.
  - Over HTTP they skipped every app rule: the delete guard, role history and the broker
    row, un-confirming a changed email, and who acted as whom (an impersonation session
    is hidden from the person's own session list).
  - Better Auth checks `disabledPaths` only in its HTTP router, so the app's own server
    calls in `features/users` (`auth.api.createUser`, `setRole`, `banUser`, `unbanUser`,
    behind `assertCan`) keep working. A login is deleted by the delete's own transaction
    (`deleteLoginRow`), not `removeUser`.
  - The unused `adminClient` is gone from `auth-client.ts`.
  - `shared/lib/auth/auth.test.ts` fails if an upgrade adds an `/admin/` endpoint that
    isn't listed, and checks that a POST to set-role, update-user or impersonate-user
    answers 404.
  - So "Log in as this customer" (BACKLOG 5) has to be an app action with its own log.
- **An email confirmed from outside the account turns its phone off.** Phone sign-up
  takes any email, and texted-code sign-in trusts `phone_verified` alone. Without this
  rule, someone could sign up first with a stranger's email and their own phone, then
  still sign in by text after the real owner confirmed the email and their trips linked
  to the account. So `phone_verified` goes false **in the same write** that confirms the
  email, before any customer link reads it. It's the mirror of Better Auth's
  `revokeUnprovenAccountAccess`, which clears passwords, Google links and sessions but
  doesn't know our phone sign-in. "From outside" means:
  - an email-code sign-in into an unconfirmed account (always):
    `databaseHooks.user.update.before` (`forgetPhoneWhenProvenFromOutside`), which sees
    the endpoint's own request. (A confirm code can't come from outside any more, and no
    link confirms anything, see below; both paths stay in the hook as second guards, a
    link always counting as from outside.)
  - a finished password reset (`onPasswordReset`);
  - a first confirmation by accepting an owner invite (`acceptInvite`, which writes the
    database directly). The reviewer judged this one unnecessary, since accepting
    always happens signed in as the invited email; dropping it is one `.set()`.

  A code typed while signed in as the account (the booking's email step, profile's
  Verify, the profile's email change) keeps the phone. The cost: a genuine phone sign-up who later confirms their email from outside
  signs in by email after that, not by text, and profile has no "verify my phone again"
  step. `email-proof.test.ts` runs the real hook inside Better Auth's in-memory adapter.
- **An email is confirmed by code, never by a link (AUTH-2).** A password sign-up takes
  any email and signs the person in. Its old "Confirm my email" link, which anyone could
  re-send without a session, let the real owner of the address confirm the account while
  whoever signed up kept their password and session, and the owner's trips then linked
  to it. Now (`auth.ts`, `confirmByCodeOnly` in the before hook):
  - **Every link to `/verify-email` is refused**, whatever its token: a plain confirm
    link, or the old email change's approve and confirm-new links. It confirms and
    changes nothing, and redirects, with no error page, to
    `/profile/settings?confirm=code` (the code step, open, for an unconfirmed account) in
    a signed-in browser, else to `/sign-in` (`oldEmailLinkTarget`).
  - **The code needs the account's session.** `/email-otp/verify-email`, and asking for
    an `email-verification` code, are refused unless the request is signed in as the
    email in the body (lowercased, trimmed): 403 `SIGN_IN_TO_CONFIRM_EMAIL`, "Sign in
    first, then enter the code." The refusal comes before the code is checked, so it
    spends no tries. Every caller is `VerifyEmailStep` (booking, paying, a trip link,
    profile's Verify, the sign-up form), which always runs signed in.
  - **Nothing sends a confirm link.** `/send-verification-email` is off
    (`disabledPaths`), `sendOnSignUp` is false, and there is no
    `emailVerification.sendVerificationEmail`, so Better Auth sends no link anywhere (it
    skips them without it) and its link-based email change refuses.
  - **`autoSignInAfterVerification` is off.** It only reached links (refused) and the
    code, where it swapped the signed-in session for a new one (leaving the old session
    behind).
  - **An admin changing someone's email** (`user.service.ts` `updateDetails`) sends
    nothing; the email shows Unverified until the person confirms it by code.
  - **The code email says what it's for** (`auth.sign_in_code` with `purpose`): sign in,
    "Your code to confirm your email", and the email change's two (below). Codes of the
    password-reset kind, whose endpoints are off, aren't sent.
  - **The sign-up form** (`AuthForm`, after `signUpWithEmail`; List your boat) shows the
    code step, "Confirm your email", with a quiet Later. It doesn't refresh the page
    before moving on. An owner
    invite's sign-up has its own form (`InviteCreateAccount`) and no code step: accepting
    the invite with that email confirms it.
  - Don't use emailOTP's `overrideDefaultEmailVerification`: it gives Better Auth a
    `sendVerificationEmail` again (sending codes from its link paths, outside these
    rules), and that alone turns its link-based email change back on for server calls.
- **The profile's email change is by code too (AUTH-2's option (a)).** The old flow
  (Better Auth's `/change-email`) ended with a "Confirm my new email" link that worked
  for whoever opened it, even signed out (it signed them in): someone could sign up with
  their own address and a password, change the email to a stranger's, and take the
  stranger's address and trips when the stranger clicked. Now it's emailOTP's change-email
  (`changeEmail: { enabled: true, verifyCurrentEmail: false }`) plus the before hook
  (`approveEmailChangeFirst`, the comment over `EMAIL_CHANGE_REQUEST_PATH` says why), all
  typed into the signed-in profile (`EmailChangeField`, via `requestEmailChangeCode` and
  `changeEmailWithCode` in `features/auth/client/email-code.ts`):
  1. The new address, then `POST /email-otp/request-email-change { newEmail }`.
  2. **A confirmed account proves its current inbox first.** That first ask emails a code
     to the current address (purpose `approve-email-change`, naming the new address: the
     notice the old approval link gave) and answers `{ success: true,
     currentEmailCodeSent: true }` without touching the new address. The same call with
     `otp` spends it. The code is its own kind (`approve-email-change-otp-<current>-<new>`
     in `auth_verification`, hashed like the plugin's, single use, 5 tries, 10 minutes),
     so it approves only the change it names. A right one marks this session approved
     for that change, current address and new, for 10 minutes
     (`email-change-approved-<sessionId>`), so "Send a new code" doesn't ask again;
     another session of the account does have to, and so does this one once the
     account's email has moved on (changed in another session, say).
     An **unconfirmed** account skips this step: its address may be a typo nobody reads,
     and nothing is linked to it yet. That's why the plugin's `verifyCurrentEmail` is off:
     it asks every account. Anything else from a confirmed account (no session, a bad
     address, no approval) is refused in the hook, so nothing reaches the endpoint
     unapproved.
  3. **Better Auth emails the new address a code** (purpose `change-email`: "Your code to
     change your KOS Yachts email to this address"). If the address already has an
     account it sends nothing and answers the same, so the profile can't be used to
     find out who has one; the step's "No code?" line explains that without saying
     which.
  4. **`POST /email-otp/change-email { newEmail, otp }`** sets the new email, confirmed,
     calls `afterEmailVerification` (an account with no customer yet links the one with
     that address, as a confirmed email does; one that has a customer moves its email to
     the new address, unless another customer has it: `linkCustomerToUser`), and rewrites
     the session cookie with it; other sessions carry on. The phone stays verified: the
     path isn't in `EMAIL_PROOF_PATHS`, as it's inside the account.
  - **The code works only in the account that asked.** Both endpoints run Better Auth's
    `sensitiveSessionMiddleware` (a valid session, read from the database; in 1.7.7 it
    doesn't check the session's age), and the new address's code is stored under the
    account's current address and the new one. Signed out it's a 401, in another account
    it's a wrong code, and it can't sign in or confirm anything. A stranger who gets one
    can only make the change by handing the code to the person who asked, which its
    email warns against.
  - Rate limits: 5 per 10 minutes on each of the two paths (the approval code's tries
    go through the first).
  - `/change-email` is in `disabledPaths`, and `user.changeEmail` isn't set (so
    `auth.api.changeEmail` answers `CHANGE_EMAIL_DISABLED` on the server too). The old
    `auth.verify_email` and `auth.change_email` templates are gone.
- **The links left in account emails are safe because they don't confirm an email.**
  - The password emails' link (`auth.reset_password`, Better Auth's
    `/reset-password/:token`; the set-up email's "Or choose a password"): the link only
    opens the form, and setting a password with it proves the inbox it went to.
    `onPasswordReset` marks the email confirmed and turns the phone off.
  - The owner invite (`owner.invite`, `/owner-invite/<token>`): accepting needs a
    sign-in with the invited address. Since 2026-11-09 (Batch 6) its page signs in with
    that address without showing it: `features/owner-accounts/invite-sign-in.data.ts`
    reads the invited email from the token and calls Better Auth on the server
    (`auth.api.sendVerificationOTP` and `signInEmailOTP` for a code, `signUpEmail` for a
    new password), so the app's hooks run (3 codes per address per 10 minutes, the
    breached-password check, the deactivated check) and `nextCookies` sets the session.
    The HTTP route's per-caller limits don't apply to a server call, so the doors keep
    their own per caller and per invite (`takeTry`). Google, a code by text and a
    password sign-in go through the browser as everywhere else. Every way in ends at
    `/after-sign-in` with the invite (`?join=1`) as the page to come back to, and the
    page joins at once when the signed-in email is the invited one. A sign-up there
    skips the confirm-email step: joining confirms the email.
  - Forgot password keeps `?callbackUrl=` (`withCallback`): the reset email's link
    (Better Auth's `redirectTo`) lands on `/reset-password?callbackUrl=…`, and choosing
    the password goes on through `/after-sign-in` to that page.
  - The error words for Better Auth's codes (`authErrorMessage`, `codeErrorMessage`)
    live in `features/auth/auth-errors.ts`, plain functions, so the browser's forms and
    these server doors say the same thing.
  - Opening either signs nobody in. Choosing a password does: the form signs in with it
    straight after (Signing in, above).
- Tests: `email-proof.test.ts` runs the app's own hooks, email settings, disabled paths
  and emailOTP options inside Better Auth 1.7.7 on its in-memory adapter, recording what
  would be emailed: old links redirect, confirm codes outside the session are refused,
  a confirmed account must approve from its current address and can't skip it, an
  unconfirmed one goes straight to the new address, the new address's code works only
  in the asking account (the attack above fails), an existing address gets nothing,
  the customer links and the phone stays. `auth.test.ts` checks the disabled paths
  answer 404, the email change's settings and limits, and what each code email is for.
- **The phone sign-up proof is single-use.** The proof (`phone-booking-proof.ts`, an
  HMAC labelled sign-up, 15 minutes) carries a random id.
  - `completePhoneSignUpFlow` spends it first: the phone-booking plugin's
    `spendPhoneSignUpProof` inserts an `auth_verification` row whose id is the proof's
    (identifier `phone-signup-proof:<id>`, expiring with the proof). A second spend hits
    the primary key: "That code has expired. Request a new one."
  - When the try signs nobody in ("An account with this email already exists…"),
    `returnPhoneSignUpProof` deletes the row, so a genuine guest can fix the email.
  - `completeSignUp` is limited to 5 tries per proof per 15 minutes and 10 per address
    per 10 minutes (`takeTry`: one count for every server, as for the codes; Signing in,
    above).
  - One text no longer lets someone check a run of emails for an existing account.
- **Sign-in redirects stay on the site.** `safeRedirectPath` resolves the path against a
  placeholder origin and keeps it only if the origin didn't change, returning path,
  query and hash. A tab or newline in `?callbackUrl` can't reach another site any more.
  Which callbacks count (`explicitCallback`), and where signing in lands without one, is
  in Signing in, above.
- **One auth secret.** `authSecret()` (`shared/lib/auth/auth-secret.ts`) is
  `BETTER_AUTH_SECRET || AUTH_SECRET`; an empty value counts as unset, as in Better Auth.
  Better Auth, the texted-code proofs, the unsubscribe links (`unsubscribe-link.ts`) and the
  owner answer links (`owner-link.ts`, which reads `OWNER_LINK_SECRET` first) all read it,
  each HMAC labelled. `NEXTAUTH_SECRET` is
  no longer read. The trial sets `AUTH_SECRET`; check which name production sets in
  Vercel.
- **Emails about the account.**
  - A failed account email is logged by template and user id (`sendAuthEmail`), never by
    address.
  - An owner's payout details: `saveZelle` and `choosePayoutMethod` call
    `recordPayoutDetailsChange`, which logs `owner_account.payout_details_changed` on the
    owner's timeline with the old and new values and who saved it (staff edits too).
    When an Owner made the change in the portal, the team also gets an alert after commit
    (`notifyPayoutDetailsChangedFlow`, `alertTeam` to `ADMIN_ALERT_EMAIL`, once per
    change): "If it looks wrong, call the owner before sending any Zelle." No payout is
    held (BACKLOG, Waiting on Aidan).
  - Every Owner on the account is emailed too (`owner.payout_details_changed`, keyed by
    the event), never Managers and never a stand-in `@kos.placeholder` address.
- **Deactivate and reactivate are logged** (`user.deactivated`, `user.reactivated`, with
  who), on the person (`recordDeactivation`), and so is every staff change to a login's
  email, phone or name (`user.details_changed`, `recordLoginDetailsChange`; a new email's
  line says "not confirmed yet", since it isn't until they type its code, and a stand-in
  address reads "none"). Like a self-only role change,
  none of them count as history that blocks deleting a login made by mistake.
- **Stops and deletes are logged** (since 2026-11-06): Stop being a captain or crew as a
  role change on the person, with each trip's own captain or crew line; a delete as one
  `person.deleted` on whoever did it, name only, since the deleted record's own events
  go with it (section 6).
- **Old sessions go.** The daily job's `clear-old-sessions` step deletes sessions that
  expired more than 30 days ago, up to 1,000 a run, keeping each person's newest (the
  Directory list's "Last activity" reads it). Better Auth deletes an expired
  session only when its cookie comes back.

---

## 10. Errors, and how the UI calls the data layer

- **`UserFacingError(message, status)`** and its subclasses are safe to show:

  | Class | Status | Use |
  |---|---|---|
  | `AccessDenied` | 401, 403, 404 | |
  | `InvalidFields` | 400 | |
  | `SlotTakenError` | 409 | Carries `SlotConflict[]`, a type local to `errors.ts` |
  | `StageError` | 409 | "KOS-1042 is Lost: reopen it first" |
  | `RuleError` | 400 | Carries `RuleViolation[]` with a `hard` flag. Warnings can be resubmitted with `acknowledgeWarnings`. |
  | `ConflictError` | 409 | |

  Anything else is a bug: it's logged, and the person sees a generic message.
- **Queries translate Postgres errors.** 23P01 on `busy_time_no_overlap` →
  `SlotTakenError`. 23505 on a known constraint → `ConflictError`. `shared/lib/errors.ts`
  imports nothing from features.
- **Server pages** `await` door reads. A record that isn't there is `notFound()`: the
  page checks for null, or catches the door's 404 (`.catch(() => null)`). A 401 redirects to
  `/sign-in?callbackUrl=…`, the parameter the proxy already uses.
- **Client components** call `"use server"` actions:

  ```ts
  export async function cancelTripAction(raw: unknown): Promise<ActionResponse> {
    try { await tripDoor.cancelTrip(raw); revalidateTrip(...); return { success: true }; }
    catch (e) { return actionError(e, "Couldn't cancel the trip."); }
  }
  ```

- **Doors:**

  ```ts
  export async function cancelTrip(raw: unknown) {
    const input = parseOrThrow(cancelTripSchema, raw);
    const { user } = await assertTripAccess(input.tripId, "edit");
    return runUseCase(tripUseCases.cancelTrip, input, staffActor(user));
  }
  ```

  Doors never call other doors.
- **Routes** use `apiErrorFrom`. **Webhooks** check the signature, then call a flow.
  Throwing returns 500, so the sender retries.

---

## 11. Module contract

Every signature below is the contract. W2-0 wrote each file that didn't exist yet,
with these exports and `throw notImplemented("<file>#<name>")` bodies, so the build was
green from day one. None of those bodies is left, and the cleanup after wave 4 deleted
`notImplemented` too.
- **Changing a signature** in waves 2 and 3 went through the lead.
- **Types.** `NewX` and `XRow` mean the Drizzle `$inferInsert` and `$inferSelect` of
  table X, exported from the feature's `*.types.ts`.
- **Timestamps.** Every timestamp is a `Date`.
- **Local dates** are `LocalDate` strings, "YYYY-MM-DD", in the region's time zone.

**Contract changes the lead approved during the build.** The signatures below already
show them.

| Where | Change | Why |
|---|---|---|
| `reserveIfPaid` (11.7) | Takes `asOf?: Date`: the moment "needed to reserve" is judged at. Its region-local date is the `today` given to `requiredToReserveCents`. `recordCheckoutPayment` passes the payment row's `createdAt`. It defaults to `ctx.now`. | A deposit offered before the due date still reserves when it settles after it. Event rows and hold times still use `ctx.now`. |
| `TripEmailData.boats` (11.16) | Each boat carries `tripBoatId` | A per-boat message (`guest.trip_details`) picks its boat by id, never by position |
| `sendMessage`, `sendNow` (11.12) | Generic in the template: `sendMessage<T extends TemplateName>(m: OutgoingMessage<T>)`, and the same for `sendNow` | The data is type-checked against its template |
| `TemplateData["guest.trip_link"]` (11.12) | `holdExpiresAt: string \| null`, an ISO time | The message row keeps the data as JSON, and a retry renders from it, so times travel as strings |
| `insertPendingStripePayment`, `insertManualPayment` (11.9) | Both take `createdAt: Date`, which is `ctx.now` | Settling judges "needed to reserve" on the day the checkout opened, and the sweeper ages the row, both on the use cases' clock (section 2, rule 7) |
| `completeEndedTrips`, `loseExpiredTrips` (11.7) | Return a `failed` count too | Each trip runs in its own savepoint. A job step that counts failures isn't ok (section 8). |
| `listBusyWindows` (11.8) | No operating hours in the windows | Operating hours limit when a trip starts and ends; they aren't busy time (5.6) |
| `getFeedBusy` (11.8) | Returns `busyUntil` as well as `endsAt` | The feed exports the end plus the turnaround (5.6) |
| `runJob` (11.14) | Returns `JobRunOutcome`, which adds `skipped?: "already_running"` | Another run of the same job is still going, and two runs must never overlap (section 8) |
| `reverseTransfer` (11.10) | Returns `Promise<number \| null>`: the total Stripe says is reversed, or null when it refused or didn't answer | The owner's held amount moves by what Stripe actually reversed, never by what was asked (4.8) |
| `createTransfer` (11.10) | Its result can carry `unknown: true` | Stripe's answer was lost and no transfer could be found by its key. The row stays unsettled, so the next run looks again instead of paying twice. |
| `insertPendingStripePayment` (11.9) | `stripeCustomerId` may be null | An Instant Book customer is made inside the same transaction, and their Stripe customer right after it |

**Removed in the cleanup after wave 4.** Nothing called these, so they're gone from the
code and from the lists below: `notImplemented` (11.2), `findTripIdByNumber`,
`getCosts` and `insertLegacyQuoteLink` (11.7), `listRefundsForTrip` (11.9),
`upcomingDepartures` and the `getUpcomingTrips` door (11.13, 11.15), `createBroker`
(11.13; a later one, for a broker record with no login, went again on 2026-11-06 when
Add person > Broker started making the login), and the `getBoatRates` door (11.15).
The commissions use cases have a barrel again (`features/commissions/use-cases/index.ts`,
the ones doors call); `recordRoleChange` still imports `ensure-broker-for-user.ts` and
`retire-broker-for-user.ts` by file.

**Added in the cleanup.** The doors that made an outside call now call a flow (1.5):
the phone sign-in, billing portal and upload flows in 11.17, and `billingPortalUrl`
(11.9).

**One home each (the finance clean-up, 2026-11-18).** Before the finance work, the rules
several features had each written for themselves moved to one place, and the copies went:
- **Months** (11.1): `monthOf`, `localMonth`, `monthsEndingWith`, `monthDays`, `isMonth`
  and `middayUtc` in `shared/domain/local-time.ts`; `monthWords` and `monthName` in
  `shared/domain/when-words.ts`; `monthSchema` and `pastDaySchema` in
  `shared/lib/validation/common.ts`. `payrollMonthOf` (`shared/money/commission.ts`),
  `parseMonth` (commissions) and the local `monthOf`s are gone.
- **A trip's dates** (11.1, 11.7): `shared/domain/trip-dates.ts`, and the same rules in
  SQL in `features/trips/queries/trip-sql.ts` (`firstStartSql`, `lastEndSql`,
  `sailsAtSql`). `ReportTrip.firstStartAt` became `sailsAt`, the meaning it had (the
  desk's `ReportTrip` went later, with the finance reads).
- **Stage sets** (11.1): `MONEY_STAGES` replaced five local lists of the same four stages
  (`SAIL_STAGES`, `EARNING_STAGES`, `STATEMENT_STAGES`, `OWNER_STAGES` and a SQL literal),
  and the local copies of `BOOKED_STAGES` import the shared one.
- **Report rules** (11.13): `report-figures.ts` has no SQL, so it moved from
  `features/reports/queries/` to `features/reports/domain/`. The CSV cell helpers are
  `shared/domain/csv.ts`. `byCollectUrgency` (`features/money/domain/money-groups.ts`)
  went for its twin `byUrgency` at first; when the desk's `outstanding` went with the
  finance reads, `byUrgency` went with it and To collect's `byCollectUrgency` came back.
- **Signed money and method words** (11.3): `signedCents` in `shared/money/cents.ts` and
  the labels and words in `shared/money/method-words.ts`. The tables in the money card,
  Today's money rail, the trip and owner-account word files and the payment and payout
  use cases went. Today's money rail now says "bank debit" and "marketplace payout" where
  it said "bank" and "marketplace".

**The finance work (2026-11-18).** Reports add trips up in SQL over `trip_figures`
(section 2) instead of loading every trip's facts:
- **Added:** `moneyStanding`, `figures.ts` (`FIGURES_VERSION`, `figuresFor`,
  `differingFigures`), `cash.ts`, `company.ts` and `sentToOwnersCents` (11.3);
  `shared/domain/period.ts` (11.1); `loadTripMoneyInputs`, `lockTripsForRefresh`,
  `clearFiguresStale` and `markFiguresStaleForBoat` (11.7); the money feature's
  `trip-figures`, `finance` and `company-entries` queries, the refresh flows, the company
  use cases and the Financials doors (11.13); `earnedByBroker` (11.13) and `ownerBalances`
  (11.10); `getBusinessFigures` (11.15; removed 2026-11-19 with the old Today page).
- **Changed:** `lockTrip` stamps the trip (section 2); `fleetLeaders` takes a `SailScope`
  and returns every boat; `deskNumbers` and `monthlyFigures` (both removed 2026-11-19), `departures`, To collect, admin
  search's amounts, the Trips list's money, a person's trip totals and the commission
  lines read `trip_figures`; `isFleetTrip` moved to `shared/money/revenue.ts`.
- **Removed:** Money's Report tab and its doors (`getMoneyReport`, `getMoneyReportCsv`),
  `features/money/domain/money-report.ts`, `reportMonthSchema`, `sailingIn`, `ReportTrip`
  and `outstandingBalances` (the desk's reads), `sailFigures`, `outstanding` and
  `byUrgency` (`report-figures.ts`), `tripBases` (commissions), `owedNowByOwner` (now
  `ownerBalances`), and `tripsThatCanOwe` with its `OwingCursor` (admin search, risk 17).

### 11.1 Shared types (pure, client-safe)

```ts
// shared/domain/values.ts — exact content in SCHEMA §2: the value lists as `as const` arrays, and a type per list
// (TripStage, BookedVia, BookingSource, WebsiteForm, LostReason, CancelReason, InquiryStatus, InquiryCloseReason, LineKind,
//  TripCostKind, BusyKind, TripBusyKind, BlockKind, PaymentMethod, ManualPaymentMethod, PaymentState, PaymentStatus,
//  CheckoutOption, RefundKind, RefundStatus, RefundReason, DisputeStatus, PayoutMethod, PayoutStatus, RateUnit,
//  ActorKind, MessageChannel, MessageStatus, CommissionRole, CommissionStatus, CompanyEntryKind), plus
export type RegionId = string;                            // a region row's id ("miami"): staff add regions, so there is no list of them in code
export const COMPANY_CATEGORIES: { INCOME: readonly [...]; EXPENSE: readonly [...] };   // what staff pick from; CompanyCategory is either kind's
export const BOOKED_STAGES: readonly TripStage[];        // RESERVED, CONFIRMED, COMPLETED (rule 6.8)
export const MONEY_STAGES: readonly TripStage[];         // booked, or CANCELLED for what was kept (15.3): what a report or statement counts
export const OPEN_STAGES: readonly TripStage[];          // REQUESTED, QUOTED, RESERVED, CONFIRMED
export const DATE_HOLDING_STAGES: readonly TripStage[];  // QUOTED, RESERVED, CONFIRMED

// shared/domain/policy.ts
export interface Policy {
  serviceFeeBps: number; depositBps: number; balanceDueDays: number; quoteHoldHours: number;
  balanceReminderDays: number; notConfirmedAlertHours: number; ownerAnswerHours: number;
  priceRoundingCents: number; mailingAddress: string | null; updatedAt: Date | null;
}
export const DEFAULT_POLICY: Policy;   // 399, 5000, 7, 48, 3, 48, 24, 500, null, null
export const RULES: {                   // code constants, not settings
  readonly checkoutHoldMinutes: 30; readonly checkoutGraceMinutes: 5; readonly checkoutReuseMinMinutes: 5;
  readonly tripDetailsHoursBefore: 48; readonly reminderLocalHour: 9; readonly thankYouLocalHour: 10;
  readonly inquiryReplyHours: 24; readonly inquiryAlertHours: 20; readonly alertLookbackHours: 48;
  readonly insuranceReminderDays: 30; readonly defaultMarkupPercent: 15;
  readonly marketplaceServiceFeeBps: 0; readonly messageRetryLimit: 5; readonly processingStaleDays: 7;
};

// shared/domain/local-time.ts
export type LocalDate = string;                                               // "YYYY-MM-DD"
export type LocalMonth = string;                                              // "YYYY-MM"
export const TEAM_TIMEZONE: string;                                           // "America/New_York": the desk's clock
export function localDate(at: Date, timezone: string): LocalDate;
export function teamToday(now: Date): LocalDate;                              // today on the team's clock
export function addDays(d: LocalDate, days: number): LocalDate;
export function diffDays(a: LocalDate, b: LocalDate): number;                 // a − b
export function startOfLocalDay(d: LocalDate, timezone: string): Date;
export function endOfLocalDay(d: LocalDate, timezone: string): Date;          // the day's last second: insurance that ends "on" a date covers it
export function atLocalMinutes(d: LocalDate, minutes: number, timezone: string): Date;
export function minutesAfterLocalMidnight(at: Date, timezone: string): number;
// Months, in one place (2026-11-18).
export function monthOf(d: LocalDate): LocalMonth;                            // "2026-10-31" → "2026-10"
export function localMonth(at: Date, timezone: string): LocalMonth;           // the month at this moment in the zone
export function shiftMonth(month: string, by: number): string;                // "2026-12", 1 → "2027-01"
export function monthsEndingWith(last: LocalMonth, count: number): LocalMonth[];   // oldest first
export function monthDays(month: LocalMonth): { first: LocalDate; next: LocalDate };   // the half-open range of its days
export function isMonth(value: unknown): value is LocalMonth;
export function middayUtc(day: LocalDate): Date;                              // a day staff picked ("paid on"): the same day in every region

// shared/domain/zone.ts — which clock a time is on, and its name. Guests and owners always read the zone; staff only when the
//   boat's clock isn't the team's; a deadline staff act on, and when something happened, are on the team's clock
export function zoneCity(timezone: string): string;                           // "America/Santo_Domingo" → "Santo Domingo"
export function sameClock(at: Date, a: string, b: string): boolean;           // both read the same at that moment
export function zoneLabel(at: Date, timezone: string): string;                // "EST"; "Athens time" where US English has no short name
export function withZone(at: Date, timezone: string, pattern: string): string;        // for guests and owners: "Fri 2:15 PM EST"
export function withZoneIfAway(at: Date, timezone: string, pattern: string): string;  // for staff
export function awayZone(at: Date, timezone: string): string | null;          // the zone's name when it isn't the team's clock
export function teamTime(at: Date, pattern: string, boatTimezone?: string): string;   // on the team's clock; named when the boat is on another

// shared/domain/when-words.ts
export function monthWords(month: string): string;                            // "2026-10" → "October 2026"
export function monthName(month: string): string;                             // "2026-10" → "October"

// shared/domain/trip-dates.ts — a trip's dates from its boats; two meanings, two names
export interface BoatTimes { startsAt: Date; endsAt: Date; removedAt: Date | null }
export function tripSpan(boats: readonly BoatTimes[]): { firstStartAt: Date; lastEndAt: Date } | null;
  // the schedule's: boats still on the trip (due dates, alerts, lists, a commission's payable day); null when none is left
export function countedBoats<T extends { removedAt: Date | null }>(boats: readonly T[]): readonly T[];
  // the reports': boats still on the trip, else all of them, so a report never loses the money
export function sailsAt(boats: readonly Pick<BoatTimes, "startsAt" | "removedAt">[]): Date | null;   // first start of countedBoats

// shared/domain/csv.ts
export function csvAmount(cents: number): string;                             // "1234.56", "-12.00"
export function csvText(value: string): string;                               // quoted when needed, never read as a formula

// shared/domain/period.ts — the span a finance figure covers, as the Financials link carries it
export type PeriodPick = { kind: "month"; month: LocalMonth } | { kind: "year"; year: number } | { kind: "all" };
export interface Period { from?: LocalDate; before?: LocalDate }               // half-open days; an end left out is unbounded
export function parsePeriod(raw: string | null, today: LocalDate): PeriodPick;  // "2026-11", "2026", "all"; else this month
export function periodParam(p: PeriodPick): string;                            // parsePeriod's way back
export function periodRange(p: PeriodPick): Period;
export function periodWords(p: PeriodPick): string;                            // "November 2026", "2026", "All time"
export function shiftPeriod(p: PeriodPick, by: -1 | 1): PeriodPick | null;     // all time has none

// shared/domain/contact.ts
export const RELAY_ADDRESS_PATTERN: RegExp;   // same regex as the SQL in SCHEMA §8.3
export function normalizeEmail(raw: string | null | undefined): string | null;   // trim + lower; null when empty
export function isRelayAddress(email: string): boolean;
export function isFollowableAddress(email: string): boolean;                       // not a relay or @kos.placeholder address
export function loginEmailToFollow(login: { email: string | null; emailVerified: boolean } | null | undefined): string | null;
  // the login's email a linked customer follows (SCHEMA-REVIEW 4.5): normalized, confirmed and followable, else null
export function normalizePhone(raw: string | null | undefined): string | null;   // E.164; 10 digits → +1…; null under 7 digits
export function phoneDigits(raw: string | null | undefined): string | null;
export function greetingName(fullName: string): string;                          // first word

// shared/domain/trip-ref.ts
export function formatTripRef(n: number): string;          // "KOS-1042"
export function parseTripRef(text: string): number | null;

// shared/domain/event-types.ts
export const EVENT_TYPES: { /* NAME: "area.what_happened" */ };
  // The file is the list. It isn't copied here: a copy went stale. event-types.test.ts pins the count (87) and that no value repeats.
export type EventType =
  | (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES]
  | `booking.${string}`
  | "legacy.status_changed"
  | "trip.brought_by_set";   // older rows only (0095 wrote the last); brokers never see it
```

### 11.2 Infrastructure

```ts
// database/client.ts
import "server-only";
export const pool: Pool;                                     // the one pg Pool (moved from db.ts, same config)
export const db: NodePgDatabase<typeof schema>;
type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Queryable = Db | Tx;
// database/db.ts (withTransaction, withSavepoint, the proxy) was deleted in wave 4. Everything uses this file.

// shared/lib/use-case.ts — section 2 (Ctx, UseCase, runUseCase, trySavepoint, inTransaction)

// shared/lib/auth/actor.ts (pure)
export type StaffActor = { kind: "STAFF"; userId: string; roles: readonly Role[] };
export type GuestActor = { kind: "GUEST"; userId: string };
export type OwnerActor = { kind: "OWNER"; userId: string; ownerAccountId: string; role: "OWNER" | "MANAGER" };
export type StripeActor = { kind: "STRIPE"; eventId: string | null };
export type CronActor = { kind: "CRON"; job: string };
export type SystemActor = { kind: "SYSTEM"; reason: string };
export type Actor = StaffActor | GuestActor | OwnerActor | StripeActor | CronActor | SystemActor;
export const STRIPE_ACTOR: StripeActor;
export function cronActor(job: string): CronActor;
export function systemActor(reason: string): SystemActor;
export function staffActor(user: SessionUser): StaffActor;          // AccessDenied unless staff (isStaff) or broker
export function guestActor(user: SessionUser): GuestActor;
export function ownerActor(user: SessionUser, ownerAccountId: string, role: "OWNER" | "MANAGER"): OwnerActor;
export function actorCan(actor: Actor, request: PermissionRequest): boolean;   // STAFF: rolesCan; STRIPE/CRON/SYSTEM: true; else false
export function requireActorCan(actor: Actor, request: PermissionRequest, message?: string): void;  // AccessDenied 403
export function actorFields(actor: Actor): { actorKind: ActorKind; actorUserId: string | null };

// shared/lib/errors.ts (additions; imports nothing from features)
export interface SlotConflict { boatId: string; startsAt: Date; busyUntil: Date; kind: string; tripRef: string | null }
export class SlotTakenError extends UserFacingError { constructor(readonly conflicts: SlotConflict[], message?: string) }  // 409
export class StageError extends UserFacingError { constructor(from: string, to: string, message?: string) }               // 409
export interface RuleViolation { code: string; message: string; hard: boolean }
export class RuleError extends UserFacingError { constructor(readonly violations: RuleViolation[]) }                     // 400
export class ConflictError extends UserFacingError {}                                                                    // 409
export function isExclusionViolation(error: unknown, constraint?: string): boolean;   // 23P01
export function isUniqueViolation(error: unknown, constraint?: string): boolean;      // 23505
export function assertNoHardViolations(v: readonly RuleViolation[], acknowledgeWarnings: boolean): void;  // RuleError
export function parseOrThrow<T>(schema: ZodType<T>, raw: unknown): T;                // InvalidFields

// shared/lib/validation/fallback-messages.ts (zod 4; imports nothing from features)
// What a field says when its schema sets no message of its own: zod 3's sentences, kept word for
// word ("Required", "String must contain at most 60 character(s)"). The one place to reword them.
export function fallbackMessage(issue: $ZodRawIssue): string | undefined;
// Called once each by instrumentation.ts (server), instrumentation-client.ts (browser), test/setup.ts (tests).
export function registerFallbackMessages(): void;

// shared/lib/validation/common.ts
// zod 3's invalid_type_error: `z.number({ error: wrongType("Enter the length") })`. A plain
// `{ error: "..." }` would also answer for the `.min` / `.int` after it.
export const wrongType: (message: string, missing?: string) => (issue) => string | undefined;
// An id is `z.string().guid(message)`: any 8-4-4-4-12 hex, as isUuid and Postgres take it.
// zod 4's `.uuid()` also checks the version and variant digits, which zod 3's did not.
// A patch schema built with `.partial()` takes the defaults off first (`.unwrap()`): zod 4 fills a
// default in for a key left out, and an edit would reset the field (updateBoatSchema, updateAddOnSchema).
```

### 11.3 Money (`shared/money`, pure; `index.ts` re-exports)

```ts
// types.ts
export type Cents = number; export type Bps = number;
export interface LineFact { kind: LineKind; amountCents: Cents; tripBoatId: string | null; kosCostCents: Cents | null; refundId: string | null }
export interface PaymentFact { id: string; amountCents: Cents; state: PaymentState; method: PaymentMethod | null; receivedAt: Date | null; stripeFeeCents: Cents | null }
export interface RefundFact { id: string; paymentId: string; kind: RefundKind; amountCents: Cents; status: RefundStatus; refundedAt: Date | null; createdAt: Date }
export interface DisputeFact { id: string; paymentId: string; amountCents: Cents; status: DisputeStatus; closedAt: Date | null }
export interface BoatMoneyFact { tripBoatId: string; ownerAccountId: string; ownerIsHouse: boolean; ownerPayCents: Cents | null;
  ownerPaySetAt: Date | null; captainCostCents: Cents | null; startsAt: Date; endsAt: Date; removedAt: Date | null }
export interface CostFact { kind: TripCostKind; amountCents: Cents; tripBoatId: string | null }
export interface CommissionFact { amountCents: Cents; status: CommissionStatus }
export interface ScheduleFacts { depositBps: Bps; balanceDueDays: number; balanceDueOn: LocalDate | null;
  firstStartLocalDate: LocalDate | null; payLater: boolean }
export interface TripMoneyFacts { tripId: string; stage: TripStage; serviceFeeBps: Bps; closedAt: Date | null;
  lines: LineFact[]; payments: PaymentFact[]; refunds: RefundFact[]; disputes: DisputeFact[]; boats: BoatMoneyFact[];
  costs: CostFact[]; commissions: CommissionFact[]; schedule: ScheduleFacts }
export interface PayoutFact { id: string; ownerAccountId: string; amountCents: Cents; reversedCents: Cents;
  method: PayoutMethod; status: PayoutStatus; paymentId: string | null }
export interface RateFact { id: string; unit: RateUnit; quantity: number; guestPriceCents: Cents; ownerNetCents: Cents | null; isActive: boolean }

// cents.ts
export function assertCents(n: number, what?: string): Cents;
export function mulBps(cents: Cents, bps: Bps): Cents;                          // round half up, exact (BigInt inside)
export function mulRatio(cents: Cents, num: Cents, den: Cents): Cents;          // round half up; den > 0
export function sumCents(values: readonly Cents[]): Cents;
export function splitProportionally(total: Cents, weights: readonly Cents[]): Cents[];   // largest remainder; sums to total
export function formatCents(cents: Cents, opts?: { showZeroCents?: boolean }): string;
export function signedCents(cents: Cents, opts?: { plus?: boolean }): string;   // a true minus: "−$320.00"; with plus, "+$2,140.00"

// lines.ts
export const FEE_BASE_KINDS: readonly LineKind[];                              // CHARTER, CLEANING, ADD_ON, OTHER, DISCOUNT
export function feeBaseCents(lines: readonly Pick<LineFact, "kind" | "amountCents">[]): Cents;
export function serviceFeeCents(feeBase: Cents, bps: Bps): Cents;
export function tripTotalCents(lines: readonly Pick<LineFact, "amountCents">[]): Cents;
export function totalBeforeCreditsCents(lines: readonly Pick<LineFact, "kind" | "amountCents">[]): Cents;
export function lineSignOk(kind: LineKind, amountCents: Cents): boolean;
export function discountBpsOfBase(lines: readonly Pick<LineFact, "kind" | "amountCents">[]): Bps;   // |Σ DISCOUNT| ÷ base before discount; every DISCOUNT line it's given, so checkDiscount leaves the code's out

// rates.ts
export function guestPriceFromNet(netCents: Cents, markupPercent: number, roundToCents: Cents): Cents;
export function tripLength(startsAt: Date, endsAt: Date): { hours: number; wholeDays: number | null; wholeWeeks: number | null };
export function charterFromRates(rates: readonly RateFact[], startsAt: Date, endsAt: Date):
  { rateId: string; quantity: number; unitCents: Cents; ownerNetPerUnitCents: Cents | null } | null;
export function suggestedOwnerPayCents(i: { isHouse: boolean; charter: ReturnType<typeof charterFromRates> }): Cents | null;
export function fromPriceCents(i: { rates: readonly RateFact[]; cleaningFeeCents: Cents | null }): Cents | null;   // the first price a guest sees: before the service fee (rule 4.1)

// paid.ts
export function receivedCents(f: Pick<TripMoneyFacts, "payments" | "refunds">): Cents;   // SUCCEEDED payments − SUCCEEDED CORRECTIONs
export function clearingCents(p: readonly PaymentFact[]): Cents;
export function refundedCents(r: readonly RefundFact[]): Cents;                             // SUCCEEDED, kind REFUND only
export function lostDisputeCents(d: readonly DisputeFact[]): Cents;
export function paidCents(f: Pick<TripMoneyFacts, "payments" | "refunds" | "disputes">): Cents;
export function refundableCents(paymentId: string, f: Pick<TripMoneyFacts, "payments" | "refunds">): Cents; // amount − live (PENDING+SUCCEEDED)
export function hasOpenDispute(d: readonly DisputeFact[]): boolean;
export function paymentStatus(i: { totalCents: Cents; paidCents: Cents; receivedCents: Cents; refundedCents: Cents; depositCents: Cents }): PaymentStatus;

// cash.ts — money in by the day it moved; the rows carry no rule, cashFigures applies paidCents' (rule 8.5)
export type CashRow = { source: "PAYMENT"; state: PaymentState; kind: null; cents: Cents }
  | { source: "REFUND"; state: RefundStatus; kind: RefundKind; cents: Cents } | { source: "DISPUTE"; state: DisputeStatus; kind: null; cents: Cents };
export interface CashFigures { receivedCents: Cents; refundedCents: Cents; lostDisputeCents: Cents; netCents: Cents }
export function cashFigures(rows: readonly CashRow[]): CashFigures;          // a trip's rows give netCents = paidCents

// schedule.ts
export function depositCents(totalCents: Cents, depositBps: Bps): Cents;
export function balanceDueDate(s: ScheduleFacts): LocalDate | null;
export function requiredToReserveCents(i: { totalCents: Cents; depositBps: Bps; dueDate: LocalDate | null; today: LocalDate }): Cents;
export function checkoutOptions(i: { stage: TripStage; totalCents: Cents; paidCents: Cents; depositBps: Bps;
  dueDate: LocalDate | null; today: LocalDate }): { option: CheckoutOption; amountCents: Cents }[];
export function balanceIsClearing(i: { balanceCents: Cents; clearingCents: Cents }): boolean;   // bank payments on their way in cover all of it
export function isOverdue(i: { dueDate: LocalDate | null; today: LocalDate; balanceCents: Cents; clearingCents: Cents; payLater: boolean;
  stage: TripStage }): boolean;   // never while it's clearing
export function reminderDates(dueDate: LocalDate, daysBefore: number): { reminder: LocalDate; due: LocalDate };

// refunds.ts
export function suggestRefundCreditCents(i: { refundCents: Cents; paidBeforeCents: Cents; totalBeforeCents: Cents }): Cents;
export function cancellationOwnerShareCents(i: { ownerPayCents: Cents; totalBeforeCreditsCents: Cents; keptCents: Cents }): Cents;

// owner.ts
export interface PayoutPosition { owedCents: Cents; paidCents: Cents; heldCents: Cents; pendingCents: Cents; unpaidCents: Cents; uncoveredCents: Cents }
export function payoutPosition(i: { ownerPayCents: Cents | null; currentOwnerAccountId: string; rows: readonly PayoutFact[] }): PayoutPosition;
  // paid = Σ (amount − reversed) of PAID rows, any owner (void rows are negative); held/pending = current owner only
export function ownerSharesForPayment(i: { paymentCents: Cents; tripTotalCents: Cents; tripPaidCents: Cents;
  boats: readonly { tripBoatId: string; ownerPayCents: Cents; coveredCents: Cents }[] }): { tripBoatId: string; cents: Cents }[];
export type PayoutHold = "DISPUTE_OPEN" | "CANCELLED_AWAITING_DECISION" | "DROPPED_AWAITING_DECISION" | "REFUNDED_BEFORE_TRIP" | "NOT_BOOKED";
export interface PayoutHoldFacts { stage: TripStage; tripClosedAt: Date | null; boatRemovedAt: Date | null; ownerPaySetAt: Date | null;
  boatEndsAt: Date; tripPaidCents: Cents; lastRefundAt: Date | null; hasOpenDispute: boolean }
export function payoutHold(f: PayoutHoldFacts): PayoutHold | null;
export function payoutReleasable(i: { boatEndsAt: Date; now: Date }): boolean;   // the trip is over; the automatic run's date is payoutDue (PORTALS 8.6)
export function sentToOwnersCents(rows: readonly Pick<PayoutFact, "status" | "amountCents" | "reversedCents">[]): Cents;
  // what has left KOS's Stripe balance for owners: Σ net of PAID and HELD rows, any owner (Financials' Right now)

// revenue.ts
export interface TripEconomics { grossCents: Cents; taxCents: Cents; ownerPayCents: Cents; captainCostCents: Cents; addOnCostCents: Cents;
  tripCostCents: Cents; kosKeepsCents: Cents; commissionCents: Cents; commissionEstimated: boolean; stripeFeesCents: Cents; kosNetCents: Cents }
export function tripEconomics(f: TripMoneyFacts, o?: { brokerRateBps?: Bps | null }): TripEconomics;
export function isFleetTrip(facts: TripMoneyFacts): boolean;                  // every counted boat (countedBoats) is KOS's own
// commission.ts (B42, 0099): a commission is its frozen rate of its basis, the trip price (gross − tax) or, on rows before 0099, KOS keeps
export const COMMISSION_BASIS_WORDS: Record<CommissionBasis, string>;       // "of the trip price", "of what KOS keeps": every rate's words
export function rateWords(rateBps: Bps, basis?: CommissionBasis): string;   // "10% of the trip price"
export function commissionBases(e: { grossCents: Cents; taxCents: Cents; kosKeepsCents: Cents }): { kosKeepsCents: Cents; tripPriceCents: Cents };
export function commissionAmountCents(baseCents: Cents, rateBps: Bps): Cents;

// margin.ts
export const LOW_MARGIN_BPS: Bps;                                            // 800
export const LOW_MARGIN_WORDS: string;                                       // "KOS keeps is under 8%"
export function lowMargin(guestTotalCents: Cents, kosKeepsCents: Cents): boolean;

// money-card.ts (PORTALS 8.1–8.3): the card's ordered lines, each with its label, signed amount, detail and when the money moves
export interface MoneyCardFacts extends TripMoneyFacts { /* lines, costs, payments and boats carry their labels, names and payout days */ }
export function moneyCard(i: { facts: MoneyCardFacts; today: LocalDate; broker: MoneyCardBroker | null }): MoneyCard;   // what moved is dated on the team's clock
  // broker: the outside broker the trip is assigned to (name, rate, payable day); null when it's KOS's
  // { guest: MoneyCardLine[]; whereItGoes: MoneyCardLine[] (admins; empty when LOST); forBroker: MoneyCardLine | null; lowMargin: boolean }
  // the last line also says "$X to refund if it lands" when more is clearing than is left, and "$X clearing · $Y to collect" on a booked trip's part-covered balance
  // a PROCESSING payment is a CLEARING line (no part of what's left); a balance it covers (balanceIsClearing) ends the guest section as "Balance clearing", not "Balance due"

// method-words.ts — the one table of each; no screen or event keeps its own
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string>;          // "Card", "Bank debit", "Marketplace payout"
export const PAYOUT_METHOD_LABELS: Record<PayoutMethod, string>;            // "Direct deposit", "Zelle", "Paid outside the app"
export function paymentMethodWords(method: PaymentMethod): string;          // inside a sentence: "bank debit", "Zelle"
export function payoutMethodWords(method: PayoutMethod): string;            // "direct deposit", "Zelle"

// receipt.ts
export interface Receipt { paidTodayCents: Cents; paidTotalCents: Cents; leftCents: Cents; dueDate: LocalDate | null; status: PaymentStatus;
  lines: { label: string; amountCents: Cents }[] }
export function receipt(i: { facts: TripMoneyFacts; paymentId: string; today: LocalDate; lineLabels: Map<number, string> }): Receipt;

// trip-money.ts
export interface TripMoney { totalCents: Cents; feeCents: Cents; receivedCents: Cents; refundedCents: Cents; paidCents: Cents;
  clearingCents: Cents; balanceCents: Cents; refundDueCents: Cents; depositCents: Cents; dueDate: LocalDate | null;
  requiredToReserveCents: Cents; status: PaymentStatus; overdue: boolean; disputed: boolean;
  options: { option: CheckoutOption; amountCents: Cents }[] }
export type MoneyStanding = Omit<TripMoney, "requiredToReserveCents" | "overdue" | "options">;   // what doesn't depend on the day
export function moneyStanding(f: TripMoneyFacts): MoneyStanding;
export function tripMoney(f: TripMoneyFacts, today: LocalDate): TripMoney;   // { ...moneyStanding(f), plus what `today` decides }

// figures.ts — what trip_figures keeps (section 2)
export const FIGURES_VERSION: number;   // bump when a stored figure would come out differently for the same facts; figures.golden.json checks it
export interface TripFigures extends MoneyStanding, TripEconomics { keptCents: Cents; isFleet: boolean;
  firstStartAt: Date | null; lastEndAt: Date | null /* boats still on the trip */; sailsOn: LocalDate | null /* reports' day */; timezone: string }
export function figuresFor(facts: TripMoneyFacts, timezone: string): TripFigures;   // no clock, no broker rate: no commission row counts none
export function differingFigures(stored: TripFigures | null, fresh: TripFigures): (keyof TripFigures)[];   // null stored = every field

// company.ts — money not tied to a trip, over a period (company_entry, company_recurring)
export interface CompanyLine { kind: CompanyEntryKind; category: CompanyCategory; cents: Cents }
export interface CompanyFigures { income: CompanyLine[]; incomeCents: Cents; overhead: CompanyLine[]; overheadCents: Cents; takeCents: Cents }
export function monthsCounted(r: { startsOn: LocalDate; endsOn: LocalDate | null }, period: Period, thisMonth: LocalMonth): number;
  // a monthly amount counts whole in each month from its first, the current one included, never one that hasn't begun
export function companyFigures(i: { kosNetCents: Cents; entrySums: CompanyLine[];
  recurring: (CompanyLine & { startsOn: LocalDate; endsOn: LocalDate | null })[]; period: Period; thisMonth: LocalMonth }): CompanyFigures;
  // the take = KOS net from trips + other income − overhead
```

Tests (Vitest) live next to each file. `owner.ts`, `schedule.ts` and `paid.ts` need 100%
branch coverage.

### 11.4 Domain rules (pure)

```ts
// features/trips/domain/stages.ts
export const STAGE_MOVES: Readonly<Record<TripStage, readonly TripStage[]>>;
//  REQUESTED → QUOTED | RESERVED | LOST
//  QUOTED    → QUOTED (re-send) | RESERVED | LOST (nothing received) | CANCELLED (money received)
//  RESERVED  → CONFIRMED | COMPLETED | CANCELLED (money received) | LOST (nothing received: a pay-later trip)
//  CONFIRMED → RESERVED (6.4) | COMPLETED | CANCELLED (money received) | LOST (nothing received)
//  LOST      → REQUESTED (reopen)       COMPLETED, CANCELLED: final
export function assertMove(from: TripStage, to: TripStage, ctx: { receivedCents: Cents }): void;   // StageError
export function isBooked(stage: TripStage): boolean;
export function holdsDates(stage: TripStage): boolean;
export function isDraftStage(stage: TripStage): boolean;   // Requested or Quoted: a broker may still change it (trip:draft)

// features/trips/domain/boat-rules.ts
export interface BoatRuleFacts { boatId: string; name: string; active: boolean; regionId: RegionId | null; timezone: string;
  capacity: number; minRentalHours: number | null; advanceNoticeHours: number | null; operatingStartMinute: number | null;
  operatingEndMinute: number | null; insuranceExpiry: Date | null; instantBook: boolean; turnaroundMinutes: number;
  ownerAccountId: string; ownerIsHouse: boolean; markupPercent: number; cleaningFeeCents: number | null; rates: RateFact[] }
export function checkBoatWindow(i: { boat: BoatRuleFacts; tripRegionId: RegionId | null; startsAt: Date; endsAt: Date;
  guestCount: number; now: Date; mode: "guest" | "staff"; instantBook: boolean }): RuleViolation[];   // codes in 5.4

// features/trips/domain/confirmation.ts
export interface ConfirmationGap { tripBoatId: string; missing: ("OWNER_OK" | "CAPTAIN")[] }
export function confirmationGaps(boats: readonly { tripBoatId: string; removedAt: Date | null; ownerConfirmedAt: Date | null; captainUserId: string | null }[]): ConfirmationGap[];
export const NO_OWNER_ANSWER: { ownerConfirmedAt: null; ownerConfirmedByUserId: null; ownerConfirmationNote: null; ownerDeclinedAt: null; ownerDeclineReason: null; ownerAnsweredVia: null };
  // spread wherever an owner's answer is cleared (reopen, swap, a changed time), so the yes, the no and how it came all go (0091)
export function staffOwnerYes(i: { at: Date; userId: string; via: StaffAnswerVia /* PHONE | TEXT */; note: string | null | undefined }): { /* the six columns above, set to a yes */ };
export function readyToConfirm(gaps: readonly ConfirmationGap[]): boolean;

// features/trips/domain/pricing.ts
export interface DraftLine { kind: Exclude<LineKind, "REFUND_CREDIT">; label: string; quantity: number; unitCents: Cents;
  tripBoatId: string | null; addOnId: string | null; kosCostCents: Cents | null; vendor: string | null; rateId: string | null;
  offerId: string | null /* the code's own DISCOUNT line; null on a hand discount and every other line */; sortOrder: number }
export interface PriceInput {
  boats: { tripBoatId: string; boatName: string; charter: { unitCents: Cents; quantity: number; rateId: string | null }; cleaningCents: Cents | null }[];
  addOns: { tripBoatId: string | null; addOnId: string | null; label: string; quantity: number; unitCents: Cents; kosCostCents: Cents | null; vendor: string | null }[];
  offer: OfferTerms | null;                               // the trip's code (11.20): its own DISCOUNT line, off the CHARTER lines added up
  discountCents: Cents;                                   // the hand discount, ≥ 0; one DISCOUNT line of −discountCents, at most what the code leaves
  other: { tripBoatId: string | null; label: string; cents: Cents }[];
  tax: { label: string; cents: Cents }[];                 // empty until the accountant says otherwise
  serviceFeeBps: Bps;
}
export function draftLines(i: PriceInput): DraftLine[];   // every priced line + exactly one SERVICE_FEE (none at 0), on the base after both discounts
export function charterCentsOf(lines): Cents;            // the CHARTER lines before any discount: what a code is worked out on
export function isHandDiscount(l: { kind: LineKind; offerId: string | null }): boolean;
export function assertOfferLine(lines, tripOfferId: string | null): void;   // the lines carry trip.offer_id's code and no other, else it throws: a bug
export function priceChanged(shownCents: Cents, totalCents: Cents | null, stopped?: "booked" | "charged"): RuleViolation[];   // PRICE_CHANGED (rule 4.9); newPriceWords says the new price
export const DISCOUNT_REFUSED: string;                   // "Only an admin can give a discount." (since 2026-12-22)
export const MARKETPLACE_REFUSED: string;                // "Only an admin can log a marketplace trip."
export function underListPrice(what: string, cents: Cents | null, listCents: Cents | null): RuleViolation[];   // UNDER_LIST_PRICE: "…: only an admin can price it lower."
export function noPrice(boatName: string, rateCardFloor: boolean): RuleViolation;                              // NO_PRICE; with the floor "…: only an admin can price it."
// rateCardFloor (trip-pricing.ts) is !trip:discount: it binds Operations and brokers alike.

// features/trips/domain/trip-code.ts: tripCodeView (the trip page's code, its warnings, and why it can't change), codeOnSource (OFFER_SOURCE)

// features/trips/domain/schedule-limits.ts (2026-12-22): without trip:pay-later (Operations) the deposit
// can't go under min(the trip's, the policy's) and the balance can't be due after the trip's first day
// (ScheduleFacts' firstStartLocalDate), by the schedule or by moving the trip; moving the trip holds a
// broker changing their own (trip:draft) too
export interface ScheduleTerms { depositBps: number; dueDate: LocalDate | null }   // dueDate: balanceDueDate's
export const DEPOSIT_LOWER_REFUSED: string;              // "Only an admin can set a deposit that low."
export const DUE_AFTER_TRIP_REFUSED: string;             // "The balance can't be due after the trip starts. An admin can put a trip on pay later."
export const DUE_AFTER_MOVED_TRIP_REFUSED: string;       // "The balance would be due after the trip starts. Move the due date earlier first, or ask an admin."
export const DUE_AFTER_MOVED_TRIP_ASK_TEAM: string;      // "The balance would be due after the trip starts. Ask the KOS team to change the due date first." (no trip:set-schedule: a broker)
export function scheduleRefusals(i: { mayPayLater: boolean; firstDay: LocalDate | null; normalDepositBps: number;
  before: ScheduleTerms; after: ScheduleTerms }): RuleViolation[];   // hard; only what changes is judged
export function scheduleLimits(i: { mayPayLater: boolean; firstDay: LocalDate | null; normalDepositBps: number; now: ScheduleTerms }):
  { minDepositBps: number | null; latestDueOn: LocalDate | null };  // the dialog's hints; a later date an admin set stays the latest
export function movedTripRefusals(i: { mayPayLater: boolean; maySetSchedule: boolean; dueOn: LocalDate | null;
  firstDayBefore: LocalDate | null; firstDayAfter: LocalDate | null }): RuleViolation[];
  // hard; any override, whoever set it, that ends up after the new first day is refused; only one already after the
  // old first day (an admin's) stands; maySetSchedule (trip:set-schedule) picks the words
export function charterUnderRate(boatName: string, cents: Cents, rateCents: Cents | null): RuleViolation[];    // no rate: noPrice

// features/trips/domain/attention.ts
export type AttentionFlag = "PAID_NOT_RESERVED" | "REFUND_DUE" | "BALANCE_OVERDUE" | "NOT_CONFIRMED_SOON" | "HOLD_EXPIRING"
  | "OWNER_PAY_MISSING" | "OWNER_PAY_DECISION" | "REFUND_NEEDS_REVIEW" | "DISPUTE_OPEN" | "IMPORT_CLASH" | "PAYMENT_ON_CLOSED_TRIP";
export function attentionFlags(i: { stage: TripStage; money: TripMoney; gaps: ConfirmationGap[]; firstStartAt: Date | null;
  holdExpiresAt: Date | null; ownerPayMissing: boolean; payoutHolds: (PayoutHold | null)[]; refundsNeedingReview: number;
  importClash: boolean; now: Date; policy: Policy }): AttentionFlag[];

// features/availability/domain/busy-window.ts
export function busyWindow(startsAt: Date, endsAt: Date, turnaroundMinutes: number): { startsAt: Date; endsAt: Date; busyUntil: Date };

// features/inquiries/domain/inquiry-status.ts
export function assertInquiryMove(from: InquiryStatus, to: InquiryStatus): void;   // NEW→REPLIED|CONVERTED|CLOSED; REPLIED→CONVERTED|CLOSED; CLOSED→NEW
export function replyDueAt(createdAt: Date): Date;                                  // + RULES.inquiryReplyHours
```

### 11.5 Customers (`features/customers`)

```ts
// customer.types.ts
export type CustomerRow = typeof customers.$inferSelect; export type NewCustomer = typeof customers.$inferInsert;
export interface ContactInput { name: string; email?: string | null; phone?: string | null; relayEmail?: string | null;
  socialHandle?: string | null; company?: string | null; source: string }
export type CustomerRef = { customerId: string } | ContactInput;
export interface CustomerOption { id: string; name: string; email: string | null; phone: string | null;
  broker?: ClientBrokerOption | null /* the team's picker only: whom their new trips go to */ }
export interface ClientBrokerOption { userId: string; name: string; rateBps: number | null }   // for admins only
export interface ClientRow { customerId: string; name: string; email: string | null; phone: string | null; trips: number;
  trip: { tripId: string; ref: string; stage: TripStage; boatName: string | null; startsAt: Date | null; timezone: string; paid: PaidState | null } | null }
export interface ClientsVM { canAdd: boolean; clients: ClientRow[] }   // a broker's Clients

// queries/customers.reads.ts
export function getCustomer(q: Queryable, id: string): Promise<CustomerRow | null>;
export function findCustomerByEmail(q: Queryable, email: string): Promise<CustomerRow | null>;
export function findCustomersByPhone(q: Queryable, digits: string): Promise<CustomerRow[]>;
export function findCustomerByUser(q: Queryable, userId: string): Promise<CustomerRow | null>;
export function searchCustomers(q: Queryable, text: string, clientsOf: string | null): Promise<CustomerOption[]>;
  // email, phone digits, name; clientsOf (a broker's user id) keeps it to their clients, else each row carries its broker
export function clientIdsOf(q: Queryable, userId: string, customerIds: readonly string[]): Promise<Set<string>>;   // customer.broker_id = their record
export function getOwnBrokerRecord(q: Queryable, userId: string): Promise<{ id: string; name: string; isActive: boolean } | null>;   // outside only
export interface WorkingBroker { brokerId: string; userId: string; name: string; rateBps: number | null }
export function getClientBroker(q: Queryable, customerId: string): Promise<WorkingBroker | null>;   // the guest's broker while they take work
export function getClientBrokers(q: Queryable, customerIds: readonly string[]): Promise<Map<string, WorkingBroker>>;
export function listWorkingBrokers(q: Queryable): Promise<WorkingBroker[]>;   // whom a client may be moved to
export function getWorkingBroker(q: Queryable, brokerId: string): Promise<WorkingBroker | null>;
// queries/clients.reads.ts (a broker's Clients)
export function listClients(q: Queryable, userId: string): Promise<{ id: string; name: string; email: string | null; phone: string | null }[]>;
export function clientRows(q: Queryable, userId: string | null, clients: readonly Client[] /* listClients' rows */, now: Date): Promise<ClientRow[]>;
  // each client with their trips assigned to that login, never a hidden one
export function listClientRowsOfBroker(q: Queryable, o: { brokerId: string; userId: string | null }, now: Date, limit?: number): Promise<{ rows: ClientRow[]; total: number }>;
  // the team's view of one broker's clients: at most `limit` by name, and how many in all
// queries/customers.writes.ts
export function insertCustomer(tx: Tx, row: NewCustomer): Promise<CustomerRow>;
export function lockCustomer(tx: Tx, id: string): Promise<CustomerRow>;
export function updateCustomer(tx: Tx, id: string, patch: Partial<NewCustomer>): Promise<void>;   // clears resend_synced_at when the email, the name, the marketing yes or an unsubscribe changes
export function setSmsOptOutByPhone(tx: Tx, digits: string, at: Date | null): Promise<string[]>;   // customer ids

// use-cases
export interface FindOrCreateCustomerInput extends ContactInput { userId?: string | null; smsConsent?: { given: boolean; source: string };
  marketingConsent?: { given: boolean; source: string } }
export type CustomerMatch = "USER" | "EMAIL" | "PHONE";
export const findOrCreateCustomer: UseCase<FindOrCreateCustomerInput, { customerId: string; created: boolean; matchedBy: CustomerMatch | null }>;
  // non-relay email → that customer; else phone digits with exactly one match; else new. Fills blanks, never overwrites.
  // marketingConsent is only the news form's (2026-12-23): a booking or a lead form passes none.
  // Someone found who is only on the mailing list (isListOnly): their first form fills the record as a new guest's would.
  // A broker: anyone else's email or phone is refused first (refuseOthersGuests, ALREADY_A_GUEST); a new guest is their
  // client (broker_id, logged customer.broker_set).
// 2026-12-23, who these details already are. findOrCreateCustomer and the price preview's typed contact (trip.data.ts) both ask it
export function cleanContact(input: ContactInput): CleanContact;   // trimmed, the email lowercased, a relay address set apart
export async function matchCustomer(q: Queryable, c: Pick<CleanContact, "email" | "digits">): Promise<{ customer: CustomerRow; matchedBy: "EMAIL" | "PHONE"; listed: boolean } | null>;
  // the email's customer, else the only one with the phone. Someone found by email who is only on the mailing list
  // (`listed`) gives way to the one guest with this phone and no email yet: that guest has been here before.
// use-cases/join-list-record.ts (2026-12-23): a guest and the mailing list's record of the same person become one
export async function joinListRecord(ctx: Ctx, guest: CustomerRow, email: string): Promise<{ address: "FREE" | "TAKEN" } | { address: "JOINED"; patch: Joined }>;
  // the list's record is deleted; its phone, company, handle, notes, Resend contact and yes fill the guest's blanks;
  // offers it was picked for are the guest's (moveOfferPicks);
  // an unsubscribe on either stands; logged customer.list_record_joined. The caller holds the email's lock and saves
  // `patch` with the email. A broker always gets TAKEN. Called by findOrCreateCustomer and linkCustomerToUser.
  // whoHasAddress (FREE, TAKEN or LISTED) and joinListed are its two halves, for updateCustomerDetails.
export const updateCustomerDetails: UseCase<{ customerId: string; patch: Partial<Pick<CustomerRow, "name" | "email" | "phone" | "company" | "notes" | "socialHandle">>; samePersonAs?: string }, void>;
  // a linked customer's email only to its login's confirmed one (the next sign-in would undo any other);
  // any email when the login's is a relay or stand-in address. Staff change the login's email instead.
  // An email someone has only on the mailing list (2026-12-23): SamePersonQuestion, nothing saved, until it is sent
  // again with that record's id as samePersonAs; then the two become one (joinListed).
export const linkCustomerToUser: UseCase<{ userId: string }, { customerId: string | null; linked: boolean }>;
  // verified email → the unlinked customer with it; never relinks; creates one if none. Idempotent.
  // A broker linked to their own client's record: broker_id is cleared (customer.broker_set).
  // A user with a customer already: its email follows the login's (loginEmailToFollow: confirmed, not a relay or
  // stand-in address), under the email's contact lock, logged "Email updated to match their login: old → new",
  // then updateStripeCustomerEmailFlow after COMMIT when it has a Stripe customer. Someone who is only on the mailing
  // list has the address → joinListRecord (2026-12-23). Another customer has it → nothing
  // copied or merged, a customer.email_clash note on their timeline once per address (hasCustomerEventWith).
export const customerForGuest: UseCase<{ userId: string }, CustomerRow>;
  // by user_id; else link by verified email; else create with the user's email when no customer has it;
  // RuleError "Verify your email to book" when an unlinked customer has that email and it isn't verified.
export const recordConsent: UseCase<{ customerId: string; kind: "MARKETING_EMAIL" | "SMS" | "SMS_MARKETING"; given: boolean; source: string }, void>;
  // staff: customer:edit; since 2026-12-22 marketing:send is enough for MARKETING_EMAIL (the Mailing list's
  // Unsubscribe and a file of people who asked not to be emailed); SMS stays customer:edit.
  // SMS_MARKETING (2026-12-24, rule 14.9): staff with either may turn it off, only the guest on.
  // Since 2026-12-23 a yes to marketing lifts an unsubscribe only when it's the person's own act (isOwnYes: the
  // News switch, signed in), never from staff or a form on the website, the news page's included
export const setStripeCustomerId: UseCase<{ customerId: string; stripeCustomerId: string }, void>;   // only when empty
export const recordSmsKeyword: UseCase<{ phone: string; keyword: "STOP" | "START" }, { customers: number }>;
export const recordMarketingUnsubscribe: UseCase<{ email: string; at: Date; bounced?: boolean;
  inResend?: { contactId: string; deleted: boolean } | null }, void>;
  // an unknown email, someone already out, or the person's own newer yes (isOwnYes) changes nothing. Since 2026-12-23
  // it's recorded whether or not a yes was on record, and a newer yes that wasn't their act doesn't stop it.
  // bounced (2026-12-22): logged with source "resend:bounced". inResend (2026-12-22): Resend's own contact already
  // holds it; when that is the customer's resend_contact_id, the row was synced, and the unsubscribe (Resend's
  // clock) is more than a minute after resend_synced_at (KOS's last push, which may have overwritten it with
  // "subscribed"), it stays synced (resend_synced_at = now, and a deleted contact's id is cleared); anything
  // else waits for the hourly sync
export const addClient: UseCase<{ name: string; email: string | null; phone: string | null }, { customerId: string; created: boolean }>;
  // a broker whose outside record is active; findOrCreateCustomer does the rest (their own client is found, not added twice)
export const setClientBroker: UseCase<{ customerId: string; brokerId: string | null }, { changed: boolean }>;
  // commission:manage; to a working broker who isn't the guest, or null (KOS's); never moves a trip or lead; customer.broker_set
```

### 11.6 Inquiries (`features/inquiries`)

```ts
// inquiry.types.ts
export interface InquiryRow { id: string; status: InquiryStatus; source: BookingSource; websiteForm: WebsiteForm | null; customerId: string;
  customerName: string; customerEmail: string | null; customerPhone: string | null; message: string | null; boatId: string | null;
  boatName: string | null; regionId: RegionId | null; preferredDate: LocalDate | null; guestCount: number | null; occasion: string | null;
  budgetCents: number | null; staffUserId: string | null; staffName: string | null; firstRepliedAt: Date | null; replyDueAt: Date;
  overdue: boolean; convertedTripId: string | null; closeReason: InquiryCloseReason | null; createdAt: Date }
export interface InquiryFilters { status?: InquiryStatus[]; staff?: "me" | "unassigned" | string; source?: BookingSource; text?: string; page: number; pageSize: number }
export interface StaffScope { userId: string; viewAll: boolean }
export interface InquiryPageVM extends InquiryRow { timeline: TimelineItem[]; canEdit: boolean; canBuild: boolean; canAssign: boolean;
  viewerId: string; portal: "admin" | "broker" }   // canBuild: open, editable, and a broker's guest still their client

// queries/inquiries.reads.ts
export function getInquiry(q: Queryable, id: string): Promise<InquiryRow | null>;
export function listInquiries(q: Queryable, f: InquiryFilters, scope: StaffScope, now: Date): Promise<{ rows: InquiryRow[]; total: number }>;
export function listInquiriesAwaitingReply(q: Queryable, createdFrom: Date, createdTo: Date): Promise<InquiryRow[]>;
// queries/inquiries.writes.ts
export function insertInquiry(tx: Tx, row: typeof inquiries.$inferInsert): Promise<{ id: string }>;
export function lockInquiry(tx: Tx, id: string): Promise<InquiryRow>;
export function updateInquiry(tx: Tx, id: string, patch: Partial<typeof inquiries.$inferInsert>): Promise<void>;
export function claimInquiryRow(tx: Tx, id: string, userId: string): Promise<boolean>;   // UPDATE … WHERE staff_user_id IS NULL
export function linkInboundEmail(tx: Tx, inboundEmailId: string, inquiryId: string): Promise<void>;

// marketplace-email.ts (moved from features/bookings/services/inbound-lead.service.ts; may call the LLM)
export interface ParsedMarketplaceLead { source: "BOATSETTER" | "GETMYBOAT"; name: string | null; email: string | null; phone: string | null;
  relayEmail: string | null; preferredDate: LocalDate | null; guestCount: number | null; boatName: string | null; message: string | null; threadUrl: string | null }
export function parseMarketplaceEmail(e: { from: string; subject: string | null; html: string | null; text: string | null }):
  Promise<{ lead: ParsedMarketplaceLead | null; method: "PARSED" | "FALLBACK_LLM" | "FAILED" | "IGNORED" }>;

// use-cases
export interface SubmitInquiryInput { contact: FindOrCreateCustomerInput; source: BookingSource; websiteForm?: WebsiteForm | null; message?: string | null;
  boatId?: string | null; regionId?: RegionId | null; preferredDate?: LocalDate | null; dateFlexible?: boolean;
  preferredTimeOfDay?: PreferredTimeOfDay | null; durationHours?: number | null; durationDays?: number | null; guestCount?: number | null;
  occasion?: string | null; destination?: string | null; budgetCents?: number | null; staffUserId?: string | null;
  alreadyReplied?: boolean; inboundEmailId?: string | null }
export const submitInquiry: UseCase<SubmitInquiryInput, { inquiryId: string; customerId: string }>;
  // any actor; public forms (SYSTEM) and staff logging (STAFF). Assigned to: assigneeForNew (section 9). After: ack + team alert.
export function ingestMarketplaceEmailFlow(inboundEmailId: string): Promise<{ inquiryId: string | null; method: string }>;
export const claimInquiry: UseCase<{ inquiryId: string }, void>;
export const assignInquiry: UseCase<{ inquiryId: string; staffUserId: string | null }, void>;      // inquiry:assign
export const replyToLead: UseCase<{ inquiryId: string; how: LeadReplyHow /* EMAIL | SMS | CALL */; text: string; replyKey?: string }, void>;  // the first answer sets first_replied_at
export const addInquiryNote: UseCase<{ inquiryId: string; content: string }, void>;
export const closeInquiry: UseCase<{ inquiryId: string; reason: InquiryCloseReason; note?: string | null }, void>;
export const reopenInquiry: UseCase<{ inquiryId: string }, void>;
export const convertInquiry: UseCase<{ inquiryId: string; trip: Omit<CreateTripInput, "customer" | "inquiryId"> }, { tripId: string; number: number }>;
  // one transaction: createTrip(customer = the inquiry's, inquiryId) + CONVERTED + event
export function alertRepliesDueFlow(now: Date): Promise<JobResult>;          // inquiries + REQUEST trips (job reply-alerts)

// inquiry-access.ts
export function assertInquiryAccess(inquiryId: string, action: "view" | "edit" | "claim" | "assign"): Promise<{ user: SessionUser; inquiry: InquiryRow }>;
```

### 11.7 Trips (`features/trips`)

```ts
// queries/trip-sql.ts — SQL pieces the trip reads share; each selects from `trip` (not aliased)
export const tripTimezoneSql: SQL<string>;       // the trip's region's zone, else its first boat's region's, else New York: every read that shows a trip's time
export const boatTimezoneSql: SQL<string>;       // the boat's region's, else New York: its calendar, hours and insurance; selects from `boat`
export const firstStartSql: SQL<Date | null>;    // tripSpan's first start: boats still on the trip
export const lastEndSql: SQL<Date | null>;       // tripSpan's last end
export const sailsAtSql: SQL<Date | null>;       // sailsAt: those boats, else any boat; the reports' key
  // test/db/trip-dates.test.ts holds the three to shared/domain/trip-dates

// trip.types.ts
export type TripRow = typeof trips.$inferSelect; export type TripBoatRow = typeof tripBoats.$inferSelect;
export type TripLineRow = typeof tripLines.$inferSelect; export type TripCostRow = typeof tripCosts.$inferSelect;
export interface TripBoatInput { boatId: string; startsAt: Date; endsAt: Date; guestCount: number; pickupLocation?: string | null }
export interface AddOnSelection { tripBoatId: string | null; boatIndex?: number; addOnId: string | null; label?: string; quantity: number; unitCents?: number }
export interface PriceTripInput { tripId: string;
  boats: { tripBoatId: string; charterUnitCents?: number; charterQuantity?: number; useRate?: boolean; cleaningCents?: number | null; ownerPayCents?: number | null }[];
  addOns: AddOnSelection[]; discountCents?: number; other?: { tripBoatId?: string | null; label: string; cents: number }[];
  offerCode?: string | null /* left out keeps the trip's code, null takes it off, text claims it */;
  notifyGuest?: boolean; acknowledgeWarnings?: boolean }
export interface CreateTripInput { customer: CustomerRef; boats: TripBoatInput[]; source: BookingSource; inquiryId?: string | null;
  staffUserId?: string | null /* null: assigneeForNew's default */; occasion?: string | null; guestNotes?: string | null; staffNotes?: string | null;
  price?: Omit<PriceTripInput, "tripId" | "boats"> & { boats?: { boatIndex: number; charterUnitCents?: number; useRate?: boolean; cleaningCents?: number | null; ownerPayCents?: number | null }[] };
  send?: { email: boolean; sms: boolean; holdHours?: number } | null; acknowledgeWarnings?: boolean }
export interface GuestTripInput { boat: TripBoatInput; addOns: AddOnSelection[]; occasion?: string | null; guestNotes?: string | null; smsConsent?: boolean; terms: TermsAgreed;
  offerCode?: string | null; expectedTotalCents: number /* the total on their screen, 0 while it had no price */ }
export interface TermsAgreed { ip: string | null; userAgent: string | null }   // where the terms tick came from; the door reads the request
export type ReserveOutcome = "reserved" | "unchanged" | "slot_taken" | "not_enough" | "not_open";
export interface TripListFilters { stages?: TripStage[]; staff?: "me" | "unassigned" | string; regionId?: RegionId; from?: Date; to?: Date;
  text?: string; boatId?: string; customerId?: string; attention?: AttentionFlag; sort?: "start" | "created" | "updated"; page: number; pageSize: number }

// queries/trips.reads.ts
export function getTrip(q: Queryable, id: string): Promise<TripRow | null>;
export function findTripIdByLegacyToken(q: Queryable, token: string): Promise<string | null>;
export function resolveLegacyId(q: Queryable, id: string): Promise<{ kind: "trip" | "inquiry"; id: string } | null>;  // trip, trip_boat or inquiry id
export function getTripAccess(q: Queryable, id: string): Promise<{ id: string; stage: TripStage; staffUserId: string | null;
  hiddenUntilPaid: boolean; customerId: string; customerUserId: string | null; customerEmail: string | null } | null>;
export function listTripIds(q: Queryable, f: TripListFilters, scope: StaffScope): Promise<{ ids: string[]; total: number }>;  // hidden_until_paid = false, always
export function tripsNeedingWork(q: Queryable, kind: "complete" | "lose" | "confirm" | "not_confirmed" | "trip_details" | "thank_you" | "balance" | "requests_awaiting_reply",
  now: Date, policy: Policy): Promise<{ tripId: string; tripBoatId?: string; dueKey: string }[]>;
// queries/trip-boats.reads.ts
export function getTripBoats(q: Queryable, tripId: string, o?: { includeRemoved?: boolean }): Promise<(TripBoatRow & { boatName: string; ownerIsHouse: boolean; turnaroundMinutes: number; crew: { userId: string; role: string | null }[] })[]>;
export function getTripBoat(q: Queryable, id: string): Promise<TripBoatRow | null>;
export function findCaptainClashes(q: Queryable, captainUserId: string, startsAt: Date, endsAt: Date, exceptTripBoatId?: string): Promise<{ tripBoatId: string; tripId: string; number: number }[]>;
export function getBoatRuleFacts(q: Queryable, boatIds: string[]): Promise<Map<string, BoatRuleFacts>>;
export function getCaptainFacts(q: Queryable, userId: string): Promise<{ status: string; licenseExpiry: Date | null; maxPassengers: number | null; defaultTripCostCents: number | null } | null>;
// queries/trip-lines.reads.ts
export function getLines(q: Queryable, tripId: string): Promise<TripLineRow[]>;
// queries/trip-money.reads.ts — the one loader of money facts (payments, payouts, the figures' refresh and a few reports import it)
export function loadTripMoneyInputs(q: Queryable, tripIds: string[]): Promise<Map<string, { facts: TripMoneyFacts; timezone: string }>>;
  // the facts and the trip's zone (tripTimezoneSql), which the stored figures need; trips that don't exist are left out
export function loadTripMoneyFacts(q: Queryable, tripIds: string[]): Promise<Map<string, TripMoneyFacts>>;   // the facts of the above
export function loadPayoutHoldFacts(q: Queryable, tripBoatIds: string[]): Promise<Map<string, PayoutHoldFacts>>;
// queries/trip-views.reads.ts
export function getBoardRows(q: Queryable, ids: string[], now: Date, policy: Policy): Promise<BoardRow[]>;
export function getTripPageData(q: Queryable, id: string): Promise<TripPageData | null>;          // everything getTripPage needs
export function listCalendar(q: Queryable, range: { from: Date; to: Date }, f: { boatIds?: string[]; regionId?: RegionId; ownerAccountIds?: string[] }): Promise<CalendarItem[]>;
export function listGuestTrips(q: Queryable, customerId: string): Promise<MyTripSummary[]>;
export function getGuestTripData(q: Queryable, tripId: string, customerId: string): Promise<MyTripData | null>;
export function listOwnerTripBoats(q: Queryable, ownerAccountIds: string[], f: { role: "OWNER" | "MANAGER"; from?: Date; to?: Date; boatId?: string }): Promise<OwnerTripRow[]>;
export function getTripEmailData(q: Queryable, tripId: string): Promise<TripEmailData>;

// queries/trips.writes.ts
export function insertTrip(tx: Tx, row: typeof trips.$inferInsert): Promise<{ id: string; number: number }>;
export function lockTrip(tx: Tx, id: string): Promise<TripRow>;                                    // FOR UPDATE; AccessDenied 404; stamps figures_stale_at (section 2)
export function lockTripsForRefresh(tx: Tx, ids: string[]): Promise<{ id: string; stale: boolean }[]>;   // the refresh's: id order, FOR NO KEY UPDATE SKIP LOCKED; never stamps
export function clearFiguresStale(tx: Tx, ids: string[]): Promise<void>;                            // the caller holds each row
export function markFiguresStaleForBoat(tx: Tx, boatId: string): Promise<void>;
  // the boat's region is changing: stamps its closed trips with no region of their own; waits for a locked one, so call it before locking the boat
export function updateTrip(tx: Tx, id: string, patch: Partial<typeof trips.$inferInsert>): Promise<void>;
export function deleteHiddenTrip(tx: Tx, id: string): Promise<boolean>;      // only hidden_until_paid with no SUCCEEDED/PROCESSING payment; deletes its PENDING/CANCELLED payments first
export function recordTermsAccepted(tx: Tx, id: string, a: TermsAgreed & { at: Date; userId: string }): Promise<boolean>;   // TERMS_VERSION; only while terms_accepted_at is null (false after)
// queries/trip-boats.writes.ts
export function insertTripBoat(tx: Tx, row: typeof tripBoats.$inferInsert): Promise<{ id: string }>;
export function lockTripBoats(tx: Tx, tripId: string): Promise<TripBoatRow[]>;                     // FOR UPDATE, id order
export function lockTripBoat(tx: Tx, id: string): Promise<TripBoatRow>;
export function updateTripBoat(tx: Tx, id: string, patch: Partial<typeof tripBoats.$inferInsert>): Promise<void>;   // 23P01 → SlotTakenError
export function replaceCrew(tx: Tx, tripBoatId: string, crew: { userId: string; role: string | null }[]): Promise<void>;
// queries/trip-lines.writes.ts
export function replacePricedLines(tx: Tx, tripId: string, lines: DraftLine[], userId: string | null): Promise<{ before: TripLineRow[]; after: TripLineRow[] }>;  // keeps REFUND_CREDIT
export function deleteLinesForTripBoat(tx: Tx, tripBoatId: string): Promise<TripLineRow[]>;
export function replaceCosts(tx: Tx, tripId: string, costs: { kind: TripCostKind; tripBoatId: string | null; label: string | null; vendor: string | null; amountCents: number }[], userId: string | null): Promise<{ before: TripCostRow[]; after: TripCostRow[] }>;

// use-cases (index.ts barrel). Every one: lock → domain checks → writes → logEvent → ctx.after(effects)
export const createTrip: UseCase<CreateTripInput, { tripId: string; number: number; warnings: RuleViolation[] }>;     // STAFF, REQUESTED (or sends)
  // Assigned to: assigneeForNew (section 9). After: a broker's trip alerts the team (broker_trip), never the broker.
export const requestToBook: UseCase<GuestTripInput, { tripId: string; number: number }>;                            // GUEST, REQUESTED, booked_via REQUEST
  // asks every owner's boat at once (askOwnerNow, holding the date), even with no owner pay yet; never KOS fleet
export const createInstantBookTrip: UseCase<GuestTripInput & { option: CheckoutOption }, { tripId: string; paymentId: string; amountCents: number }>;  // internal (payments flow)
export const priceTrip: UseCase<PriceTripInput, { totalCents: number; balanceCents: number; refundDueCents: number; warnings: RuleViolation[] }>;
  // lines via draftLines; owner pay from rates unless set by hand; discount rule; after: expire open checkouts;
  // booked trip with a higher balance and notifyGuest → guest.balance_changed (9.6)
  // The code: changeTripOffer (trip-pricing.ts) keeps, claims or removes it, then writePricedLines checks the lines
  // carry it (assertOfferLine). Every rebuild of the lines (addTripBoat, swapTripBoat, dropTripBoat, updateTripDetails)
  // passes tripOffer's terms, so an ended code still counts. Warnings: OFFER_MINIMUM (the charter is under the code's
  // smallest) here and when a boat is swapped or a trip moved; OFFER_SOURCE when updateTripDetails gives it a broker's
  // or a booking site's source.
export const changeTripCode: UseCase<{ tripId: string; offerCode: string | null }, void>;   // trip:price; the code alone, every other amount
  // as it was: a request whose length has no rate can gain or lose one (logged as trip.details_changed).
  // Here and in priceTrip a different code, or none, needs trip:edit: a broker keeps the one it has
export const takeOffSpentCode: UseCase<{ tripId: string }, { spent: SpentCode; totalCents: Cents } | null>;   // internal (startCheckoutFlow): before a
  // quote's first money online, a code the guest used up elsewhere (getSpentCode) comes off and the price is redrafted; null when it stays
export const updateTripDetails: UseCase<{ tripId: string; boats?: { tripBoatId: string; startsAt?: Date; endsAt?: Date; guestCount?: number; pickupLocation?: string | null }[];
  occasion?: string | null; guestNotes?: string | null; staffNotes?: string | null; source?: BookingSource; acknowledgeWarnings?: boolean }, { backToReserved: boolean }>;
export const addTripBoat: UseCase<{ tripId: string; boat: TripBoatInput; acknowledgeWarnings?: boolean }, { tripBoatId: string }>;
export const swapTripBoat: UseCase<{ tripBoatId: string; boatId: string; reprice: boolean; acknowledgeWarnings?: boolean }, void>;  // owner snapshot changes; after: reclaim
export const dropTripBoat: UseCase<{ tripBoatId: string; reason: string }, void>;                                    // 7.5: lines go, owner pay waits
export const setOwnerPay: UseCase<{ tripBoatId: string; ownerPayCents: number | null; note?: string | null }, void>;   // stamps owner_pay_set_at; after: settleTripBoatPayoutFlow
export const setTripCosts: UseCase<{ tripId: string; costs: Parameters<typeof replaceCosts>[2]; captainCosts?: { tripBoatId: string; cents: number | null }[] }, void>;
export const setPaymentSchedule: UseCase<{ tripId: string; depositBps?: number; balanceDueOn?: LocalDate | null }, void>;   // trip:set-schedule
  // without trip:pay-later, scheduleRefusals before anything is written (a RuleError): the due dates compared are
  // balanceDueDate's before and after, so clearing an override counts as the default; normalDepositBps is getPolicy's.
  // TripPageVM.terms.firstDay and terms.normalDepositBps feed the dialog.
  // updateTripDetails (a moved boat) and addTripBoat check the override too (due-date-guard.ts: dueDateGuard reads
  // the first day before the write, assertDueNotAfterTrip after it, and its RuleError undoes the transaction).
  // That holds anyone without trip:pay-later who reaches them: Operations, and a broker on their own trip
  // (trip:draft), each told in their own words.
  // swapTripBoat keeps the times and the region, so its first day never moves.
export const sendQuote: UseCase<QuoteInput & { ownerOk?: { via: StaffAnswerVia; note?: string | null } | null }, { holdExpiresAt: Date; askedOwners: string[] }>;
  // QuoteInput = { tripId; email; sms; holdHours?; acknowledgeWarnings? }. Always quoteTrip: REQUESTED→QUOTED or re-send;
  // priced; owner pay set on non-house boats; QUOTE_HOLD; after: guest.trip_link. On a Requested trip, ownerOk records
  // the yes for every boat without one first (KOS fleet too); otherwise each owner's boat with no ask out is asked
  // with the quote (askedOwners). The guest may pay before the yes (B36).
// features/trips/use-cases/answer-owner.ts (PORTALS 7, wave 4); OwnerAnswer = { answer: "YES" } | { answer: "NO"; reason; blockDates? }
export const answerByLink: UseCase<{ token: string } & OwnerAnswer, AnswerOutcome>;                                  // /o/[token], no login
export const answerInPortal: UseCase<{ tripBoatId: string } & OwnerAnswer, AnswerOutcome>;                           // Owner or Manager
export const answerForOwner: UseCase<{ tripBoatId: string; via: StaffAnswerVia; note?: string | null } & OwnerAnswer, AnswerOutcome>;   // trip:confirm
export const askOwnerAgain: UseCase<{ tripBoatId: string }, { asked: boolean; dueAt: Date | null }>;                  // a fresh link; the old one dies
export const agreeToTextsByLink: UseCase<{ token: string }, { changed: boolean }>;
export const recordOwnerNoAnswer: UseCase<{ tripBoatId: string; askedAt: Date }, { logged: boolean }>;              // internal: the tick's owner-asks step
export const extendQuoteHold: UseCase<{ tripId: string; hours: number }, { expiresAt: Date }>;
export const reserveIfPaid: UseCase<{ tripId: string; via: "payment" | "manual_payment" | "pay_later"; asOf?: Date }, ReserveOutcome>;   // internal (4.2)
  // asOf: when "needed to reserve" is judged (default ctx.now); recordCheckoutPayment passes the payment's createdAt
export const reserveWithoutPayment: UseCase<{ tripId: string; reason: string }, ReserveOutcome>;                    // trip:pay-later (6.2)
export const assignCaptain: UseCase<{ tripBoatId: string; captainUserId: string | null; costCents?: number | null; acknowledgeWarnings?: boolean }, { tripConfirmed: boolean }>;
export const setCrew: UseCase<{ tripBoatId: string; crew: { userId: string; role: string | null }[] }, void>;
export const markTripLost: UseCase<{ tripId: string; reason: LostReason; note?: string | null }, void>;              // nothing received; releases dates; expires checkouts
export const cancelTrip: UseCase<{ tripId: string; reason: CancelReason; note?: string | null; notifyGuest: boolean }, void>;   // money received; trip:cancel-paid
export const reopenTrip: UseCase<{ tripId: string }, { note: string | null }>;                                       // LOST → REQUESTED; keeps its code, note: past its limit
  // a boat that changed region meanwhile takes the trip along where the clock is the same (reopenWhereBoatsAre); else note says what to do
export const completeTrip: UseCase<{ tripId: string; noShow?: boolean }, { completed: boolean }>;                   // never before the last end (6.5)
export const markNoShow: UseCase<{ tripId: string }, void>;
export const claimTrip: UseCase<{ tripId: string }, void>;
export const assignTrip: UseCase<{ tripId: string; staffUserId: string | null }, void>;                              // trip:assign; checkAssignee; syncs commission
export const addTripNote: UseCase<{ tripId: string; content: string }, void>;
export const logTripContact: UseCase<{ tripId: string; method: ContactMethod; summary: string }, void>;
export const deleteAbandonedInstantBook: UseCase<{ tripId: string }, { deleted: boolean }>;                         // internal
export const completeEndedTrips: UseCase<Record<string, never>, { completed: number; failed: number }>;              // job complete-trips; a savepoint per trip
export const loseExpiredTrips: UseCase<Record<string, never>, { lost: number; flagged: number; failed: number }>;    // job lose-expired; a savepoint per trip
export function confirmReadyTripsFlow(now: Date): Promise<JobResult>;
  // job confirm-ready; a transaction per trip: each locks its trip, then its captains, so a batch could deadlock with staff assigning them

// trip-access.ts
export interface TripViewer { userId: string; basePath: "/admin/trips" | "/brokers/trips"; canAssign: boolean; canEdit: boolean;
  canConfirm: boolean; canMarkLost: boolean; canDiscount: boolean; canSeeEconomics: boolean; canRecordPayments: boolean;
  canCorrectPayments: boolean; canRefund: boolean; canCancelPaid: boolean; canPayLater: boolean; canSetOwnerPay: boolean }
export function assertTripAccess(tripId: string, action: (typeof statement.trip)[number], portal?: StaffPortal): Promise<{ user: SessionUser; viewer: TripViewer }>;
export function assertMyTrip(tripId: string): Promise<{ user: SessionUser; tripId: string; customerId: string }>;
```

### 11.8 Availability (`features/availability`)

```ts
// queries/busy-time.reads.ts
export interface BusyRow { id: string; boatId: string; kind: BusyKind; tripBoatId: string | null; startsAt: Date; endsAt: Date;
  busyUntil: Date; expiresAt: Date | null; note: string | null }
export function listBusy(q: Queryable, boatIds: string[], range: { from: Date; to: Date }): Promise<BusyRow[]>;
export function findBusyConflicts(q: Queryable, windows: { boatId: string; startsAt: Date; busyUntil: Date }[], exceptTripBoatIds: string[], now: Date): Promise<SlotConflict[]>;
export function getTripHold(q: Queryable, tripId: string): Promise<{ kind: BusyKind; expiresAt: Date | null } | null>;
export function listBusyWindows(q: Queryable, boatId: string, range: { from: Date; to: Date }, now: Date): Promise<{ startsAt: Date; busyUntil: Date }[]>;  // public, no names; no operating hours (5.6)
export function monthAvailability(q: Queryable, boatId: string, month: string, now: Date): Promise<{ date: LocalDate; status: "available" | "partial" | "busy" }[]>;
export function getFeedBusy(q: Queryable, f: { boatId: string; from: Date; to: Date }): Promise<{ id: string; startsAt: Date; endsAt: Date; busyUntil: Date }[]>;  // the feed exports busyUntil
// queries/imported-events.reads.ts
export interface ImportClash { boatId: string; uid: string | null; summary: string | null; startsAt: Date; endsAt: Date }
export function findImportClashes(q: Queryable, windows: { boatId: string; startsAt: Date; busyUntil: Date }[]): Promise<ImportClash[]>;
export function newImportClashesForBoat(q: Queryable, boatId: string, now: Date): Promise<(ImportClash & { tripBoatId: string; tripId: string })[]>;
export function listExternalCalendars(q: Queryable, boatId: string): Promise<{ id: string; name: string; icalUrl: string; enabled: boolean; lastSyncedAt: Date | null; lastError: string | null }[]>;
// queries/busy-time.writes.ts
export function deleteExpiredHolds(tx: Tx, now: Date, boatIds?: string[]): Promise<{ tripBoatId: string | null; boatId: string }[]>;
export function upsertTripBusy(tx: Tx, r: { tripBoatId: string; boatId: string; kind: TripBusyKind; startsAt: Date; endsAt: Date; busyUntil: Date; expiresAt: Date | null }): Promise<void>;  // SlotTakenError
export function setTripBusyKind(tx: Tx, tripBoatIds: string[], kind: TripBusyKind, expiresAt: Date | null): Promise<void>;
export function deleteTripBusy(tx: Tx, tripBoatIds: string[]): Promise<void>;
export function deletePastBusy(tx: Tx, now: Date): Promise<number>;
export function insertBlock(tx: Tx, b: { boatId: string; kind: BlockKind; startsAt: Date; endsAt: Date; busyUntil: Date; note: string | null; userId: string | null }): Promise<string>;  // SlotTakenError
export function deleteBlock(tx: Tx, id: string): Promise<BusyRow | null>;
// queries/imported-events.writes.ts
export function replaceCalendarEvents(tx: Tx, calendarId: string, boatId: string, events: { uid: string | null; summary: string | null; startsAt: Date; endsAt: Date }[]): Promise<number>;
export function insertExternalCalendar(tx: Tx, r: { boatId: string; name: string; icalUrl: string }): Promise<{ id: string }>;
export function updateExternalCalendar(tx: Tx, id: string, patch: { enabled?: boolean; lastSyncedAt?: Date; lastError?: string | null }): Promise<void>;
export function deleteExternalCalendar(tx: Tx, id: string): Promise<{ boatId: string } | null>;

// ical.ts (copied from services/external-calendar-sync.service.ts; fetch + parse, no DB)
export function fetchCalendarEvents(icalUrl: string, window: { from: Date; to: Date }): Promise<{ uid: string | null; summary: string | null; startsAt: Date; endsAt: Date }[]>;

// use-cases
export const holdTripDates: UseCase<{ tripId: string; kind: TripBusyKind; expiresAt: Date | null; imports: "refuse" | "warn" | "flag" | "skip"; acknowledgeWarnings?: boolean }, { importClashes: ImportClash[] }>;
export const releaseTripDates: UseCase<{ tripId: string; tripBoatIds?: string[] }, void>;
export const moveTripBoatBusy: UseCase<{ tripBoatId: string }, void>;          // reads the trip boat + boat turnaround; keeps the kind
export const revertCheckoutHold: UseCase<{ tripId: string }, void>;
export const addBlock: UseCase<{ boatId: string; kind: BlockKind; startsAt: Date; endsAt: Date; note?: string | null }, { blockId: string }>;   // STAFF boat:block, or the OWNER of that boat
export const removeBlock: UseCase<{ blockId: string }, void>;   // staff: any block; the boat's owner account: only blocks its own people made
export const sweepExpiredHolds: UseCase<Record<string, never>, { expired: number; past: number }>;
export const addExternalCalendar: UseCase<{ boatId: string; name: string; icalUrl: string }, { id: string }>;
export const setExternalCalendarEnabled: UseCase<{ calendarId: string; enabled: boolean }, void>;
export const removeExternalCalendar: UseCase<{ calendarId: string }, void>;
export function syncExternalCalendarFlow(calendarId: string): Promise<{ boatId: string; eventCount: number; clashes: number }>;
export function syncAllExternalCalendarsFlow(now: Date): Promise<JobResult>;
export function buildBusyFeed(f: { boatId: string }, range: { from: Date; to: Date }): Promise<string>;  // ICS, "Busy" only
```

### 11.9 Payments (`features/payments`)

```ts
// payment.types.ts
export type PaymentRow = typeof payments.$inferSelect; export type RefundRow = typeof refunds.$inferSelect; export type DisputeRow = typeof disputes.$inferSelect;
export type FulfillSource = "webhook" | "return" | "legacy_return" | "sweeper";
export type FulfillOutcome = { kind: "unknown_session" } | { kind: "open"; tripId: string } | { kind: "expired"; tripId: string | null }
  | { kind: "already"; tripId: string; paymentId: string } | { kind: "recorded"; tripId: string; paymentId: string; reserve: ReserveOutcome | "clearing" };
export interface StripeFacts { outcome: "paid" | "processing" | "failed"; amountCents: number; paymentIntentId: string | null; chargeId: string | null;
  stripeFeeCents: number | null; method: "CARD" | "BANK_DEBIT" | "BNPL"; stripeMethodType: string | null; receivedAt: Date | null }

// queries/payments.reads.ts
export function getPayment(q: Queryable, id: string): Promise<PaymentRow | null>;
export function getPaymentBySession(q: Queryable, sessionId: string): Promise<PaymentRow | null>;
export function getPaymentByIntent(q: Queryable, intentId: string): Promise<PaymentRow | null>;
export function listPaymentsForTrip(q: Queryable, tripId: string): Promise<PaymentRow[]>;
export function listStaleCheckouts(q: Queryable, now: Date): Promise<{ paymentId: string; tripId: string; sessionId: string | null; hidden: boolean }[]>;
export function listDisputesForTrip(q: Queryable, tripId: string): Promise<DisputeRow[]>;
export function listReconcileWork(q: Queryable, now: Date): Promise<{ missingFees: string[]; staleProcessing: string[]; pendingRefunds: string[]; legacyDisputes: string[]; openDisputes: string[] }>;
// queries/payments.writes.ts
export function lockPayment(tx: Tx, id: string): Promise<PaymentRow>;
export function insertPendingStripePayment(tx: Tx, r: { tripId: string; amountCents: number; option: CheckoutOption; stripeCustomerId: string | null;
  createdAt: Date }): Promise<{ id: string }>;                                                           // createdAt = ctx.now
export function attachSession(tx: Tx, paymentId: string, s: { sessionId: string; url: string; expiresAt: Date }): Promise<void>;
export function settleStripePayment(tx: Tx, paymentId: string, f: StripeFacts): Promise<{ changed: boolean }>;   // PENDING|PROCESSING|CANCELLED → PROCESSING|SUCCEEDED
export function closePayment(tx: Tx, paymentId: string, state: "FAILED" | "CANCELLED"): Promise<{ changed: boolean }>;
export function cancelOpenCheckouts(tx: Tx, tripId: string): Promise<string[]>;                          // PENDING → CANCELLED; returns session ids
export function insertManualPayment(tx: Tx, r: { tripId: string; amountCents: number; method: ManualPaymentMethod; receivedAt: Date;
  reference: string | null; note: string | null; recordedByUserId: string; idempotencyKey: string; createdAt: Date }): Promise<{ id: string; created: boolean }>;
export function setStripeEnrichment(tx: Tx, paymentId: string, e: { stripeFeeCents?: number; stripeChargeId?: string; stripeMethodType?: string; method?: PaymentMethod }): Promise<void>;
export function insertRefund(tx: Tx, r: typeof refunds.$inferInsert): Promise<{ id: string; created: boolean }>;   // ON CONFLICT (idempotency_key)
export function upsertStripeRefund(tx: Tx, r: { stripeRefundId: string; refundRowId: string | null; paymentId: string; amountCents: number;
  status: RefundStatus; refundedAt: Date | null }): Promise<{ id: string; created: boolean; statusChanged: boolean; live: boolean }>;  // forward-only
export function updateRefund(tx: Tx, id: string, patch: Partial<typeof refunds.$inferInsert>): Promise<void>;
export function setRefundCredit(tx: Tx, r: { tripId: string; refundId: string; creditCents: number }): Promise<void>;   // REFUND_CREDIT line; 0 deletes
export function upsertDispute(tx: Tx, d: typeof disputes.$inferInsert): Promise<{ id: string; changed: boolean; before: DisputeRow | null }>;
// queries/stripe-events.writes.ts (moved from stripe-event.service.ts)
export function claimStripeEvent(tx: Tx, e: Stripe.Event): Promise<"claimed" | "already_processed" | "in_progress">;
export function markStripeEventProcessed(tx: Tx, id: string): Promise<void>;
export function markStripeEventFailed(tx: Tx, id: string, error: unknown): Promise<void>;
export function markStripeEventIgnored(tx: Tx, e: Stripe.Event, reason: string): Promise<void>;

// stripe/*.ts (integration helpers; flows only)
export function stripeFacts(session: Stripe.Checkout.Session): StripeFacts;                              // stripe/facts.ts (pure)
export function mapRefundStatus(s: string | null): RefundStatus; export function mapDisputeStatus(s: string): DisputeStatus;
export function retrieveSessionForFulfill(sessionId: string): Promise<Stripe.Checkout.Session>;          // stripe/checkout.ts
export function createCheckoutSession(p: PreparedCheckout): Promise<{ id: string; url: string; expiresAt: Date; slowMethods: string[] }>;   // slowMethods: the SLOW_PAYMENT_METHODS names the page offered
export function expireSessions(sessionIds: string[]): Promise<void>;                                     // never throws; skips complete
export function ensureStripeCustomer(c: { customerId: string; email: string | null; name: string; stripeCustomerId: string | null }): Promise<string>;  // stripe/customer.ts
export function billingPortalUrl(stripeCustomerId: string, returnUrl: string): Promise<string>;         // stripe/customer.ts; for openBillingPortalFlow (11.17)
export function updateStripeCustomerEmail(stripeCustomerId: string, email: string): Promise<void>;      // stripe/customer.ts; customers.update
export function createStripeRefund(r: { refundId: string; tripId: string; paymentIntentId: string; amountCents: number }): Promise<{ id: string; status: RefundStatus } | { failure: string }>;
export function listStripeRefunds(paymentIntentId: string): Promise<Stripe.Refund[]>;
export function verifyWebhookSignature(body: string, signature: string): Stripe.Event | null;           // stripe/webhook.ts

// use-cases
export interface PreparedCheckout { paymentId: string; tripId: string; tripRef: string; option: CheckoutOption; amountCents: number;
  label: string; description: string; stripeCustomerId: string; expiresAt: Date; reuseUrl: string | null; expireSessionIds: string[] }
export const prepareCheckout: UseCase<{ tripId: string; option: CheckoutOption; terms: TermsAgreed | null; shownCents?: number }, PreparedCheckout>;
  // GUEST; TERMS_NOT_AGREED; PRICE_CHANGED when the button showed another amount
export const attachCheckoutSession: UseCase<{ paymentId: string; sessionId: string; url: string; expiresAt: Date }, void>;
export function ensureStripeCustomerFlow(i: { tripId: string } | { customerId: string }): Promise<string>;   // Stripe call, then setStripeCustomerId
export function expireCheckoutSessionsFlow(sessionIds: string[]): Promise<void>;                        // never throws; for ctx.after
export function updateStripeCustomerEmailFlow(i: { customerId: string; stripeCustomerId: string; email: string }): Promise<void>;
  // for ctx.after (linkCustomerToUser, when the customer's email followed their login's); never throws; logs ids, never the address
export function startCheckoutFlow(i: { tripId: string; option: CheckoutOption; terms: TermsAgreed | null; shownCents?: number }, actor: GuestActor): Promise<{ url: string }>;
export function closeSameCodeCheckoutsFlow(checkout: { tripId: string; paymentId: string }): Promise<void>;   // at most one checkout with a code can be paid (rule 4.9)
export function startInstantBookFlow(i: GuestTripInput & { option: CheckoutOption }, actor: GuestActor): Promise<{ url: string; tripId: string }>;
export const recordCheckoutPayment: UseCase<{ paymentId: string; facts: StripeFacts }, FulfillOutcome>;
export function fulfillCheckoutFlow(sessionOrId: Stripe.Checkout.Session | string, source: FulfillSource): Promise<FulfillOutcome>;
export const checkoutPaymentFailed: UseCase<{ sessionId: string }, void>;
export const expireCheckout: UseCase<{ sessionId: string } | { paymentId: string }, { tripDeleted: boolean }>;
export function expireStaleCheckoutsFlow(now: Date): Promise<JobResult>;                                 // job expire-checkouts
export const recordManualPayment: UseCase<{ tripId: string; amountCents: number; method: ManualPaymentMethod; receivedAt: Date;
  reference?: string | null; note?: string | null; idempotencyKey: string; acknowledgeWarnings?: boolean }, { paymentId: string; reserve: ReserveOutcome }>;
  // warns (PAYMENT_CLEARING) while a bank payment is clearing on the trip, and (PAYMENT_OVER_BALANCE) above what's left to pay
export const correctPayment: UseCase<{ paymentId: string; reason: string; idempotencyKey: string }, { refundId: string }>;   // payment:correct; manual methods only
export const prepareRefund: UseCase<{ paymentId: string; amountCents: number; reason: RefundReason; note?: string | null; creditCents: number;
  notifyGuest: boolean; idempotencyKey: string }, { refundId: string; stripe: { paymentIntentId: string } | null }>;
export const recordRefundResult: UseCase<{ refundId: string; result: { id: string; status: RefundStatus } | { failure: string } }, void>;
export function refundPaymentFlow(i: Parameters<typeof prepareRefund>[1], actor: StaffActor): Promise<{ refundId: string }>;
export const applyRefundList: UseCase<{ paymentIntentId: string; refunds: Stripe.Refund[] }, { fullyRefundedAndStillOn: boolean }>;
export function syncRefundsFlow(paymentIntentId: string): Promise<void>;
export const classifyRefund: UseCase<{ refundId: string; creditCents: number; reason: RefundReason }, void>;
export const syncDispute: UseCase<{ dispute: Stripe.Dispute }, void>;
export function reconcileStripeFlow(now: Date): Promise<JobResult>;
export function handleStripeEventFlow(event: Stripe.Event): Promise<void>;
export function receiveStripeWebhookFlow(body: string, signature: string): Promise<{ status: 200 | 400 | 500 }>;  // verify + livemode + handleStripeEventFlow
export function sendReceiptFlow(i: { paymentId: string }): Promise<void>;                                // never throws
export function maybeInviteGuestFlow(i: { tripId: string }): Promise<void>;                              // guest.account_invite when no account
export interface CheckoutVerification { state: "paid" | "clearing" | "open" | "cancelled" | "unknown"; tripId: string | null; receipt: Receipt | null }
export function verifyCheckoutFlow(sessionId: string): Promise<CheckoutVerification>;
```

### 11.10 Owner payouts (`features/owner-payouts`)

```ts
// payout.types.ts
export interface PayoutLine { tripBoatId: string; tripId: string; tripRef: string; ownerAccountId: string; boatName: string; startsAt: Date; endsAt: Date;
  timezone: string; stage: TripStage; position: PayoutPosition; hold: PayoutHold | null; payable: boolean; autoPaid: boolean;
  releasedAt: Date | null;   // a super admin's Release that still stands (standingRelease, domain/release.ts); B37
  payeeApproved: boolean;    // the bank (direct deposit) or the Zelle is approved as it stands (domain/payout-approval.ts); B39
  bankApproved: boolean;     // the bank is approved, for what's released of it (held money on a Zelle line too); B39
  isHouse: boolean; suggestedAfterCancelCents: number | null }
export interface PayoutRecord { id: string; tripBoatId: string; amountCents: number; reversedCents: number; method: PayoutMethod; status: PayoutStatus;
  reference: string | null; paidAt: Date | null; voidsPayoutId: string | null; voidedBy: string | null; createdAt: Date }
export interface OwnerPayouts { lines: PayoutLine[]; history: PayoutRecord[]; owedNowCents: number; heldCents: number }
export interface PayoutRun { released: number; releasedCents: number; madeUpCents: number; reversedCents: number; waiting: number; failed: number }

// queries/payouts.reads.ts
export function payoutLines(q: Queryable, f: { ownerAccountIds?: string[]; tripBoatIds?: string[] }, now: Date): Promise<PayoutLine[]>;
export function listPayoutHistory(q: Queryable, ownerAccountId: string, limit: number): Promise<PayoutRecord[]>;
export function payoutFactsForTripBoat(q: Queryable, tripBoatId: string): Promise<PayoutFact[]>;
export function ownerBalances(q: Queryable, now: Date): Promise<Map<string, { owedNowCents: number; toSailCents: number }>>;
  // per owner account, what isn't paid on lines nothing holds: owed now (the trip is over) and for trips still to sail.
  // Directory > Owners' Owed now and Financials' Owed to owners. It was owedNowByOwner (owed now only) until 2026-11-18
// queries/payouts.writes.ts
export function insertPendingTransferIfUncovered(tx: Tx, r: { ownerAccountId: string; tripBoatId: string; paymentId: string | null; amountCents: number }): Promise<{ id: string } | null>;  // caller holds the trip_boat lock
export function markTransferHeld(tx: Tx, id: string, transferId: string): Promise<void>;
export function markTransferFailed(tx: Tx, id: string, reason: string): Promise<void>;
export function addReversal(tx: Tx, id: string, cents: number): Promise<void>;                          // reversed_cents += cents; REVERSED when full
export function markReleased(tx: Tx, ids: string[], stripePayoutId: string, at: Date): Promise<{ tripBoatId: string; cents: number }[]>;
export function putBackHeld(tx: Tx, stripePayoutId: string): Promise<string[]>;
export function insertRecordedPayout(tx: Tx, r: { ownerAccountId: string; tripBoatId: string; amountCents: number; method: "ZELLE" | "OUTSIDE_APP"; reference: string | null; paidAt: Date; userId: string }): Promise<{ id: string }>;
export function insertVoidRow(tx: Tx, r: { voidedPayoutId: string; userId: string; reason: string; at: Date }): Promise<{ id: string; tripBoatId: string }>;  // negative PAID row
export function setOwnerPayoutColumns(tx: Tx, ownerAccountId: string, patch: { payoutMethod?: "STRIPE" | "ZELLE" | null; zelleContact?: string | null;
  stripeAccountId?: string | null; stripePayoutsEnabled?: boolean; stripeBankLast4?: string | null; directDepositSince?: Date | null }): Promise<void>;

// stripe-connect.ts (integration, moved and re-keyed: metadata trip_boat_id)
export function stripeOnboardingLink(accountId: string, email: string, returnPath: string): Promise<string>;
export function stripeDashboardLink(accountId: string): Promise<string>;
export function retrieveAccount(stripeAccountId: string): Promise<Stripe.Account>;
export function createTransfer(p: { payoutId: string; amountCents: number; destination: string; sourceChargeId?: string; tripBoatId: string; description: string }): Promise<{ transferId: string | null; failure: string | null; code?: string; unknown?: true }>;
export function reverseTransfer(p: { payoutId: string; transferId: string; reversedSoFar: number; cents: number; why: string }): Promise<number | null>;  // total reversed; key owner-reverse-<payoutId>-<reversedSoFar>
export function releaseToBank(p: { stripeAccount: string; amountCents: number; releaseKey: string; description: string }): Promise<{ payoutId: string } | { failure: string }>;
export function kosAvailableCents(): Promise<number>;

// use-cases
export function splitGuestPaymentFlow(paymentId: string): Promise<void>;                                  // never throws; alerts on failure
export function settleTripBoatPayoutFlow(tripBoatId: string, why: string): Promise<void>;               // never throws
export function reclaimFromPreviousOwnersFlow(tripBoatIds: string[]): Promise<void>;                    // never throws
export function runDailyPayoutsFlow(now?: Date): Promise<PayoutRun>;
export const recordOwnerPayout: UseCase<{ tripBoatId: string; amountCents: number; method: "ZELLE" | "OUTSIDE_APP"; paidOn: Date; reference?: string | null; notifyOwner: boolean }, { payoutId: string }>;  // a ZELLE only to an approved Zelle
export const releaseOwnerPay: UseCase<{ tripBoatId: string }, { releasedAt: Date }>;   // payout:manage; direct deposit, trip over, no hold, bank approved; logs owner_payout.pay_released
export const approvePayoutAccount: UseCase<{ ownerAccountId: string; seen: { zelleContact: string | null; bankLast4: string | null } }, void>;  // payout:manage; ConflictError when the details changed since; logs owner_account.payout_account_approved
export const voidOwnerPayout: UseCase<{ payoutId: string; reason: string }, { voidRowId: string }>;     // ZELLE/OUTSIDE_APP PAID only; payout:manage
export const handleBankPayoutFailed: UseCase<{ stripeAccountId: string; payout: Stripe.Payout }, void>;
export const disconnectStripeAccount: UseCase<{ stripeAccountId: string }, void>;
export const saveZelle: UseCase<{ ownerAccountId: string; zelleContact: string | null }, void>;
export const choosePayoutMethod: UseCase<{ ownerAccountId: string; method: "STRIPE" | "ZELLE" }, void>;
export function syncStripeAccountFlow(ownerAccountId: string): Promise<OwnerPayoutSetup>;               // OwnerPayoutSetup also says zelleApproval, bankApproval and what waits
export function syncByStripeAccountFlow(stripeAccountId: string): Promise<void>;
export function startDirectDepositFlow(ownerAccountId: string, email: string): Promise<string>;         // onboarding URL
export function listOwnerPayouts(q: Queryable, ownerAccountId: string, now: Date): Promise<OwnerPayouts>; // reads helper

// features/owner-accounts/use-cases/move-boats.ts (11.8)
export const changeBoatOwner: UseCase<{ boatIds: string[]; toOwnerAccountId: string }, { movedTripBoatIds: string[] }>;   // upcoming open trip boats; owner:move-boats; after: reclaim
export const correctBoatOwner: UseCase<{ boatIds: string[]; toOwnerAccountId: string }, { movedTripBoatIds: string[] }>;  // every trip boat; owner:move-boats; after: reclaim
export const recordOwnerTeamChange: UseCase<{ ownerAccountId: string; change: OwnerTeamChange; needsMembers: boolean }, { logged: boolean }>;  // a staff invite or role change, or a staff login joining: on the owner
// features/owner-accounts/use-cases/set-boat-owner.ts (PORTALS 9.8, wave 3): the Set owner sheet's one save
export const setBoatOwner: UseCase<{ boatId: string; ownerAccountId: string | null; newOwner: { name: string; kind: "INDIVIDUAL" | "BUSINESS";
  contactEmail: string | null; contactPhone: string | null; zelleContact: string | null } | null; mode: "sale" | "correction" | null;
  nets: { rateId: string; ownerNetCents: number | null }[] },
  { ownerAccountId: string; created: boolean; movedTripBoatIds: string[] }>;   // owner:edit + boat:edit; the invite is the door's, after commit
```

### 11.11 History (`features/history`)

```ts
// log.ts
export interface EventInput { tripId?: string; tripBoatId?: string; inquiryId?: string; customerId?: string; ownerAccountId?: string;
  boatId?: string; subjectUserId?: string; type: EventType; summary: string; content?: string | null; contactMethod?: ContactMethod | null;
  channel?: string | null; before?: unknown; after?: unknown; data?: Record<string, unknown> }
export function logEvent(ctx: Ctx, e: EventInput): Promise<string>;
// queries/events.writes.ts
export function insertEvent(tx: Tx, e: EventInput & { actorKind: ActorKind; actorUserId: string | null; createdAt: Date }): Promise<string>;
// queries/events.reads.ts
export interface TimelineItem { id: string; at: Date; kind: "event" | "message"; type: string; summary: string; content: string | null;
  actorName: string | null; data: unknown; messageStatus?: MessageStatus }
export function listTimeline(q: Queryable, s: { tripId: string } | { inquiryId: string } | { customerId: string } | { ownerAccountId: string }
  | { brokerId: string } /* broker.changed events only */, limit?: number): Promise<TimelineItem[]>;
export function hasCustomerEventWith(q: Queryable, f: { customerId: string; type: string; field: string; value: string }): Promise<boolean>;
  // a note written once per thing (linkCustomerToUser's email clash, once per address); hasTripEventWith is the trip's twin
export function listTripBoatMoves(q: Queryable, tripBoatId: string): Promise<TripBoatMove[]>;   // each time it was rescheduled or its boat swapped
```

### 11.12 Messaging (`features/messaging`)

```ts
// templates/index.ts (pure)
export type TemplateName = "guest.inquiry_received" | "guest.request_received" | "guest.trip_link" | "guest.payment_receipt" | "guest.payment_clearing"
  | "guest.payment_failed" | "guest.trip_confirmed" | "guest.balance_changed" | "guest.balance_reminder" | "guest.balance_due" | "guest.trip_details"
  | "guest.thank_you" | "guest.trip_cancelled" | "guest.refund_issued" | "guest.account_invite" | "guest.reply" | "guest.new_message"
  | "auth.sign_in_code" | "auth.reset_password" | "owner.paid" | "owner.invite" | "owner.insurance_expiring" | "owner.monthly_statement"
  | "owner.confirm_request" | "owner.confirm_reminder" | "owner.new_booking" | "owner.trip_cancelled" | "owner.answer_recorded"
  | "owner.date_released" | "owner.payout_details_changed" | "guest.request_declined" | "guest.trip_rescheduled"
  | "captain.trip_assigned" | "captain.trip_tomorrow" | "captain.trip_cancelled" | "team.alert" | "guest.welcome";
export interface TemplateData {          // one payload per name; W2-0 writes them all. Examples:
  "guest.payment_receipt": { trip: TripEmailData; receipt: Receipt };
  "guest.trip_link": { trip: TripEmailData; holdExpiresAt: string | null /* ISO time */; tripUrl: string };
  "team.alert": TeamAlert;
  /* … */
}
export interface RenderedEmail { subject: string; previewText: string; html: string; text: string; oneClickUnsubscribe?: string /* marketing: the link mail apps post to */ }
export function renderEmail<T extends TemplateName>(name: T, data: TemplateData[T]): RenderedEmail;
export function renderSms<T extends TemplateName>(name: T, data: TemplateData[T]): string;
// send.ts
export interface OutgoingMessage<T extends TemplateName = TemplateName> { dedupeKey: string; channel: MessageChannel; template: T; data: TemplateData[T];
  to: { address: string; name?: string | null }; audience: "guest" | "owner" | "team" | "auth";
  links: { customerId?: string; tripId?: string; inquiryId?: string; ownerAccountId?: string }; requireConsent?: "sms" | "marketing" }
export type SendResult = "sent" | "duplicate" | "skipped" | "redirected" | "failed";
export function sendMessage<T extends TemplateName>(m: OutgoingMessage<T>): Promise<SendResult>;      // never throws
export function sendNow<T extends TemplateName>(m: Omit<OutgoingMessage<T>, "dedupeKey">): Promise<boolean>;   // auth emails
export function retryFailedMessagesFlow(now: Date): Promise<JobResult>;
// access-alerts.ts and access-change.ts (2026-12-22, section 7 "Access alerts")
export function alertAccessChange(change: AccessChange): Promise<SendResult[]>;   // never throws; every super admin, and an email change's old address
export function accessAlert(c: AccessChange, link: string): TeamAlert;            // pure; kind "access_changed", subject "Access change: …"
export function oldAddressAlert(c: AccessChange): TeamAlert;                      // pure; no link
export function needsAccessAlert(c: Omit<AccessChange, "by" | "at">): boolean;    // a staff or broker login's, and something changed
// alerts.ts
export interface TeamAlert { kind: string; eyebrow?: string /* "KOS admin" unless set */; subject: string; heading: string; lines: { label: string; value: string | null }[]; note?: string;
  link?: string; tripId?: string; inquiryId?: string; dedupeKey?: string; madeBy?: string | null /* never alerted about their own action */ }
export function alertTeam(a: TeamAlert): Promise<SendResult[]>;             // never throws; one outcome per recipient, empty when nobody
// deliver.ts (pure)
export function resolveDelivery(address: string, channel: MessageChannel, audience: OutgoingMessage["audience"], env: { production: boolean;
  allowRealEmail: boolean; allowRealSms: boolean; adminAlertEmail: string | null }): { deliverTo: string | null; redirected: boolean; skippedReason: string | null };
export type RequiredConsent = "sms" | "marketing" | "sms_marketing";   // 2026-12-24
export function requiredConsent(m: Pick<OutgoingMessage, "channel" | "audience" | "requireConsent">): RequiredConsent | null;
  // a text to a guest or owner: "sms", or "sms_marketing" for offers (rule 14.9); anything else: what it asks.
  // "marketing" (an email) is held back only by an unsubscribe since 2026-12-23
export function consentSkipReason(required: RequiredConsent | null, facts: ConsentFacts | null): string | null;
// recipients.ts
export function teamRecipients(q: Queryable, f: { tripId?: string; inquiryId?: string }, o?: { brokers?: boolean; except?: string | null; needs?: PermissionRequest }): Promise<string[]>;
  // a broker-only staff owner only with brokers; one whose roles lack `needs` never (alertTeam's ALERT_NEEDS:
  // payout kinds need payout:view, owner_rates_changed trip:view-economics); never `except` (who made it)
export function accessAlertRecipients(c: Pick<AccessChange, "kind" | "person" | "before" | "after">, superAdmins: readonly string[]):
  { superAdmins: string[]; oldAddress: string | null };   // pure; superAdmins from superAdminEmails(q) in queries/messages.reads.ts, only those
// queries/messages.writes.ts
export function claimMessage(tx: Tx, m: { dedupeKey: string; channel: MessageChannel; template: string; toAddress: string; subject: string | null;
  data: unknown; links: OutgoingMessage["links"] }): Promise<{ id: string } | null>;
export function finishMessage(tx: Tx, id: string, r: { status: MessageStatus; providerMessageId?: string | null; error?: string | null;
  skippedReason?: string | null; redirectedTo?: string | null; at: Date }): Promise<void>;
// shared/lib/services/email-transport.ts
export function deliverEmail(e: { to: string; subject: string; html: string; text: string; replyTo?: string; idempotencyKey: string }): Promise<{ id: string | null }>;
// shared/lib/services/resend.client.ts
export function getResend(): Resend;
```

### 11.13 Settings, reports, boats, commissions

```ts
// features/app-settings/queries/policy.reads.ts
export function getPolicy(q: Queryable): Promise<Policy>;                    // the door wraps it in React cache()
// features/app-settings/queries/policy.writes.ts
export function updatePolicyRow(tx: Tx, patch: Partial<Omit<Policy, "updatedAt">>, userId: string): Promise<{ before: Policy; after: Policy }>;
// features/app-settings/use-cases/update-policy.ts
export const updatePolicy: UseCase<Partial<Omit<Policy, "updatedAt">>, Policy>;   // settings:edit; event settings.changed

// features/reports/domain/report-figures.ts (pure; under queries/ until 2026-11-18): boatFigures,
//   cancellationSuggestions, suggestedPayWords (kosKeepsByBoat moved to money/domain/boat-keeps.ts on 2026-11-19)
// features/reports/queries/dashboard.reads.ts (sums are finance.reads' over trip_figures)
export function aheadTotals(q: Queryable, scope: SailScope, today: LocalDate): Promise<SailTotals | null>;   // the scope's trips still to sail (aheadPeriod); null once it's over
export function flaggedTrips(q: Queryable, scope: StaffScope, now: Date, policy: Policy, economics: boolean): Promise<{ row: BoardRow; ownerPaySuggestion: string | null }[]>;
export function insuranceExpiring(q: Queryable, now: Date): Promise<{ boatId: string; boatName: string; expiresAt: Date; timezone: string /* the boat's */ }[]>;

// ── features/money: the finance reads and money not tied to a trip (2026-11-18) ──────
// queries/trip-figures.writes.ts — the one writer of trip_figures; no server-only, so the script can load it (section 2)
export interface RefreshResult { refreshed: string[]; changed: { tripId: string; columns: string[]; wasCurrent: boolean }[];
  failed: string[]; skipped: number }   // wasCurrent: unmarked, so a missing or differing row is drift
export function refreshTripFigures(tx: Tx, tripIds: string[]): Promise<RefreshResult>;
  // locks (skipping any in use), loads, figuresFor, writes the rows missing or differing, clears the stamp; a row from a newer build is left
export function refreshPages(q: Queryable, pages: (q: Queryable, o: { afterId?: string; limit: number }) => Promise<string[]>, limit: number,
  inTx: (work: (tx: Tx) => Promise<RefreshResult>) => Promise<RefreshResult>): Promise<RefreshResult>;   // a page per transaction; each trip once a run
export function refreshNotes(q: Queryable, changed: RefreshResult["changed"], failed: string[]): Promise<string[]>;   // "KOS-1042 differed: kos_net_cents"
// queries/trip-figures.reads.ts — which rows can't be trusted yet; reads no figure
export const figuresAreBehind: SQL;   // stamped, no row, or rules_version < FIGURES_VERSION (trip left-joined to trip_figures)
export function behindTripIds(q: Queryable, o: { afterId?: string; limit: number }): Promise<string[]>;
export function tripIdsAfter(q: Queryable, o: { afterId?: string; limit: number }): Promise<string[]>;   // every trip: the audit's pages
export function figuresBehind(q: Queryable): Promise<number>;            // visible trips behind; every finance page prints it
export function tripRefs(q: Queryable, ids: string[]): Promise<Map<string, string>>;
// use-cases/refresh-trip-figures.flow.ts — the two job steps (section 8)
export function catchUpTripFiguresFlow(): Promise<JobResult>;   // counts refreshed, changed, failed, left; not ok while one fails
export function auditTripFiguresFlow(): Promise<JobResult>;     // counts checked, drifted, failed, skipped; not ok on drift or a failure
// queries/finance.reads.ts — SQL picks trips and adds up what trip_figures stored; it never multiplies, rounds or decides.
//   Sums inner-join trip_figures (a trip behind counts as last stored, one with no row not at all). Hidden trips are in nothing.
export interface SailScope extends Period { regionId?: RegionId }      // trips sailing (sails_on) in the period
export interface SailTotals { trips: number; cancelledTrips: number; bookedCents: Cents; keptCents: Cents; grossCents: Cents; taxCents: Cents;
  ownerPayCents: Cents; captainCostCents: Cents; addOnCostCents: Cents; tripCostCents: Cents; kosKeepsCents: Cents; commissionCents: Cents;
  commissionEstimated: boolean; stripeFeesCents: Cents; kosNetCents: Cents; paidCents: Cents; balanceCents: Cents }   // trips = booked; cancelled apart
export function sailing(s: SailScope): SQL | undefined;                 // MONEY_STAGES, visible, a sail day (all time too), in the range and region
export function sailTotals(q: Queryable, scope: SailScope): Promise<SailTotals>;
export function sailTotalsBy<K extends "month" | "year" | "fleet">(q: Queryable, scope: SailScope, by: K): Promise<(SailTotals & { key: SailKeys[K] })[]>;
export function sailTrips(q: Queryable, scope: SailScope): Promise<SailTripRow[]>;   // a row per trip, by sail day then number (the list and the CSV)
export function tripCostsByKind(q: Queryable, scope: SailScope): Promise<{ isFleet: boolean; kind: TripCostKind; cents: Cents }[]>;
export function balancesOwed(q: Queryable, o: { regionId?: RegionId }): Promise<BalanceRow[]>;   // booked trips with a balance, and what's clearing (clearingCents): To collect, the desk
export function bookingsBySource(q: Queryable, o: { from?: Date; before?: Date; regionId?: RegionId }): Promise<{ source: BookingSource; trips: number; grossCents: Cents }[]>;
  // by trip.booked_at; left-joins trip_figures, so a trip with no row counts with no gross
export function cashRows(q: Queryable, o: { from?: Date; before?: Date; regionId?: RegionId }): Promise<CashRow[]>;
  // payments by the day received, refunds by the day sent (made, while pending), disputes by the day closed; for cashFigures
export function unsailedMoney(q: Queryable, now: Date): Promise<UnsailedMoney>;
  // booked trips not over (last_end_at > now): what KOS holds of their money, their payouts by status, and the no-boat trips apart
export function commissionsPaidByBroker(q: Queryable, o: { from?: Date; before?: Date; regionId?: RegionId }): Promise<{ brokerId: string; cents: Cents }[]>;
// queries/financials.reads.ts — the composite reads Financials and the dashboard share (2026-11-19), so the two agree:
export function financialsScope(q: Queryable, params: PeriodParams, now: Date): Promise<FinancialsScope>;
  // ?period (parsePeriod) and ?region (one of regionChoices): pick, range, regions (every one, on or off), regionChoices (periodRegions,
  // when there's more than one), regionId, scope, instants
export function heldNow(q: Queryable, now: Date): Promise<HeldNowVM>;   // every region's: guests owe, held, sent to owners, on hand, owners
export function brokerCommissions(q: Queryable, s: Pick<FinancialsScope, "scope" | "instants">, now: Date): Promise<BrokerRowVM[]>;
export function companyTotals(q: Queryable, range: Period, kosNetCents: Cents, thisMonth: LocalMonth): Promise<{ figures: CompanyFigures; recurring: CompanyRecurringListRow[] }>;
export function fleetLeaders(q: Queryable, scope: SailScope): Promise<{ boatId: string; boatName: string; trips: number; kosKeepsCents: number }[]>;
  // every boat sailing in the scope, most kept first; the split per boat (domain/boat-keeps.ts kosKeepsByBoat) comes from the facts: trip_figures keeps none
// domain/financials.ts (pure): periodParams (a link's ?period and ?region as text), instantsOf (a period's instants, team zone),
//   periodRegions (the active regions, an off one with trips sailing in the period, and the one picked), financialStatement, statementLines, statementTrips,
//   expensesCents (Guest pays − KOS net: Financials' and the dashboard's one Expenses), slotKeys + slotTotals (a year's months or all time's
//   years, zeros filled; the breakdown and the dashboard's bars), breakdownRows, sourceShares, companyEntryRows, brokerRows,
//   onHandCents (held − sentToOwnersCents, no-boat trips' money included), financialsCsv, financialsFileName; domain/company-words.ts: COMPANY_KIND_WORDS, companyCategoryWords
// queries/company-entries.reads.ts + .writes.ts
export function companyEntrySums(q: Queryable, period: Period): Promise<CompanyLine[]>;   // by kind and category; a void nets its entry out
export function listCompanyRecurrings(q: Queryable): Promise<CompanyRecurringListRow[]>;  // every one, ended too, with createdByName
export function listCompanyEntries(q: Queryable, period: Period): Promise<CompanyEntryListRow[]>;   // newest first; a voided pair is left out
export function getCompanyEntry(q: Queryable, id: string): Promise<CompanyEntryRow | null>;
export function getCompanyRecurring(q: Queryable, id: string): Promise<CompanyRecurringRow | null>;
export function insertCompanyEntry(tx: Tx, r: CompanyAmount & { amountCents: number; occurredOn: LocalDate }): Promise<{ id: string }>;
export function insertCompanyEntryVoid(tx: Tx, r: { entryId: string; reason: string; createdByUserId: string }): Promise<{ id: string } | null>;
  // the entry negated on its day; null when there's no such entry, it is a void, or it was voided already (the unique voids_entry_id)
export function insertCompanyRecurring(tx: Tx, r: CompanyAmount & { monthlyCents: number; startsOn: LocalDate }): Promise<{ id: string }>;
export function endCompanyRecurring(tx: Tx, id: string, endsOn: LocalDate): Promise<CompanyRecurringRow | null>;   // only an unended one, from its start on
// use-cases (index.ts; company:manage, no trip lock; events on the acting staff member)
export const addCompanyEntry: UseCase<{ kind: CompanyEntryKind; category: CompanyCategory; label: string; amountCents: number;
  everyMonth: boolean; on: LocalDate }, { id: string }>;   // once on a day, or every month from its month; never ahead; company.entry_added
export const voidCompanyEntry: UseCase<{ entryId: string; reason: string }, void>;   // a repeat is a no-op; company.entry_voided
export const changeCompanyRecurring: UseCase<{ id: string; fromMonth: LocalMonth; monthlyCents: number | null }, void>;
  // ends it from that month and, with an amount, starts the next there; a month before its start, or one already ended, is
  // refused (the same end again is a repeat and does nothing); company.recurring_changed

// features/boats/queries/boat-rates.reads.ts
export function getRates(q: Queryable, boatId: string, o?: { includeInactive?: boolean }): Promise<(RateFact & { label: string | null; guestPriceSetByStaff: boolean; sortOrder: number })[]>;
// features/boats/queries/boat-rates.writes.ts
export function replaceRates(tx: Tx, boatId: string, rates: (typeof boatRates.$inferInsert)[], userId: string | null): Promise<{ before: unknown[]; after: unknown[] }>;
export function updateBoatBookingColumns(tx: Tx, boatId: string, patch: BoatBookingPatch): Promise<{ before: BoatBookingPatch; after: BoatBookingPatch }>;
export interface BoatBookingPatch { regionId?: RegionId | null; markupPercent?: number; cleaningFeeCents?: number | null; operatingStartMinute?: number | null;
  operatingEndMinute?: number | null; advanceNoticeHours?: number | null; turnaroundMinutes?: number; minRentalHours?: number | null;
  insuranceExpiry?: Date | null; instantBook?: boolean; active?: boolean; capacity?: number; feedTokenVersion?: number }
// features/boats/use-cases
export const setBoatRates: UseCase<{ boatId: string; rates: { id?: string; unit: RateUnit; quantity: number; ownerNetCents: number | null;
  guestPriceCents: number | null /* null = from net */; label?: string | null; isActive: boolean }[] }, void>;
  // STAFF boat:edit + boat:edit-rates + trip:view-economics
export const ownerSetNetRates: UseCase<{ boatId: string; rates: { unit: RateUnit; quantity: number; ownerNetCents: number }[] }, { staffNotified: boolean }>;
  // OWNER of the boat; guest price follows the net unless set by staff (3.4); team alert asks to check the margin
export const updateBoatBookingSettings: UseCase<{ boatId: string; patch: BoatBookingPatch }, void>;
  // turning on needs a region (CHECK) and a place it leaves from; STAFF boat:edit, and boat:edit-rates for the markup or cleaning fee.
  // Another region takes the boat's open trips along (region-move.ts), or is refused on regionId: a trip with another boat too, or a
  // trip's or a block's time that would read differently there. The insurance keeps its day on the new clock.

// features/commissions/queries/brokers.reads.ts + brokers.writes.ts
export const isBrokerSql: SQL;   // an outside record whose login isn't an admin's: the only kind that has clients and earns
export function listBrokers(q: Queryable): Promise<{ id: string; name: string; userId: string | null; isTeam: boolean; loginIsAdmin: boolean;
  defaultCommissionBps: number | null }[]>;                                       // active records, A to Z (Broker rates filters them)
export function findLoginByEmail(q: Queryable, email: string): Promise<{ id: string; roles: Role[]; deactivated: boolean;
  emailVerified: boolean } | null>;
export function findLoginlessBrokerByEmail(q: Queryable, email: string): Promise<{ id: string } | null>;   // outside, no login; active first
export function brokerHistory(q: Queryable, brokerId: string): Promise<{ commissions: number; clients: number }>;
export function insertBroker(tx: Tx, r: typeof brokers.$inferInsert): Promise<{ id: string }>;
export function linkBrokerToUser(tx: Tx, brokerId: string, userId: string, login: { name: string; email: string | null; phone: string | null }): Promise<boolean>;
  // only while user_id IS NULL and not a team record: false when someone else got it
export function lockBroker(tx: Tx, id: string): Promise<BrokerRecord>;          // FOR UPDATE; 404 when none
export function removeBroker(tx: Tx, id: string): Promise<void>;                // check brokerHistory under lockBroker first
// features/commissions/queries/commission-lines.reads.ts (2026-11-06): the one owed and paid rule
export function loadCommissionLines(q: Queryable, o: { brokerId?: string }, now: Date): Promise<{ rows: CommissionLineRow[]; lines: CommissionLine[] }>;
  // Money > Commissions, the broker's Earnings and the Broker panel all read it (worked out again from the trips' trip_figures,
  // not the commission row's stored amount; an estimate on a trip with no row yet reads as stored)
export function listCommissionLines(q: Queryable, o: { brokerId?: string; paidSince?: Date; sail?: SailScope }): Promise<CommissionLineRow[]>;
  // commissions.reads.ts; with `sail`, those on the trips sailing in that scope (Financials)
// domain/commission-lines.ts (pure)
export function earnedByBroker(lines: readonly CommissionLine[]): Map<string, { earnedCents: Cents; estimated: boolean }>;   // Financials' Earned
export function loadBrokerTotals(q: Queryable, o: { brokerId?: string }, now: Date): Promise<Map<string, CommissionTotals>>;
  // each broker's totals by that rule today (Earnings' lines): the Broker panel, Directory > Brokers' Owed and Paid this year,
  // and Broker rates' "owed" for a record with no login; owedOf(t) = locked + estimate
// features/commissions/queries/broker-panel.reads.ts (2026-11-06)
export function loadBrokerPanel(q: Queryable, o: { brokerId: string; userId: string | null }, now: Date): Promise<BrokerPanelVM>;
  // show: "earns" | "team" | "former" | null; rate, Zelle, owed, paid this year, clients (at most 50)
// features/commissions/use-cases/{ensure,retire}-broker-for-user.ts (recordRoleChange in features/users imports each file)
export const ensureBrokerForUser: UseCase<{ userId: string; takeOverByEmail?: boolean },
  { brokerId: string; reused: boolean; earlier: EarlierBroker | null }>;
  // when the broker role is granted: their record, else an outside one with no login and their email taken over (never a
  // team record; only for a confirmed email, or takeOverByEmail from Add person), else a new one (a team record for an admin)
export const retireBrokerForUser: UseCase<{ userId: string }, void>;                    // when it's taken away; it takes no new clients or work, and its clients stay linked
// features/commissions/use-cases (the barrel, index.ts: the ones doors call)
export const addBrokerLogin: UseCase<{ userId: string; rateBps: number }, { brokerId: string; reused: boolean }>;
  // Add person > Broker after Better Auth made the login: the record, the role change and the rate (team:manage, commission:manage)
export const updateBroker: UseCase<{ brokerId: string; patch: BrokerPatch }, void>;     // rate, Zelle, a login-less record's contact; broker.changed
export const setBrokerActive: UseCase<{ brokerId: string; active: boolean }, void>;      // a record with no login; broker.changed on the admin
export const deleteBroker: UseCase<{ brokerId: string }, { name: string }>;             // no login, no commissions, no clients; person.deleted
```

### 11.14 Jobs (`features/jobs`)

```ts
export type JobName = "tick" | "daily" | "calendar-sync" | "marketing-sync" | "owner-payouts";
export interface JobResult { ok: boolean; counts: Record<string, number>; notes?: string[] }
export interface JobStep { name: string; run: (now: Date) => Promise<JobResult> }
export const JOBS: Record<JobName, JobStep[]>;                                    // registry.ts, the order in section 8
export interface JobRunOutcome { ok: boolean; steps: Record<string, JobResult | { error: string }>; skipped?: "already_running" }
export function runJob(name: JobName, now: Date): Promise<JobRunOutcome>;   // run-job.ts; the only writer of a job's job_run rows (section 8)
// jobs/*.ts — the cross-domain steps (the others call domain flows/use cases):
export function notConfirmedAlerts(now: Date): Promise<JobResult>;
export function tripDetailsEmails(now: Date): Promise<JobResult>;
export function balanceReminders(now: Date): Promise<JobResult>;
export function thankYouEmails(now: Date): Promise<JobResult>;
export function insuranceReminders(now: Date): Promise<JobResult>;
export function monthlyStatements(now: Date): Promise<JobResult>;
// features/marketing/resend-sync.flow.ts (W3-10)
export function syncCustomersToResendFlow(now?: Date): Promise<JobResult>;
  // since 2026-12-22 followCampaignsFlow first (its counts prefixed "campaigns"; its failure never stops
  // the rest), then the people (resendAction, "The mailing list" below). Sync contacts (`SyncContactsButton`) calls
  // syncResendSliceFlow alone: it returns { result, failedIds, page }, where result.notes keep Resend's own messages
  // for the job and `page` is that button's plain words ({ refused: the first refused address, masked; stopped:
  // EMAIL_SERVICE_BUSY, SYNC_FAILED or SYNC_RUNNING }). syncContactsNow sends the notes to the server log and only
  // `page` to the screen. One sync at a time (2026-12-23): each claims a job_run row named "resend-contacts", and one
  // that finds another going does nothing and says so.
export function checkUnsubscribesWithResendFlow(input: { after: string | null }, actor: StaffActor): Promise<UnsubscribeCheckResult>;
  // 2026-12-22, the Mailing list's Sync unsubscribes; marketing:send. Pages through the Everyone segment
  // (listEveryoneContacts, 100 a page, paced; "[test]" and …@resend.dev only off production) for about 20 s, and
  // records each contact unsubscribed there whose customer isn't unsubscribed in KOS and has nothing waiting
  // (syncedSubscribersByEmail) through recordResendSync({ unsubscribedInResend: true }). Returns { checked,
  // newlyUnsubscribed, next, error }: call again with `next` until it is null; a rate limit, outage or refusal
  // returns the failed page's cursor and a plain error ("The email service is busy. Wait a minute before you
  // retry." or "The email service rejected the request. Try again later."); Resend's own message goes to the server log. Never
  // creates a segment. recordResendSync (both flows): a row changed since it was read waits for the next sync
  // (resend_synced_at back to null, even if something marked it synced meanwhile: the push may have landed after).
// features/marketing/campaigns.flow.ts (2026-12-22 changes)
export function followCampaignsFlow(now: Date): Promise<JobResult>;   // the marketing-sync step above (section 8)
export function cancelScheduledCampaignFlow(input: { campaignId: string }, actor: StaffActor): Promise<void>;
  // cancelBroadcast deletes the broadcast (the SDK's broadcasts.remove; gone already counts as cancelled), then
  // unscheduleCampaign: an editable DRAFT with no broadcast, schedule, sent time or count. Resend "sent" or "queued"
  // → ConflictError, the campaign left as it is; so is, off the live site, one the live site scheduled ("not_ours").
  // No clock check of its own. A SCHEDULED campaign with no broadcast
  // (Resend didn't answer the Schedule) → ConflictError UNCONFIRMED_SCHEDULE; the page offers no Cancel for it.
// features/marketing/campaign-results.flow.ts (2026-12-23)
export function refreshRecentResultsFlow(now: Date): Promise<JobResult>;   // the campaign-results step above (section 8)
export function refreshCampaignResultsFlow(input: { campaignId: string; now: Date }, actor: StaffActor): Promise<{ changed: boolean }>;
  // opening a sent campaign: asks again when what's kept is over 15 minutes old (Resend's own cache). One sent over 30
  // days ago is asked about only while it has no counts, so an email Resend has forgotten never reads as zeros.
// features/marketing/resend-marketing.service.ts (2026-12-22)
export function getBroadcastState(id: string): Promise<{ status: string; sentAt: Date | null } | null>;   // null: no such broadcast
export function cancelBroadcast(id: string): Promise<"cancelled" | "sent" | "queued" | "not_ours">;
  // off the live site it deletes only a broadcast that goes to one of our "[test]" segments (2026-12-23)
export function listEveryoneContacts(after: string | null): Promise<{ contacts: { id: string; email: string; unsubscribed: boolean }[]; next: string | null }>;
  // the SDK types a broadcast's status as draft | sent | queued only; it is read as text to cover scheduled and canceled
export function getBroadcastResults(broadcastIds: readonly string[], since: Date): Promise<Map<string, Omit<CampaignResults, "at">>>;
  // 2026-12-23. GET /emails/metrics through the client's own `get` (the installed SDK has no method for it), a row a
  // broadcast, in people. `since` is the earliest send: without it Resend covers 6 days. An answer that doesn't fit the
  // schema is an error and changes nothing; a broadcast missing from it keeps the counts it had
// 2026-12-23, one per resendAction ("The mailing list" below)
export function pushContact(c: { email: string; name: string; source: string; resendContactId: string | null; reconsented: boolean }): Promise<PushOutcome>;
  // on Everyone and their own list's segment, new or already in Resend. Resend's unsubscribe wins (unsubscribedInResend)
  // unless they said yes again after one KOS recorded (`reconsented`). One found on the contact KOS keeps, when
  // their address has changed since, goes to the contact with the new address too. The old address's contact is
  // deleted last, so a push that stops halfway is picked up by the next one
export function unsubscribeContact(c: { resendContactId: string | null; email: string | null }): Promise<string | null>;
export function takeOffLists(c: { resendContactId: string | null; email: string | null }): Promise<void>;   // off our segments, never marked unsubscribed
export function usableContactId(id: string | null): Promise<string | null>;
  // these three and forgetInResendFlow ask it before they act on customer.resend_contact_id. Off the live site the id
  // may be a real person's contact (a copied database): it counts only when that contact's own address is …@resend.dev
// features/marketing/news-signup.data.ts (2026-12-23)
export async function joinNews(raw: unknown): Promise<void>;   // the news page's form, no session
```

**The mailing list (2026-12-23, rule 14.2).** Marketing email is on for everyone who gives
KOS their email. One rule says who is left out, and why.
- **Where it lives.** `whyNotMailed` in `features/marketing/domain/mailable.ts` returns the
  first reason that applies, or null for someone who gets it: `NO_EMAIL`,
  `NOT_A_TEST_ADDRESS` (off the live site only …@resend.dev), `UNSUBSCRIBED`,
  `BOOKING_SITE_ADDRESS`, `BROKERS_CLIENT`, `DEACTIVATED`, `WORKS_WITH_KOS` (unless they
  switched News on themselves). `queries/mailable-sql.ts` says the same in SQL
  (`whyNotMailedSql`, `mailableSql`, `onListSql`, `resendActionSql`), for the list, the
  counts, the sync and the sender. Change both together: `test/marketing-rule.cases.ts`
  holds the cases, run through each by `mailable-sql.test.ts` (SQLite) and
  `test/db/marketing-rule.test.ts` (Postgres). `marketingStanding(q, customerId)` answers
  for one person.
- **The words** people are shown are in `domain/email-words.ts` (the line by each button,
  the news form, the privacy and terms pages, a campaign's foot).
- **What Resend is told.** `resendAction`: `SUBSCRIBE`, `UNSUBSCRIBE`, or `TAKE_OUT` for
  someone the rule leaves out, who comes off the lists and is never marked unsubscribed.
  `recordResendSync` and `recordOffLists` save what came of it. `pendingRemovals`
  (`pendingCount` with `removalsOnly`) holds a campaign until everyone who has to come off
  is off.
- **List only.** `isListOnly` (`features/customers/domain/list-only.ts`; `listOnlySql` in
  `queries/list-only.reads.ts`): someone whose `source` is `import:…`, `news` or `added`,
  with no login, trip or lead. Worked out on read, never stored. The Directory leaves them
  out, and search and the guest pickers rank them last.
- **Files.** The browser reads the CSV and says what it would do (`lib/import-file.ts`,
  `previewImport`), then sends it in batches (`importContacts`, 250 people at most a
  request, `components/file-run.ts`). The server checks each address again with the same
  function (`checkImportAddress`). `features/customers/queries/mailing-list.writes.ts`
  locks and inserts a batch by email. Running the same file again changes nothing.
  - *Finding the parts.* The headings are the row that says "Email" over the addresses, or
    else the fullest row before the first address (`headingRow`), so a title above them is
    left out. An address is taken only when it's clear: quotes, bullets and other marks
    around it are tidied off, and two words in a cell are never one address. Imported as
    Unsubscribed, one that can't be read goes in `toCheck`, and one that only looks
    mistyped is unsubscribed as it stands and listed in `mistyped`.
  - *What a heading asks* (`lib/heading-question.ts`, `questionOf`). The direction comes from
    the question alone. The answers it offers ("(Yes/No)", "yes=1 no=0") and what the form
    promises beside it ("No spam", "unsubscribe at any time") are taken off first. When a yes
    could mean either, it's `UNCLEAR`, never a guess.
  - *What the cells say* (`lib/file-answers.ts`, `answersIn`). Once a column asks about
    marketing email, a plain no or an opt-out counts however many other cells can't be read.
    A cell that is neither a yes, a no nor a date holds its person back (`unreadAnswers`):
    neither added nor unsubscribed. Under "Unsubscribed" or "Do not contact" a reason counts
    as a yes. An "Opt-in date" or "Opt-in source" says when or how, so its text counts as a
    yes too. A blank is no answer.
  - *A held file.* When the heading is `UNCLEAR` over plain yeses and noes, or a column that
    surely asks has no answer KOS can read, `unreadColumns` names it, `people` is empty for
    both kinds of file, and the button stays off. A heading that may be about something else
    ("Emails", "News") counts only when a cell answers it.

**Campaigns (2026-12-22).** `marketing.data.ts` adds `duplicateCampaign(id)` (any status →
a new draft by the caller, "<name> (copy)" cut to 120 characters, `copyName`; an unnamed
campaign's copy stays unnamed) and `checkUnsubscribesWithResend({ after })`; both
`marketing:send`. A blank draft has an empty name, and `campaignLabel` (name,
else subject, else "Untitled campaign") names the broadcast in Resend and the history
lines. `getCampaignEditor` adds `sentBy` (`campaignSender`, the latest `campaign.sent` or
`campaign.scheduled` event; null for a draft) and sizes its audiences with
`audienceSizes`. `audienceSizes(q, testAddressesOnly, audience?)` gives `all`, `ready` (the
ones Resend has: what a send now reaches) and `lists`, and counts only
…@resend.dev addresses off production, so the dialog's "Send to N recipients" and the
stored recipient count match who gets it. The wording and the Resend status rule are
`features/marketing/domain/campaign-words.ts`; the check's result type and scope filter
`domain/resend-check.ts`.

**Campaigns with a code, a calendar and results (2026-12-23, rules 4.10 and 14.7).** All
`marketing:send`:
- **Reads:** `getMarketingCalendar(month)` (2020 to 2099; else this month; with the
  campaigns a post can belong to), `getRecentCampaigns()` (the last five sent, for New
  campaign), `getCampaignOffers()` (`canGoInEmail`: active or
  scheduled, and not limited to specific customers) and `getCampaignsPage()`. `getCampaignEditor` adds
  `bookings`: the trips booked with a sent campaign's code. Money is null without
  `trip:view-economics`. A sent or scheduled campaign's offer comes with the last day its
  email has (`offerAsEmailed`, from the `offer.changed` events), not today's.
- **Actions:** `createCampaign({ starter, offerId?, plannedFor? })` (the templates,
  `domain/starters.ts`; a "[add the boat's name]" left in the words blocks the send,
  `campaignGap`),
  `planCampaign({ campaignId, day })`, drafts only, and `refreshCampaignResults(id)`.
- **The code in the email.** `renderCampaignEmail` draws the offer (`offerForEmail`) for the
  preview, the test, the broadcast and the welcome email alike. With no button typed, the
  button is "Book with HOLIDAY", to `/offer/HOLIDAY`.
- **A send and a change to its offer can't cross.** `claimCampaignSend` claims the draft,
  locks the offer's row, then asks `offerSendProblem` on what it reads after that; a problem
  undoes the claim. `sendCampaignFlow` sends what the claim returned. The send carries what
  the page showed (`ReviewedCampaign`: the fields and the offer), and the flow and the claim
  both refuse when the row differs (`isAsReviewed`, `CHANGED_SINCE`). `changeOffer`,
  `turnOffer` and `deleteOffer` hold the same row and look at the offer's campaigns
  (`offerEmails`), so whichever comes second sees the first. Lock order: campaign, offer.
- **When a send's answer is lost** (`mayHaveGoneOut`: Resend or our server didn't answer, or
  it was already sent), the dialog doesn't say that nothing went out, and the page is read again.
- **How results read** is `domain/campaign-results.ts`: 20 or more delivered with nobody
  opening or clicking means Resend isn't counting them (`clicksCounted`), never 0%. An answer with nobody delivered or bounced isn't
  stored (`campaign-results.flow.ts`), so no page takes it for a result.
- **The campaign page** draws `DraftCampaign` or `SentCampaign` by the stored status. What
  stops a draft is `components/send-blockers.ts` (pure): the send flow's own rules, each with
  its section and its fix. `sectionProblem` is what a section says beside its title,
  `pageStops` the amber block's rows, `progressWords` the bar's line and `nextBlocker` where
  Review and send goes. The day it goes is saved with `planCampaign`; its time lives only on
  the page until it's scheduled (`campaign-when.ts`). `campaign-outcome.ts` is the other
  page's figures, notes and deliverability. `EmailPreview`, `OfferPicker` and
  `StopsNotice` are shared with the welcome email's page (`WelcomeScreen`), and so are
  `EmailFields`, `SendTestButton` and `contentBlockers`: both write an `EmailWords`
  (`emailWordsSchema`). The welcome email's words are `app_setting.welcome_email_words`, null
  while they're `WELCOME_WORDS` in `domain/welcome-email.ts`.

**The AI** (2026-12-24)
- **Two things ask Claude,** both through the AI SDK with `CLAUDE_MODEL`
  (`shared/lib/ai/model.ts`): `askClaude` (`features/ai/ask-claude.ts`), one question answered
  in a zod schema's shape, and the KOS Agent's route, which streams and calls read-only tools.
  A request the model's safety check stops is tried on another model first (`fallbacks`).
- **An answer that fails** is an `AiOutcome` (`provider-failure.ts`), never the provider's
  words: only that and a status code are logged. `askClaude` tries again once, and only when
  the answer couldn't be used. The sentences people read are `aiFailureWords`.
- **Limits** (`features/ai/domain/ai-limits.ts`): `startAiUse` counts a request before it's
  made, under a lock, by the team's day: Idea Studio 30 a person and 100 for everyone, the KOS
  Agent 60 and 200. BUSY and FAILED don't count, unless they used tokens. A row in `ai_use` has
  the tokens, except those of a step or a try that was stopped or timed out, and never what was
  asked or answered.
- **Idea Studio** (`features/marketing/studio.*`): the door gathers what's on record
  (`gather`), `studio.flow.ts` asks with no transaction open, `domain/studio-clean.ts` checks
  every word that comes back against the record (a boat, a code, a price, a day), and
  `use-cases/studio.ts` keeps it. The instructions are `domain/studio-prompt.ts`, what KOS is
  `domain/brand.ts`, the dates `domain/key-dates.ts` (the boat show and the Grand Prix are
  typed in by year). An idea's warnings are worked out again each time it's read.
  A post's generated caption gets the same checks (`wordWarnings`), and the facts of the boat in
  its photo, or else the one its title or visual direction names (`boatOfPost`). A revised idea
  takes the old one's place only while that one is unused and unchanged (`reviseKeptIdea`).

**Publishing through Buffer** (2026-12-24)
- `shared/lib/services/buffer.client.ts` is the only caller, `social-publish.flow.ts` the
  steps. It works on the live site only, and only with `BUFFER_API_KEY`: without it nothing
  about Buffer shows but one row in Settings > Automations.
- **Never twice.** `claimShares` writes a `social_post_share` row for each channel as SENDING
  before Buffer is asked, unique by post and channel. Only a clear no makes it FAILED, which
  can be sent again; no answer makes it UNKNOWN, and nothing sends it again until Buffer's own
  list says it isn't there.
- **Never to the wrong account.** The confirmation names each account, and the server asks
  Buffer for them again before it sends.
- `assertNotInBuffer` refuses changing, moving or deleting a post Buffer has or may have, and
  marking it as published. The hourly job's step `buffer-posts` only reads: published, failed,
  moved or deleted there. A move there moves the post's own day and time (`recordShare`).

### 11.15 Doors (W2-0 stubs them, the wave 3 owner fills them)

Each door has a matching `*.actions.ts`.

| Door | Exports |
|---|---|
| `features/trips/trips-board.data.ts` (W3-1) | `claimTripFromBoard(id)`, `assignTripFromBoard(id, userId)`, `getAssignChoices({ customerId?, assignedId? })` (the admins, the guest's broker, whether the viewer moves brokers and whether it's a broker's now). The board by stage (`getTripsBoard`, `getBoardCounts`) is gone: the Trips list is `features/pipeline` (11.18), and wave 5 moved the assistant onto it. |
| `features/inquiries/inquiries.data.ts` (W3-1) | `listInquiries(raw)`, `getInquiryPage(id)`, `saveLead(raw)`, `claimInquiry(id)`, `assignInquiry(id, userId)`, `replyToLead(raw)`, `addInquiryNote(raw)`, `closeInquiry(raw)`, `reopenInquiry(id)`, `convertInquiry(raw)` |
| `features/customers/customers.data.ts` (W3-1) | `updateCustomer(raw)` (`samePersonAs` answers "Is this the same person?", 11.5), `setClientBroker(raw)` (the person page's Broker row; `commission:manage`), `deleteGuest(raw)` (2026-11-06: a guest record added by mistake, with its login when it has one; section 9), `searchCustomersForComposer(text)`. The guest list and page are the Directory's (11.18). |
| `features/commissions/brokers.data.ts` (2026-11-06) | `addBroker(raw)` (Add person > Broker; `EmailHasLogin` when the email is a login's), `updateBrokerRecord(id, patch)` (rate, Zelle, a login-less record's contact; `commission:manage`), `setBrokerRecordActive(id, active)` and `deleteBrokerRecord(id)` (a record with no login; `commission:manage`) |
| `features/profiles/profiles.data.ts` | `promoteToCaptain(userId, raw, setUpEmail?)` and `promoteToCrew(…)` (notes only since 2026-11-06), `endJob(raw)` (Stop being a captain or crew; `CREW_JOBS` and `assertMayGiveJobs`: Operations not on their own, a staff or broker login, or an owner's team's), `updateCaptainDetails(userId, raw)` (the usual trip cost needs `trip:edit` and `trip:view-economics`), `getCrewOptions()` |
| `features/users/user.data.ts` | `createUser(raw)` (Add person > Captain, Crew), `updateUserDetails(id, input)`, `inviteToTeam(raw)`, `setTeamAccess(id, level \| null)` and `withdrawTeamInvite(id)` (Settings > Workspace members, since 2026-12-21; `setUserAccess` went), `setBrokerAccess(id, on)` (the Access row), `sendUserPasswordEmail(id)`, `setUserDeactivated(id, deactivated)`, `deleteUser(id)` (with their guest record and empty broker record, in one transaction; section 9), and `assertMayDeleteLogin`, which `deleteGuest` shares |
| `features/customers/clients.data.ts` (2026-11-05) | `showsClients()` (the Clients pill), `getMyClients()` (`ClientsVM`), `addClient(raw)`: a broker's Clients, `customer:view` to read and `customer:edit` to add |
| `features/trips/trip.data.ts` (W3-2) | `getTripPage(id)`, `resolveLegacyAdminLink(id)`, `getComposerData(raw)`, `findTypedGuest(raw)` (who the save would match a typed email and phone to, for "Use that person"), `previewPrice(raw)` (a code in `offerCode`, for `customerId` or a typed `contact` and `staffUserId`, is answered in `offer`), `checkTripOffer(raw)` (a code typed in the price editor, without taking a use), `createTrip(raw)`, `priceTrip(raw)`, `changeTripCode(raw)`, `updateTripDetails(raw)`, `addTripBoat(raw)`, `swapTripBoat(raw)`, `dropTripBoat(raw)`, `setOwnerPay(raw)`, `setTripCosts(raw)`, `setPaymentSchedule(raw)`, `sendQuote(raw)`, `extendQuoteHold(raw)`, `reserveWithoutPayment(raw)`, `answerForOwner(raw)`, `askOwnerAgain(raw)` (both since wave 4, replacing `confirmTripBoat`), `assignCaptain(raw)`, `setCrew(raw)`, `markTripLost(raw)`, `cancelTrip(raw)`, `reopenTrip(id)` (`{ note }`), `markNoShow(id)`, `addTripNote(raw)`, `logTripContact(raw)` |
| `features/payments/staff-payments.data.ts` (W3-2) | `recordManualPayment(raw)`, `correctPayment(raw)`, `refundPayment(raw)`, `getRefundSuggestion(raw)`, `classifyRefund(raw)` |
| `features/trips/my-trips.data.ts` (W3-3) | `listMyTrips()`, `getMyTrip(id)`, `resolveLegacyQuoteLink(token)`, `returnFromCheckout(tripId, sessionId)` |
| `features/offers/offers.data.ts`, `features/offers/my-offer.data.ts` (2026-12-23) | Marketing > Offers, and a guest's own code (11.20) |
| `features/marketing/marketing.data.ts` (Mailing list, 2026-12-23) | `listMarketingContacts(raw)`, `getContactSummary()`, `previewImport(raw)`, `importContacts(raw)`, `addPersonToList(raw)`, `exportMarketingContacts(raw)` (behind `/admin/marketing/mailing-list/export`), `unsubscribeContact(id)`, `syncContactsNow(raw)`, `checkUnsubscribesWithResend(raw)`; every one `marketing:send`. On a person's page: `unsubscribePerson(raw)` in `features/people/people.data.ts` |
| `features/marketing/social-posts.data.ts` (2026-12-23) | `createSocialPost(raw)`, `saveSocialPost(id, raw)`, `moveSocialPost(raw)`, `markSocialPost(raw)`, `deleteSocialPost(id)`: the planned social posts (rule 14.8), each `marketing:send`. They're read through `getMarketingCalendar` and `getCampaignEditor`. Nothing here calls a social network |
| `features/marketing/social-shares.data.ts` (2026-12-24) | `getBufferAccounts()`, `schedulePost(raw)`, `checkPost(id)`, each `marketing:send`; `getSocialPublishing()` for Settings > Automations (`settings:view`). A post's shares come with it (`SocialPost.buffer`, filled by `withBuffer` in `social-publish.flow.ts`; null without a Buffer key or off the live site) |
| `features/marketing/studio.data.ts` (2026-12-24) | Idea Studio, each `marketing:send`: `getStudioPage()`, `runStudio(raw)`, `reviseIdea(raw)`, `writeCaption(raw)` (the three that ask Claude, behind `POST /api/admin/marketing/ideas`; a refusal is an answer, not an error), `saveIdea(raw)`, `deleteIdea(id)`, `planIdeas(raw)`, `undoPlan(raw)`, `createCampaignFromIdea(id)`, `getIdeaSms(campaignId)`, `saveBrandVoice(raw)`, `getFleetPhotos()` |
| `features/ai/ai-use.data.ts` (2026-12-24) | `startAiUse({ feature, userId })`: null at the day's limit, else `finish(result)`. The caller has checked who's asking |
| `features/marketing/news-signup.data.ts` (2026-12-23) | `joinNews(raw)`: the news page's form, no session, 5 sends a connection per 10 minutes. It returns nothing, so the answer never says whether KOS knows an address |
| `features/marketing/welcome.data.ts` (2026-12-23) | `getWelcomeEmail()` (on since when, its words, the offer and why its code isn't going out, how many got it and booked, the mailing address) `saveWelcomeEmail({ on?, offerId?, words? })`, which changes only what it's given, and `sendWelcomeTest(to, words)`, the words on screen to one address; all `marketing:send`. Turning it on sets `welcome_email_on_at` to now, and is refused without a mailing address or with an offer that can't go in an email |
| `features/marketing/unsubscribe.data.ts` (2026-12-23) | `unsubscribeLinkWorks(token)`, `unsubscribeByLink(token)`: `/unsubscribe/[token]` and the one-click `POST /api/unsubscribe/[token]`, no session or cookie. The token is the customer's id and an HMAC of it (`domain/unsubscribe-token.ts`, `authSecret()`). `recordConsent` as `SYSTEM`, source "unsubscribe link"; when that record was deleted, for whoever has the address the welcome email went to (`nowAtWelcomedAddress`); again changes nothing, and it never says whose link it is |
| `features/payments/checkout.data.ts` (W3-3) | `startMyCheckout(tripId, option, shownCents, agreed)` (`shownCents`: the amount on the button), `startInstantBook(raw)`, `requestToBook(raw)` (both need `termsAgreed: true`; the door adds the request's IP and user agent; one with a code runs under `withCodeTry`), `quoteBoatPrice(raw)` (what it says about `offerCode` is in `offer`, never in `problems`), `requoteBooking(raw, error)` (the price now, after a booking refused for its price or its code), `verifyLegacyCheckout(sessionId)` |
| `features/inquiries/public-inquiry.data.ts` (W3-3) | `submitGeneralInquiry(raw)`, `submitTermCharterInquiry(raw)`, `submitContactForm(raw)`, `submitBoatQuestion(raw)` (limited per caller and per email address by `takeTry`, no account) |
| `features/owner-payouts/owner-payouts.data.ts` (W3-4) | today's `owner-payouts.data.ts` names, re-keyed to `tripBoatId`, plus `voidOwnerPayout(raw)` (replaces `removeZellePayout`) |
| `features/owner-dashboard/owner.data.ts` (W3-4) | `getMyOwnerView()`, `getMyBoats()`, `getMyBoat(id)`, `getMyCharters(raw)`, `blockMyDates(raw)`, `unblockMyDates(id)`, `setMyNetRates(raw)`; since PORTALS wave 4: `getMyRequests()`, `getMyCharterView(tripBoatId)`, `answerMyRequest(raw)`, `getMyBoatMonth(boatId, month)`, `getMyOutlookBusy()`, `listMyCalendars(boatId)`, `connectMyCalendar(raw)`, `syncMyCalendar(id)`, `setMyCalendarEnabled(id, enabled)`, `removeMyCalendar(id)`, `setMyBoatApproval(raw)`, `updateMyBoatListing(boatId, raw)` |
| `features/trips/owner-answer.data.ts` (PORTALS wave 4) | `getOwnerAnswerPage(token)`, `answerByLink(token, raw)`, `agreeToTextsByLink(token)`: the `/o/[token]` door, no session; a bad or old token is a 404 |
| `features/auth/reset-link.data.ts` (2026-11-06) | `getResetLink(token)`: the `/reset-password` door, no session (the token is the key; no actions file, the browser finishes the link through Better Auth); a wrong, used or expired token, or a deactivated login's, is null |
| `features/reports/dashboard.data.ts` (2026-11-19; staff roles 2026-12-21) | The dashboard's doors, each `cache()`d, the period ones taking Financials' `?period` and `?region` and reading `money/queries/financials.reads.ts`. Every one needs `trip:view-all`. `getMoneyView()` (what the viewer sees, with the Hide money cookie) and `setHideMoney(raw)` (`{ hide }`, the economics; `dashboard.actions.ts` wraps it). `getDashboardPeriod(raw)` (the header row's period and regions). Money doors, the economics: `getDashboardPerformance(raw)` (`PerformanceVM`: GMV, Expenses = GMV − KOS net, Revenue = KOS net, trips; the chart's `series`; the guests' payments split by trips still to sail; the company take only with `company:view` and every region), `getDashboardBrokers(raw)` (+ `commission:view-all`). Guest money as it stands (`heldNow`) is read by Financials only since 2026-12-27, when Cash position and Owner payouts came off the Dashboard. Mixed doors, money only when shown: `getDashboardSources(raw)` (`sourceShares`, or `sourceCounts`), `getDashboardTrips(raw)` (`TripSlot`s from Performance's slots), `getUpcomingTrips(raw?)` (`{ days }`, 30 by default, 60 at most; chips with or without amounts; the tabs' `counts`). `getTrailingMonths(raw)` and `getFleetLeaders(raw?)` (the assistant's). Pure: `domain/dashboard.ts`, `domain/dashboard-plan.ts`; types: `dashboard.types.ts`. |
| `features/availability/availability.data.ts` (W3-6, rewritten) | `getMonthCalendar(boatId, month)`, `getBusyWindows(raw)`, the external calendar CRUD (today's names), `addBoatBlock(raw)`, `removeBoatBlock(id)`, `getCalendarFeed(token)` |
| `features/boats/boat-rates.data.ts` (W3-6) | `getBoatRatesEditor(boatId)`, `saveBoatRates(raw)`, `saveBoatBookingSettings(raw)`, `setBoatsRegion(raw)` and `putBoatsLive(raw)` (the Boats list's Set region and Put live, `boat:edit`: one transaction per boat, so one that can't change is named with why, `{ changed, failed }`, and the rest still go; Put live leaves an owner's new listing, a boat its owner took off the site (`getHiddenBy`) and one with no rate to their own pages) |
| `features/boats/boat.data.ts` | the boat pages' doors (a kept area); `getRegionPoints(boatId, regionId)` (`boat:edit`): where a region's other live boats are, to check the place typed for this one |
| `features/search/places.data.ts` | `getPlaces()`: the places the site offers, each with live boats behind it. Public, cached for an hour and read again when a boat or a region changes; none when the read fails |
| `features/search/search.data.ts` | `searchBoats({ searchParams, limit, page })`: one lot of the public search's boats and their map pins. The search page reads the first lot; `GET /api/boats/search` (2026-12-29) reads each next one as the guest scrolls (`useBoatPages`, keyed by `searchKey` in `features/search/lib/paging.ts`). Public, live boats as listing cards only |
| `features/app-settings/app-settings.data.ts` (W3-6, rewritten) | `getPolicyForAdmin()`, `updatePolicy(raw)` |
| `features/payments/stripe-webhook.data.ts` (W3-7) | `handleStripeWebhook(body, signature)` → `receiveStripeWebhookFlow` |
| `features/inquiries/inbound-email.data.ts` (W3-7) | `receiveInboundEmail(payload, headers)` (replaces `features/bookings/inbound-email.data.ts`) |
| `features/customers/sms-webhook.data.ts` (W3-7) | `receiveTwilioInbound(form, signature, url)` → TwiML; `receiveTextStatus(form, signature, url)` (2026-12-24). It checks the signature with `node:crypto` in the door file. |
| `features/jobs/jobs.data.ts` (W3-7) | `runScheduledJob(name, authorization)` |

### 11.16 View models (`*.types.ts`, client-safe; W2-0 writes them)

```ts
// features/trips/board.types.ts
export interface BoardRow { tripId: string; tripRef: string; stage: TripStage; customerName: string; boats: { name: string; startsAt: Date; endsAt: Date }[];
  regionId: RegionId | null; timezone: string; staffUserId: string | null; staffName: string | null; totalCents: number; paidCents: number;
  balanceCents: number; clearingCents: number; paymentStatus: PaymentStatus; holdExpiresAt: Date | null; dueDate: LocalDate | null; attention: AttentionFlag[]; updatedAt: Date }
export interface CalendarItem { kind: "TRIP" | "HOLD" | "BLOCK" | "IMPORTED"; id: string; tripId: string | null; tripRef: string | null; boatId: string;
  boatName: string; startsAt: Date; endsAt: Date; stage: TripStage | null; busyKind: BusyKind | null; label: string }
// features/trips/trip-page.types.ts
export interface TripPageVM { tripId: string; tripRef: string; stage: TripStage; bookedVia: BookedVia; source: BookingSource; next: Next;
  attention: AttentionFlag[]; customer: { id: string; name: string; email: string | null; phone: string | null; hasAccount: boolean; smsConsent: boolean };
  staff: { userId: string; name: string } | null;
  regionId: RegionId | null; timezone: string; occasion: string | null; guestNotes: string | null; staffNotes: string | null;
  payLaterReason: string | null; close: { at: Date; by: string | null; reason: LostReason | CancelReason; note: string | null } | null;
  hold: { kind: BusyKind; expiresAt: Date | null } | null;
  boats: { tripBoatId: string; boatId: string; boatName: string; image: string | null; ownerName: string; ownerIsHouse: boolean; startsAt: Date; endsAt: Date;
    guestCount: number; pickupLocation: string | null; captain: { userId: string; name: string } | null; crew: { userId: string; name: string; role: string | null }[];
    ownerConfirmedAt: Date | null; ownerConfirmationNote: string | null; ownerAnsweredVia: OwnerAnswerVia | null;
    removedAt: Date | null; removedReason: string | null;
    ownerPayCents: number | null /* null without trip:view-economics */; captainCostCents: number | null; payoutHold: PayoutHold | null;
    suggestedOwnerPayCents: number | null; importClash: boolean }[];
  lines: { id: string; kind: LineKind; label: string; quantity: number; unitCents: number; amountCents: number; tripBoatId: string | null; refundId: string | null }[];
  costs: { id: string; kind: TripCostKind; label: string | null; vendor: string | null; amountCents: number; tripBoatId: string | null }[] | null;
  offer: { terms: OfferTerms; warnings: string[] } | null; offerLocked: string | null /* why the code can't change now */;
  money: TripMoney; economics: TripEconomics | null;
  payments: { id: string; amountCents: number; method: PaymentMethod | null; state: PaymentState; reference: string | null; receivedAt: Date | null;
    recordedBy: string | null; stripeFeeCents: number | null; refundableCents: number;
    refunds: { id: string; kind: RefundKind; amountCents: number; status: RefundStatus; reason: RefundReason; note: string | null; creditCents: number; needsReview: boolean; decidedBy: string | null; createdAt: Date }[];
    disputes: { id: string; amountCents: number; status: DisputeStatus; reason: string | null; evidenceDueAt: Date | null }[] }[];
  timeline: TimelineItem[]; viewer: TripViewer }
// features/trips/my-trips.types.ts
export interface MyTripSummary { tripId: string; tripRef: string; stage: TripStage; boatName: string; image: string | null; startsAt: Date | null; timezone: string;
  totalCents: number; balanceCents: number; paymentStatus: PaymentStatus; dueDate: LocalDate | null }
export interface MyTripVM extends MyTripSummary { boats: { name: string; image: string | null; startsAt: Date; endsAt: Date; guestCount: number;
  dockInfo: string | null; parkingInfo: string | null /* both null until the trip is booked */; pickupLocation: string | null }[];
  lines: { label: string; amountCents: number }[]; money: TripMoney;
  payments: { amountCents: number; method: PaymentMethod | null; state: PaymentState; receivedAt: Date | null }[]; holdExpiresAt: Date | null;
  occasion: string | null; gratuityNote: string; canPay: boolean; waitingCode: string | null /* a code on a trip with no price yet */ }
// features/owner-dashboard/owner.types.ts (additions)
export interface OwnerTripRow { tripBoatId: string; tripRef: string; stage: TripStage; boatId: string; boatName: string; startsAt: Date; endsAt: Date;
  timezone: string; guestCount: number; occasion: string | null; ownerPayCents: number | null /* null for MANAGER */; payout: PayoutPosition | null }
// features/trips/trip-email.types.ts
export interface TripEmailData { tripId: string; tripRef: string; customerName: string; customerEmail: string | null; customerPhone: string | null; tripUrl: string;
  boats: { tripBoatId: string; name: string; localWhen: string /* with its zone */; dockInfo: string | null; parkingInfo: string | null /* both
    null until the trip is booked */; pickupLocation: string | null; guestCount: number }[];
  lines: { label: string; amountCents: number }[]; money: TripMoney; occasion: string | null; timezone: string }
```

### 11.17 Flows in kept areas (auth, profile, media)

The cleanup after wave 4 added these. No door may import an integration (1.5), so each
door that makes an outside call hands it to a flow. The door still checks who is asking,
throttles and validates first.

```ts
// features/auth/use-cases (index.ts barrel), called by features/auth/phone-sign-in.data.ts
// (sendSignInCode, verifySignInCode, completeSignUp)
export function sendPhoneCodeFlow(phone: string): Promise<void>;        // Twilio Verify; UserFacingError if it fails, or texts are off (7)
export type PhoneCodeResult = { signedIn: true } | { signedIn: false; signUpProof: string };
export function verifyPhoneCodeFlow(i: { phone: string; code: string; requestHeaders: Headers }): Promise<PhoneCodeResult>;
  // checks the code, once; the one account that verified the number signs in, else a short-lived sign-up proof
export function completePhoneSignUpFlow(i: { proof: string; profile: { firstName: string; lastName: string; email: string };
  requestHeaders: Headers }): Promise<void>;
  // makes the account and signs it in; if an account verified the number meanwhile, that one signs in instead.
  // Spends the proof first (single-use, section 9) and gives it back when nobody was signed in.
// features/auth/use-cases/phone-account.flow.ts: private, not in the barrel. The steps both flows share.
export function verifiedAccountFor(phone: string): Promise<{ id: string } | null>;   // UserFacingError 409 when two accounts verified it
export function signInVerifiedAccount(userId: string, phone: string, requestHeaders: Headers): Promise<void>;   // then linkCustomer
export function linkCustomer(userId: string): Promise<void>;           // runUseCase(linkCustomerToUser); never throws

// features/profile/use-cases (index.ts barrel), called by openMyBillingPortal in features/profile/profile.data.ts
export function openBillingPortalFlow(userId: string): Promise<string>;
  // the portal URL (billingPortalUrl, 11.9), back to /profile/trips; UserFacingError 404 when they never paid by card

// features/media/use-cases (index.ts barrel), called by uploadImage in features/media/upload.data.ts
export function uploadImageFlow(i: { file: File; fileName: string; folder: string; tags: string[] }):
  Promise<{ url: string; fileId: string; thumbnailUrl: string; tags?: string[]; metadata?: FileMetadataResponse }>;
  // ImageKit, with a unique file name; the return type is inferred from ImageKit's upload response.
  // The live site and every test copy share one account: off the live site the door puts the folder under /dev (uploadFolder)
```

### 11.18 PORTALS waves 1–4: the new folders

The portals redesign (`docs/PORTALS.md` §13) added these folders and files. They follow
1.3: pure rules in `domain/`, SQL in `queries/`, events in `use-cases/`, then a door.

```ts
// ── features/settings (wave 1): Settings > Regions, Automations and Automated emails ──
// domain/regions.ts (pure)
export function pickableRegions<R extends { id: string; isActive: boolean }>(regions: readonly R[], current?: string | null): R[];
  // what a picker offers: the active regions, plus the one already chosen
export function regionNameIn(regions: readonly { id: string; name: string }[], id: string): string;
export function regionOffBlocker(region: { name: string; liveBoatCount: number }): string | null;   // live boats keep a region on
export function regionIdFrom(name: string): RegionId;                            // "Dominican Republic" → "dominican-republic", once, from its first name
export function freeRegionId(id: RegionId, taken: readonly RegionId[]): RegionId;   // with a number after it when it's taken
export function timezoneLock(region: { boatCount: number; tripCount: number }): string | null;   // a boat or a trip fixes the region's zone
export function seasonWords(s: RegionSeason): string;                            // "All year", "May to October"
export function inSeason(s: RegionSeason, month: number): boolean;               // November to April runs over New Year
export function timezoneWords(timezone: string): string;                         // "America/New_York" → "Eastern time"
export type RegionNewRecord = "trips" | "leads" | "boats";
export function regionClosedMessage(region: { name: string; isActive: boolean } | null, what: RegionNewRecord, audience: "staff" | "public"): string | null;
// domain/automations.ts, domain/redirects.ts (pure): the Automations list's words; the 3.4 redirect map
// domain/automated-emails.ts (pure): automatedEmails(times), what guests, owners and captains get without anyone pressing Send, and when;
//   NOT_LISTED (sign-in, welcome, replies, texts, team alerts), so a template in neither fails its test; emailSlug, emailBySlug
// region-param.ts: parseAsRegionId, `?region=` in a list's address; its shape is regionIdSchema (shared/lib/validation/common.ts)
// queries/regions.reads.ts
export function listRegions(q: Queryable): Promise<RegionRow[]>;                 // with boat, live-boat and trip counts
export function countBoatsWithoutRegion(q: Queryable): Promise<number>;
export function listRegionChoices(q: Queryable): Promise<RegionChoice[]>;        // on and off, in their order
export function getRegionTimezone(q: Queryable, regionId: RegionId): Promise<string | null>;   // null when there's no such region
export function getRegionIdsAndNextOrder(q: Queryable): Promise<{ ids: RegionId[]; nextOrder: number }>;
export function countRegionUse(q: Queryable, regionId: RegionId): Promise<{ boatCount: number; tripCount: number }>;
export function countLiveBoats(q: Queryable, regionId: RegionId): Promise<number>;
export function getRegionStates(q: Queryable, ids: readonly RegionId[]): Promise<Map<RegionId, { name: string; isActive: boolean }>>;
// queries/regions.writes.ts: the only writer of region (1.4); a name another region has is refused under the name field
export function lockRegion(tx: Tx, regionId: RegionId): Promise<RegionDbRow | null>;
export function insertRegion(tx: Tx, row: typeof regions.$inferInsert): Promise<void>;
export function updateRegion(tx: Tx, regionId: RegionId, patch: Partial<Omit<typeof regions.$inferInsert, "id">>): Promise<void>;
// use-cases
export const saveRegion: UseCase<{ regionId: RegionId | null /* null adds one, on */; name: string; timezone: string; seasonFrom: number | null;
  seasonTo: number | null }, { regionId: RegionId; changed: boolean }>;          // settings:edit; settings.changed
export const setRegionActive: UseCase<{ regionId: RegionId; active: boolean }, { changed: boolean }>;   // settings:edit; settings.changed
export function assertRegionTakesNew(q: Queryable, regionIds: RegionId | null | undefined | readonly (RegionId | null)[],
  what: RegionNewRecord, audience: "staff" | "public"): Promise<void>;
  // wave 5: an off region, or an id that isn't one, refuses new trips (boatsForNewTrip: RuleError REGION_OFF), leads (submitInquiry), and boats
  // (the New boat door, the owner's listing, a boat moving in or going live): InvalidFields on regionId.
  // Records already there are untouched.
// regions.data.ts
export const REGIONS_CACHE_TAG = "regions";                                      // every change to a region expires it (updateTag)
export function getRegionChoices(): Promise<RegionChoice[]>;                     // public, cached an hour
export function getRegionsPage(): Promise<{ regions: RegionRow[]; boatsWithoutRegion: number; canEdit: boolean }>;  // settings:view; canEdit = settings:edit
export function saveRegion(raw: unknown): Promise<{ changed: boolean }>;
export function setRegionActive(raw: unknown): Promise<{ changed: boolean }>;
// automations.data.ts
export function listAutomations(): Promise<{ jobs: AutomationJob[]; scheduled: boolean }>; // each job's last run, read-only
// automated-emails.data.ts, each settings:view
export function listAutomatedEmails(): Promise<AutomatedEmailGroup[]>;
export function getAutomatedEmail(slug: string): Promise<AutomatedEmailPreview | null>;   // the email as sample details fill it in
export function sendAutomatedEmailTest(input: { slug: string; to: string }): Promise<void>;   // sendTestCopyFlow (section 7)
// The owner's listing offers each active region by its name and timezoneWords, plus Another location (ANOTHER_LOCATION in
// features/owner-listing/listing.constants.ts), which is saved as no region.

// ── features/people (wave 1): the Directory (People until 2026-12-21) and the person page ──
// domain/people.ts (pure): role chips, pills and filters, rolesOfPerson, resolveCanonicalPerson,
//   parsePercentToBps
// domain/old-addresses.ts (pure, 2026-12-21): where /admin/people/**, users, customers, owners and
//   Directory's moved views go now (oldPeopleListTarget, movedOutOfDirectory, oldPersonTarget,
//   oldOwnerTarget, oldUsersTarget, oldCustomersTarget)
// queries/people.reads.ts: listPeople, findPersonIds, guestNumbers, ownerNumbers, crewNumbers, brokerNumbers,
//   listCustomerLeads, listCrewWork, getCaptainLicense, listOwnerWaiting (staffNumbers moved to
//   features/team/queries/team.reads.ts with the Staff pill on 2026-12-21)
//   (brokerCommissionTotals went on 2026-11-06: the Broker panel reads loadBrokerPanel, 11.13)
// people.data.ts
export function listPeoplePage(raw: unknown): Promise<PeopleListVM>;
export function getPersonPage(rawId: string): Promise<PersonPageResult>;         // the timeline merges the guest's and a broker's (11.11);
  // since 2026-11-06 also brokerPanel (loadBrokerPanel), jobs (the trips Stop would take them off), brokerOpenTrips
  // (the Deactivate dialog's), and can.delete / can.deactivateRecord
export function addGuest(raw: unknown): Promise<{ customerId: string; created: boolean }>;
// owner-face.data.ts
export function getOwnerFaceExtras(accountId: string): Promise<OwnerFaceExtras>; // who's waiting on the owner, their timeline

// ── features/team (2026-12-21): Settings > Workspace members ───────────────────────
// domain/team.ts (pure): teamStatus, sortTeam, teamGrantRefusal, mayWithdrawInvite,
//   isBareInvite (deleteLogin's bareInviteOnly, under the lock), joinedTeam, TEAM_REFUSALS,
//   LEVEL_CARD_ORDER (the level cards' order, Super admin last)
// domain/access-levels.ts (pure, 2026-12-22): TEAM_ACCESS_LISTS (each level's Can and Can't
//   lines with their proofs), levelPasses, NOTHING_OFF_LIMITS
// queries/team.reads.ts: listStaffLogins, findTeamLogin, staffNumbers, teamRoleChanges
// team.data.ts
export function getTeamPage(opts?: { grant?: string | null }): Promise<TeamPageVM>; // user:list; canManage = team:manage
// The doors that change the team are in features/users/user.data.ts (11.15).
// Broker records are written through features/commissions/brokers.data.ts (11.15): addBroker(raw),
//   updateBrokerRecord(id, patch), setBrokerRecordActive(id, active), deleteBrokerRecord(id); updateBroker logs
//   broker.changed (wave 5). createBrokerRecord (a record with no login) went on 2026-11-06.

// ── features/money (wave 1): the Money pill ─────────────────────────────────────────
// domain/money-groups.ts (pure): groupToCollect, groupToPay, AUTO_HORIZON_DAYS
// queries/money.reads.ts: ownerPayFacts, failedPayoutFacts
// money.data.ts
export function getMoneyToCollect(): Promise<ToCollectVM>;   // from balancesOwed; behind = figuresBehind (a trip behind isn't listed yet)
export function getMoneyToPay(): Promise<ToPayVM>;   // ToPay plus canPayOwners (payout:manage), canRefund (payment:refund)
// Financials, the fourth tab (2026-11-18; it replaced Report): trip:view-all and trip:view-economics
export function getFinancials(raw: { period?: unknown; region?: unknown }): Promise<FinancialsVM>;
  // the period's statement (all, owners' boats, KOS fleet), its breakdown (by trip, month or year), money in, bookings by
  // source, commissions by broker, boats, and Right now; company (other income, overhead, the take) needs company:view and every region
export function getFinancialsCsv(raw: { period?: unknown; region?: unknown }): Promise<{ fileName: string; csv: string }>;   // /admin/money/export
export function getKeptByKosThisMonth(): Promise<KeptByKos>;   // KOS fleet's face: Financials' KOS fleet column, this month
export function addCompanyEntry(raw: unknown): Promise<{ id: string }>;   // company:manage, as the next two
export function voidCompanyEntry(raw: unknown): Promise<void>;
export function changeCompanyRecurring(raw: unknown): Promise<void>;
// money.actions.ts: addCompanyEntryAction, voidCompanyEntryAction, changeCompanyRecurringAction (revalidate /admin/money and /admin)

// ── features/pipeline (wave 2): Trips, one list over leads and trips ─────────────────
// domain/lanes.ts (pure)
export const LANES: readonly ["open", "new", "quoted", "booked", "done", "closed"];
export function leadLane(status: InquiryStatus): ItemLane | null;
export function tripLane(stage: TripStage): ItemLane;
export function effectiveLane(lane: Lane | null, searching: boolean): Lane | "all";
// domain/next-move.ts (pure): the Next column
export type Next = { kind: "do"; verb: NextVerb; label: string; dueAt: Date | null; urgent: boolean; boat: NextBoat | null }
  | { kind: "wait"; party: Party /* us | owner | guest */; label: string; dueAt: Date | null } | { kind: "ready"; label: string } | { kind: "none" };
export function nextFor(facts: LeadNextFacts | TripNextFacts, o: NextOptions): Next;
export function waitsOn(next: Next, party: WaitingOn): boolean;
export function awaitsOwnerOk(facts: TripNextFacts, o: Pick<NextOptions, "now" | "notConfirmedAlertHours">): boolean;
// domain/order.ts, domain/row-words.ts, domain/legacy-params.ts (pure): the open lanes' order, the row's words,
//   old /admin/inquiries and board URLs mapped to the list's
// pipeline-rows.ts: leadRow, tripRow, nextCell (the Next cell as the page draws it)
// queries/pipeline.reads.ts: listPipelineItems, loadTripNextExtras, listPipelineChoices
// pipeline.data.ts
export function getPipeline(raw: unknown, portal: "admin" | "broker"): Promise<PipelineVM>;   // the page, the broker portal, the assistant
export function getPipelineChoices(): Promise<PipelineChoices>;
// use-cases: the in-app reply (email or text), from a lead or a trip
export function queueReply(ctx: Ctx, r: { channel: ReplyChannel; guest: ReplyGuest; text: string; tripRef: string | null;
  links: { customerId: string; tripId?: string; inquiryId?: string }; key: string }): void;   // sendMessage in ctx.after
export const replyToTripGuest: UseCase<{ tripId: string; channel: ReplyChannel; text: string; replyKey?: string }, void>;   // trip:edit
// reply.data.ts
export function replyToTripGuest(raw: unknown): Promise<void>;

// ── features/crew (wave 2): the captain picker and captain notices ───────────────────
// domain/captain-fit.ts (pure): captainFit, captainChoices, nearWindow, matchesCaptain
// domain/captain-sheet.ts (pure): the captain's trip sheet
// queries/captains.reads.ts: listAssignableCaptains, listCaptainTripsBetween
// queries/captain-sheet.reads.ts: getCaptainSheet, listBookedCaptainedBoatsStarting
// crew.data.ts
export function getCaptainChoices(raw: unknown): Promise<CaptainChoicesVM>;      // who's free for the slot
// use-cases/captain-notices.flow.ts: sendCaptainNotice, sendCaptainAssignedFlow (through sendMessage)

// ── Other waves 1–4 files, in existing folders ──────────────────────────────────────
// features/reports/needs-you.data.ts: getNeedsYou() (the bell and the assistant's action queue, one source);
//   types: needs-you.types.ts; domain/needs-you.ts (pure): buildNeedsYouRows, needsYouGroup, forBroker, bellBadge;
//   UI: features/admin/needs-you/ (NotificationsBell, the row parts, the dialogs Trips' Next opens)
// features/reports/domain/today.ts (pure): readinessChips, departureDays (getUpcomingTrips, dashboard.data.ts);
//   queries/today.reads.ts: departures, departureWindow
// features/availability/free-boats.data.ts: findFreeBoats(raw) (Calendar's Find, the composer's Free boats; trip:view, as the Calendar)
// features/boats/boat-page.data.ts: getBoatPageExtras(boatId, timezone); queries/boat-page.reads.ts: listBoatTripBoatsIn
// features/admin/admin-search.data.ts: searchAdmin(query); queries/admin-search.reads.ts:
export function tripsOfAmount(q: Queryable, cents: number): Promise<TripAmountRow[]>;
  // visible trips that can still owe whose balance, deposit or total (trip_figures) is the amount, newest change first.
  // It replaced tripsThatCanOwe and its OwingCursor, which paged through every such trip's facts (risk 17), on 2026-11-18
// features/trips/domain/attention.ts: ATTENTION_FLAGS, attentionFlagsFor(canSeeEconomics) (wave 5; it was board.searchParams.ts)
// features/trips/domain/{owner-ask,owner-job,owner-link}.ts (wave 4, pure): planOwnerAsk, askSchedule, ownerAnswerState,
//   ownerJob, ownerLineWords, ownerLinkToken; the use cases are in 11.7 (answer-owner.ts), the door in 11.15
// features/owner-accounts/use-cases/set-boat-owner.ts (wave 3): setBoatOwner, in 11.10
```

### 11.19 Chat (`features/chat`, 2026-11-07)

```ts
// domain/chat-access.ts (pure): the one rule (7.1)
export type ChatSide = "guest" | "team";
export type ChatInbox = "guest" | "team" | "assigned";
export function inboxSide(inbox: ChatInbox): ChatSide;
export function chatViewer(user: { id; roles; isStaff; isBroker }): ChatViewer;   // { userId, team, everyTrip }
// team: staff or a broker holding trip:view; everyTrip: staff holding trip:view-all
export function chatAccess(viewer: ChatViewer, side: ChatSide,
  trip: { guestUserId: string | null; assigneeUserId: string | null; hidden: boolean } | null):
  { ok: true } | { ok: false; status: 403 | 404; message: string };
export function inboxAccess(viewer: ChatViewer, inbox: ChatInbox): ChatAccess;
export function chatAuthor(actor: Actor, side: ChatSide): string | null;           // the writer's user id, or null (team side: trip:view + trip:send)
export function chatWriteRefusal(actor: Actor, side: ChatSide): string;            // chatAuthor's no: READ_ONLY to staff who read the team side (Finance), else TEAM_ONLY
// domain/unread.ts (pure)
export function unreadSenders(side: ChatSide): readonly ChatSender[];             // guest: TEAM, UPDATE; team: GUEST
export function isUnread(line: { sender: ChatSender; created_at: Date }, side: ChatSide, readAt: Date | null): boolean;
export function awaitingReply(rows: readonly { sender: ChatSender }[]): boolean;  // newest first: the newest message, updates aside, is the guest's
export function unreadTotal(rows: readonly { unread: number }[]): number;
export function unreadBadge(total: number): string | null;                        // "9+" past nine
export function nudgeDue(s: { oldestUnseenAt: Date | null; nudgedAt: Date | null }, now: Date): boolean;
// NUDGE_AFTER_MS (10 minutes), NUDGE_EVERY_MS (an hour), NUDGE_LOOKBACK_MS (48 hours)
// domain/trip-updates.ts (pure): the one mapping from events to update lines (7.1)
export const TRIP_UPDATE_TYPES: ReadonlySet<string>;
export function tripUpdateLine(event: { type: string; before?: unknown; after?: unknown; data?: Record<string, unknown> },
  facts: { stage: TripStage; hidden: boolean; timezone: string; boatCount: number; boatName: string | null;
    captainFirstName: string | null }): string | null;
// queries/chat.reads.ts
export function chatTrip(q: Queryable, tripId: string): Promise<{ guestUserId; assigneeUserId; hidden; guestName;
  timezone; guestReadAt; teamReadAt } | null>;
export function conversationIdFor(q: Queryable, tripId: string): Promise<string | null>;
export function threadQuery(q: Queryable, tripId: string, brokerId: string | null);            // live: ChatMessageRow, newest first, 200
export function inboxQuery(q: Queryable, inbox: ChatInbox, userId: string, brokerId: string | null);   // live: ChatInboxRow, newest 100
export function unreadQuery(q: Queryable, inbox: ChatInbox, userId: string);   // live: one ChatUnreadRow, the frame's count
export function tripUpdateFacts(q: Queryable, tripId: string, tripBoatId: string | null): Promise<TripUpdateFacts | null>;
export function nudgeCandidates(q: Queryable, side: ChatSide, since: Date);    // conversations with lines unseen since the last email
// queries/chat.writes.ts
export function ensureConversation(tx: Tx, tripId: string, at: Date): Promise<string>;
export function insertMessage(tx: Tx, line: { id?: string; conversationId: string; sender: ChatSender;
  authorUserId: string | null; body: string; at: Date }): Promise<{ txid: string } | null>;
export function touchConversation(tx: Tx, conversationId: string, at: Date): Promise<void>;
export function setReadMark(tx: Tx, conversationId: string, side: ChatSide, at: Date): Promise<void>;
export function markNudged(tx: Tx, conversationId: string, side: ChatSide, at: Date, since: Date): Promise<boolean>;
// use-cases
export const sendChatMessage: UseCase<{ tripId: string; side: ChatSide; messageId: string; body: string }, { txid: string | null }>;
export const markChatRead: UseCase<{ tripId: string; side: ChatSide }, void>;
export const claimChatNudge: UseCase<{ conversationId: string; side: ChatSide }, { claimed: boolean }>;
export function postTripUpdate(ctx: Ctx, event: EventInput, at: Date): Promise<void>;   // logEvent's
// chat.data.ts (doors)
export function getInbox(inbox: ChatInbox): Promise<LiveRows<ChatInboxRow>>;
export function getChatRoot(inbox: ChatInbox): Promise<ChatRootData>;          // the frame's unread count; never throws
export function getThread(tripId: string, side: ChatSide): Promise<ChatThread>;
export function sendMessage(raw: unknown): Promise<{ txid: string | null }>;
export function markRead(raw: unknown): Promise<void>;
export function renewLive(raw: unknown): Promise<SealedLiveQuery<ChatMessageRow | ChatInboxRow | ChatUnreadRow>>;   // POST /api/chat/live
export function readFeed(raw: unknown): Promise<ChatMessageRow[] | ChatInboxRow[] | ChatUnreadRow[]>;              // POST /api/chat/rows (the poll)
// features/jobs/jobs/chat-nudges.ts (flow): the tick job's chat-nudges step
export function chatNudges(now: Date): Promise<JobResult>;
// features/messaging/recipients.ts
export function assigneeOrTeam(assigneeEmail: string | null): string[];
// shared/lib/realtime.ts
export function getRealtime(): { url: string; server: RealtimeServer } | null;
```

### 11.20 Offers (`features/offers`, 2026-12-23)

Discount codes (rules 4.4 to 4.10). The staff screens say offer and promo code.

```ts
// offer.types.ts (client-safe): OfferTerms, OfferFacts, OfferProblemReason, OfferCheck, OfferUse, the pages' view models
export interface OfferTerms { offerId: string; code: string; percentBps: Bps | null; amountCents: Cents | null; minCharterCents: Cents | null }
// domain/offer-rules.ts (pure): the one place that decides
export function offerProblem(f: OfferFacts): OfferProblem | null;               // why a code doesn't work, in the guest's words; the claim, the
  // public price and the composer all ask it. Unknown, off, not started and not picked all answer "That code isn't valid."
export function staffProblemWords(p: OfferProblem, guest: string): string;      // the same, said to staff
export function offerCents(deal, charterCents: Cents): Cents;                   // what it takes off
export function offerLineLabel(terms): string; export function offerSiteWords(offer, now: Date): string;   // the price line; the website's slim line
export function tripTakesCodes(t: { customerBrokerId: string | null; assignedToBroker: boolean; source: BookingSource }): boolean;
export function offerChangeRefusal(t: { stage: TripStage; paid: boolean }): RuleViolation | null;          // OFFER_STAGE, OFFER_PAID (rule 4.7)
export function offerMinimumWarning(terms: OfferTerms, charterCents: Cents): RuleViolation | null;         // OFFER_MINIMUM, a warning
export function overLimitNote(u): string | null; export const LOCKED_TERMS;     // fixed while a trip has it, or once it was emailed (wasEmailed; rule 4.10)
export function offerStatus(offer, used: number, now: Date): OfferStatus;       // LIVE, COMING_UP, ENDED, USED_UP, TURNED_OFF
export function offerExample(deal, serviceFeeBps: Bps): OfferExample;           // the offer form's worked example (its Summary); shows KOS's margin
// queries/offers.reads.ts: checkOffer (asks without taking a use), getSpentCode (rule 4.9: the guest used the trip's code up elsewhere), offerFacts, countOfferUses, siteOfferFor, getTripOfferTerms, getTripOfferUse, offerEmails (the campaigns and the welcome email with the code, and whether a welcome email with it ever went out), listOffers…
// queries/offer-results.reads.ts: offerMoney, listOfferTrips. Apart because it reads trip_figures: nothing that books, prices or claims imports it
// queries/offers.writes.ts: the only writer of the two tables; lockOffer and lockOfferByCode are FOR NO KEY UPDATE (section 2).
//   moveOfferPicks(q, from, to): every offer one record is picked for, the other is too (two records of one person)
// use-cases
export const claimOffer: UseCase<{ tripId: string; code: string; charterCents: Cents | null }, OfferTerms>;
  // inside the caller's transaction, which holds the trip and writes the lines. Locks the offer, counts its uses in the
  // next statement, sets trip.offer_id. The code the trip already has is kept unchecked; another one is replaced.
  // charterCents null (no price yet): the smallest charter isn't checked.
export const removeOffer: UseCase<{ tripId: string }, { code: string } | null>;
export const createOffer, changeOffer, turnOffer, deleteOffer;                  // trip:discount; offer.created, offer.changed
// offers.data.ts (staff): getOffersPage, getOfferPage(id), getOfferFormFacts, createOffer, changeOffer, turnOffer, deleteOffer
// my-offer.data.ts (public): checkMyCode (the booking page's price), getMyOffer (the booking page's line, read only),
//   takeMyOfferLine (the slim line on cached pages, through myOfferLine in my-offer.actions.ts)
// code-tries.ts: a code that isn't one costs an address 20 of its 200 tries in ten minutes, taken before the look and given back when it
//   is one; withCodeTry puts bookings under it
// remembered-code.ts: the cookie kos_offer (httpOnly, 30 days), set by app/(root)/offer/[code]/route.ts. Not a use of the code.
```

- **Counts.** Nothing stores a use. Redemptions are the trips with the offer that aren't Lost
  or Cancelled, an Instant Book still in checkout included; Bookings are the Reserved,
  Confirmed and Completed ones. The offer page's trips leave out the ones in checkout, so
  Redemptions can be higher than the rows. A claim leaves out the guest's own trips that aren't
  booked, so an open request never keeps them from their code.
- **KOS keeps** on an offer adds up `trip_figures.kos_keeps_cents` of its booked trips, so
  a missing owner price counts as $0, as on Financials.
- **Cached pages stay cached.** They don't read the cookie while they render: a small
  client part asks for the line after the page is up.

---

## 12. Build plan

_Status (2026-10-23): waves 0–4 are committed on `dev` (8c4e6e9..fab5809). W4-1
deleted the old code, W4-2 wrote 0088 and the runner's `--through`, and W4-3 brought
these docs up to date. Then came a cleanup after wave 4, and 0089. The cleanup deleted
unused code (11, "Removed in the cleanup") and moved the last doors' outside calls into
flows (11.17). 0089 gives `boat.location` its SRID (SCHEMA §6). The smoke pass at the
end of wave 3 isn't recorded in the commits (APP-STATE section 1). On prod, the cutover
runs 0084–0087 with `--through 0087_rebuild-data`, and 0088 to 0107 follow the same
night, one release (SCHEMA §13)._

**The gate after every item and every wave:**
`npm run typecheck && npm run lint && npm test && npm run build`. Waves that touch data
also run `npm run db:schema-check`.

**Working rules**
- **Files.** No two items in a wave own the same file. "Owns" means the item may create,
  edit or delete it. A path ending `/**` means everything under it, except files another
  item names.
- **Commits.** One item = one or a few commits. Stage explicit paths, never
  `git add -A`, because the user edits files at the same time.
- **Deleting.** Before deleting anything, run `tsc`. A grep that finds nothing isn't
  proof.
- **Old files.** They stay untouched until wave 4, except the codemod files listed in
  W1-A. To reuse old code, copy it into the new location.
- **Kept files.** A wave 3 item that owns a kept file built on the old model rewrites it
  on the new modules, or deletes it once nothing imports it. Examples:
  `features/admin/dashboard.service.ts` (W3-5) and `features/profile/profile.service.ts`
  (W3-3). Files named in W4-1's delete list are left for W4-1.
- **The old screens** on dev are best-effort from W1 to W4. They still write to the old
  tables, which the new model no longer reads. Only the new screens are tried, at the
  end, by the user.
- **Testing.** Agents run the gate and the tests named here. They don't click through
  every screen. W3 ends with one smoke pass (below), and the user tries the rest.

### Wave 0: readiness (one agent, before anything else)

| Owns | Work | Done when |
|---|---|---|
| <ul><li>`database/scripts/migrate.ts`</li><li>`package.json`, `package-lock.json`</li><li>`vitest.config.ts`</li><li>`test/server-only.ts`</li><li>`shared/domain/values.ts`</li></ul> | <ol><li>Rewrite the runner (12.1).</li><li>Add Vitest (`vitest`, `@vitest/coverage-v8`) with the `@` alias and a `server-only` stub alias.</li><li>Scripts: `test`, `test:watch`, `test:db`, `db:migrate:dev`, `db:migrate:prod` (no `both`), `db:schema-check`, `db:rehearse`.</li><li>Write `shared/domain/values.ts` exactly as SCHEMA §2.</li><li>Create the Neon branch `redesign-base` from `dev` at 0083: `neon branches create --project-id plain-base-30929906 --name redesign-base --parent dev`. It is never migrated.</li></ol> | Gate green. `db:migrate:dev` against `dev` prints "nothing to apply". |

### 12.1 The migration runner (W0)
- **Connection.** `pg` `Client` on `DATABASE_URL_UNPOOLED`, else `DATABASE_URL` with
  `-pooler` removed from the host.
- **What to apply.** It reads `readMigrationFiles({ migrationsFolder })` from
  `drizzle-orm/migrator`, which gives the same split statements and hashes drizzle uses.
  Pending files are those whose `folderMillis` > max(`created_at`) in
  `drizzle.__drizzle_migrations`. That is drizzle's own rule.
- **Transactions.** Each pending file runs in its own transaction:
  1. `BEGIN`
  2. `SET LOCAL lock_timeout = '10s'`
  3. every statement
  4. `INSERT INTO drizzle.__drizzle_migrations (hash, created_at)`
  5. `COMMIT`

  Consecutive pending files whose first line is `-- kos:tx-group <name>` run in **one**
  transaction.
- **Targets.**
  - `dev`: refuses if `DATABASE_URL`'s host equals `PROD_DATABASE_URL`'s host.
  - `prod`: requires `--confirm-prod=<prod host>` and the git branch `main`.
  - `--url-env <NAME>`: runs against another env var (rehearsals). It refuses the prod
    host unless `--confirm-prod`.
  - `both` is removed.
- **Stopping early.** `--through <tag>`, on any target, stops after that file. It
  refuses a tag inside a tx-group, so a group lands whole. At the cutover prod runs with
  `--through 0087_rebuild-data` first, so 0088 and the files after it wait for the report,
  `after-rebuild.ts` and the branch kept at 0087; a second run with `--include-drop`
  applies them the same night (SCHEMA §13). A
  `--through` run that would apply the `drop-legacy` group (0088) is refused unless
  `--include-drop` says that's meant, so a later tag can't run the drop on the way. On
  prod a run without `--through` is refused the same way, so a forgotten flag can't
  drop the legacy tables early; elsewhere it runs to the end (the rehearsal).
- **One rule for where a script may write** (`database/scripts/target.rules.ts`): the
  runner, `trip-figures.ts`, `after-rebuild.ts`, `pre-drop-fix.ts` and
  `set-super-admin.ts` all need the prod flag, `--confirm-prod=<prod host>` and
  `main` for prod, and refuse any other run while `PROD_DATABASE_URL` is unset.
- **A part-applied group.** A run that would finish a tx-group whose first files are
  already in is refused, unless `--continue-group` says that's meant.
- **Output.** It prints the host only, never the URL.

### Wave 1: foundation

| Item | Owns (exact) | Work | Done when |
|---|---|---|---|
| **W1-A Schema** | <ul><li>`database/schema/columns.ts`</li><li>new `database/schema/tables/{regions,customers,brokers,inquiries,trips,tripBoats,tripBoatCrew,tripLines,tripCosts,payments,refunds,disputes,ownerPayouts,commissions,busyTimes,boatRates,events,messages,jobRuns,legacyQuoteLinks,twoFactors}.table.ts`</li><li>`git mv` `payments.table.ts` → `legacyPayments.table.ts` and `ownerPayouts.table.ts` → `legacyOwnerPayouts.table.ts` (SQL names `legacy_payment`, `legacy_owner_payout`; identifiers `legacyPayments`, `legacyOwnerPayouts`; every index, constraint and FK name prefixed `legacy_`, with explicit `foreignKey({ name })`)</li><li>edits to `tables/{boats,appSettings,addOns,boatAddOns,captainProfiles,reviews,inboundEmails,users,auth,index}.table.ts`</li><li>`database/schema/relations/**` (`payments.relations.ts` → `legacyPayments.relations.ts`; relations for every new table; `ownerAccounts.relations.ts` → the new `ownerPayouts`)</li><li>`database/types.ts` (legacy types now from the legacy tables)</li><li>**codemod only:** `features/payments/{payment,stripe-settlement}.service.ts`, `features/bookings/services/{booking,confirm-paid-booking}.service.ts`, `features/admin/dashboard.service.ts`, `features/profile/profile.service.ts`, `features/owner-accounts/owner-payouts.service.ts`. Imports become `legacyPayments as payments` and `legacyOwnerPayouts as ownerPayouts`. Raw `FROM payment p` becomes `FROM legacy_payment p` at `payment.service.ts:70`, `booking.service.ts` (9 places) and `owner-payouts.service.ts:294`.</li><li>`database/migrations/0084_legacy-rename.sql`, `0085_trip-core.sql`, `0086_trip-core-custom.sql` and their `meta/*` entries</li><li>`database/scripts/schema-sync.ts`</li></ul> | SCHEMA §1–§7, in this order:<ol><li>TS rename only → `drizzle-kit generate --custom --name legacy-rename` → write the DO block → `schema-sync rebaseline 0084`.</li><li>Add the new tables and columns (no removals; nothing that existing rows would fail) → `drizzle-kit generate --name trip-core` → prepend the tx-group header.</li><li>`generate --custom --name trip-core-custom` → write the SQL → `schema-sync rebaseline 0086`.</li><li>Leave the late constraints (SCHEMA §7.2) out of the TS. W1-B adds them.</li></ol> | <ul><li>0084–0086 apply on a fresh branch from `redesign-base` (never on `dev` itself)</li><li>`schema-sync check` reports no diff</li><li>the gate is green</li><li>`rg "FROM payment p" features` is empty</li></ul> |
| **W1-B Data** (starts once W1-A is merged) | <ul><li>`database/migrations/0087_rebuild-data.sql` and its meta</li><li>`database/scripts/{rebuild-fixtures.sql, rebuild-fixtures-overlap.sql, rebuild-report.sql, rehearse-rebuild.ts, after-rebuild.ts, cutover-stripe.ts}`</li><li>handed over from W1-A: the two late-constraint lines in `database/schema/tables/boats.table.ts`</li></ul> | <ul><li>SCHEMA §8–§11. Iterate with `npm run db:rehearse` on throwaway branches from `redesign-base`, with fixtures and without.</li><li>Then add the late constraints to the TS and run `schema-sync rebaseline 0087`.</li><li>When it's clean, apply the whole group to `dev` (`db:migrate:dev`), run `rebuild-report.sql` and `after-rebuild.ts`, and paste the report into the commit message.</li></ul> | <ul><li>Rehearsal green with and without fixtures. The overlap variant must RAISE.</li><li>Applied to `dev`.</li><li>`schema-sync check` clean.</li></ul> |
| **W1-C Money and rules** | <ul><li>`shared/money/**`</li><li>`shared/domain/{policy,local-time,contact,trip-ref,event-types}.ts` and their `*.test.ts`</li><li>`features/trips/domain/**`</li><li>`features/availability/domain/**`</li><li>`features/inquiries/domain/**`</li></ul> | 11.1, 11.3 and 11.4, with tests. Must cover:<ul><li>fee rounding and the fee base after a discount</li><li>the deposit inside and outside the window</li><li>the due date across a DST change</li><li>paid with a pending refund, an open dispute and a lost dispute</li><li>every payment status</li><li>owner shares across 2 boats, capped by the charge</li><li>every `payoutHold` branch</li><li>the cancellation suggestion</li><li>KOS keeps on a cancelled trip</li><li>`guestPriceFromNet` boundaries</li><li>every stage move</li><li>every `checkBoatWindow` code</li></ul> | `npm test` green, with 100% branch coverage on `owner.ts`, `schedule.ts` and `paid.ts` |
| **W1-D Infrastructure** | <ul><li>`database/client.ts`</li><li>`database/db.ts` (import `pool` from `./client`; nothing else changes)</li><li>`shared/lib/use-case.ts`</li><li>`shared/lib/auth/actor.ts`</li><li>`shared/lib/errors.ts`</li><li>`shared/lib/auth/permissions.ts` (additive)</li><li>`eslint.config.mjs`</li></ul> | Sections 1.5, 2, 9 and 11.2 | Gate green. Lint passes on the empty new folders. |

### Wave 2: domain modules, no UI

**W2-0 Skeleton** (one agent, alone, first). It owns:
- every file in sections 11.5–11.16 that doesn't exist yet, with exact exports and
  `notImplemented` bodies, and every `*.types.ts` and `*.validation.ts` named there
- `features/trips/components/shared/{StageBadge,PaymentStatusBadge,TripRef,Money,BoatTimes}.tsx`
  and `features/trips/trip-presentation.ts` (labels for stages, reasons, line kinds and
  flags), written in full
- `shared/lib/services/resend.client.ts`, written in full

The gate is green before fan-out. Then, in parallel:

| Item | Owns | Notes |
|---|---|---|
| **W2-1 Customers, inquiries, auth** | <ul><li>`features/customers/{queries,use-cases}/**`</li><li>`features/inquiries/{queries,use-cases}/**`</li><li>`features/inquiries/{marketplace-email,inquiry-access}.ts`</li><li>`shared/lib/auth/{auth.ts,auth-client.ts,session-user.ts}`</li></ul> | <ul><li>Better Auth `emailOTP`: `sendVerificationOTP` → `sendNow("auth.sign_in_code")`, sign-up allowed, rate limit 3 per 10 minutes and 5 tries.</li><li>Every `claimGuestBookingsForUser` call in `auth.ts` becomes `runUseCase(linkCustomerToUser, …, systemActor("auth"))`.</li><li>Account emails go through `sendNow`.</li></ul> |
| **W2-2 Trips** | `features/trips/{queries,use-cases}/**`, `features/trips/{trip-access,trip.validation}.ts` | 11.7, including the captain checks (5.5) |
| **W2-3 Availability** | `features/availability/{queries,use-cases}/**`, `features/availability/ical.ts` | 11.8. iCal parsing is copied from `services/external-calendar-sync.service.ts`. |
| **W2-4 Payments** | `features/payments/{queries,stripe,use-cases}/**`, `features/payments/payment.types.ts` | 11.9 and section 4 |
| **W2-5 Owner payouts** | `features/owner-payouts/{queries,use-cases}/**`, `features/owner-payouts/{stripe-connect,payout.types}.ts`, `features/owner-accounts/use-cases/**` | Copy and re-key the engine (4.8). `syncSentToOwner` is gone. |
| **W2-6 History, messaging, settings** | <ul><li>`features/history/**`</li><li>`features/messaging/**` (templates as plain-text renderers, with the layout and HTML left to W3-8)</li><li>`shared/lib/services/email-transport.ts`</li><li>`features/app-settings/{queries,use-cases}/**`</li></ul> | Sections 6 and 7 |
| **W2-7 Reports, boats, commissions** | `features/reports/queries/**`, `features/boats/{queries,use-cases}/**`, `features/commissions/{queries,use-cases}/**` | 11.13 |
| **W2-8 Jobs** | `features/jobs/{registry,run-job}.ts`, `features/jobs/jobs/**` | Section 8. The marketing step calls the W3-10 stub. |
| **W2-9 DB tests** (after W2-1–W2-8) | `test/db/{setup,fulfill-twice,double-reserve,instant-book-expiry,refund-credit-fails,manual-below-deposit,owner-pay-hold}.test.ts` | <ul><li>Runs with `npm run test:db` on a throwaway branch from `dev`.</li><li>`setup.ts` refuses to run unless the host differs from both `DATABASE_URL` and prod.</li><li>Covers: fulfill twice (recorded once, one receipt); two reserves on one slot (one gets `slot_taken`); Instant Book expiry (trip deleted); a refund failing (its credit line goes); a manual payment below the deposit (not reserved); a cancellation, then an owner pay decision (the hold lifts).</li></ul> |

Wave 2 ends when every `notImplemented` outside the doors and the W3-10 marketing stub
is gone, and the gate and `test:db` are green.

### Wave 3: screens, routes, templates (parallel)

| Item | Owns (exact) | What |
|---|---|---|
| **W3-1 Boards, inbox, customers, nav** | <ul><li>`app/(protected)/admin/trips/{page,loading}.tsx`</li><li>`app/(protected)/admin/inquiries/{page.tsx,[id]/page.tsx}`</li><li>`app/(protected)/admin/customers/{page.tsx,[id]/page.tsx}`</li><li>`app/(protected)/admin/bookings/page.tsx` (→ redirect), delete `app/(protected)/admin/bookings/loading.tsx`</li><li>`app/(protected)/brokers/{page.tsx,layout.tsx,inquiries/page.tsx,inquiries/[id]/page.tsx}`</li><li>`features/trips/{trips-board.data,board.actions,board.types,board.searchParams}.ts`, `features/trips/components/board/**` (PORTALS wave 2 deleted `board.actions.ts`; wave 5 moved `attentionFlagsFor` to `domain/attention.ts` and deleted `board.searchParams.ts`)</li><li>`features/inquiries/{inquiries.data,inquiries.actions}.ts`, `features/inquiries/components/**`</li><li>`features/customers/{customers.data,customers.actions}.ts`, `features/customers/components/**`</li><li>`shared/lib/constants/navigation-data.ts`, `shared/admin/components/top-nav/**`</li></ul> | The trips board by stage, with claim and assign. The broker portal. The inquiry inbox, with claim, reply, close and convert, and a "log an inquiry" form. Customers. Nav gains Trips and Inquiries. Adapted copies of `AdminBookingsBoard`, `AdminBookingFilter`, `AdminBookingTablePagination` and `BookingsHeaderCta`. |
| **W3-2 Trip page and composer** | <ul><li>`app/(protected)/admin/trips/{[id],new}/page.tsx`</li><li>`app/(protected)/brokers/trips/{[id],new}/page.tsx`</li><li>`app/(protected)/admin/bookings/{[id],create}/page.tsx` (→ redirect via `resolveLegacyAdminLink`)</li><li>`app/(protected)/brokers/deals/[id]/page.tsx` (→ redirect)</li><li>`features/trips/{trip.data,trip.actions,trip-page.types}.ts`, `features/trips/components/{trip-page,composer}/**`</li><li>`features/payments/{staff-payments.data,staff-payments.actions}.ts`, `features/payments/components/staff/**`</li><li>`features/profiles/**`</li></ul> | The trip page: header and status line with the next step, boats with per-boat confirmation, captain, crew, owner pay with the cancellation suggestion, lines editor, money rail, payments, refunds, disputes, hold and timeline. The composer: create or convert, several boats, rates, add-ons, the discount cap (removed 2026-11-03: discounts are the team's) and warnings. Adapted copies of `view-booking/*` and `booking-forms/*` (booking-page design of 2026-09). |
| **W3-3 Guest flows** | <ul><li>`app/(protected)/bookings/[boatId]/**`</li><li>`app/(root)/bookings/{payment-success,proposal/[token],draft/[token]}/page.tsx`</li><li>`app/(protected)/profile/**`</li><li>`app/(auth)/**`</li><li>`app/api/stripe/portal/route.ts`</li><li>`features/auth/**`</li><li>`features/listing/components/booking-form/**`</li><li>`features/trips/{my-trips.data,my-trips.actions,my-trips.types}.ts`, `features/trips/components/guest/**`, `features/trips/components/book/**` (moved from `features/bookings/components/*` booking-page and auth files)</li><li>`features/payments/{checkout.data,checkout.actions}.ts`, `features/payments/components/guest/**`</li><li>`features/inquiries/public-inquiry.{data,actions}.ts`</li><li>`features/profile/**`</li><li>`features/_marketing/landing/components/RequestToBook.tsx`, `app/home-preview/_components/PlanSentence.tsx`, `app/(root)/experiences/term-charters/RequestTermCharter.tsx`, `app/(root)/(misc)/contact/page.tsx`</li></ul> | <ul><li>The boat page price with the fee (4.1).</li><li>Instant Book and request to book.</li><li>Sign-in by emailed code (and the existing phone code).</li><li>`/profile/trips` and `/profile/trips/[id]`: Pay (deposit, full or balance), "gratuity not included", the `?paid=` return.</li><li>`/profile/bookings/**` redirects.</li><li>The legacy quote and draft links → trip (sign-in first).</li><li>The old success page → trip.</li><li>Public inquiry forms.</li><li>Notification preferences → customer marketing consent.</li></ul> |
| **W3-4 Owners** | <ul><li>`app/(protected)/owner/**`</li><li>`app/(protected)/admin/owners/**`</li><li>`app/(listing)/**`</li><li>`features/owner-dashboard/**`</li><li>`features/owner-accounts/**` (except `use-cases/**`)</li><li>`features/owner-payouts/{owner-payouts.data,owner-payouts.actions}.ts`, `features/owner-payouts/components/**`</li><li>`features/owner-listing/**`</li></ul> | The owner portal: the guest's contact and the trip price on the owner's own charters (A2, since 2026-11-09), managers see no owner pay, payouts or earnings. Earnings and payouts, with void instead of delete. Block dates and net rates. Admin owner pages with change owner and correct owner. Owner listing: "List your boat" writes `boat_rate`, and turning a listing on means "set the margin and turn it on" in the boat form. |
| **W3-5 Dashboard, calendar, assistant, users** | <ul><li>`app/(protected)/admin/{page.tsx,assistant/page.tsx}`</li><li>`app/(protected)/admin/users/**`</li><li>`app/api/admin/{notifications,calendar-events,search,assistant,users}/**`</li><li>`features/admin/**`</li><li>`features/reports/dashboard.data.ts` (`reports.data.ts` until 2026-11-19)</li><li>`features/trips/calendar.data.ts`, `features/trips/components/calendar/**`</li><li>`features/users/**`</li></ul> | <ul><li>The desk dashboard: Booked = `BOOKED_STAGES`, region filter, Needs attention.</li><li>The admin calendar: trips, holds, blocks, imports, completed trips included.</li><li>Assistant tools: `search_trips`, `get_trip`, `search_inquiries`, `monthly_summary`, `upcoming_departures`, `action_queue`, `fleet_leaders`. Since PORTALS wave 5 `search_trips` reads the Trips list (`getPipeline`: lanes and Next), `upcoming_departures` the Dashboard's Upcoming trips (`getUpcomingTrips`, its own span, 7 by default) and `action_queue` Needs you (the bell's). All stay read-only.</li><li>Admin search. The user page's trips.</li><li>`ensureBrokerForUser` when the broker role is granted.</li><li>`claimGuestBookingsForUser` calls → `linkCustomerToUser`.</li></ul> |
| **W3-6 Boats, rates, blocks, settings, search** | <ul><li>`app/(protected)/admin/boats/**` (delete `review/**`)</li><li>`app/(protected)/admin/settings/page.tsx`, `app/(protected)/admin/add-ons/page.tsx`</li><li>`app/api/admin/boats/**`, `app/api/boats/[id]/**`, `app/api/calendar/feed.ics/route.ts`</li><li>`app/(root)/boats/**`, `app/(root)/(misc)/server-sitemap-boats.xml/route.ts`</li><li>`features/boats/**` (except `queries/**`, `use-cases/**`)</li><li>`features/app-settings/**` (except `queries/**`, `use-cases/**`)</li><li>`features/availability/{availability.data.ts,actions/**,components/**}`</li><li>`features/search/**`, `features/listing/**` (except `components/booking-form/**`)</li><li>`features/add-ons/**`, `features/boat-catalog/**`</li></ul> | <ul><li>The boat form: region, markup, cleaning fee in cents, operating hours, advance notice, turnaround, insurance.</li><li>The rates editor (owner net and guest price).</li><li>Blocks UI.</li><li>Search and listing prices from `boat_rate` and `shared/money` (all-in "from").</li><li>Feed tokens with `feed_token_version`.</li><li>Add-on cost and vendor.</li><li>The settings screen with the policy numbers.</li><li>The review queue removed (3.4).</li></ul> |
| **W3-7 Routes and webhooks** | <ul><li>`app/api/webhook/stripe/route.ts`</li><li>`app/api/stripe/verify/route.ts` (delete)</li><li>`app/api/cron/[job]/route.ts` (new); delete `app/api/cron/{calendar-sync,marketing-sync,owner-payouts}/route.ts`</li><li>`vercel.json`</li><li>`app/api/inbound-email/route.ts`</li><li>`app/api/webhook/twilio/route.ts` (new)</li><li>`features/payments/stripe-webhook.data.ts`, `features/inquiries/inbound-email.data.ts`, `features/customers/sms-webhook.data.ts`, `features/jobs/jobs.data.ts`</li><li>`proxy.ts` (public paths: `/bookings/proposal`, `/bookings/draft`, `/bookings/payment-success`; drop the old checkout exemptions that no longer exist)</li></ul> | Stripe → `receiveStripeWebhookFlow`. Cron → `runJob`. Marketplace email → `ingestMarketplaceEmailFlow`. Twilio → `recordSmsKeyword`. |
| **W3-8 Email and text templates** | `features/messaging/templates/**` (except `index.ts` types) | Branded HTML for every template in section 7. The layout is copied from `email.service.ts`, with "Service fee" wording. |
| **W3-9 Admin two-factor** (removed 2026-11-02, section 9) | `app/(protected)/admin/two-factor/page.tsx`, `features/auth/two-factor.data.ts`, `features/auth/two-factor.actions.ts`, `features/auth/components/two-factor/**`, `shared/lib/utils/auth-utils.ts`, `database/scripts/reset-admin-2fa.ts` | Enroll (QR, backup codes) and verify. The step-up in `requireAdmin` and `assertCan` (section 9). |
| **W3-10 Marketing on customers** | `features/marketing/**`, `app/(protected)/admin/marketing/**`, `app/api/webhook/resend/route.ts` | Contacts read and write `customer`. `resend-sync.flow.ts`. The Resend unsubscribe webhook → `recordMarketingUnsubscribe`. Nothing is added automatically. Imports set `source = 'import:<name>'`, with consent "when and how". (Both until 2026-12-23. Since then everyone who gives KOS their email is on the list unless the rule leaves them out (BUSINESS-RULES 14.2, `whyNotMailed`), the hourly sync puts them on Resend's lists by itself, and an import sets the source but records no yes; 11.14.) Since 2026-12-22 the webhook (`unsubscribesIn`, `resend-webhook.data.ts`) also takes `email.bounced` as an unsubscribe, only for a campaign email (`data.broadcast_id` set) with `data.bounce.type` "Permanent" (any case); a `contact.updated` (unsubscribed) or `contact.deleted` passes the contact's id as `inResend`, so it no longer waits for the sync (when it came after KOS last pushed that contact). |

**Smoke pass** (the lead, once, at the end of W3), in Stripe test mode on `dev`:
1. A quote from creation to paid and confirmed.
2. One Instant Book.
3. One Zelle payment.

Nothing else: the user tries the rest.

### Wave 4: delete the old

| Item | Owns | Work | Done when |
|---|---|---|---|
| **W4-1 Code** (alone) | <ul><li>**Delete:** `features/bookings/**`, `features/booking-groups/**`, `features/payments/{payment.service,stripe-settlement.service,refund-allocation,stripe-event.service,payments.data}.ts`, `features/owner-accounts/{owner-payouts.service,owner-payouts.data}.ts`, `features/availability/services/**`, `features/users/claim-guest-bookings.service.ts`, `shared/lib/utils/{ops-revenue,payment-display,pricing-utils}.ts`, `shared/lib/services/email.service.ts`, `database/transaction.ts`, `database/db.ts`, `@neondatabase/serverless` in `package.json`</li><li>**Edit:** every remaining `@/database/db` importer → `@/database/client` (the kept CRUD services), `shared/lib/utils/date-helpers.ts` (`timezone` type → `string`), `shared/lib/auth/permissions.ts` (`booking` removed), `shared/lib/services/stripe.service.ts` (`getOrCreateStripeCustomer` removed), `eslint.config.mjs` (final, as in 1.5), `database/types.ts` (legacy types removed)</li></ul> | The deletes and edits listed | Gate green. `rg "withTransaction\|withSavepoint\|@/database/db\"\|features/bookings\|booking_group\|legacyPayments" app features shared` is empty. |
| **W4-2 Drop** (after W4-1) | `database/schema/**` (delete the legacy tables, columns and enums), `database/migrations/0088_drop-legacy.sql` and its meta | SCHEMA §12. `--custom`, then `schema-sync rebaseline 0088`. | It applies on a fresh branch from `redesign-base` with 0084–0088 in order, and on `dev`. `schema-sync check` clean. `drizzle-kit generate` reports no changes. |
| **W4-3 Docs** (parallel with W4-2) | `docs/APP-STATE.md`, `docs/BACKLOG.md`, `docs/GAP-ANALYSIS.md` (status note), `docs/ARCHITECTURE.md`, `docs/SCHEMA.md` | Describe the new state. Fix where the plan and the build disagree: sections 1.5, 4.8, 5.6, 8 and 11 here, and SCHEMA §8 and §10 (the log kinds 0087 writes). | — |

---

## 13. Risks and open questions

Each row ends with the default the build uses.

| # | Risk or question | Default |
|---|---|---|
| 1 | `PROD_DATABASE_URL` and live Stripe keys sit in this worktree's `.env.local`. A stray `db:migrate:prod` would rebuild prod. | The runner's guard lands in W0, before any rebuild migration exists (12.1). |
| 2 | Prod data had never been read. The dev branch had only 5 bookings. | **Closed 2026-12-18.** The whole chain was rehearsed on copies of production; the sixth pass went from 0080 to 0107 with the night's own commands and no hand edits (APP-STATE 16.1). Fixtures still cover the hard shapes (SCHEMA §11), and the rebuild group checks itself and rolls back on any mismatch. |
| 3 | Prod may not have 0077–0083 yet, and 0083 uses 0082's enum value. | The per-file runner commits 0082 before 0083 runs. |
| 4 | Future trips that overlap once turnaround is counted | Turnaround-only gaps are fitted: the earlier row's `busy_until` is capped and logged. True overlaps RAISE with ids, and are fixed by hand. |
| 5 | Old Instant Book sessions have no payment row until fulfilled | At cutover, maintenance mode stops new checkouts, `cutover-stripe.ts` expires every open session and deactivates Payment Links, and only then are webhooks paused (SCHEMA §13). |
| 6 | Boats outside the four regions, or with no location (Luke #18). On dev: 12 New York-time boats at about 44°N, Nassau, Santo Domingo, Singapore, and 10 with no time zone. | Region from a location box, then the location label, else null. Null-region boats are deactivated and logged with `was_active`. Staff set regions in the boat form, and the prod report goes to Luke before cutover. |
| 7 | Before the rebuild 544 of 548 rates had no owner net, and 223 of 224 boats sat under the house account (223 of 229 under KOS fleet, counted 2026-12-19). | Nets aren't invented. House boats need none. A non-house boat needs owner pay (or a net) before `sendQuote` and Instant Book. Luke's owner list is applied after cutover with `correctBoatOwner`. |
| 8 | Existing marketing consent has no "when and how" | Subscribed contacts keep consent with source `legacy:<list>`. Lawyer item: one UPDATE clears it if needed. Since 2026-12-23 nobody needs a yes on record (rule 14.2), so clearing it would take nobody off: that would mean changing the rule. |
| 9 | Historical refunds: did each lower the price? | The overpayment rule, with partial credits (SCHEMA §8.9). Dashboard refunds after cutover arrive with `needs_review`. |
| 10 | Disputes rebuilt from events may be incomplete | Missing ones get `legacy:<payment id>` and `OPEN`, and `after-rebuild.ts` re-syncs them from Stripe. |
| 11 | Past trips with no payment rows | A "Paid before the app tracked payments" payment for completed trips that ended before 0083's cutoff, `2026-10-22T04:00Z`. Later trips keep a real balance. |
| 12 | Migrated trips' terms | `balance_due_days = 1` (today's 24 hours) and `deposit_bps` from the old deposit (10000 when there was none), so no reminder fires early. Old quotes get a quote hold only if published in the last 48 hours. |
| 13 | Old commissions: owed or paid? | `PAID` (outside the app) for completed trips, `CANCELLED` for closed ones, `OWED` otherwise. One UPDATE flips them. |
| 14 | A party payment where one boat's date is taken | All or nothing: the trip reserves every boat or none. Money is recorded and staff are alerted. |
| 15 | Owner pay waits after a cancellation (9.3), so held money stays with the owner's Stripe longer | Needs you shows the decision with the suggested amount. |
| 16 | A hidden Instant Book trip leaking into lists or reports | Every list goes through `listTripIds` or reports reads that filter it. A DB test checks this. |
| 17 | Money was summed in TypeScript (`loadTripMoneyFacts`), so a list filtered by money (the Trips list's Next, search by amount) loaded candidates | **Closed 2026-11-18.** Each trip's figures are kept in `trip_figures` and reports, To collect, the Trips list's money and search by amount (`tripsOfAmount`) read them in SQL (section 2). The rules stay in `shared/money` only. What keeps the copy right is tested: `shared/lib/money-writes.test.ts` (money tables written only under `lockTrip`, one writer of `trip_figures`, nothing that acts reads it) and the invariant every DB test file ends with (`checkTripFigures` in `test/db/setup.ts`). The daily audit is the net on prod. |
| 18 | Stripe Checkout's minimum expiry is 30 minutes | An abandoned Instant Book holds the slot for 36 minutes (a 31-minute pay page plus 5 minutes' grace). |
| 19 | Captain double-booking is checked by the app | Under an advisory lock, plus the report. A database constraint would need the stage on `trip_boat`. Later. |
| 20 | drizzle-kit prompts in a non-interactive shell | The generate rules in SCHEMA §6. Fallback: re-baseline the snapshot. |
| 21 | ESLint options don't merge across blocks | Every layer block carries its full ban list (1.5). |
| 22 | Greece in euros (Luke #9) | USD everywhere. The unused `trip.currency` and `region.currency` were dropped in 0094: real euros need a currency on every money row. |
| 23 | Big yachts with their own crew (Luke #10) | A KOS captain is required before Confirmed. A boat flag can come later. |
| 24 | Broker commission payments (DATA-MODEL choice 4) | Schema now: `commission` with `status`, `paid_at` and `reference`. When built, broker payments join the payout ledger (`owner_payout` gains a `broker_id` payee), per DATA-MODEL's recommendation. |
| 25 | Sign-in by code creates an account for any email | Allowed, because booking needs an account. 3 codes per address per 10 minutes, with a looser cap per caller (section 9, Signing in). A customer links only through a verified email. |
| 26 | Phone-only customers can't sign in by email code | Staff record their payments, or add their email. |
| 27 | Admin two-factor locks someone out | Gone: two-factor sign-in was removed on 2026-11-02 (section 9). |
| 28 | Stripe's test-mode webhook endpoint pointed at prod (`www.kosyachts.com`) | **Closed 2026-12-18.** That endpoint is deleted. Stripe's test mode now has one endpoint, for the dev site (`dev.kosyachts.com`): APP-STATE 16.1. |
| 29 | Marketplace trips: fee and payment (Luke #11) | `service_fee_bps = 0`. The platform payout is a `MARKETPLACE` payment. No account needed. |
| 30 | Affirm and Klarna (Luke #13) | Off, through the payment method configuration. Bank debit was on until 2026-12-26 and is off there too (rule 8.3): it takes days to clear. The clearing path stays as a safety net: a clearing trip holds the date and shows as clearing. |
| 31 | The owner-listing review queue (rule 3.4) | Deleted now (W3-6). A new listing stays off until staff set the margin and turn it on in the boat form. |
| 32 | Not built in this rebuild | Commission calculation and payment, the QuickBooks export (15.5), charging a saved card (8.1), trip credits (9.4), the captain view (12.4), owner confirmation in the portal (11.4). |
| 33 | Re-pricing a migrated trip | Its fee is recomputed at its own `service_fee_bps`, so the old $0.99 and per-payment fee splits disappear on the first edit. The change is logged with `before` and `after`. |
