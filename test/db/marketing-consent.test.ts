import { and, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { customers, events } from "@/database/schema";
import { recordConsent } from "@/features/customers/use-cases";
import { recordResendUnsubscribes } from "@/features/marketing/use-cases";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeStaff, newPhone, sessionOf, unique } from "./setup";

/**
 * The mailing list's consent rules on a real database (rule 14.2):
 * - The Marketing staff level (marketing:send, no customer:edit) unsubscribes
 *   someone, and imports a list that meets past guests and leads: those stay
 *   as they were, since marketing email needs no yes on record. Texts stay
 *   with customer:edit.
 * - A file of people who asked not to be emailed unsubscribes them, and
 *   nothing staff do afterwards undoes it. Adding one person by hand, and the
 *   list's download, are here too.
 * - An unsubscribe Resend reported on the contact KOS synced, after KOS last
 *   pushed it, counts as synced (resend_synced_at stays set), so no campaign
 *   waits for it; one from before that push, and a complaint, go through the
 *   sync (resend_synced_at back to null).
 * - A campaign email's hard bounce is an unsubscribe from "resend:bounced",
 *   once.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  return {
    assertSignedIn: async () => me(),
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      const user = me();
      if (!rolesCan(user.roles, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
    authRequestHeaders: async () => new Headers(),
  };
});

const marketingDoor = await import("@/features/marketing/marketing.data");

async function signInAsMarketing() {
  const staff = await makeStaff(["marketing"]);
  request.user = sessionOf(staff.userId, ["marketing"]);
  return staff;
}

/** A customer straight into the table: a past guest, a lead, or someone on the list. */
async function makeCustomer(row: Partial<typeof customers.$inferInsert> = {}) {
  const email = `${unique("robin")}@guests.test`;
  const [created] = await inTransaction((tx) =>
    tx
      .insert(customers)
      .values({ name: "Robin Guest", email, source: "booking", ...row })
      .returning()
  );
  return created;
}

async function customer(id: string) {
  const [row] = await db.select().from(customers).where(eq(customers.id, id));
  return row;
}

async function consentEvents(customerId: string) {
  return db
    .select()
    .from(events)
    .where(and(eq(events.customerId, customerId), eq(events.type, EVENT_TYPES.CONSENT_CHANGED)));
}

/** The customer with this address, if KOS has one. */
async function byEmail(email: string) {
  const [row] = await db.select().from(customers).where(eq(customers.email, email));
  return row;
}

describe("the Marketing level", () => {
  it("imports a list that meets a past guest and a lead, and leaves both as they were", async () => {
    await signInAsMarketing();
    const smsAt = new Date("2026-05-01T12:00:00Z");
    const guest = await makeCustomer({
      phone: newPhone(),
      smsConsentAt: smsAt,
      smsConsentSource: "booking_form",
    });
    const lead = await makeCustomer({ name: "Dana Lead", source: "inquiry" });
    const fresh = `${unique("sam")}@guests.test`;

    const file = {
      mode: "ADD",
      list: unique("Boat show"),
      people: [
        { email: guest.email, firstName: "Someone", lastName: "Else" },
        { email: lead.email },
        { email: fresh, firstName: "Sam" },
      ],
    };
    const emails = file.people.map((p) => p.email);
    await expect(marketingDoor.previewImport({ mode: "ADD", emails })).resolves.toEqual({
      unchanged: 2,
      leftOut: 0,
    });
    expect(await marketingDoor.importContacts(file)).toEqual({
      changed: 1,
      unchanged: 2,
      leftOut: 0,
    });
    expect(await byEmail(fresh)).toMatchObject({
      name: "Sam",
      source: `import:${file.list}`,
      userId: null,
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
      resendSyncedAt: null,
    });
    // The same file again changes nothing.
    const before = await byEmail(fresh);
    expect(await marketingDoor.importContacts(file)).toEqual({
      changed: 0,
      unchanged: 3,
      leftOut: 0,
    });
    expect(await byEmail(fresh)).toEqual(before);

    const after = await customer(guest.id);
    expect(after).toMatchObject({
      name: "Robin Guest",
      source: "booking",
      smsConsentAt: smsAt,
      smsConsentSource: "booking_form",
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
    });
    expect((await customer(lead.id)).source).toBe("inquiry");
  });

  it("records people who asked not to be emailed, and no later list undoes it", async () => {
    await signInAsMarketing();
    // Synced before: the unsubscribe puts them back in the sync's queue.
    const guest = await makeCustomer({ resendSyncedAt: new Date("2026-10-10T00:00:00Z") });
    const fresh = `${unique("sam")}@guests.test`;
    const people = [{ email: guest.email }, { email: fresh }];
    const optOut = { mode: "OPT_OUT", list: unique("Asked to stop"), people };
    expect(await marketingDoor.importContacts(optOut)).toEqual({
      changed: 2,
      unchanged: 0,
      leftOut: 0,
    });

    const after = await customer(guest.id);
    expect(after.marketingUnsubscribedAt).not.toBeNull();
    expect(after.resendSyncedAt).toBeNull();
    expect(after.source).toBe("booking");
    expect(await consentEvents(guest.id)).toHaveLength(1);
    const added = await byEmail(fresh);
    expect(added.marketingUnsubscribedAt).not.toBeNull();

    const list = { mode: "ADD", list: unique("Boat show"), people };
    expect(await marketingDoor.importContacts(list)).toEqual({
      changed: 0,
      unchanged: 2,
      leftOut: 0,
    });
    expect(await byEmail(fresh)).toEqual(added);
    expect(await marketingDoor.importContacts(optOut)).toEqual({
      changed: 0,
      unchanged: 2,
      leftOut: 0,
    });
    expect(await consentEvents(guest.id)).toHaveLength(1);
  });

  it("adds each person once when two files with them go in at the same moment", async () => {
    await signInAsMarketing();
    const people = Array.from({ length: 250 }, () => ({ email: `${unique("sam")}@guests.test` }));
    const list = unique("Boat show");
    const outcomes = await Promise.all([
      marketingDoor.importContacts({ mode: "ADD", list, people }),
      marketingDoor.importContacts({ mode: "ADD", list, people: [...people].reverse() }),
    ]);
    expect(outcomes.map((o) => o.changed).reduce((a, b) => a + b, 0)).toBe(250);
    const rows = await db
      .select()
      .from(customers)
      .where(eq(customers.source, `import:${list}`));
    expect(rows).toHaveLength(250);
  });

  it("adds one person by hand, and says where someone already in KOS stands", async () => {
    await signInAsMarketing();
    const add = (email: string) => marketingDoor.addPersonToList({ email, name: "Sam Reef" });
    const fresh = `${unique("sam")}@guests.test`;
    expect(await add(fresh)).toEqual({ result: "ADDED" });
    expect(await byEmail(fresh)).toMatchObject({ name: "Sam Reef", source: "added", userId: null });
    expect(await add(fresh)).toEqual({ result: "ALREADY_ON" });

    const at = new Date("2026-02-01T00:00:00Z");
    const out = await makeCustomer({ marketingUnsubscribedAt: at });
    expect(await add(out.email!)).toEqual({ result: "UNSUBSCRIBED", at });
    expect((await customer(out.id)).marketingUnsubscribedAt).toEqual(at);
  });

  it("adds nobody who works with KOS: the new row is taken back", async () => {
    await signInAsMarketing();
    const colleague = await makeStaff(["ops"]);
    await expect(marketingDoor.addPersonToList({ email: colleague.email })).rejects.toThrow(
      /They work with KOS/
    );
    expect(await byEmail(colleague.email)).toBeUndefined();
  });

  it("doesn't add a colleague from a file either, and says so before and after", async () => {
    await signInAsMarketing();
    const email = (await makeStaff(["captain"])).email.toLowerCase();
    await expect(marketingDoor.previewImport({ mode: "ADD", emails: [email] })).resolves.toEqual({
      unchanged: 0,
      leftOut: 1,
    });
    const file = { mode: "ADD", list: unique("Boat show"), people: [{ email }] };
    expect(await marketingDoor.importContacts(file)).toEqual({
      changed: 0,
      unchanged: 0,
      leftOut: 1,
    });
    expect(await byEmail(email)).toBeUndefined();
  });

  it("downloads the list as filtered, and logs it with no address", async () => {
    const staff = await signInAsMarketing();
    const list = unique("Boat show");
    const email = `${unique("sam")}@guests.test`;
    await marketingDoor.importContacts({ mode: "ADD", list, people: [{ email }] });
    const file = await marketingDoor.exportMarketingContacts({ list: `import:${list}` });
    expect(file.rows).toBe(1);
    expect(file.csv).toContain(email);
    const logged = await db.select().from(events).where(eq(events.subjectUserId, staff.userId));
    expect(logged.map((e) => e.type).sort()).toEqual([
      "marketing.list_exported",
      "marketing.people_added",
    ]);
    expect(JSON.stringify(logged)).not.toContain(email);
  });

  it("unsubscribes someone from the Mailing list, as themselves", async () => {
    const staff = await signInAsMarketing();
    const c = await makeCustomer({
      marketingConsentAt: new Date("2026-01-01T00:00:00Z"),
      marketingConsentSource: "booking_form",
      // Synced before: the unsubscribe puts them back in the sync's queue.
      resendSyncedAt: new Date("2026-10-10T00:00:00Z"),
    });
    await marketingDoor.unsubscribeContact(c.id);

    const after = await customer(c.id);
    expect(after.marketingUnsubscribedAt).not.toBeNull();
    expect(after.resendSyncedAt).toBeNull();
    const [event] = await consentEvents(c.id);
    expect(event.data).toMatchObject({
      kind: "MARKETING_EMAIL",
      given: false,
      source: `staff:${staff.userId}`,
    });
  });

  it("can't change someone's text agreement", async () => {
    const staff = await makeStaff(["marketing"]);
    const c = await makeCustomer({ phone: newPhone() });
    await expect(
      runUseCase(
        recordConsent,
        { customerId: c.id, kind: "SMS", given: true, source: "staff" },
        staff.actor
      )
    ).rejects.toBeInstanceOf(AccessDenied);
    expect((await customer(c.id)).smsConsentAt).toBeNull();
  });
});

describe("Resend's own unsubscribes", () => {
  const webhook = systemActor("resend-webhook");
  const synced = new Date("2026-10-10T00:00:00Z");
  const onTheList = (contactId: string) =>
    makeCustomer({
      marketingConsentAt: new Date("2026-01-01T00:00:00Z"),
      marketingConsentSource: "booking_form",
      resendContactId: contactId,
      resendSyncedAt: synced,
    });

  it("counts an unsubscribe on the synced contact as synced", async () => {
    const contactId = unique("rc");
    const c = await onTheList(contactId);
    const at = new Date();
    await runUseCase(
      recordResendUnsubscribes,
      { emails: [c.email!], at, inResend: { contactId, deleted: false } },
      webhook
    );
    const after = await customer(c.id);
    expect(after.marketingUnsubscribedAt).toEqual(at);
    expect(after.resendSyncedAt).not.toBeNull();
    expect(after.resendContactId).toBe(contactId);
  });

  it("leaves an unsubscribe from before KOS's last push for the sync", async () => {
    // KOS pushed "subscribed" after the click: Resend may have them subscribed again.
    const contactId = unique("rc");
    const c = await onTheList(contactId);
    const at = new Date(synced.getTime() - 60_000);
    await runUseCase(
      recordResendUnsubscribes,
      { emails: [c.email!], at, inResend: { contactId, deleted: false } },
      webhook
    );
    const after = await customer(c.id);
    expect(after.marketingUnsubscribedAt).toEqual(at);
    expect(after.resendSyncedAt).toBeNull();
  });

  it("forgets a deleted contact, synced", async () => {
    const contactId = unique("rc");
    const c = await onTheList(contactId);
    await runUseCase(
      recordResendUnsubscribes,
      { emails: [c.email!], at: new Date(), inResend: { contactId, deleted: true } },
      webhook
    );
    const after = await customer(c.id);
    expect(after.resendSyncedAt).not.toBeNull();
    expect(after.resendContactId).toBeNull();
  });

  it("sends a complaint through the sync", async () => {
    const c = await onTheList(unique("rc"));
    await runUseCase(
      recordResendUnsubscribes,
      { emails: [c.email!], at: new Date(), inResend: null },
      webhook
    );
    const after = await customer(c.id);
    expect(after.marketingUnsubscribedAt).not.toBeNull();
    expect(after.resendSyncedAt).toBeNull();
  });

  it("records a campaign's hard bounce once, from resend:bounced", async () => {
    const c = await onTheList(unique("rc"));
    const bounce = { emails: [c.email!], at: new Date(), bounced: true, inResend: null };
    await runUseCase(recordResendUnsubscribes, bounce, webhook);
    await runUseCase(recordResendUnsubscribes, { ...bounce, at: new Date() }, webhook);

    const after = await customer(c.id);
    expect(after.marketingUnsubscribedAt).toEqual(bounce.at);
    expect(after.resendSyncedAt).toBeNull();
    const recorded = await consentEvents(c.id);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].data).toMatchObject({ given: false, source: "resend:bounced" });
  });
});
