import { describe, expect, it, vi } from "vitest";
import { events, inquiries, messages } from "@/database/schema";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeBroker,
  makeClient,
  makeOwner,
  makeStaff,
  sessionOf,
  tripWindow,
  unique,
} from "./setup";

/**
 * Timelines behind the money permissions (staff roles spec 7), door by door:
 * the owner page, the person page, the lead and the trip page all build a
 * money-free viewer's timeline from the same allow-list
 * (features/history/domain/timeline-for-viewer.ts). No role without the
 * money permissions exists in the admin portal yet, so they are withheld from
 * an admin's session ("Operations" below); today's admins hold them and read
 * every line as before. A broker is the money-free viewer of the trip page.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  /** Statements the signed-in person is treated as not holding. */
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
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
    authRequestHeaders: async () => new Headers(),
  };
});
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
// Each read here is its own request: React's per-request cache would hand back the first one.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

const { getOwnerFaceExtras } = await import("@/features/people/owner-face.data");
const { getPersonPage } = await import("@/features/people/people.data");
const { getInquiryPage } = await import("@/features/inquiries/inquiries.data");
const { getTripPage } = await import("@/features/trips/trip.data");

/** What an admin holds and Operations won't: KOS's economics, owner payouts, commissions. */
const MONEY = { trip: ["view-economics"], payout: ["view"], commission: ["view-all"] };

/** An admin signed in, holding every statement but `withheld`. */
async function signIn(withheld: Record<string, string[]> = {}, roles: Role[] = ["admin"]) {
  const staff = await makeStaff(roles);
  request.user = sessionOf(staff.userId, roles);
  request.withheld = withheld;
  return staff;
}

/** A message row as sendMessage leaves it, on `links`. */
function sent(
  template: string,
  toAddress: string,
  subject: string,
  links: { ownerAccountId?: string; tripId?: string; inquiryId?: string; customerId?: string }
) {
  return {
    ...links,
    dedupeKey: unique(`timeline-money:${template}`),
    channel: "EMAIL" as const,
    template,
    toAddress,
    subject,
    data: { subject },
    status: "SENT" as const,
    sentAt: new Date(),
  };
}

/** No dollar figure anywhere in what the door returned. */
function noAmounts(value: unknown) {
  expect(JSON.stringify(value)).not.toMatch(/\$\s?\d|2,400|1,500/);
}

/**
 * None of the figures these tests hide. For a broker on their own client's
 * trip: they see the guest's price and quote, as before, so a dollar sign
 * alone proves nothing there.
 */
function noHiddenAmounts(value: unknown) {
  expect(JSON.stringify(value)).not.toMatch(/2,400|1,500|250\.00/);
}

describe("the owner page's Activity", () => {
  it("for Operations: no payouts, payout details or nets; an owner email reads as its label", async () => {
    const { ownerAccountId } = await makeOwner();
    const admin = await makeStaff();
    await inTransaction(async (tx) => {
      await tx.insert(events).values([
        {
          ownerAccountId,
          type: EVENT_TYPES.PAYOUT_RECORDED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: "Zelle payout recorded: $2,400.00",
          data: { amountCents: 240_000 },
        },
        {
          ownerAccountId,
          type: EVENT_TYPES.PAYOUT_DETAILS_CHANGED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: "Zelle changed to owner@owners.test",
        },
        {
          ownerAccountId,
          type: EVENT_TYPES.BOAT_OWNER_RATES_CHANGED,
          actorKind: "OWNER",
          summary: "The owner changed the net rates on Kismet",
          data: { changes: [{ netAfter: 150_000 }] },
        },
        {
          ownerAccountId,
          type: EVENT_TYPES.OWNER_MEMBER_INVITED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: "Invited sam@owners.test as a Manager",
        },
      ]);
      await tx.insert(messages).values([
        sent("owner.paid", "owner@owners.test", "KOS Yachts sent you $2,400.00", {
          ownerAccountId,
        }),
        sent("owner.new_booking", "owner@owners.test", "Booked: Kismet, Sat, Nov 7", {
          ownerAccountId,
        }),
      ]);
    });

    await signIn(MONEY);
    const hidden = await getOwnerFaceExtras(ownerAccountId);
    expect(hidden.timeline.map((i) => i.summary).sort()).toEqual([
      "Email to owner@owners.test: Booked",
      "Invited sam@owners.test as a Manager",
    ]);
    noAmounts(hidden.timeline);
    for (const item of hidden.timeline) {
      expect(item.data).toEqual(item.kind === "message" ? { channel: "EMAIL" } : null);
    }

    await signIn();
    const full = await getOwnerFaceExtras(ownerAccountId);
    expect(full.timeline).toHaveLength(6);
    expect(full.timeline.map((i) => i.summary)).toEqual(
      expect.arrayContaining([
        "Zelle payout recorded: $2,400.00",
        "Email to owner@owners.test: KOS Yachts sent you $2,400.00",
        "Email to owner@owners.test: Booked: Kismet, Sat, Nov 7",
      ])
    );
  });
});

describe("the person page's timeline", () => {
  it("has a broker's rate changes only with commission:view-all; their access changes stay", async () => {
    const broker = await makeBroker({ rateBps: 1_500 });
    const admin = await makeStaff();
    await inTransaction((tx) =>
      tx.insert(events).values([
        {
          subjectUserId: broker.userId,
          type: EVENT_TYPES.ROLES_CHANGED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: "Roles: Broker",
        },
        {
          subjectUserId: broker.userId,
          type: EVENT_TYPES.BROKER_CHANGED,
          actorKind: "STAFF",
          actorUserId: admin.userId,
          summary: `Broker changed on ${broker.name}: rate set to 15%, Zelle 3055550142`,
          data: { brokerId: broker.brokerId },
        },
      ])
    );

    await signIn(MONEY);
    const hidden = await getPersonPage(broker.userId);
    if (!("page" in hidden)) throw new Error("redirected");
    const summaries = hidden.page.timeline.map((i) => i.summary);
    expect(summaries).toContain("Roles: Broker");
    expect(hidden.page.timeline.map((i) => i.type)).not.toContain(EVENT_TYPES.BROKER_CHANGED);
    expect(JSON.stringify(hidden.page.timeline)).not.toMatch(/15%|3055550142/);

    // Without commission:view-all alone, the same: its line carries the rate and the Zelle.
    await signIn({ commission: ["view-all"] });
    const noCommissions = await getPersonPage(broker.userId);
    if (!("page" in noCommissions)) throw new Error("redirected");
    expect(noCommissions.page.timeline.map((i) => i.type)).not.toContain(
      EVENT_TYPES.BROKER_CHANGED
    );

    await signIn();
    const full = await getPersonPage(broker.userId);
    if (!("page" in full)) throw new Error("redirected");
    expect(full.page.timeline.map((i) => i.summary)).toContain(
      `Broker changed on ${broker.name}: rate set to 15%, Zelle 3055550142`
    );
  });
});

describe("the lead's timeline", () => {
  it("for Operations: no team alerts and no event data; an admin's is whole", async () => {
    const client = await makeClient(null);
    const [lead] = await inTransaction((tx) =>
      tx
        .insert(inquiries)
        .values({ customerId: client.customerId, source: "PHONE", status: "NEW" })
        .returning({ id: inquiries.id })
    );
    await inTransaction(async (tx) => {
      await tx.insert(events).values({
        inquiryId: lead.id,
        customerId: client.customerId,
        type: EVENT_TYPES.INQUIRY_RECEIVED,
        actorKind: "SYSTEM",
        summary: "Inquiry received: phone",
        data: { contact: { name: client.name } },
      });
      await tx
        .insert(messages)
        .values(
          sent("team.alert", "team@kos.test", "New lead: budget $1,500", { inquiryId: lead.id })
        );
    });

    await signIn(MONEY);
    const hidden = await getInquiryPage(lead.id);
    expect(hidden.timeline.map((i) => i.type)).toEqual([EVENT_TYPES.INQUIRY_RECEIVED]);
    expect(hidden.timeline[0].data).toBeNull();
    noAmounts(hidden.timeline);

    await signIn();
    const full = await getInquiryPage(lead.id);
    expect(full.timeline.map((i) => i.type).sort()).toEqual(
      [EVENT_TYPES.INQUIRY_RECEIVED, "team.alert"].sort()
    );
  });
});

describe("the trip page's timeline, for a broker", () => {
  it("reads an owner email as its label, and no team alert or unlisted event", async () => {
    const admin = await makeStaff();
    const me = await makeBroker({ rateBps: 1_500 });
    const client = await makeClient(me.brokerId);
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const { tripId } = await runUseCase(
      createTrip,
      {
        customer: { customerId: client.customerId },
        boats: [{ boatId: boat.boatId, ...tripWindow(30), guestCount: 6 }],
        source: "PHONE",
        send: { email: false, sms: false },
      },
      admin.actor
    );
    await inTransaction(async (tx) => {
      await tx.insert(messages).values([
        sent("owner.confirm_request", "owner@owners.test", "The guest paid: can Kismet do Sat?", {
          tripId,
          ownerAccountId,
        }),
        sent("team.alert", admin.email, "Owner overpaid by $250.00", { tripId }),
      ]);
      await tx.insert(events).values({
        tripId,
        type: "trip.not_listed_yet",
        actorKind: "SYSTEM",
        summary: "A line nobody has said is money-free: $1,500.00",
      });
    });

    request.user = sessionOf(me.userId, ["broker"]);
    request.withheld = {};
    const page = await getTripPage(tripId);
    const owner = page.timeline.find((i) => i.type === "owner.confirm_request");
    expect(owner?.summary).toBe("Email to the owner: Can the boat do it?");
    const types = page.timeline.map((i) => i.type);
    expect(types).not.toContain("team.alert");
    expect(types).not.toContain("trip.not_listed_yet");
    expect(types).toContain(EVENT_TYPES.TRIP_CREATED);
    noHiddenAmounts(page.timeline);

    // The team reads it all, as before.
    request.user = sessionOf(admin.userId, ["admin"]);
    const asAdmin = await getTripPage(tripId);
    expect(asAdmin.timeline.map((i) => i.summary)).toEqual(
      expect.arrayContaining([
        "Email to owner@owners.test: The guest paid: can Kismet do Sat?",
        `Email to ${admin.email}: Owner overpaid by $250.00`,
        "A line nobody has said is money-free: $1,500.00",
      ])
    );
    request.user = null;
  });
});
