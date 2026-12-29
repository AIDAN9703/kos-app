/**
 * Setup for the DB tests (`npm run test:db`, ARCHITECTURE 12, W2-9).
 *
 * They run the real use cases and flows against a real Postgres: a throwaway
 * Neon branch made from `dev`, given as DATABASE_URL in the process
 * environment. What they test is ours: transactions, locks, the busy_time
 * constraint and the business rules. Everything outside is stubbed here:
 * Stripe (an in-memory fake of the few calls the flows make, Connect's
 * transfers and bank deposits included), Resend and Twilio (an outbox), and
 * fetch.
 *
 *   neon branches create --project-id plain-base-30929906 --name w2-dbtests-1 --parent dev
 *   DB_TEST_BRANCH=w2-dbtests-1 \
 *   DATABASE_URL="$(neon connection-string w2-dbtests-1 --project-id plain-base-30929906 \
 *     --database-name neondb --role-name neondb_owner --pooled)" npm run test:db
 *   neon branches delete w2-dbtests-1 --project-id plain-base-30929906
 *
 * A full run is about 400 tests and 80 minutes. On a laptop, keep it awake for that long
 * (`caffeinate -is npm run test:db`): a test that is running when it sleeps times out.
 *
 * Vitest runs this file before each test file, in the same module graph, so
 * the tests import the fixtures and the fakes from it ("./setup").
 */
import { randomInt } from "node:crypto";
import { hash } from "bcryptjs";
import type Stripe from "stripe";
import { and, asc, eq, gt, like, max, sql, TransactionRollbackError } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import { db, pool } from "@/database/client";
import {
  accounts,
  appSettings,
  boatRates,
  boats,
  brokers,
  busyTimes,
  captainProfiles,
  commissions,
  crewProfiles,
  customers,
  events,
  messages,
  ownerAccounts,
  payments,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import {
  refreshTripFigures,
  type RefreshResult,
} from "@/features/money/queries/trip-figures.writes";
import { startCheckoutFlow } from "@/features/payments/use-cases/start-checkout.flow";
import type { TermsAgreed } from "@/features/trips/trip.types";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { GuestActor, StaffActor } from "@/shared/lib/auth/actor";
import { holdsAdminPortal, PORTAL_ROLES, type Role } from "@/shared/lib/auth/permissions";
import { holdsAnyRoleSql } from "@/shared/lib/auth/role-sql";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";

/**
 * The guard. It runs first, before any module that opens the pool is loaded:
 * Vitest moves vi.hoisted and vi.mock above the imports. It refuses unless
 * all of these hold:
 * 1. DB_TEST_BRANCH names a throwaway branch ("<…>dbtests-<n>"), on purpose.
 * 2. DATABASE_URL's database is none of the databases any .env* file of any
 *    worktree of this repo names (whatever the key), nor any other database
 *    URL in the environment. So the trial database (`dev`), the old
 *    `development` database and production are refused from whichever
 *    checkout the suite runs in.
 * 3. Neon confirms it: DATABASE_URL's endpoint belongs to the branch
 *    DB_TEST_BRANCH names, which isn't the default or a protected branch.
 *    No long-lived branch (production, development, dev, redesign-base,
 *    redesign-pre-final-0087) has a name of that shape, and no host is
 *    written down here (the repo is public).
 * Neon's pooled host is the endpoint's with "-pooler", so both spellings
 * count as one database. Nothing here prints a connection string or a host.
 */
await vi.hoisted(async () => {
  const { execFileSync } = await import("node:child_process");
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { parse } = await import("dotenv");

  const NEON_PROJECT = "plain-base-30929906";

  const database = (raw: string | undefined): string | null => {
    if (!raw) return null;
    try {
      return new URL(raw).hostname.toLowerCase().replace(/^([^.]+)-pooler(?=\.)/, "$1");
    } catch {
      return null;
    }
  };
  const isDatabaseUrl = (value: string | undefined) => /^postgres(ql)?:\/\//i.test(value ?? "");
  const refuse = (why: string): never => {
    throw new Error(
      `test/db/setup.ts refused to run: ${why}. Point DATABASE_URL at a throwaway Neon branch ` +
        `made from "dev" and name it in DB_TEST_BRANCH (see the top of test/db/setup.ts).`
    );
  };

  // 1. Asked for on purpose.
  const branchName = process.env.DB_TEST_BRANCH ?? "";
  if (!/^[a-z0-9-]*dbtests-\d+$/.test(branchName)) {
    refuse('DB_TEST_BRANCH must name the throwaway branch (like "w2-dbtests-1")');
  }
  const target = database(process.env.DATABASE_URL);
  if (!target) refuse("DATABASE_URL isn't set in the environment");

  // 2. Every database the checkouts' env files name, and any other in the environment.
  const root = fileURLToPath(new URL("../..", import.meta.url));
  let checkouts = [root];
  try {
    const listed = execFileSync("git", ["worktree", "list", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    checkouts = [
      root,
      ...listed.split("\n").flatMap((l) => l.match(/^worktree (.+)$/)?.slice(1) ?? []),
    ];
  } catch {
    // Not a git checkout: this one's env files still count.
  }
  const named = new Map<string, Set<string>>(); // database → where it's named (".env.local DATABASE_URL")
  const deny = (where: string, key: string, value: string | undefined) => {
    const host = isDatabaseUrl(value) ? database(value) : null;
    if (host) named.set(host, (named.get(host) ?? new Set()).add(`${where} ${key}`));
  };
  for (const dir of new Set(checkouts)) {
    let files: string[] = [];
    try {
      files = readdirSync(dir).filter((f) => f.startsWith(".env"));
    } catch {
      continue;
    }
    for (const file of files) {
      try {
        for (const [key, value] of Object.entries(parse(readFileSync(join(dir, file))))) {
          deny(file, key, value);
        }
      } catch {
        // A directory or an unreadable file names nothing.
      }
    }
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (key !== "DATABASE_URL") deny("the environment's", key, value);
  }
  const sources = [...named.values()].flatMap((s) => [...s]);
  if (!sources.includes(".env.local DATABASE_URL")) {
    refuse("it can't read DATABASE_URL from .env.local, so it can't tell the branches apart");
  }
  if (!sources.some((s) => s.endsWith(" PROD_DATABASE_URL"))) {
    refuse("there is no PROD_DATABASE_URL to compare against");
  }
  const clash = named.get(target!);
  if (clash) refuse(`DATABASE_URL is a database named elsewhere (${[...clash].join("; ")})`);

  // 3. Neon says the endpoint is DB_TEST_BRANCH's.
  const neon = <T>(path: string): T => {
    try {
      return JSON.parse(
        execFileSync("neon", ["api", path], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          timeout: 30_000,
        })
      ) as T;
    } catch {
      return refuse(
        `it couldn't ask Neon which branch DATABASE_URL is (is the neon CLI signed in?)`
      );
    }
  };
  const { branches } = neon<{
    branches: { id: string; name: string; default?: boolean; protected?: boolean }[];
  }>(`/projects/${NEON_PROJECT}/branches`);
  const branch = branches.find((b) => b.name === branchName);
  if (!branch) refuse(`there is no Neon branch named ${branchName}`);
  if (branch!.default || branch!.protected)
    refuse(`${branchName} is a default or protected branch`);
  const { endpoints } = neon<{ endpoints: { branch_id: string; host: string }[] }>(
    `/projects/${NEON_PROJECT}/endpoints`
  );
  const owner = endpoints.find((e) => database(`postgres://${e.host}`) === target);
  if (owner?.branch_id !== branch!.id) refuse(`DATABASE_URL isn't the database of ${branchName}`);
});

/**
 * What the fakes record and answer. The lists are emptied before every test;
 * sessions and Stripe's refunds are keyed by ids no two tests share.
 */
const stubs = vi.hoisted(() => ({
  /** Checkout Sessions by id, as Stripe would return them (retrieved with the fulfill expansions). */
  sessions: new Map<string, Stripe.Checkout.Session>(),
  /** What createStripeRefund answers next, in order; when empty, Stripe says "succeeded". */
  refundAnswers: [] as ({ status: "PENDING" | "SUCCEEDED" } | { failure: string })[],
  /** Stripe's own list of refunds, by payment intent (listStripeRefunds). */
  stripeRefunds: new Map<string, Stripe.Refund[]>(),
  /** Every faked Stripe call, in order ("sessions.create cs_test_…"). */
  stripeCalls: [] as string[],
  /** Bank deposits Stripe Connect made for owners (releaseToBank), in order. */
  deposits: [] as { stripeAccount: string; amountCents: number }[],
  /** Emails handed to the transport (deliverEmail), with their files' names. */
  emails: [] as {
    to: string;
    subject: string;
    text: string;
    idempotencyKey: string;
    attachments: string[];
  }[],
  /** Texts handed to Twilio (sendSms). */
  texts: [] as { to: string; body: string }[],
  /** A real client or the network was asked for: the test fails (afterEach). */
  unexpected: [] as string[],
}));

function unexpected(what: string): never {
  stubs.unexpected.push(what);
  throw new Error(`DB tests: ${what} is stubbed out; nothing may reach the outside`);
}

// The real clients: nothing may use them.
vi.mock(
  "@/shared/lib/services/stripe.service",
  () =>
    ({
      getStripe: () => unexpected("getStripe()"),
    }) satisfies typeof import("@/shared/lib/services/stripe.service")
);
vi.mock(
  "@/shared/lib/services/resend.client",
  () =>
    ({
      getResend: () => unexpected("getResend()"),
    }) satisfies typeof import("@/shared/lib/services/resend.client")
);

// The Stripe calls the flows make (features/payments/stripe/*), as a fake.
vi.mock(
  "@/features/payments/stripe/customer",
  () =>
    ({
      ensureStripeCustomer: async (c: { customerId: string; stripeCustomerId: string | null }) => {
        stubs.stripeCalls.push(`customers.create ${c.customerId}`);
        return c.stripeCustomerId ?? `cus_test_${c.customerId.replaceAll("-", "")}`;
      },
      billingPortalUrl: async (stripeCustomerId: string) => {
        stubs.stripeCalls.push(`billingPortal.sessions.create ${stripeCustomerId}`);
        return `https://billing.stripe.test/p/session/${stripeCustomerId}`;
      },
      updateStripeCustomerEmail: async (stripeCustomerId: string) => {
        stubs.stripeCalls.push(`customers.update ${stripeCustomerId}`);
      },
    }) satisfies typeof import("@/features/payments/stripe/customer")
);
vi.mock(
  "@/features/payments/stripe/checkout",
  () =>
    ({
      /** The fake pay page offers card only, so no slow method is ever raised. */
      SLOW_PAYMENT_METHODS: {},
      /** Stripe's checkout-<paymentId> idempotency key, modelled: one session per payment row. */
      createCheckoutSession: async (p: {
        paymentId: string;
        tripId: string;
        tripRef: string;
        amountCents: number;
        stripeCustomerId: string;
        expiresAt: Date;
      }) => {
        const id = `cs_test_${p.paymentId.replaceAll("-", "")}`;
        stubs.stripeCalls.push(`sessions.create ${id}`);
        const existing = stubs.sessions.get(id);
        if (existing) {
          return {
            id,
            url: existing.url!,
            expiresAt: new Date(existing.expires_at * 1000),
            slowMethods: [],
          };
        }
        // Stripe's minimum is 30 minutes from when the session is made.
        const expiresAtMs = Math.max(p.expiresAt.getTime(), Date.now() + 31 * 60_000);
        const url = `https://checkout.stripe.test/c/pay/${id}`;
        stubs.sessions.set(id, {
          id,
          object: "checkout.session",
          status: "open",
          payment_status: "unpaid",
          amount_total: p.amountCents,
          currency: "usd",
          customer: p.stripeCustomerId,
          client_reference_id: p.tripId,
          metadata: { trip_id: p.tripId, payment_id: p.paymentId, trip_ref: p.tripRef },
          payment_intent: null,
          url,
          expires_at: Math.ceil(expiresAtMs / 1000),
          livemode: false,
        } as unknown as Stripe.Checkout.Session);
        return {
          id,
          url,
          expiresAt: new Date(Math.ceil(expiresAtMs / 1000) * 1000),
          slowMethods: [],
        };
      },
      retrieveSessionForFulfill: async (sessionId: string) => {
        stubs.stripeCalls.push(`sessions.retrieve ${sessionId}`);
        const session = stubs.sessions.get(sessionId);
        if (!session) throw new Error(`No such checkout.session: '${sessionId}'`);
        return structuredClone(session);
      },
      expireSessions: async (sessionIds: string[]) => {
        for (const id of new Set(sessionIds)) {
          stubs.stripeCalls.push(`sessions.expire ${id}`);
          const session = stubs.sessions.get(id);
          if (session?.status === "open") session.status = "expired";
        }
      },
    }) satisfies typeof import("@/features/payments/stripe/checkout")
);
vi.mock(
  "@/features/payments/stripe/refunds",
  () =>
    ({
      createStripeRefund: async (r: {
        refundId: string;
        tripId: string;
        paymentIntentId: string;
        amountCents: number;
      }) => {
        stubs.stripeCalls.push(`refunds.create ${r.refundId}`);
        const answer = stubs.refundAnswers.shift() ?? { status: "SUCCEEDED" as const };
        if ("failure" in answer) return answer;
        const id = `re_test_${r.refundId.replaceAll("-", "")}`;
        const list = stubs.stripeRefunds.get(r.paymentIntentId) ?? [];
        list.push({
          id,
          object: "refund",
          amount: r.amountCents,
          status: answer.status === "SUCCEEDED" ? "succeeded" : "pending",
          payment_intent: r.paymentIntentId,
          metadata: { refund_id: r.refundId, trip_id: r.tripId },
          created: Math.floor(Date.now() / 1000),
        } as unknown as Stripe.Refund);
        stubs.stripeRefunds.set(r.paymentIntentId, list);
        return { id, status: answer.status };
      },
      listStripeRefunds: async (paymentIntentId: string) => {
        stubs.stripeCalls.push(`refunds.list ${paymentIntentId}`);
        return structuredClone(stubs.stripeRefunds.get(paymentIntentId) ?? []);
      },
    }) satisfies typeof import("@/features/payments/stripe/refunds")
);

// Stripe Connect's money moves (features/owner-payouts/stripe-connect): transfers into an
// owner's Stripe balance and deposits to their bank always go, and KOS's balance covers them.
// The rest of the module (onboarding, the account reads) is the real one.
vi.mock("@/features/owner-payouts/stripe-connect", async (original) => ({
  ...(await original<typeof import("@/features/owner-payouts/stripe-connect")>()),
  kosAvailableCents: async () => {
    stubs.stripeCalls.push("balance.retrieve");
    return 100_000_000;
  },
  findTransferForPayout: async (payoutId: string) => {
    stubs.stripeCalls.push(`transfers.list ${payoutId}`);
    return null;
  },
  createTransfer: async (p: { payoutId: string }) => {
    stubs.stripeCalls.push(`transfers.create ${p.payoutId}`);
    return { transferId: `tr_test_${p.payoutId.replaceAll("-", "")}`, failure: null };
  },
  reverseTransfer: async (p: { payoutId: string; reversedSoFar: number; cents: number }) => {
    stubs.stripeCalls.push(`transfers.createReversal ${p.payoutId}`);
    return p.reversedSoFar + p.cents;
  },
  releaseToBank: async (p: { stripeAccount: string; amountCents: number; releaseKey: string }) => {
    stubs.stripeCalls.push(`payouts.create ${p.stripeAccount}`);
    stubs.deposits.push({ stripeAccount: p.stripeAccount, amountCents: p.amountCents });
    return { payoutId: `po_test_${p.releaseKey}` };
  },
}));

// Mail and texts: an outbox. The message rows are still written by features/messaging/send.ts.
vi.mock(
  "@/shared/lib/services/email-transport",
  () =>
    ({
      MAIL_FROM: "KOS Yachts <bookings@example.com>",
      deliverEmail: async (e: {
        to: string;
        subject: string;
        text: string;
        idempotencyKey: string;
        attachments?: readonly { filename: string }[];
      }) => {
        stubs.emails.push({
          to: e.to,
          subject: e.subject,
          text: e.text,
          idempotencyKey: e.idempotencyKey,
          attachments: (e.attachments ?? []).map((a) => a.filename),
        });
        return { id: `email_test_${stubs.emails.length}` };
      },
    }) satisfies typeof import("@/shared/lib/services/email-transport")
);
vi.mock(
  "@/shared/lib/services/twilio.service",
  () =>
    ({
      sendSms: async (to: string, body: string) => {
        stubs.texts.push({ to, body });
        return { success: true, sid: `SM_test_${stubs.texts.length}` };
      },
      offerTextsAreSetUp: () => true,
      sendVerification: async () => unexpected("Twilio sendVerification()"),
      checkVerification: async () => unexpected("Twilio checkVerification()"),
    }) satisfies typeof import("@/shared/lib/services/twilio.service")
);

// fetch is the network: pg doesn't use it, so anything that does is reaching outside.
vi.stubGlobal("fetch", async (input: unknown) =>
  unexpected(`fetch(${String(input).slice(0, 40)})`)
);

beforeEach(() => {
  stubs.refundAnswers.length = 0;
  stubs.stripeCalls.length = 0;
  stubs.deposits.length = 0;
  stubs.emails.length = 0;
  stubs.texts.length = 0;
  stubs.unexpected.length = 0;
});

afterEach(() => {
  expect(stubs.unexpected, "a real outside call was attempted").toEqual([]);
});

/** The newest trip when this file began: the trips after it are this file's. */
let lastTripBefore = 0;
beforeAll(async () => {
  const [newest] = await db.select({ number: max(trips.number) }).from(trips);
  lastTripBefore = newest.number ?? 0;
});

/**
 * The invariant every DB test file is held to: each trip it made has figures that are current
 * and equal a fresh working-out. The refresh is rolled back, so what a failure names is still
 * in the database to look at.
 */
async function checkTripFigures(): Promise<void> {
  const made = await db
    .select({ id: trips.id, number: trips.number, staleAt: trips.figuresStaleAt })
    .from(trips)
    .where(gt(trips.number, lastTripBefore));
  const ref = new Map(made.map((t) => [t.id, formatTripRef(t.number)]));
  expect(
    made.filter((t) => t.staleAt !== null).map((t) => ref.get(t.id)),
    "trip_figures is behind: something locked these trips outside runUseCase, or their refresh failed"
  ).toEqual([]);

  let fresh: RefreshResult | undefined;
  await inTransaction(async (tx) => {
    fresh = await refreshTripFigures(tx, [...ref.keys()]);
    tx.rollback();
  }).catch((error) => {
    if (!(error instanceof TransactionRollbackError)) throw error;
  });
  expect(
    fresh!.changed.map((c) => `${ref.get(c.tripId)}: ${c.columns.join(", ")}`),
    "trip_figures differs: a write path changed money without lockTrip, or a test wrote a money table directly (call refigure)"
  ).toEqual([]);
  expect(fresh!.failed.map((id) => ref.get(id))).toEqual([]);
}

/**
 * A file's admins don't outlive it. "Every admin" (activeAdminEmails) is who the team's
 * alerts and escalations go to, one send apiece. A full run that left each file's admins
 * active had the later files' jobs writing to hundreds of them, and a test ran out of time
 * on that alone (automation-notices, 2026-12-18). Blocked, a fixture is nobody's "every
 * admin" any more. Every fixture's email ends in .test, which no real login's does. Every
 * staff fixture goes (a role that opens the admin portal, PORTAL_ROLES), which covers
 * everyone "every admin" can be.
 */
async function retireFixtureAdmins(): Promise<void> {
  await db
    .update(users)
    .set({ banned: true })
    .where(
      and(
        like(users.email, "%.test"),
        holdsAnyRoleSql(users.role, PORTAL_ROLES),
        sql`${users.banned} IS NOT TRUE`
      )
    );
}

afterAll(async () => {
  try {
    await checkTripFigures();
  } finally {
    try {
      await retireFixtureAdmins();
    } finally {
      await pool.end();
      // database/client.ts keeps the pool on globalThis outside production; an ended one can't be reused.
      delete (globalThis as { kosDbPool?: unknown }).kosDbPool;
    }
  }
});

/** The fakes, for tests to drive and inspect. */
export const outside = stubs;

/**
 * The payment terms every fixture trip is priced with. They live in
 * app_setting, which staff may change on `dev` (rule 8.1's deposit and
 * due date are still open questions), so each test file pins them on the
 * throwaway branch before it starts. Each trip snapshots them when it's made.
 */
export const TERMS = { serviceFeeBps: 399, depositBps: 5000, balanceDueDays: 7 } as const;

beforeAll(async () => {
  await inTransaction((tx) =>
    tx
      .insert(appSettings)
      .values({ id: 1, ...TERMS })
      .onConflictDoUpdate({ target: appSettings.id, set: { ...TERMS } })
  );
});

// ---------------------------------------------------------------------------
// Fixtures. Each test makes its own staff, guests, owners and boats, so test
// files never share a slot and a re-run on the same branch starts clean.
// ---------------------------------------------------------------------------

const RUN = Date.now().toString(36);
let seq = 0;
/** A name no other fixture has: "<what>-<run>-<n>". */
export function unique(what: string): string {
  seq += 1;
  return `${what}-${RUN}-${seq}`;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * A trip window `days` from now at 14:00 UTC (10:00 or 9:00 in Miami), lasting
 * `hours`. The boats have no operating hours or notice, so any time is fine.
 */
export function tripWindow(days: number, hours = 4): { startsAt: Date; endsAt: Date } {
  const day = new Date(Date.now() + days * DAY_MS);
  const startsAt = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 14, 0, 0)
  );
  return { startsAt, endsAt: new Date(startsAt.getTime() + hours * HOUR_MS) };
}

/**
 * An admin, or a super admin with `roles` ["admin", "superadmin"]. Their
 * email is where the trip's team alerts go (its staff owner).
 */
export async function makeStaff(
  roles: Role[] = ["admin"]
): Promise<{ actor: StaffActor; userId: string; email: string }> {
  const name = unique("staff");
  const email = `${name}@kos.test`;
  const [row] = await inTransaction((tx) =>
    tx
      .insert(users)
      .values({
        email,
        name: `Staff ${name}`,
        role: roles.join(","),
        emailVerified: true,
      })
      .returning({ id: users.id })
  );
  return { actor: { kind: "STAFF", userId: row.id, roles }, userId: row.id, email };
}

/**
 * The session a door's mocked assertCan returns for this login (each file mocks auth-utils).
 * isStaff is the session builder's (holdsAdminPortal: the roles open the admin portal).
 */
export function sessionOf(id: string, roles: Role[]): SessionUser {
  return {
    id,
    email: `${id}@kos.test`,
    name: "Someone",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles,
    isStaff: holdsAdminPortal(roles),
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
}

/** The password of every fixture login made with `password: true`. */
export const PASSWORD = "a-long-test-password-7";

/**
 * A login as a fixture: these roles (a guest's by default), a name and email
 * no other fixture has, and no account rows unless it has a password.
 */
export async function makeLogin(
  o: { roles?: Role[]; password?: boolean; banned?: boolean; emailVerified?: boolean } = {}
): Promise<{ id: string; email: string; name: string }> {
  const name = `Login ${unique("login")}`;
  const email = `${name.slice(6)}@kos.test`;
  const [row] = await inTransaction((tx) =>
    tx
      .insert(users)
      .values({
        email,
        name,
        firstName: "Test",
        role: (o.roles ?? ["customer"]).join(","),
        emailVerified: o.emailVerified ?? true,
        banned: o.banned ?? false,
      })
      .returning({ id: users.id })
  );
  if (o.password) {
    const stored = await hash(PASSWORD, 4);
    await inTransaction((tx) =>
      tx
        .insert(accounts)
        .values({ userId: row.id, providerId: "credential", accountId: row.id, password: stored })
    );
  }
  return { id: row.id, email, name };
}

/**
 * Signs a login made with `password: true` in through the app's real Better
 * Auth: the request headers (its session cookie) that Better Auth's admin
 * calls check. The test file's next/headers mock hands them out.
 */
export async function signInForReal(email: string): Promise<Headers> {
  const { auth } = await import("@/shared/lib/auth/auth");
  const { headers } = await auth.api.signInEmail({
    body: { email, password: PASSWORD },
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  expect(cookie).toMatch(/session_token=/);
  return new Headers({ cookie });
}

/** A broker login with no broker record: they have no clients and see nothing. */
export async function brokerLogin(): Promise<{
  actor: StaffActor;
  userId: string;
  email: string;
  name: string;
}> {
  const name = `Broker ${unique("broker")}`;
  const email = `${name.slice(7)}@kos.test`;
  const [row] = await inTransaction((tx) =>
    tx
      .insert(users)
      .values({ email, name, role: "broker", emailVerified: true })
      .returning({ id: users.id })
  );
  return {
    actor: { kind: "STAFF", userId: row.id, roles: ["broker"] },
    userId: row.id,
    email,
    name,
  };
}

/**
 * A broker login and its broker record, named as the login: an outside
 * broker who takes clients, unless `isTeam` or `isActive: false`. `rateBps`
 * is their usual rate (none by default); they're paid by Zelle.
 */
export async function makeBroker(
  o: { rateBps?: number | null; isTeam?: boolean; isActive?: boolean } = {}
): Promise<{ actor: StaffActor; userId: string; email: string; name: string; brokerId: string }> {
  const login = await brokerLogin();
  const [row] = await inTransaction((tx) =>
    tx
      .insert(brokers)
      .values({
        userId: login.userId,
        name: login.name,
        email: login.email,
        isTeam: o.isTeam ?? false,
        isActive: o.isActive ?? true,
        defaultCommissionBps: o.rateBps ?? null,
        zelleContact: "3055550142",
      })
      .returning({ id: brokers.id })
  );
  return { ...login, brokerId: row.id };
}

/** Links the customer to the broker record (null: KOS's guest), as a fixture: no event, no checks. */
export async function linkClient(customerId: string, brokerId: string | null): Promise<void> {
  await inTransaction((tx) =>
    tx.update(customers).set({ brokerId }).where(eq(customers.id, customerId))
  );
}

/**
 * The trip's guest becomes the broker's client, and a super admin gives the
 * trip to them: the broker it's assigned to earns the commission.
 */
export async function assignToBroker(tripId: string, brokerId: string): Promise<void> {
  const { assignTrip } = await import("@/features/trips/use-cases/assign-trip");
  const [broker] = await db
    .select({ userId: brokers.userId })
    .from(brokers)
    .where(eq(brokers.id, brokerId));
  await linkClient((await tripRow(tripId))!.customerId, brokerId);
  const founder = await makeStaff(["admin", "superadmin"]);
  await runUseCase(assignTrip, { tripId, staffUserId: broker.userId }, founder.actor);
}

/**
 * A customer with no trip yet, the broker's client (`brokerId`) or KOS's
 * (null): a new email and phone, or the given ones, and the guest's own
 * login when `userId` is given.
 */
export async function makeClient(
  brokerId: string | null,
  o: { email?: string; phone?: string; userId?: string } = {}
): Promise<{ customerId: string; name: string; email: string; phone: string }> {
  const name = `Client ${unique("client")}`;
  const email = o.email ?? `${name.slice(7)}@guests.test`;
  const phone = o.phone ?? newPhone();
  const [row] = await inTransaction((tx) =>
    tx
      .insert(customers)
      .values({ name, email, phone, userId: o.userId ?? null, brokerId, source: "staff" })
      .returning({ id: customers.id })
  );
  return { customerId: row.id, name, email, phone };
}

/** A random Miami mobile number, as a new guest gives it. */
export function newPhone(): string {
  return `+1786${String(randomInt(10_000_000)).padStart(7, "0")}`;
}

/** A signed-in guest with a verified email (booking needs one). */
export async function makeGuest(): Promise<{ actor: GuestActor; userId: string; email: string }> {
  const name = unique("guest");
  const email = `${name}@guests.test`;
  const [row] = await inTransaction((tx) =>
    tx
      .insert(users)
      .values({
        email,
        name: `Guest ${name}`,
        role: "customer",
        emailVerified: true,
      })
      .returning({ id: users.id })
  );
  return { actor: { kind: "GUEST", userId: row.id }, userId: row.id, email };
}

/**
 * A captain who can go on trips: the captain role (with any other `roles`),
 * a phone, and an ACTIVE profile licensed for two more years. With "crew"
 * among the roles, an ACTIVE crew profile too.
 */
export async function makeCaptain(
  o: { roles?: Role[] } = {}
): Promise<{ userId: string; email: string; phone: string }> {
  const roles = o.roles ?? ["captain"];
  const name = unique("captain");
  const email = `${name}@kos.test`;
  const phone = newPhone();
  const userId = await inTransaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email,
        name: `Captain ${name}`,
        role: roles.join(","),
        emailVerified: true,
        phoneNumber: phone,
      })
      .returning({ id: users.id });
    await tx.insert(captainProfiles).values({
      userId: user.id,
      status: "ACTIVE",
      uscgLicensed: true,
      licenseExpiry: new Date(Date.now() + 2 * 365 * DAY_MS),
      defaultTripCostCents: 25_000,
    });
    if (roles.includes("crew")) {
      await tx.insert(crewProfiles).values({ userId: user.id, status: "ACTIVE" });
    }
    return user.id;
  });
  return { userId, email, phone };
}

/** An owner account that isn't KOS's (no Stripe account: paid by Zelle). */
export async function makeOwner(): Promise<{ ownerAccountId: string }> {
  const [row] = await inTransaction((tx) =>
    tx
      .insert(ownerAccounts)
      .values({
        name: `Owner ${unique("owner")}`,
        payoutMethod: "ZELLE",
        zelleContact: "owner@owners.test",
      })
      .returning({ id: ownerAccounts.id })
  );
  return { ownerAccountId: row.id };
}

export async function houseOwnerAccountId(): Promise<string> {
  const [row] = await db
    .select({ id: ownerAccounts.id })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.isHouse, true))
    .limit(1);
  if (!row) throw new Error("The branch has no house owner account");
  return row.id;
}

/** The fixture boat's one rate: 4 hours. A guest pays $1,000 + the 3.99% service fee. */
export const RATE = {
  unit: "HOUR" as const,
  quantity: 4,
  guestPriceCents: 100_000,
  ownerNetCents: 70_000,
};

/** A fixture trip on one boat, under TERMS: $1,000 + the 3.99% service fee ($39.90)… */
export const TOTAL_CENTS = 103_990;
/** …and its 50% deposit. */
export const DEPOSIT_CENTS = 51_995;

/**
 * A live Miami boat with a 4-hour rate. On KOS's own account unless an owner
 * is given; an owner's boat gets the rate's owner net (RATE.ownerNetCents).
 */
export async function makeBoat(
  o: { ownerAccountId?: string; instantBook?: boolean } = {}
): Promise<{ boatId: string; name: string; ownerAccountId: string }> {
  const ownerAccountId = o.ownerAccountId ?? (await houseOwnerAccountId());
  const name = `Test boat ${unique("boat")}`;
  const boatId = await inTransaction(async (tx) => {
    const [boat] = await tx
      .insert(boats)
      .values({
        name,
        category: "YACHT",
        capacity: 12,
        lengthFt: 40,
        features: [],
        ownerAccountId,
        regionId: "miami",
        active: true,
        instantBook: o.instantBook ?? false,
        turnaroundMinutes: 30,
      })
      .returning({ id: boats.id });
    await tx.insert(boatRates).values({
      boatId: boat.id,
      unit: RATE.unit,
      quantity: RATE.quantity,
      guestPriceCents: RATE.guestPriceCents,
      ownerNetCents: o.ownerAccountId ? RATE.ownerNetCents : null,
    });
    return boat.id;
  });
  return { boatId, name, ownerAccountId };
}

/**
 * A staff trip on one boat, priced from its rate and quoted (QUOTE_HOLD for
 * `holdHours`), through createTrip as the composer would. The guest is a new
 * customer with an email and no account. On an owner's boat that asks, staff
 * tick "I already have the owner's OK" (by phone), as before wave 4 every
 * quote went straight out; test/db/owner-confirmation.test.ts covers asking.
 */
export async function makeQuotedTrip(
  staff: StaffActor,
  boatId: string,
  o: { window?: { startsAt: Date; endsAt: Date }; holdHours?: number; now?: Date } = {}
): Promise<{ tripId: string; number: number; tripBoatId: string; customerEmail: string }> {
  const window = o.window ?? tripWindow(30);
  const customerEmail = `${unique("customer")}@guests.test`;
  const made = await runUseCase(
    createTrip,
    {
      customer: { name: "Test Guest", email: customerEmail, source: "staff" },
      boats: [{ boatId, ...window, guestCount: 6 }],
      source: "PHONE",
      send: { email: false, sms: false, holdHours: o.holdHours },
      ownerOk: { via: "PHONE" },
    },
    staff,
    { now: o.now }
  );
  const [tripBoat] = await tripBoatsOf(made.tripId);
  return { tripId: made.tripId, number: made.number, tripBoatId: tripBoat.id, customerEmail };
}

/** The trip paid in full by Zelle, as staff record it: booked (Reserved, or Confirmed with a captain). */
export async function payInFull(staff: StaffActor, tripId: string): Promise<{ paymentId: string }> {
  const { recordManualPayment } = await import(
    "@/features/payments/use-cases/record-manual-payment"
  );
  const paid = await runUseCase(
    recordManualPayment,
    {
      tripId,
      amountCents: TOTAL_CENTS,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("pay"),
    },
    staff
  );
  return { paymentId: paid.paymentId };
}

/** A commission paid to the broker today by Zelle, on a quoted trip of its own. */
export async function paidCommissionToday(
  staff: StaffActor,
  brokerId: string,
  amountCents: number
): Promise<void> {
  const trip = await makeQuotedTrip(staff, (await makeBoat()).boatId);
  const now = new Date();
  await inTransaction((tx) =>
    tx.insert(commissions).values({
      tripId: trip.tripId,
      brokerId,
      role: "BROUGHT",
      rateBps: 1000,
      amountCents,
      status: "PAID",
      lockedAt: now,
      payableOn: now.toISOString().slice(0, 10),
      paidAt: now,
      paidVia: "ZELLE",
    })
  );
  await refigure(trip.tripId);
}

/**
 * Works the trips' stored figures out again. For a test that writes a money table directly: no
 * lockTrip stamped the trip, so nothing else would.
 */
export async function refigure(...tripIds: string[]): Promise<void> {
  await inTransaction((tx) => refreshTripFigures(tx, tripIds));
}

/** The guest's "I agree to the Terms" tick, as a request carries it. */
export const TICKED: TermsAgreed = { ip: "203.0.113.7", userAgent: "Vitest" };

/**
 * The guest opens a checkout on their trip page (startCheckoutFlow, against
 * the fake Stripe), ticking the terms if the trip asks: a PENDING payment
 * with its open session. Paying it is payCheckoutSession; fulfilling it is
 * the test's.
 */
export async function openCheckout(
  tripId: string,
  guest: GuestActor,
  option: "DEPOSIT" | "FULL" | "BALANCE"
): Promise<{ sessionId: string; paymentId: string }> {
  await startCheckoutFlow({ tripId, option, terms: TICKED }, guest);
  const [pending] = await db
    .select({ id: payments.id, sessionId: payments.stripeCheckoutSessionId })
    .from(payments)
    .where(and(eq(payments.tripId, tripId), eq(payments.state, "PENDING")));
  if (!pending?.sessionId) throw new Error("The checkout didn't open");
  return { sessionId: pending.sessionId, paymentId: pending.id };
}

/**
 * Completes a fake session, as `retrieve` with the fulfill expansions returns
 * it: by card (paid at once, with Stripe's fee), or by US bank debit, first
 * "clearing" (complete but unpaid, the intent processing, no fee yet) and
 * then "cleared" (paid).
 */
export function payCheckoutSession(
  sessionId: string,
  o: { feeCents?: number; bankDebit?: "clearing" | "cleared" } = {}
): { paymentIntentId: string; chargeId: string } {
  const session = stubs.sessions.get(sessionId);
  if (!session) throw new Error(`No fake session ${sessionId}`);
  const suffix = sessionId.replace(/^cs_test_/, "");
  const paymentIntentId = `pi_test_${suffix}`;
  const chargeId = `ch_test_${suffix}`;
  const at = Math.floor(Date.now() / 1000);
  const type = o.bankDebit ? "us_bank_account" : "card";
  const paid = o.bankDebit !== "clearing";
  session.status = "complete";
  session.payment_status = paid ? "paid" : "unpaid";
  session.payment_intent = {
    id: paymentIntentId,
    object: "payment_intent",
    status: paid ? "succeeded" : "processing",
    amount: session.amount_total,
    amount_received: paid ? session.amount_total : 0,
    payment_method_types: [type],
    latest_charge: {
      id: chargeId,
      object: "charge",
      created: at,
      payment_method_details: { type },
      balance_transaction: paid
        ? {
            id: `txn_test_${suffix}`,
            object: "balance_transaction",
            created: at,
            fee: o.feeCents ?? 3_000,
          }
        : null,
    },
  } as unknown as Stripe.PaymentIntent;
  return { paymentIntentId, chargeId };
}

/** A Stripe webhook event wrapping `object`, as handleStripeEventFlow receives it. */
export function stripeEvent(type: string, object: unknown): Stripe.Event {
  return {
    id: `evt_test_${unique("event").replaceAll("-", "")}`,
    object: "event",
    type,
    livemode: false,
    created: Math.floor(Date.now() / 1000),
    api_version: "2025-07-30.basil",
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    data: { object },
  } as unknown as Stripe.Event;
}

// ---------------------------------------------------------------------------
// Reads for assertions.
// ---------------------------------------------------------------------------

export async function tripRow(tripId: string) {
  const [row] = await db.select().from(trips).where(eq(trips.id, tripId));
  return row ?? null;
}

export async function tripBoatsOf(tripId: string) {
  return db.select().from(tripBoats).where(eq(tripBoats.tripId, tripId)).orderBy(asc(tripBoats.id));
}

export async function paymentsOf(tripId: string) {
  return db
    .select()
    .from(payments)
    .where(eq(payments.tripId, tripId))
    .orderBy(asc(payments.createdAt));
}

export async function busyRowsOf(boatId: string) {
  return db
    .select()
    .from(busyTimes)
    .where(eq(busyTimes.boatId, boatId))
    .orderBy(asc(busyTimes.startsAt));
}

/** The trip's events of one type, oldest first. */
export async function eventsOf(tripId: string, type: string) {
  return db
    .select()
    .from(events)
    .where(and(eq(events.tripId, tripId), eq(events.type, type)))
    .orderBy(asc(events.createdAt));
}

/** Message rows whose dedupe key starts with `prefix`. */
export async function messagesKeyed(prefix: string) {
  return db
    .select()
    .from(messages)
    .where(like(messages.dedupeKey, `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`))
    .orderBy(asc(messages.createdAt));
}
