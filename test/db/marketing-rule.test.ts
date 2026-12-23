import { inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import {
  brokers,
  customers,
  inquiries,
  ownerAccountMembers,
  ownerAccounts,
  users,
} from "@/database/schema";
import { isListOnly } from "@/features/customers/domain/list-only";
import { isListOnlyCustomer, listOnlySql } from "@/features/customers/queries/list-only.reads";
import { findOrCreateCustomer, recordConsent } from "@/features/customers/use-cases";
import { AUDIENCE_ALL } from "@/features/marketing/domain/lists";
import {
  hasUnsubscribed,
  resendAction,
  whyNotMailed,
  type MailableFacts,
  type ResendAction,
  type WhyNotMailed,
} from "@/features/marketing/domain/mailable";
import {
  audienceSize,
  contactSummary,
  listContacts,
  leftOutByEmail,
  marketingStanding,
  pendingCount,
  pendingForResend,
} from "@/features/marketing/queries/contacts.reads";
import {
  mailableSql,
  onListSql,
  optedOutSql,
  resendActionSql,
  whyNotMailedSql,
} from "@/features/marketing/queries/mailable-sql";
import { recordOffLists, recordResendSync } from "@/features/marketing/use-cases";
import { systemActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { factsOf, RESEND_STATES, RULE_CASES } from "../marketing-rule.cases";
import { houseOwnerAccountId, makeBroker, makeGuest, makeStaff, newPhone, unique } from "./setup";

/**
 * Who gets marketing email (rule 14.2), on a real Postgres: the SQL the list,
 * the counts, the sync and the sender use against the function, for the same
 * cases the unit test runs on SQLite. Then what writes to it: an unsubscribe
 * holds until the person's own yes, and someone on the mailing list only is
 * one person from their first form on.
 */

const LIST = `import:${unique("Rule")}`;

interface Row {
  id: string;
  name: string;
  facts: MailableFacts;
  live: WhyNotMailed | null;
  test: WhyNotMailed | null;
}
const rows: Row[] = [];
const ids = () => rows.map((r) => r.id);
const idsWhere = (key: "live" | "test", why: WhyNotMailed | null) =>
  rows
    .filter((r) => r[key] === why)
    .map((r) => r.id)
    .sort();

beforeAll(async () => {
  const { brokerId } = await makeBroker();
  const house = await houseOwnerAccountId();
  for (const c of RULE_CASES) {
    const tag = `-${unique("rule")}`;
    const facts = factsOf(c, tag);
    const id = await inTransaction(async (tx) => {
      let userId: string | null = null;
      if (c.login) {
        // The linked login is found by its id alone; the other one only by its address, however typed.
        const email =
          c.login.by === "link" ? `${unique("login")}@kos.test` : facts.email!.toUpperCase();
        const [login] = await tx
          .insert(users)
          .values({
            email,
            name: c.name,
            role: c.login.roles ?? "customer",
            emailVerified: true,
            banned: c.login.banned ?? false,
          })
          .returning({ id: users.id });
        userId = login.id;
        if (c.login.owns) {
          let ownerAccountId = house;
          if (c.login.owns !== "HOUSE") {
            const [owner] = await tx
              .insert(ownerAccounts)
              .values({ name: unique("Owner") })
              .returning({ id: ownerAccounts.id });
            ownerAccountId = owner.id;
          }
          await tx.insert(ownerAccountMembers).values({
            ownerAccountId,
            userId,
            role: c.login.owns === "MANAGER" ? "MANAGER" : "OWNER",
          });
        }
      }
      if (c.brokerRecord) {
        const byAddress = c.brokerRecord.by === "address";
        await tx.insert(brokers).values({
          name: c.name,
          userId: byAddress ? null : userId,
          email: byAddress ? ` ${facts.email!.toUpperCase()} ` : null,
          isActive: !c.brokerRecord.retired,
        });
      }
      if (c.ownerContact) {
        await tx.insert(ownerAccounts).values({ name: unique("Owner"), contactEmail: facts.email });
      }
      const [customer] = await tx
        .insert(customers)
        .values({
          name: c.name,
          email: facts.email,
          source: LIST,
          userId: c.login?.by === "link" ? userId : null,
          brokerId: c.brokersClient ? brokerId : null,
          marketingConsentAt: facts.marketingConsentAt,
          marketingConsentSource: facts.marketingConsentSource,
          marketingUnsubscribedAt: facts.marketingUnsubscribedAt,
        })
        .returning({ id: customers.id });
      return customer.id;
    });
    rows.push({
      id,
      name: c.name,
      facts,
      live: whyNotMailed(facts),
      test: whyNotMailed(facts, { testAddressesOnly: true }),
    });
  }
});

describe("the rule in SQL and the rule in code", () => {
  it("agree on every case, on and off the live site", async () => {
    for (const testAddressesOnly of [false, true]) {
      const answers = await db
        .select({
          id: customers.id,
          why: whyNotMailedSql({ testAddressesOnly }),
          mailable: mailableSql({ testAddressesOnly }),
          onList: onListSql({ testAddressesOnly }),
          optedOut: optedOutSql({ testAddressesOnly }),
        })
        .from(customers)
        .where(inArray(customers.id, ids()));
      expect(answers).toHaveLength(RULE_CASES.length);
      for (const a of answers) {
        const row = rows.find((r) => r.id === a.id)!;
        const why = testAddressesOnly ? row.test : row.live;
        expect(a, row.name).toEqual({
          id: row.id,
          why,
          mailable: why === null,
          onList: why === null || why === "UNSUBSCRIBED",
          optedOut: why === "UNSUBSCRIBED",
        });
      }
    }
    for (const row of rows) {
      expect((await marketingStanding(db, row.id))?.whyNot ?? null, row.name).toBe(row.live);
    }
  });

  it("give the list, the counts and the sync the same people", async () => {
    const page = { source: LIST, page: 1, pageSize: 200, testAddressesOnly: false };
    const subscribed = await listContacts(db, { ...page, filter: "subscribed" });
    const unsubscribed = await listContacts(db, { ...page, filter: "unsubscribed" });
    expect(subscribed.rows.map((r) => r.id).sort()).toEqual(idsWhere("live", null));
    expect(unsubscribed.rows.map((r) => r.id).sort()).toEqual(idsWhere("live", "UNSUBSCRIBED"));
    expect((await listContacts(db, page)).total).toBe(subscribed.total + unsubscribed.total);

    expect(await audienceSize(db, LIST, false)).toBe(idsWhere("live", null).length);
    expect(await audienceSize(db, LIST, true)).toBe(idsWhere("test", null).length);
    const summary = await contactSummary(db, false);
    expect(summary.allLists.find((l) => l.source === LIST)).toEqual({
      source: LIST,
      subscribed: subscribed.total,
      unsubscribed: unsubscribed.total,
    });
    expect(summary.subscribed).toBe(await audienceSize(db, AUDIENCE_ALL, false));

    const waiting = (await pendingForResend(db, { limit: 5000, testAddressesOnly: false })).filter(
      (r) => r.source === LIST
    );
    const told = (action: ResendAction) =>
      waiting
        .filter((r) => r.action === action)
        .map((r) => r.id)
        .sort();
    expect(told("SUBSCRIBE")).toEqual(idsWhere("live", null));
    expect(told("UNSUBSCRIBE")).toEqual(idsWhere("live", "UNSUBSCRIBED"));
    // Resend has none of them, so there's nobody the rule leaves out to take off.
    expect(told("TAKE_OUT")).toEqual([]);
  });

  it("tell Resend the same, whatever it has of them", async () => {
    const mine = inArray(customers.id, ids());
    try {
      for (const { resendContactId, waiting } of RESEND_STATES) {
        const resendSyncedAt = waiting ? null : new Date("2026-10-10T00:00:00Z");
        await inTransaction((tx) =>
          tx.update(customers).set({ resendContactId, resendSyncedAt }).where(mine)
        );
        for (const testAddressesOnly of [false, true]) {
          const answers = await db
            .select({ id: customers.id, action: resendActionSql({ testAddressesOnly }) })
            .from(customers)
            .where(mine);
          for (const a of answers) {
            const row = rows.find((r) => r.id === a.id)!;
            expect(a.action, `${row.name}, ${resendContactId}, ${waiting}`).toBe(
              resendAction({ ...row.facts, resendContactId, resendSyncedAt }, { testAddressesOnly })
            );
          }
        }
      }

      // The last state: everyone synced long ago. A campaign waits for the ones to take off.
      const off = (await pendingForResend(db, { limit: 5000, testAddressesOnly: false })).filter(
        (r) => r.source === LIST
      );
      const left = rows.filter((r) => r.live !== null && !hasUnsubscribed(r.facts));
      expect(off.map((r) => r.id).sort()).toEqual(left.map((r) => r.id).sort());
      expect(new Set(off.map((r) => r.action))).toEqual(new Set(["TAKE_OUT"]));
      expect(await pendingCount(db, false, { removalsOnly: true })).toBeGreaterThanOrEqual(
        left.length
      );
      const [first] = off;
      await runUseCase(
        recordOffLists,
        { customerId: first.id, resendContactId: first.resendContactId },
        systemActor("test")
      );
      const next = await pendingForResend(db, { limit: 5000, testAddressesOnly: false });
      expect(next.map((r) => r.id)).not.toContain(first.id);
    } finally {
      await inTransaction((tx) =>
        tx.update(customers).set({ resendContactId: null, resendSyncedAt: null }).where(mine)
      );
    }
  });

  it("leave a colleague's new address out of a list, and nobody else's", async () => {
    const colleague = await makeStaff(["ops"]);
    const guest = await makeGuest();
    const fresh = `${unique("sam")}@example.com`;
    const left = await leftOutByEmail(db, [colleague.email.toLowerCase(), guest.email, fresh]);
    expect([...left]).toEqual([colleague.email.toLowerCase()]);
  });
});

describe("an unsubscribe", () => {
  it("holds against staff and new forms, until the person's own yes", async () => {
    const staff = await makeStaff(["marketing"]);
    const guest = await makeGuest();
    const [person] = await inTransaction((tx) =>
      tx
        .insert(customers)
        .values({ name: "Robin", email: guest.email, userId: guest.userId, source: "account" })
        .returning()
    );
    const why = async () => (await marketingStanding(db, person.id))?.whyNot ?? null;
    const change = (given: boolean, source: string) => ({
      customerId: person.id,
      kind: "MARKETING_EMAIL" as const,
      given,
      source,
    });
    expect(await why()).toBeNull();
    await runUseCase(recordConsent, change(false, `staff:${staff.userId}`), staff.actor);
    expect(await why()).toBe("UNSUBSCRIBED");

    await runUseCase(recordConsent, change(true, `staff:${staff.userId}`), staff.actor);
    await runUseCase(recordConsent, change(true, "news form"), systemActor("test"));
    await runUseCase(
      findOrCreateCustomer,
      { name: "Robin", email: guest.email, source: "booking" },
      systemActor("test")
    );
    expect(await why()).toBe("UNSUBSCRIBED");

    await runUseCase(recordConsent, change(true, "profile settings"), guest.actor);
    expect(await why()).toBeNull();
    const waiting = async () =>
      (await pendingForResend(db, { limit: 5000, testAddressesOnly: false })).find(
        (r) => r.id === person.id
      )!;
    // The sync may lift Resend's copy of the old unsubscribe.
    const push = await waiting();
    expect(push).toMatchObject({ action: "SUBSCRIBE", reconsented: true });

    // Once: an unsubscribe Resend shows after that push is a newer one.
    await runUseCase(
      recordResendSync,
      {
        customerId: person.id,
        readUpdatedAt: push.updatedAt,
        resendContactId: null,
        unsubscribedInResend: false,
        reconsented: true,
      },
      systemActor("test")
    );
    await inTransaction((tx) =>
      tx
        .update(customers)
        .set({ resendSyncedAt: null })
        .where(inArray(customers.id, [person.id]))
    );
    expect(await waiting()).toMatchObject({ action: "SUBSCRIBE", reconsented: false });
  });
});

describe("list only", () => {
  it("is what isListOnly says, and ends with their first lead", async () => {
    const source = `import:${unique("Boat show")}`;
    const email = `${unique("dana")}@example.test`;
    const [listed] = await inTransaction((tx) =>
      tx
        .insert(customers)
        .values({ name: email.split("@")[0], email, source })
        .returning()
    );
    const answer = async () => {
      const [row] = await db
        .select({ listOnly: listOnlySql() })
        .from(customers)
        .where(inArray(customers.id, [listed.id]));
      return row.listOnly;
    };
    expect(await answer()).toBe(
      isListOnly({ source, hasLogin: false, hasTrip: false, hasLead: false })
    );
    expect(await isListOnlyCustomer(db, listed.id)).toBe(true);

    const phone = newPhone();
    const found = await runUseCase(
      findOrCreateCustomer,
      { name: "Dana Lee", email, phone, source: "website:home" },
      systemActor("test")
    );
    expect(found).toEqual({ customerId: listed.id, created: false, matchedBy: "EMAIL" });
    const [after] = await db
      .select()
      .from(customers)
      .where(inArray(customers.id, [listed.id]));
    expect(after).toMatchObject({ name: "Dana Lee", phone, source });

    await inTransaction((tx) =>
      tx.insert(inquiries).values({ customerId: listed.id, source: "WEBSITE", websiteForm: "HOME" })
    );
    expect(await answer()).toBe(
      isListOnly({ source, hasLogin: false, hasTrip: false, hasLead: true })
    );
  });
});
