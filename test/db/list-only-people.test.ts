import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { customers, events, inquiries, offerGuests, offers } from "@/database/schema";
import { searchPeople } from "@/features/admin/queries/admin-search.reads";
import { searchCustomers } from "@/features/customers/queries/customers.reads";
import {
  findOrCreateCustomer,
  linkCustomerToUser,
  updateCustomerDetails,
} from "@/features/customers/use-cases";
import type { PeopleFilter, PeoplePill } from "@/features/people/domain/people";
import { listPeople } from "@/features/people/queries/people.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeBroker,
  makeClient,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  newPhone,
  sessionOf,
} from "./setup";

/**
 * People who are only on the mailing list (an import, the news form, Add
 * person) against real rows: out of the Directory and its counts, last and
 * marked in the guest picker and the admin search bar, a badge on their own
 * page, and an ordinary guest from their first lead or trip with nothing to
 * press, joined to the record of a guest who turns out to be them, with the
 * offers they were picked for. And the person page's Marketing email row: why
 * someone gets none, and Unsubscribe, the team's alone.
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
// The person page is read once per request in Next; here every call is a new request.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  type Asked = Parameters<typeof rolesCan>[1];
  const allowed = (user: SessionUser, asked: Asked) => rolesCan(user.roles, asked);
  return {
    assertCan: async (asked: Asked) => {
      if (!request.user) throw new Denied("Not authenticated", 401);
      if (!allowed(request.user, asked)) throw new Denied();
      return request.user;
    },
    can: allowed,
  };
});

const { addGuest, getPersonPage, unsubscribePerson } = await import(
  "@/features/people/people.data"
);

let staff: Awaited<ReturnType<typeof makeStaff>>;
let admin: SessionUser;

/** Letters only: a search with 3 digits also matches phone numbers, which other rows have. */
const newTag = () =>
  `lst${Math.random()
    .toString(36)
    .replace(/[^a-z]/g, "")}`.slice(0, 14);

/** A customer from `source`, named after the tag. */
async function person(tag: string, who: string, source: string): Promise<string> {
  const [row] = await inTransaction((tx) =>
    tx
      .insert(customers)
      .values({ name: `${tag} ${who}`, email: `${tag}-${who}@people.test`, source })
      .returning({ id: customers.id })
  );
  return row.id;
}

async function directory(tag: string, pill: PeoplePill | null = null, only: PeopleFilter[] = []) {
  const { rows, total } = await listPeople(db, { text: tag, pill, only, page: 1, pageSize: 100 });
  return { ids: rows.map((r) => r.id).sort(), total };
}

async function pageOf(id: string) {
  const result = await getPersonPage(id);
  if (!("page" in result)) throw new Error(`${id} redirected to ${result.redirect}`);
  return result.page;
}

beforeAll(async () => {
  staff = await makeStaff();
  admin = sessionOf(staff.userId, ["admin"]);
});

beforeEach(() => {
  request.user = admin;
});

describe("Someone who is only on the mailing list", () => {
  it("is out of the Directory, and last and marked where staff look for a guest", async () => {
    const tag = newTag();
    const guest = await person(tag, "guest", "booking");
    const list = [
      await person(tag, "imported", "import:Boat show"),
      await person(tag, "joined", "news"),
      await person(tag, "added", "added"),
    ];

    const guestOnly = { ids: [guest], total: 1 };
    expect(await directory(tag)).toEqual(guestOnly);
    expect(await directory(tag, "guest")).toEqual(guestOnly);
    // The guest is found first though every list row was changed after them.
    const picker = await searchCustomers(db, tag, null);
    expect(picker.map((c) => c.listOnly)).toEqual([false, true, true, true]);
    expect(picker[0].id).toBe(guest);
    const bar = await searchPeople(db, tag, 2);
    expect(bar.map((p) => p.listOnly)).toEqual([false, true]);
    expect(bar[0].customerId).toBe(guest);

    const page = await pageOf(list[0]);
    expect(page).toMatchObject({ listOnly: true, roles: [] });
    expect((await pageOf(guest)).listOnly).toBe(false);
  });

  it("is an ordinary guest from their first lead", async () => {
    const tag = newTag();
    const id = await person(tag, "imported", "import:Boat show");
    expect((await directory(tag)).total).toBe(0);
    await inTransaction((tx) => tx.insert(inquiries).values({ customerId: id, source: "PHONE" }));
    expect(await directory(tag, "guest")).toEqual({ ids: [id], total: 1 });
    expect((await searchCustomers(db, tag, null)).map((c) => c.listOnly)).toEqual([false]);
    expect(await pageOf(id)).toMatchObject({ listOnly: false, roles: ["guest"] });
  });

  it("is an ordinary guest from their first trip, the same record", async () => {
    const boat = await makeBoat();
    const { customerEmail } = await makeQuotedTrip(staff.actor, boat.boatId);
    const [booked] = await inTransaction((tx) =>
      tx
        .update(customers)
        .set({ source: "news" })
        .where(eq(customers.email, customerEmail))
        .returning({ id: customers.id })
    );
    expect(await pageOf(booked.id)).toMatchObject({ listOnly: false, roles: ["guest"] });
  });

  it("isn't added twice by Add person, which says they were on the list", async () => {
    const tag = newTag();
    const id = await person(tag, "imported", "import:Boat show");
    expect(
      await addGuest({ name: "Robin", email: `${tag}-imported@people.test`, phone: "" })
    ).toEqual({ customerId: id, created: false, listOnly: true });
    const fresh = await addGuest({ name: "Dana", email: `${tag}-dana@people.test`, phone: "" });
    expect(fresh).toMatchObject({ created: true, listOnly: false });
  });
});

describe("A guest who turns out to be on the mailing list", () => {
  const OUT = new Date("2026-03-01T00:00:00Z");

  /** An address on the list that asked not to be emailed. */
  async function listed(email: string): Promise<string> {
    const [row] = await inTransaction((tx) =>
      tx
        .insert(customers)
        .values({ name: "sam", email, source: "import:Boat show", marketingUnsubscribedAt: OUT })
        .returning({ id: customers.id })
    );
    return row.id;
  }

  async function guestWith(row: Partial<typeof customers.$inferInsert>): Promise<string> {
    const [created] = await inTransaction((tx) =>
      tx
        .insert(customers)
        .values({ name: "Sam Reef", source: "booking", ...row })
        .returning({ id: customers.id })
    );
    return created.id;
  }

  /** One record now has the address, still unsubscribed, and its Activity says why. */
  async function expectJoined(guestId: string, listId: string, email: string) {
    const rows = await db.select().from(customers).where(eq(customers.email, email));
    expect(rows.map((r) => r.id)).toEqual([guestId]);
    expect(rows[0]).toMatchObject({ name: "Sam Reef", marketingUnsubscribedAt: OUT });
    expect(rows[0].resendSyncedAt).toBeNull();
    expect(await db.select().from(customers).where(eq(customers.id, listId))).toEqual([]);
    const story = await db.select().from(events).where(eq(events.customerId, guestId));
    expect(story.map((e) => e.type)).toContain(EVENT_TYPES.CUSTOMER_LIST_RECORD_JOINED);
  }

  it("becomes one record when staff type the address on a guest known by phone", async () => {
    const email = `${newTag()}@people.test`;
    const listId = await listed(email);
    const guestId = await guestWith({ phone: newPhone() });
    const typed = { customerId: guestId, patch: { email } };
    // Asked first: a slip of the keyboard must not take somebody else off the list.
    await expect(runUseCase(updateCustomerDetails, typed, staff.actor)).rejects.toThrow(
      "Not saved. sam is on the mailing list with that email."
    );
    const kept = await db.select().from(customers).where(eq(customers.email, email));
    expect(kept.map((r) => r.id)).toEqual([listId]);

    await runUseCase(updateCustomerDetails, { ...typed, samePersonAs: listId }, staff.actor);
    await expectJoined(guestId, listId, email);
  });

  it("becomes one record when staff book the guest by phone with it", async () => {
    const email = `${newTag()}@people.test`;
    const listId = await listed(email);
    const phone = newPhone();
    const guestId = await guestWith({ phone });
    const found = await runUseCase(
      findOrCreateCustomer,
      { name: "Sam Reef", email, phone, source: "staff" },
      staff.actor
    );
    expect(found).toEqual({ customerId: guestId, created: false, matchedBy: "PHONE" });
    await expectJoined(guestId, listId, email);
  });

  it("becomes one record when the guest confirms it as their login's email", async () => {
    const login = await makeGuest();
    const listId = await listed(login.email);
    const guestId = await guestWith({ email: `${newTag()}@people.test`, userId: login.userId });
    await runUseCase(linkCustomerToUser, { userId: login.userId }, systemActor("test"));
    await expectJoined(guestId, listId, login.email);
  });

  it("keeps the offers they were picked for on the list, however the two are joined", async () => {
    /** An offer for these people alone. Gives back who it's for now. */
    const offerFor = async (...picked: string[]) => {
      const code = newTag().toUpperCase();
      const row = { name: "For a few", code, percentBps: 1000, openTo: "PICKED" as const };
      const id = await inTransaction(async (tx) => {
        const [offer] = await tx
          .insert(offers)
          .values({ ...row, startsAt: new Date() })
          .returning({ id: offers.id });
        await tx
          .insert(offerGuests)
          .values(picked.map((customerId) => ({ offerId: offer.id, customerId })));
        return offer.id;
      });
      return async () => {
        const picks = await db.select().from(offerGuests).where(eq(offerGuests.offerId, id));
        return picks.map((p) => p.customerId).sort();
      };
    };
    // One will confirm the address as their login's, the other staff will say is the same person.
    const login = await makeGuest();
    const confirms = await guestWith({ email: `${newTag()}@people.test`, userId: login.userId });
    const confirmed = await listed(login.email);
    const email = `${newTag()}@people.test`;
    const byPhone = await guestWith({ phone: newPhone() });
    const typed = await listed(email);
    const offerForBoth = await offerFor(confirmed, typed);
    // Picked on both records already: still one pick.
    const pickedTwice = await offerFor(typed, byPhone);

    await runUseCase(linkCustomerToUser, { userId: login.userId }, systemActor("test"));
    await runUseCase(
      updateCustomerDetails,
      { customerId: byPhone, patch: { email }, samePersonAs: typed },
      staff.actor
    );
    expect(await offerForBoth()).toEqual([confirms, byPhone].sort());
    expect(await pickedTwice()).toEqual([byPhone]);
  });
});

describe("The Marketing email row", () => {
  it("is on with no yes on record, and Marketing email OK finds them", async () => {
    const tag = newTag();
    const guest = await person(tag, "guest", "booking");
    const page = await pageOf(guest);
    expect(page.customer).toMatchObject({ marketingWhyNot: null, marketingConsentAt: null });
    expect(page.can.unsubscribe).toBe(true);
    expect(await directory(tag, null, ["emailOk"])).toEqual({ ids: [guest], total: 1 });
  });

  it("takes them off when staff press Unsubscribe", async () => {
    const tag = newTag();
    const guest = await person(tag, "guest", "booking");
    await unsubscribePerson({ customerId: guest, from: "MARKETING_EMAIL" });
    const page = await pageOf(guest);
    expect(page.customer?.marketingWhyNot).toBe("UNSUBSCRIBED");
    expect(page.customer?.marketingUnsubscribedAt).toBeInstanceOf(Date);
    expect(await directory(tag, null, ["emailOk"])).toEqual({ ids: [], total: 0 });
    // Still a guest, and still in the Directory.
    expect((await directory(tag)).total).toBe(1);
  });

  it("says a broker's client gets none, and leaves Unsubscribe to the team", async () => {
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    expect((await pageOf(client.customerId)).customer).toMatchObject({
      marketingWhyNot: "BROKERS_CLIENT",
      broker: { name: broker.name },
    });
    request.user = sessionOf(broker.userId, ["broker"]);
    await expect(
      unsubscribePerson({ customerId: client.customerId, from: "MARKETING_EMAIL" })
    ).rejects.toThrow("Only the KOS team can do that.");
  });
});
