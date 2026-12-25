import { and, desc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  boats,
  busyTimes,
  customers,
  events,
  messages,
  ownerAccountMembers,
  ownerAccounts,
  tripBoats,
  tripLines,
  trips,
} from "@/database/schema";
import { ownerAnswerUrl, ownerLinkSeed } from "@/features/trips/owner-link";
import { requestToBook } from "@/features/trips/use-cases/request-to-book";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { BLOCK_KINDS } from "@/shared/domain/values";
import { localDate } from "@/shared/domain/local-time";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields, UserFacingError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  eventsOf,
  houseOwnerAccountId,
  makeBoat,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  outside,
  RATE,
  TOTAL_CENTS,
  tripWindow,
  unique,
  TICKED,
} from "./setup";

/**
 * The owner portal's doors (PORTALS 4, 9.7, 9.10–9.12), as a signed-in
 * person reaches them: the session and the request's cookies and headers are
 * stand-ins, everything below them is real.
 * - blockMyDates, updateMyBoatListing and the answer doors: only the owner's
 *   own boats and charters, managers too.
 * - What owners see of the guest (A2): the name, email, phone and trip price
 *   in the portal for Owners and Managers, on charters they're part of; the
 *   first name only on the answer link and the calendar of a boat's earlier
 *   owner.
 * - "Open as owner": admins only, the owner's portal as its Owner sees it,
 *   and every write refused, in a server action or out of one. Staff who
 *   see owners but not their money (trip:view-economics, payout:view) can't
 *   open it, and its cookie means nothing to them.
 * - An owner's team from the owner face: an Owner, or anyone on the KOS
 *   team, only with owner:members, each change logged on the owner; a KOS
 *   team login joins an owner only on an admin's invite. Taking someone out
 *   of the Owner role needs owner:members too. While nobody is in the Owner
 *   role the owner's contact gets its pay, so changing the contact or
 *   turning texts on then needs owner:members, and so does a new owner's
 *   contact; every contact change is logged. A new owner's Zelle is saved
 *   only with payout:view. Moving boats from the owner face needs
 *   owner:move-boats (admins and super admins).
 * - "Problem with this charter? Tell KOS": an event on the trip's timeline
 *   and a team alert, from the portal or the answer link.
 * - Earnings' statement download: the 1st's statement, one owner, a month
 *   that's over.
 * - The insurance policy: a signed link, for admins and the owner's people.
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  cookies: new Map<string, string>(),
  headers: new Headers(),
  /**
   * Statements the signed-in person is treated as not holding: a staff role that has the
   * rest of an admin's (until such roles exist, this is how a door is tested against one).
   */
  withheld: {} as Record<string, string[]>,
}));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  type Asked = Parameters<typeof rolesCan>[1];
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  const allowed = (user: SessionUser, asked: Asked) =>
    rolesCan(user.roles, asked) &&
    !Object.entries(asked).some(([key, actions]) =>
      (actions as string[]).some((a) => request.withheld[key]?.includes(a))
    );
  return {
    assertSignedIn: async () => me(),
    assertCan: async (asked: Asked) => {
      const user = me();
      if (!allowed(user, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Asked) => allowed(user, asked),
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = request.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string, o?: { maxAge?: number }) => {
      if (o?.maxAge === 0) request.cookies.delete(name);
      else request.cookies.set(name, value);
    },
  }),
  headers: async () => request.headers,
}));

// The policy's signed link: ImageKit's signing is theirs; the path and who may have it are ours.
vi.mock("@/shared/lib/services/imagekit-server", () => ({
  getImageKit: () => ({
    options: { urlEndpoint: "https://ik.imagekit.io/kos" },
    url: (o: { path: string; signed: boolean; expireSeconds: number }) =>
      `https://ik.imagekit.io/kos${o.path}?ik-s=signed&ik-t=${o.expireSeconds}`,
  }),
}));

const ownerDoor = await import("@/features/owner-dashboard/owner.data");
const access = await import("@/features/owner-accounts/owner-access");
const ownersData = await import("@/features/owner-accounts/owner-accounts.data");
const { answerByLink: answerByLinkDoor, getOwnerAnswerPage } = await import(
  "@/features/trips/owner-answer.data"
);
const { insuranceDocumentLink } = await import("@/features/media/insurance-document.data");
const { ownerMonthStatement, statementRows } = await import("@/features/jobs/jobs/statement-rows");

function sessionUser(id: string, o: { admin?: boolean; owner?: boolean } = {}): SessionUser {
  return {
    id,
    email: `${id}@kos.test`,
    name: o.admin ? "Ana Admin" : "Rob Hale",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles: o.admin ? ["admin"] : ["customer"],
    isStaff: Boolean(o.admin),
    isAdmin: Boolean(o.admin),
    isSuperAdmin: false,
    isBroker: false,
    isOwner: Boolean(o.owner),
    isCaptain: false,
    isCrew: false,
  };
}

/** A person in the owner account, with that role. */
async function member(
  ownerAccountId: string,
  role: "OWNER" | "MANAGER" = "OWNER"
): Promise<SessionUser> {
  const person = await makeGuest();
  await inTransaction((tx) =>
    tx.insert(ownerAccountMembers).values({ ownerAccountId, userId: person.userId, role })
  );
  return sessionUser(person.userId, { owner: true });
}

/** A fresh request: who's signed in, and nothing else carried over. */
function signIn(user: SessionUser | null) {
  request.user = user;
  request.cookies.clear();
  request.headers = new Headers();
  request.withheld = {};
}

/** The request is a server action (what every portal write is). */
function inServerAction() {
  request.headers = new Headers({ "next-action": "abc123" });
}

async function denied(work: Promise<unknown>, status?: number): Promise<AccessDenied> {
  const error = await work.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(AccessDenied);
  if (status) expect((error as AccessDenied).status).toBe(status);
  return error as AccessDenied;
}

async function blocksOn(boatId: string) {
  return db
    .select()
    .from(busyTimes)
    .where(and(eq(busyTimes.boatId, boatId), inArray(busyTimes.kind, [...BLOCK_KINDS])));
}

/** An owner's boat, with an Owner and a Manager in the account. */
let mine: { ownerAccountId: string; boatId: string; owner: SessionUser; manager: SessionUser };
/** Someone else's boat and their Owner. */
let theirs: { ownerAccountId: string; boatId: string; owner: SessionUser };
let staff: Awaited<ReturnType<typeof makeStaff>>;
let admin: SessionUser;
const savedAlertEmail = process.env.ADMIN_ALERT_EMAIL;

beforeAll(async () => {
  process.env.ADMIN_ALERT_EMAIL = "alerts@kos.test";
  const a = await makeOwner();
  const b = await makeOwner();
  mine = {
    ownerAccountId: a.ownerAccountId,
    boatId: (await makeBoat({ ownerAccountId: a.ownerAccountId })).boatId,
    owner: await member(a.ownerAccountId),
    manager: await member(a.ownerAccountId, "MANAGER"),
  };
  theirs = {
    ownerAccountId: b.ownerAccountId,
    boatId: (await makeBoat({ ownerAccountId: b.ownerAccountId })).boatId,
    owner: await member(b.ownerAccountId),
  };
  staff = await makeStaff();
  admin = sessionUser(staff.userId, { admin: true });
});

afterAll(() => {
  if (savedAlertEmail === undefined) delete process.env.ADMIN_ALERT_EMAIL;
  else process.env.ADMIN_ALERT_EMAIL = savedAlertEmail;
});

describe("blockMyDates", () => {
  it("blocks dates on the owner's own boat, for Owners and Managers alike", async () => {
    const { startsAt, endsAt } = tripWindow(40, 8);
    signIn(mine.owner);
    const { blockId } = await ownerDoor.blockMyDates({
      boatId: mine.boatId,
      kind: "OWNER_USE",
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      note: "Family weekend",
    });
    const later = tripWindow(41, 8);
    signIn(mine.manager);
    await ownerDoor.blockMyDates({
      boatId: mine.boatId,
      kind: "MAINTENANCE",
      startsAt: later.startsAt.toISOString(),
      endsAt: later.endsAt.toISOString(),
    });
    const rows = await blocksOn(mine.boatId);
    expect(rows.find((r) => r.id === blockId)).toMatchObject({
      note: "Family weekend",
      kind: "OWNER_USE",
    });
    expect(rows).toHaveLength(2);
  });

  it("refuses another owner's boat as not found, and a bad block before it reaches the calendar", async () => {
    const { startsAt, endsAt } = tripWindow(42, 8);
    signIn(theirs.owner);
    await denied(
      ownerDoor.blockMyDates({
        boatId: mine.boatId,
        kind: "BLOCK",
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      }),
      404
    );
    await expect(
      ownerDoor.blockMyDates({
        boatId: theirs.boatId,
        kind: "BLOCK",
        startsAt: endsAt,
        endsAt: startsAt,
      })
    ).rejects.toBeInstanceOf(InvalidFields);
    signIn(null);
    await denied(
      ownerDoor.blockMyDates({ boatId: mine.boatId, kind: "BLOCK", startsAt, endsAt }),
      401
    );
    expect(await blocksOn(theirs.boatId)).toHaveLength(0);
  });
});

describe("updateMyBoatListing", () => {
  it("saves the listing live on the owner's boat, the policy's end as the end of the boat's day", async () => {
    signIn(mine.manager);
    const result = await ownerDoor.updateMyBoatListing(mine.boatId, {
      description: "A 55-footer with a flybridge.",
      insuranceExpiry: "2027-03-31",
    });
    expect(result).toEqual({ changed: true });
    const [row] = await db.select().from(boats).where(eq(boats.id, mine.boatId));
    expect(row.description).toBe("A 55-footer with a flybridge.");
    // Miami: 23:59:59.999 on Mar 31 is 03:59:59.999 UTC on Apr 1 (EDT).
    expect(row.insuranceExpiry?.toISOString()).toMatch(/^2027-04-01T03:59:59/);
  });

  it("refuses another owner's boat, and fields the Listing tab doesn't have", async () => {
    signIn(theirs.owner);
    await denied(ownerDoor.updateMyBoatListing(mine.boatId, { description: "Mine now" }), 404);
    signIn(mine.owner);
    await expect(
      ownerDoor.updateMyBoatListing(mine.boatId, { active: false })
    ).rejects.toBeInstanceOf(InvalidFields);
    const [row] = await db.select().from(boats).where(eq(boats.id, mine.boatId));
    expect(row.description).not.toBe("Mine now");
    expect(row.active).toBe(true);
  });
});

/** A website Request to book on an Ask boat: the owner is asked at once. */
async function askedRequest(boatId: string, days: number) {
  const guest = await makeGuest();
  const made = await runUseCase(
    requestToBook,
    {
      boat: { boatId, ...tripWindow(days), guestCount: 6 },
      addOns: [],
      expectedTotalCents: TOTAL_CENTS,
      terms: TICKED,
    },
    guest.actor
  );
  const [tb] = await db.select().from(tripBoats).where(eq(tripBoats.tripId, made.tripId));
  const seed = ownerLinkSeed(tb);
  if (!seed) throw new Error("No ask went out");
  return { tripId: made.tripId, tripBoatId: tb.id, token: ownerAnswerUrl(seed).split("/o/")[1] };
}

describe("the answer doors", () => {
  it("lists the ask on Waiting on you, and takes a yes from the portal", async () => {
    const ask = await askedRequest(mine.boatId, 50);
    signIn(mine.manager);
    expect((await ownerDoor.getMyRequests()).map((r) => r.tripBoatId)).toContain(ask.tripBoatId);
    expect((await ownerDoor.getMyCharterView(ask.tripBoatId)).tripBoatId).toBe(ask.tripBoatId);
    expect(
      await ownerDoor.answerMyRequest({ tripBoatId: ask.tripBoatId, answer: "YES" })
    ).toMatchObject({
      outcome: "YES",
    });
    const [tb] = await db.select().from(tripBoats).where(eq(tripBoats.id, ask.tripBoatId));
    expect(tb.ownerConfirmedAt).toBeInstanceOf(Date);
    expect(tb.ownerAnsweredVia).toBe("PORTAL");
    expect(tb.ownerConfirmedByUserId).toBe(mine.manager.id);
    expect(
      await ownerDoor.answerMyRequest({ tripBoatId: ask.tripBoatId, answer: "YES" })
    ).toMatchObject({
      outcome: "ALREADY",
    });
  });

  it("keeps another owner's charter not found, and takes a no by the link", async () => {
    const ask = await askedRequest(mine.boatId, 51);
    signIn(theirs.owner);
    await denied(ownerDoor.getMyCharterView(ask.tripBoatId), 404);
    await denied(ownerDoor.answerMyRequest({ tripBoatId: ask.tripBoatId, answer: "YES" }), 404);
    expect((await ownerDoor.getMyRequests()).map((r) => r.tripBoatId)).not.toContain(
      ask.tripBoatId
    );

    // The link needs no session: the token is the key.
    signIn(null);
    expect((await getOwnerAnswerPage(ask.token)).tripBoatId).toBe(ask.tripBoatId);
    expect(
      await answerByLinkDoor(ask.token, { answer: "NO", reason: "MAINTENANCE", blockDates: false })
    ).toMatchObject({ outcome: "NO" });
    await denied(getOwnerAnswerPage(`${ask.token}x`), 404);
    await expect(answerByLinkDoor(ask.token, { answer: "MAYBE" })).rejects.toBeInstanceOf(
      InvalidFields
    );
  });
});

/** The trip's guest, with a phone on file, and what KOS charges for the trip. */
async function guestAndPrice(tripId: string) {
  const [trip] = await db
    .select({ customerId: trips.customerId })
    .from(trips)
    .where(eq(trips.id, tripId));
  await inTransaction((tx) =>
    tx.update(customers).set({ phone: "+13055550142" }).where(eq(customers.id, trip.customerId))
  );
  const [guest] = await db.select().from(customers).where(eq(customers.id, trip.customerId));
  const lines = await db
    .select({ amountCents: tripLines.amountCents })
    .from(tripLines)
    .where(eq(tripLines.tripId, tripId));
  return { guest, priceCents: lines.reduce((sum, l) => sum + l.amountCents, 0) };
}

describe("what owners see of the guest (A2)", () => {
  it("shows Owners and Managers the guest's name, email and phone and the trip price; the link the first name only", async () => {
    const ask = await askedRequest(mine.boatId, 90);
    const { guest, priceCents } = await guestAndPrice(ask.tripId);
    expect(priceCents).toBeGreaterThan(RATE.guestPriceCents);
    const [tb] = await db.select().from(tripBoats).where(eq(tripBoats.id, ask.tripBoatId));

    signIn(mine.owner);
    const asOwner = await ownerDoor.getMyCharterView(ask.tripBoatId);
    expect(asOwner.guest).toEqual({ name: guest.name, email: guest.email, phone: "+13055550142" });
    expect(asOwner.guestPriceCents).toBe(priceCents);
    expect(asOwner.payCents).toBe(tb.ownerPayCents);

    // A Manager: the same guest and price, and no owner pay.
    signIn(mine.manager);
    const card = (await ownerDoor.getMyRequests()).find((r) => r.tripBoatId === ask.tripBoatId);
    expect(card?.guest).toEqual(asOwner.guest);
    expect(card?.guestPriceCents).toBe(priceCents);
    expect(card?.payCents).toBeNull();
    expect((await ownerDoor.getMyCharters()).find((c) => c.id === ask.tripBoatId)?.guestName).toBe(
      guest.name
    );

    // The link works without signing in and can be forwarded: the first name only.
    signIn(null);
    const link = await getOwnerAnswerPage(ask.token);
    expect(link.guest).toEqual({ name: guest.name.split(" ")[0], email: null, phone: null });
    expect(link.guestPriceCents).toBeNull();
    expect(link.payCents).toBeNull();
    expect(JSON.stringify(link)).not.toContain(guest.email!);
    expect(JSON.stringify(link)).not.toContain("5550142");
  });

  it("keeps the contact and price for charters the owner is part of", async () => {
    const quoted = await makeQuotedTrip(staff.actor, mine.boatId, { window: tripWindow(91) });
    // Never asked and never answered: not the owner's charter yet.
    await inTransaction((tx) =>
      tx
        .update(tripBoats)
        .set({
          ownerAskedAt: null,
          ownerAnswerDueAt: null,
          ownerConfirmedAt: null,
          ownerConfirmedByUserId: null,
          ownerAnsweredVia: null,
        })
        .where(eq(tripBoats.id, quoted.tripBoatId))
    );
    signIn(mine.owner);
    const view = await ownerDoor.getMyCharterView(quoted.tripBoatId);
    expect(view.guest).toEqual({ name: "Test", email: null, phone: null });
    expect(view.guestPriceCents).toBeNull();
    expect((await ownerDoor.getMyCharters()).map((c) => c.id)).not.toContain(quoted.tripBoatId);
    const month = localDate(tripWindow(91).startsAt, "America/New_York");
    const hold = (await ownerDoor.getMyBoatMonth(mine.boatId, month)).items.find(
      (i) => i.id === quoted.tripBoatId
    );
    expect(hold?.tripId).toBe(quoted.tripId);
    expect(hold?.guestName).toBeNull();
  });

  it("names the guest on the owner's calendar, never on a charter of the boat's earlier owner", async () => {
    const ask = await askedRequest(mine.boatId, 92);
    const { guest } = await guestAndPrice(ask.tripId);
    signIn(mine.manager);
    const month = localDate(tripWindow(92).startsAt, "America/New_York");
    const items = (await ownerDoor.getMyBoatMonth(mine.boatId, month)).items;
    expect(items.find((i) => i.id === ask.tripBoatId)?.guestName).toBe(guest.name);

    // A boat whose charter was asked of its earlier owner, then moved to this one.
    const moved = await makeBoat({ ownerAccountId: theirs.ownerAccountId });
    const earlier = await askedRequest(moved.boatId, 93);
    await inTransaction((tx) =>
      tx
        .update(boats)
        .set({ ownerAccountId: mine.ownerAccountId })
        .where(eq(boats.id, moved.boatId))
    );
    const movedMonth = localDate(tripWindow(93).startsAt, "America/New_York");
    const theirCharter = (await ownerDoor.getMyBoatMonth(moved.boatId, movedMonth)).items.find(
      (i) => i.id === earlier.tripBoatId
    );
    expect(theirCharter?.tripId).toBe(earlier.tripId);
    expect(theirCharter?.guestName).toBeNull();
    await denied(ownerDoor.getMyCharterView(earlier.tripBoatId), 404);
  });
});

describe("Open as owner (PORTALS 9.7)", () => {
  it("is for admins only, never KOS fleet", async () => {
    signIn(mine.owner);
    await denied(access.startOwnerView(theirs.ownerAccountId), 403);
    signIn(admin);
    await denied(access.startOwnerView(await houseOwnerAccountId()), 404);
    await denied(access.startOwnerView("not-an-id"), 404);
  });

  it("shows the owner's portal as its Owner sees it, and refuses every write", async () => {
    signIn(admin);
    await ownerDoor.openAsOwner(mine.ownerAccountId);
    expect(request.cookies.get(access.OWNER_VIEW_COOKIE)).toBe(mine.ownerAccountId);

    // Reading: the Owner's view, money included.
    expect(await ownerDoor.getMyOwnerView()).toMatchObject({
      accountId: mine.ownerAccountId,
      role: "OWNER",
      canSeeMoney: true,
      viewOnly: true,
    });
    expect((await ownerDoor.getMyBoats()).map((b) => b.id)).toContain(mine.boatId);
    expect(await access.isViewingAsOwner()).toBe(true);

    // Writing, out of a server action: the actor refuses.
    const { startsAt, endsAt } = tripWindow(60, 8);
    const block = { boatId: mine.boatId, kind: "BLOCK", startsAt, endsAt };
    await expect(ownerDoor.blockMyDates(block)).rejects.toBeInstanceOf(access.ReadOnlyView);
    await expect(
      ownerDoor.updateMyBoatListing(mine.boatId, { description: "Admin was here" })
    ).rejects.toBeInstanceOf(access.ReadOnlyView);
    await expect(
      ownerDoor.setMyNetRates({
        boatId: mine.boatId,
        rates: [{ unit: "HOUR", quantity: 4, ownerNetCents: 1 }],
      })
    ).rejects.toBeInstanceOf(access.ReadOnlyView);

    // In a server action (every portal write), even a read is refused.
    inServerAction();
    await expect(ownerDoor.getMyBoats()).rejects.toBeInstanceOf(access.ReadOnlyView);
    await expect(ownerDoor.blockMyDates(block)).rejects.toBeInstanceOf(access.ReadOnlyView);
    request.headers = new Headers({ "content-type": "multipart/form-data; boundary=x" });
    await expect(ownerDoor.blockMyDates(block)).rejects.toBeInstanceOf(access.ReadOnlyView);

    const [row] = await db.select().from(boats).where(eq(boats.id, mine.boatId));
    expect(row.description).not.toBe("Admin was here");
    expect(
      (await blocksOn(mine.boatId)).some((b) => b.startsAt.getTime() === startsAt.getTime())
    ).toBe(false);

    // Back to admin ends it, and says where to go.
    request.headers = new Headers();
    expect(await ownerDoor.exitOwnerView()).toBe(`/admin/directory/owners/${mine.ownerAccountId}`);
    expect(request.cookies.has(access.OWNER_VIEW_COOKIE)).toBe(false);
    await denied(ownerDoor.getMyOwnerView(), 403);
  });

  it("means nothing to anyone but an admin", async () => {
    signIn(theirs.owner);
    request.cookies.set(access.OWNER_VIEW_COOKIE, mine.ownerAccountId);
    expect(await ownerDoor.getMyOwnerView()).toMatchObject({
      accountId: theirs.ownerAccountId,
      viewOnly: false,
    });
    expect(await access.isViewingAsOwner()).toBe(false);
  });

  it("needs the money permissions: refused at the start, and its cookie means nothing", async () => {
    const moneyRules: Record<string, string[]>[] = [
      { trip: ["view-economics"] },
      { payout: ["view"] },
    ];
    for (const withheld of moneyRules) {
      signIn(admin);
      request.withheld = withheld;
      await denied(ownerDoor.openAsOwner(mine.ownerAccountId), 403);
      expect(request.cookies.has(access.OWNER_VIEW_COOKIE)).toBe(false);

      // A cookie from before (or set by hand) opens nothing: the reader checks too.
      request.cookies.set(access.OWNER_VIEW_COOKIE, mine.ownerAccountId);
      expect(await access.isViewingAsOwner()).toBe(false);
      await denied(ownerDoor.getMyOwnerView(), 403);
      await denied(ownerDoor.getMyStatement("2024-01"), 403);
    }
  });
});

describe("An owner's team and boats from the owner face (staff roles spec 2, 5)", () => {
  /** The newest owner.invite email's token for this address. */
  async function inviteToken(email: string): Promise<string> {
    const [mail] = await db
      .select({ data: messages.data })
      .from(messages)
      .where(and(eq(messages.toAddress, email), eq(messages.template, "owner.invite")))
      .orderBy(desc(messages.createdAt))
      .limit(1);
    const acceptUrl =
      (mail?.data as { payload?: { acceptUrl?: string } } | undefined)?.payload?.acceptUrl ?? "";
    const token = /\/owner-invite\/([A-Za-z0-9_-]+)$/.exec(acceptUrl)?.[1];
    if (!token) throw new Error(`no invite email to ${email}`);
    return token;
  }

  async function teamLines(ownerAccountId: string, type: string) {
    return db
      .select({
        summary: events.summary,
        actorUserId: events.actorUserId,
        before: events.before,
        after: events.after,
      })
      .from(events)
      .where(and(eq(events.ownerAccountId, ownerAccountId), eq(events.type, type)));
  }

  async function membership(ownerAccountId: string, userId: string) {
    const [row] = await db
      .select({ id: ownerAccountMembers.id, role: ownerAccountMembers.role })
      .from(ownerAccountMembers)
      .where(
        and(
          eq(ownerAccountMembers.ownerAccountId, ownerAccountId),
          eq(ownerAccountMembers.userId, userId)
        )
      );
    return row ?? null;
  }

  it("needs owner:members to invite anyone to an owner, and logs each invite", async () => {
    const { ownerAccountId } = await makeOwner();
    const asOwner = `${unique("as-owner")}@owners.test`;
    const outsider = `${unique("manager")}@owners.test`;

    signIn(admin);
    request.withheld = { owner: ["members"] };
    await denied(ownersData.inviteToOwner(ownerAccountId, { email: asOwner, role: "OWNER" }), 403);
    // staff.email is a login that opens the admin portal.
    await denied(
      ownersData.inviteToOwner(ownerAccountId, { email: staff.email, role: "MANAGER" }),
      403
    );
    // A Manager from outside the team too: who is on an owner's team is OWNER_TEAM's
    // (Operations' owner:edit is the owner's contact details).
    await denied(
      ownersData.inviteToOwner(ownerAccountId, { email: outsider, role: "MANAGER" }),
      403
    );

    signIn(admin);
    await ownersData.inviteToOwner(ownerAccountId, { email: outsider, role: "MANAGER" });
    await ownersData.inviteToOwner(ownerAccountId, { email: asOwner, role: "OWNER" });

    const lines = await teamLines(ownerAccountId, EVENT_TYPES.OWNER_MEMBER_INVITED);
    expect(lines.map((l) => l.summary).sort()).toEqual(
      [`Invited ${outsider} as Manager`, `Invited ${asOwner} as Owner`].sort()
    );
    expect(lines.every((l) => l.actorUserId === admin.id)).toBe(true);
  });

  it("needs owner:members to make a member an Owner, and logs the change", async () => {
    const { ownerAccountId } = await makeOwner();
    const person = await member(ownerAccountId, "MANAGER");
    const row = (await membership(ownerAccountId, person.id))!;

    signIn(admin);
    request.withheld = { owner: ["members"] };
    await denied(ownersData.setOwnerMemberRole(ownerAccountId, row.id, "OWNER"), 403);
    expect((await membership(ownerAccountId, person.id))?.role).toBe("MANAGER");

    signIn(admin);
    await ownersData.setOwnerMemberRole(ownerAccountId, row.id, "OWNER");
    expect((await membership(ownerAccountId, person.id))?.role).toBe("OWNER");
    const [line, ...more] = await teamLines(ownerAccountId, EVENT_TYPES.OWNER_MEMBER_ROLE_CHANGED);
    expect(more).toEqual([]);
    expect(line).toMatchObject({
      actorUserId: admin.id,
      before: { role: "MANAGER" },
      after: { role: "OWNER" },
    });
    expect(line.summary).toMatch(/ changed from Manager to Owner$/);
  });

  it("lets a KOS team login join an owner only on an admin's invite, and logs the join", async () => {
    // An Owner's own invite from the portal, to a staff login without owner:members: refused.
    const ops = await makeStaff();
    const opsSession = sessionUser(ops.userId, { admin: true });
    signIn(mine.owner);
    await ownersData.inviteToMyOwner({ email: opsSession.email, role: "MANAGER" });
    const fromOwner = await inviteToken(opsSession.email);
    signIn(opsSession);
    request.withheld = { owner: ["members"] };
    await denied(ownersData.acceptOwnerInvite(fromOwner), 403);
    expect(await membership(mine.ownerAccountId, ops.userId)).toBeNull();

    // An admin's invite from the owner face lets them in, and the join is on the owner's timeline.
    const { ownerAccountId } = await makeOwner();
    signIn(admin);
    await ownersData.inviteToOwner(ownerAccountId, { email: opsSession.email, role: "MANAGER" });
    const fromAdmin = await inviteToken(opsSession.email);
    signIn(opsSession);
    request.withheld = { owner: ["members"] };
    await ownersData.acceptOwnerInvite(fromAdmin);
    expect((await membership(ownerAccountId, ops.userId))?.role).toBe("MANAGER");
    const [joined] = await teamLines(ownerAccountId, EVENT_TYPES.OWNER_MEMBER_JOINED);
    expect(joined).toMatchObject({ actorUserId: ops.userId });
    expect(joined.summary).toMatch(/\(a KOS team login\) joined as Manager$/);
  });

  it("needs owner:members to take someone out of the Owner role, and logs it", async () => {
    const { ownerAccountId } = await makeOwner();
    const first = await member(ownerAccountId, "OWNER");
    const second = await member(ownerAccountId, "OWNER");
    const manager = await member(ownerAccountId, "MANAGER");
    const rowOf = async (person: SessionUser) => (await membership(ownerAccountId, person.id))!;

    signIn(admin);
    request.withheld = { owner: ["members"] };
    await denied(
      ownersData.setOwnerMemberRole(ownerAccountId, (await rowOf(second)).id, "MANAGER"),
      403
    );
    await denied(ownersData.removeOwnerMember(ownerAccountId, (await rowOf(first)).id), 403);
    expect((await rowOf(first)).role).toBe("OWNER");
    expect((await rowOf(second)).role).toBe("OWNER");
    // A Manager too: taking anyone out is OWNER_TEAM's.
    await denied(ownersData.removeOwnerMember(ownerAccountId, (await rowOf(manager)).id), 403);
    expect((await rowOf(manager)).role).toBe("MANAGER");

    signIn(admin);
    await ownersData.removeOwnerMember(ownerAccountId, (await rowOf(manager)).id);
    expect(await membership(ownerAccountId, manager.id)).toBeNull();
    await ownersData.setOwnerMemberRole(ownerAccountId, (await rowOf(second)).id, "MANAGER");
    await ownersData.removeOwnerMember(ownerAccountId, (await rowOf(first)).id);
    expect(await membership(ownerAccountId, first.id)).toBeNull();

    const removed = await teamLines(ownerAccountId, EVENT_TYPES.OWNER_MEMBER_REMOVED);
    expect(removed.map((l) => l.before)).toEqual(
      expect.arrayContaining([{ role: "MANAGER" }, { role: "OWNER" }])
    );
    expect(removed).toHaveLength(2);
    expect(removed.every((l) => l.actorUserId === admin.id)).toBe(true);
    const [demoted] = await teamLines(ownerAccountId, EVENT_TYPES.OWNER_MEMBER_ROLE_CHANGED);
    expect(demoted).toMatchObject({ before: { role: "OWNER" }, after: { role: "MANAGER" } });
  });

  it("while nobody is in the Owner role, changing the contact or turning texts on needs owner:members", async () => {
    const { ownerAccountId } = await makeOwner();
    const [{ name }] = await db
      .select({ name: ownerAccounts.name })
      .from(ownerAccounts)
      .where(eq(ownerAccounts.id, ownerAccountId));
    const details = (over: Record<string, unknown>) => ({
      name,
      kind: "INDIVIDUAL",
      contactEmail: null,
      contactPhone: null,
      ...over,
    });
    const stored = async () =>
      (
        await db
          .select({
            contactEmail: ownerAccounts.contactEmail,
            contactPhone: ownerAccounts.contactPhone,
            smsConsentAt: ownerAccounts.smsConsentAt,
          })
          .from(ownerAccounts)
          .where(eq(ownerAccounts.id, ownerAccountId))
      )[0];

    // The contact gets the owner's pay: staff without owner:members can't point it anywhere.
    signIn(admin);
    request.withheld = { owner: ["members"] };
    await denied(
      ownersData.updateOwnerAccount(ownerAccountId, details({ contactEmail: "ops@kos.test" })),
      403
    );
    await denied(
      ownersData.updateOwnerAccount(ownerAccountId, details({ contactPhone: "305-555-0100" })),
      403
    );
    await denied(ownersData.setOwnerTextsAgreed(ownerAccountId, { agreed: true }), 403);
    expect(await stored()).toEqual({ contactEmail: null, contactPhone: null, smsConsentAt: null });
    // Everything else stays owner:edit's: the contact sent as stored isn't a change.
    await ownersData.updateOwnerAccount(ownerAccountId, details({ adminNotes: "Prefers calls" }));

    signIn(admin);
    await ownersData.updateOwnerAccount(
      ownerAccountId,
      details({ contactEmail: "sam@bayview.test" })
    );

    // Once someone is in the Owner role, the contact reads like a Manager's: owner:edit's.
    await member(ownerAccountId, "OWNER");
    signIn(admin);
    request.withheld = { owner: ["members"] };
    await ownersData.updateOwnerAccount(
      ownerAccountId,
      details({ contactEmail: "office@bayview.test", contactPhone: "305-555-0100" })
    );
    await ownersData.setOwnerTextsAgreed(ownerAccountId, { agreed: true });
    expect(await stored()).toMatchObject({
      contactEmail: "office@bayview.test",
      contactPhone: "305-555-0100",
    });
    expect((await stored()).smsConsentAt).not.toBeNull();

    const lines = await teamLines(ownerAccountId, EVENT_TYPES.OWNER_CONTACT_CHANGED);
    expect(lines.map((l) => l.summary).sort()).toEqual(
      [
        "Contact email added: sam@bayview.test",
        "Contact email changed from sam@bayview.test to office@bayview.test",
        "Contact phone added: 305-555-0100",
      ].sort()
    );
    expect(lines.every((l) => l.actorUserId === admin.id)).toBe(true);
  });

  it("a new owner's contact needs owner:members, and their Zelle payout:view", async () => {
    const zelleAndContact = async (ownerAccountId: string) =>
      (
        await db
          .select({
            zelleContact: ownerAccounts.zelleContact,
            contactEmail: ownerAccounts.contactEmail,
          })
          .from(ownerAccounts)
          .where(eq(ownerAccounts.id, ownerAccountId))
      )[0];

    // New owner: with a contact, owner:members; without one, owner:edit.
    signIn(admin);
    request.withheld = { owner: ["members"] };
    const refused = `Owner ${unique("new-contact")}`;
    await denied(
      ownersData.createOwnerAccount({
        name: refused,
        kind: "INDIVIDUAL",
        contactEmail: "ops@kos.test",
      }),
      403
    );
    expect(await db.select().from(ownerAccounts).where(eq(ownerAccounts.name, refused))).toEqual(
      []
    );
    await ownersData.createOwnerAccount({ name: refused, kind: "INDIVIDUAL" });

    // Without payout:view the Zelle typed is left out; the contact is saved and logged.
    signIn(admin);
    request.withheld = { payout: ["view"] };
    const made = await ownersData.createOwnerAccount({
      name: `Owner ${unique("new-zelle")}`,
      kind: "INDIVIDUAL",
      contactEmail: "sam@bayview.test",
      zelleContact: "sam@zelle.test",
    });
    expect(await zelleAndContact(made.ownerAccountId)).toEqual({
      zelleContact: null,
      contactEmail: "sam@bayview.test",
    });
    expect(
      (await teamLines(made.ownerAccountId, EVENT_TYPES.OWNER_CONTACT_CHANGED)).map(
        (l) => l.summary
      )
    ).toEqual(["Contact email added: sam@bayview.test"]);

    // The Set owner sheet's new owner: the same two rules.
    const { ownerAccountId: from } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId: from });
    const sheet = (name: string) => ({
      boatId,
      ownerAccountId: null,
      name,
      kind: "INDIVIDUAL",
      contactEmail: "sam@bayview.test",
      paidBy: "ZELLE",
      zelleContact: "sam@zelle.test",
      mode: "sale",
    });
    signIn(admin);
    request.withheld = { owner: ["members"] };
    await denied(ownersData.setBoatOwner(sheet(`Owner ${unique("set-refused")}`)), 403);
    expect(
      (await db.select({ o: boats.ownerAccountId }).from(boats).where(eq(boats.id, boatId)))[0].o
    ).toBe(from);

    signIn(admin);
    request.withheld = { payout: ["view"] };
    const out = await ownersData.setBoatOwner(sheet(`Owner ${unique("set-zelle")}`));
    expect(await zelleAndContact(out.ownerAccountId)).toEqual({
      zelleContact: null,
      contactEmail: "sam@bayview.test",
    });
  });

  it("moves boats between owners with owner:move-boats: an admin's, as today", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const { ownerAccountId: to } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId: from });
    const ownerOf = async () =>
      (await db.select({ o: boats.ownerAccountId }).from(boats).where(eq(boats.id, boatId)))[0].o;

    signIn(admin);
    request.withheld = { owner: ["move-boats"] };
    await denied(ownersData.moveBoatsToOwner(to, { boatIds: [boatId], mode: "sale" }), 403);
    expect(await ownerOf()).toBe(from);

    signIn(admin);
    expect(await ownersData.moveBoatsToOwner(to, { boatIds: [boatId], mode: "sale" })).toEqual({
      movedTrips: 0,
    });
    expect(await ownerOf()).toBe(to);
  });
});

describe("Problem with this charter? Tell KOS", () => {
  it("logs the owner's words on the trip and alerts the team", async () => {
    const trip = await makeQuotedTrip(staff.actor, mine.boatId, { window: tripWindow(70) });
    signIn(mine.manager);
    const { eventId } = await ownerDoor.reportCharterProblem({
      tripBoatId: trip.tripBoatId,
      message: "  The swim ladder is broken.  ",
    });
    const [event] = await eventsOf(trip.tripId, EVENT_TYPES.OWNER_REPORTED_PROBLEM);
    expect(event).toMatchObject({
      id: eventId,
      tripBoatId: trip.tripBoatId,
      content: "The swim ladder is broken.",
      actorKind: "OWNER",
    });
    expect(event.summary).toMatch(/ reported a problem$/);
    // To the trip's assigned person and ADMIN_ALERT_EMAIL, once each.
    const alerts = (await messagesKeyed("team:owner_problem:")).filter(
      (m) => m.tripId === trip.tripId
    );
    expect(alerts.map((m) => m.toAddress).sort()).toEqual(["alerts@kos.test", staff.email].sort());
    expect(
      alerts.every(
        (m) => m.template === "team.alert" && / reported a problem · KOS-/.test(m.subject ?? "")
      )
    ).toBe(true);
    const sent = outside.emails.find((e) => / reported a problem · KOS-/.test(e.subject));
    expect(sent?.text).toContain("The swim ladder is broken.");
    expect(sent?.text).toContain(`/admin/trips/${trip.tripId}`);
  });

  it("refuses another owner's charter, an empty note, and the read-only view", async () => {
    const trip = await makeQuotedTrip(staff.actor, mine.boatId, { window: tripWindow(71) });
    signIn(theirs.owner);
    await denied(
      ownerDoor.reportCharterProblem({ tripBoatId: trip.tripBoatId, message: "Hello" }),
      404
    );
    signIn(mine.owner);
    await expect(
      ownerDoor.reportCharterProblem({ tripBoatId: trip.tripBoatId, message: "   " })
    ).rejects.toBeInstanceOf(InvalidFields);
    signIn(admin);
    request.cookies.set(access.OWNER_VIEW_COOKIE, mine.ownerAccountId);
    await expect(
      ownerDoor.reportCharterProblem({ tripBoatId: trip.tripBoatId, message: "Hello" })
    ).rejects.toBeInstanceOf(access.ReadOnlyView);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.OWNER_REPORTED_PROBLEM)).toHaveLength(0);
  });

  it("takes a report by the answer link, and nothing by a bad one", async () => {
    const ask = await askedRequest(mine.boatId, 72);
    signIn(null);
    await ownerDoor.reportProblemByLink(ask.token, { message: "Can the guests bring a dog?" });
    const [event] = await eventsOf(ask.tripId, EVENT_TYPES.OWNER_REPORTED_PROBLEM);
    expect(event).toMatchObject({
      content: "Can the guests bring a dog?",
      tripBoatId: ask.tripBoatId,
    });
    expect(event.data).toMatchObject({ via: "LINK" });
    await denied(ownerDoor.reportProblemByLink(`${ask.token}x`, { message: "Hi" }), 404);
    expect(await eventsOf(ask.tripId, EVENT_TYPES.OWNER_REPORTED_PROBLEM)).toHaveLength(1);
  });

  it("stops one link after five notes in ten minutes", async () => {
    const ask = await askedRequest(mine.boatId, 73);
    signIn(null);
    // The address's own limit is the same five: another caller isn't held back by this one's.
    request.headers = new Headers({ "x-forwarded-for": `198.51.100.${ask.token.length}` });
    for (let i = 1; i <= 5; i++)
      await ownerDoor.reportProblemByLink(ask.token, { message: `${i}` });
    await expect(ownerDoor.reportProblemByLink(ask.token, { message: "6" })).rejects.toThrow(
      "You've sent a few already. Please try again in a few minutes."
    );
    expect(await eventsOf(ask.tripId, EVENT_TYPES.OWNER_REPORTED_PROBLEM)).toHaveLength(5);
  });
});

describe("Download a monthly statement", () => {
  it("is the 1st's statement for one owner: their trips, nobody else's", async () => {
    const window = tripWindow(80);
    const month = localDate(window.startsAt, "America/New_York").slice(0, 7);
    const trip = await makeQuotedTrip(staff.actor, mine.boatId, { window });
    await runUseCase(
      reserveWithoutPayment,
      { tripId: trip.tripId, reason: "Paying cash on the day" },
      staff.actor
    );
    const other = await makeQuotedTrip(staff.actor, theirs.boatId, { window });
    await runUseCase(
      reserveWithoutPayment,
      { tripId: other.tripId, reason: "Paying cash on the day" },
      staff.actor
    );

    const now = new Date(window.startsAt.getTime() + 40 * 86_400_000);
    const rows = await statementRows(month, now, { ownerAccountId: mine.ownerAccountId });
    expect([...rows.owners.keys()]).toEqual([mine.ownerAccountId]);

    const statement = await ownerMonthStatement({
      ownerAccountId: mine.ownerAccountId,
      ownerName: "Bayview",
      month,
      now,
    });
    expect(statement?.ownerName).toBe("Bayview");
    expect(statement?.trips.map((t) => t.tripRef)).toEqual([`KOS-${trip.number}`]);
    expect(statement?.ownerPayCents).toBe(RATE.ownerNetCents);
    // While the month runs, there's no statement yet.
    expect(
      await ownerMonthStatement({
        ownerAccountId: mine.ownerAccountId,
        ownerName: "Bayview",
        month,
        now: new Date(),
      })
    ).toBeNull();
  });

  it("is for the Owner role, a month that's over, and the admin's read-only view", async () => {
    signIn(mine.owner);
    const empty = await ownerDoor.getMyStatement("2024-01");
    expect(empty).toMatchObject({ month: "2024-01", trips: [], payouts: [], ownerPayCents: 0 });
    await expect(ownerDoor.getMyStatement("2024-13")).rejects.toBeInstanceOf(InvalidFields);
    const thisMonth = localDate(new Date(), "America/New_York").slice(0, 7);
    await expect(ownerDoor.getMyStatement(thisMonth)).rejects.toBeInstanceOf(UserFacingError);
    signIn(mine.manager);
    await denied(ownerDoor.getMyStatement("2024-01"), 403);
    signIn(admin);
    request.cookies.set(access.OWNER_VIEW_COOKIE, mine.ownerAccountId);
    expect((await ownerDoor.getMyStatement("2024-01")).month).toBe("2024-01");
  });
});

describe("the insurance policy's link", () => {
  it("signs the boat's own policy for admins and the owner's people only", async () => {
    const policy = `https://ik.imagekit.io/kos/boats/${mine.boatId}/insurance/insurance_${unique("p")}.pdf`;
    signIn(mine.manager);
    await ownerDoor.updateMyBoatListing(mine.boatId, { insuranceDocumentUrl: policy });

    expect(await insuranceDocumentLink(mine.boatId)).toBe(
      `https://ik.imagekit.io/kos/boats/${mine.boatId}/insurance/${policy.split("/").at(-1)}?ik-s=signed&ik-t=300`
    );
    signIn(admin);
    expect(await insuranceDocumentLink(mine.boatId)).toContain("ik-s=signed");
    signIn(theirs.owner);
    await denied(insuranceDocumentLink(mine.boatId), 403);
    signIn(null);
    await denied(insuranceDocumentLink(mine.boatId), 401);
  });

  it("never signs a URL outside the boat's insurance folder", async () => {
    signIn(theirs.owner);
    // Their boat pointed at someone else's policy: nothing to open.
    await ownerDoor.updateMyBoatListing(theirs.boatId, {
      insuranceDocumentUrl: `https://ik.imagekit.io/kos/boats/${mine.boatId}/insurance/insurance_1.pdf`,
    });
    await denied(insuranceDocumentLink(theirs.boatId), 404);
    await ownerDoor.updateMyBoatListing(theirs.boatId, { insuranceDocumentUrl: null });
    await denied(insuranceDocumentLink(theirs.boatId), 404);
  });
});
