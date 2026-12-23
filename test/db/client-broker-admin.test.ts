import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { customers } from "@/database/schema";
import { submitInquiry } from "@/features/inquiries/use-cases";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import {
  assignDefaultLabel,
  initialDraft,
  saveTripInput,
  tripBroker,
} from "@/features/trips/components/composer/composer-state";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeBroker,
  makeClient,
  makeStaff,
  sessionOf,
  tripRow,
  tripWindow,
} from "./setup";

/**
 * A broker's clients, from the team's side (BUSINESS-RULES 13.3, 5.2):
 * - The person page's Broker row: whose client a guest is. Only a super
 *   admin moves them to another broker or unlinks them (its action); their
 *   trips so far stay where they are.
 * - The team's composer and guest box know the guest's broker (Assigned
 *   to's default, the commission estimate at their rate); a broker's, and an
 *   admin's in the broker portal, never do.
 * - A lead still with a broker the guest has since left becomes a trip
 *   where a new one would go: the guest's broker now, else the admin who
 *   builds it.
 * - The admin lists and picker: a broker assignee is tagged, the guest's
 *   broker is offered to a super admin only, and a plain admin's picker on a
 *   broker's trip reads only.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
const revalidated = vi.hoisted(() => [] as string[]);

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied } = await import("@/shared/lib/errors");
  const signedIn = async () => {
    if (!session.user) throw new AccessDenied("Not signed in", 401);
    return session.user;
  };
  return {
    assertSignedIn: signedIn,
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      const user = await signedIn();
      if (!rolesCan(user.roles, request)) throw new AccessDenied();
      return user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => void revalidated.push(path),
}));

const { setClientBrokerAction } = await import("@/features/customers/customers.actions");
const { searchCustomersForComposer } = await import("@/features/customers/customers.data");
const { getPersonPage } = await import("@/features/people/people.data");
const { getPipeline, getPipelineChoices } = await import("@/features/pipeline/pipeline.data");
const tripDoor = await import("@/features/trips/trip.data");
const { getAssignChoices } = await import("@/features/trips/trips-board.data");
const leadDoor = await import("@/features/inquiries/inquiries.data");

/** How the composer saves: unpriced, nothing sent. */
const SAVE = { canSetOwnerPay: true, priced: false, send: null, acknowledgeWarnings: false };
const FOUNDER: Role[] = ["admin", "superadmin"];

function signIn(who: { userId: string }, roles: Role[]): void {
  session.user = sessionOf(who.userId, roles);
}

async function brokerOf(customerId: string): Promise<string | null> {
  const [row] = await db
    .select({ brokerId: customers.brokerId })
    .from(customers)
    .where(eq(customers.id, customerId));
  return row.brokerId;
}

/** A phone trip the staff member logs for the guest (their broker's, when the guest is a client). */
async function tripFor(by: StaffActor, customerId: string, days: number): Promise<string> {
  const boat = await makeBoat();
  const made = await runUseCase(
    createTrip,
    {
      customer: { customerId },
      boats: [{ boatId: boat.boatId, ...tripWindow(days), guestCount: 6 }],
      source: "PHONE",
    },
    by
  );
  return made.tripId;
}

async function personPage(customerId: string) {
  const result = await getPersonPage(customerId);
  if (!("page" in result)) throw new Error("expected the person page, not a redirect");
  return result.page;
}

describe("The person page's Broker row", () => {
  it("moves and unlinks a client for a super admin only, and their trips don't move", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(FOUNDER);
    const from = await makeBroker();
    const to = await makeBroker();
    const client = await makeClient(from.brokerId);
    const old = await tripFor(admin.actor, client.customerId, 40);
    expect((await tripRow(old))?.staffUserId).toBe(from.userId);

    // A plain admin reads the row and is refused the move; a broker is told it's the team's.
    signIn(admin, ["admin"]);
    const read = await personPage(client.customerId);
    expect(read.customer?.broker).toEqual({ id: from.brokerId, name: from.name, working: true });
    expect(read.can.moveClient).toBe(false);
    expect(read.brokerChoices).toEqual([]);
    for (const [who, roles, error] of [
      [admin, ["admin"], "Only a super admin can move a client to another broker."],
      [from, ["broker"], "Only the KOS team can do that."],
    ] as const) {
      signIn(who, [...roles]);
      expect(await setClientBrokerAction(client.customerId, to.brokerId)).toEqual({
        success: false,
        error,
      });
    }
    expect(await brokerOf(client.customerId)).toBe(from.brokerId);

    // A super admin moves them: the old trip stays with the old broker, the next goes to the new one.
    signIn(founder, FOUNDER);
    const page = await personPage(client.customerId);
    expect(page.can.moveClient).toBe(true);
    expect(page.brokerChoices).toEqual(
      expect.arrayContaining([
        { id: from.brokerId, name: from.name },
        { id: to.brokerId, name: to.name },
      ])
    );
    revalidated.length = 0;
    expect(await setClientBrokerAction(client.customerId, to.brokerId)).toEqual({
      success: true,
      data: null,
      message: "Moved. Their new trips and leads go to that broker.",
    });
    expect(revalidated).toContain(`/admin/directory/${client.customerId}`);
    expect(await brokerOf(client.customerId)).toBe(to.brokerId);
    expect((await tripRow(old))?.staffUserId).toBe(from.userId);
    expect((await personPage(client.customerId)).customer?.broker).toEqual({
      id: to.brokerId,
      name: to.name,
      working: true,
    });
    const next = await tripFor(admin.actor, client.customerId, 41);
    expect((await tripRow(next))?.staffUserId).toBe(to.userId);

    // Unlinked: KOS's guest; neither trip moves.
    expect(await setClientBrokerAction(client.customerId, null)).toEqual({
      success: true,
      data: null,
      message: "Unlinked. They're KOS's guest now.",
    });
    expect(await setClientBrokerAction(client.customerId, null)).toMatchObject({
      success: true,
      message: "Nothing changed.",
    });
    expect(await brokerOf(client.customerId)).toBeNull();
    expect((await personPage(client.customerId)).customer?.broker).toBeNull();
    expect((await tripRow(old))?.staffUserId).toBe(from.userId);
    expect((await tripRow(next))?.staffUserId).toBe(to.userId);
    session.user = null;
  });

  it("says when the guest's broker can't take work now", async () => {
    const admin = await makeStaff();
    const retired = await makeBroker({ isActive: false });
    const client = await makeClient(retired.brokerId);
    signIn(admin, ["admin"]);
    expect((await personPage(client.customerId)).customer?.broker).toEqual({
      id: retired.brokerId,
      name: retired.name,
      working: false,
    });
    session.user = null;
  });
});

describe("The composer and the guest box", () => {
  it("carry the guest's broker for the team only, never for a broker", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker({ rateBps: 2000 });
    const client = await makeClient(broker.brokerId);
    const kos = await makeClient(null);
    const theirs = { userId: broker.userId, name: broker.name, rateBps: 2000 };

    // The team's composer: Assigned to's default and the estimate are the broker's.
    signIn(admin, ["admin"]);
    const vm = await tripDoor.getComposerData({ customerId: client.customerId });
    expect(vm.customer?.broker).toEqual(theirs);
    const draft = initialDraft(vm);
    expect(assignDefaultLabel(vm, draft)).toBe(`${broker.name} (their broker)`);
    expect(tripBroker(vm, draft)).toEqual(theirs);
    const own = await tripDoor.getComposerData({ customerId: kos.customerId });
    expect(own.customer?.broker).toBeNull();
    expect(assignDefaultLabel(own, initialDraft(own))).toBe("Me");
    // The team's guest box names the broker too. The box searches every guest, and a name
    // with three or more digits in it also matches phone numbers, so another test's guest
    // can turn up beside this one: check this guest's row only.
    const box = await searchCustomersForComposer(client.name);
    expect(box.filter((c) => c.id === client.customerId)).toEqual([
      {
        id: client.customerId,
        name: client.name,
        email: client.email,
        phone: client.phone,
        // A phone, but they never agreed to texts.
        canText: false,
        listOnly: false,
        broker: theirs,
      },
    ]);

    // An admin in the broker portal sees a broker's composer: no broker.
    const lens = await tripDoor.getComposerData({ customerId: client.customerId }, "broker");
    expect(lens.customer?.id).toBe(client.customerId);
    expect(lens.customer).not.toHaveProperty("broker");

    // The broker themselves: their client, never a broker on it, in the composer or the guest box.
    signIn(broker, ["broker"]);
    const mine = await tripDoor.getComposerData({ customerId: client.customerId }, "broker");
    expect(mine.customer?.id).toBe(client.customerId);
    expect(mine.customer).not.toHaveProperty("broker");
    const found = await searchCustomersForComposer(client.name);
    expect(found.map((c) => c.id)).toEqual([client.customerId]);
    expect(found[0]).not.toHaveProperty("broker");

    // A lead the broker logged: the team's composer still names them.
    const lead = await runUseCase(
      submitInquiry,
      { customerId: client.customerId, source: "PHONE" },
      broker.actor
    );
    signIn(admin, ["admin"]);
    const fromLead = await tripDoor.getComposerData({ inquiryId: lead.inquiryId });
    expect(fromLead.customer?.broker).toEqual(theirs);
    expect(fromLead.inquiry?.assignee).toEqual({ userId: broker.userId, name: broker.name });
    session.user = null;
  });
});

describe("A lead still with a broker the guest has left", () => {
  it("becomes a trip for the guest's broker now, or for the admin after an unlink", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(FOUNDER);
    const a = await makeBroker();
    const b = await makeBroker();
    const client = await makeClient(a.brokerId);
    const logged = async () =>
      (await runUseCase(submitInquiry, { customerId: client.customerId, source: "PHONE" }, a.actor))
        .inquiryId;
    const first = await logged();
    const second = await logged();

    /** A plain admin builds the lead's trip from the composer, Assigned to left alone. */
    const build = async (inquiryId: string, days: number, label: string) => {
      signIn(admin, ["admin"]);
      const boat = await makeBoat();
      const vm = await tripDoor.getComposerData({
        inquiryId,
        boatId: boat.boatId,
        date: tripWindow(days).startsAt.toISOString().slice(0, 10),
      });
      // Broker A no longer keeps it: the default says where it goes.
      expect(vm.inquiry?.assignee).toBeNull();
      const draft = initialDraft(vm);
      expect(assignDefaultLabel(vm, draft)).toBe(label);
      const trip = await leadDoor.convertInquiry(saveTripInput(draft, inquiryId, SAVE));
      return (await tripRow(trip.tripId))?.staffUserId;
    };

    signIn(founder, FOUNDER);
    expect((await setClientBrokerAction(client.customerId, b.brokerId)).success).toBe(true);
    expect(await build(first, 42, `${b.name} (their broker)`)).toBe(b.userId);

    signIn(founder, FOUNDER);
    expect((await setClientBrokerAction(client.customerId, null)).success).toBe(true);
    expect(await build(second, 43, "Me")).toBe(admin.userId);
    session.user = null;
  });
});

describe("The admin lists and the assign picker", () => {
  it("tag a broker, offer the guest's broker to a super admin only, and keep the broker portal plain", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(FOUNDER);
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    const tripId = await tripFor(admin.actor, client.customerId, 44);
    const leadId = (
      await runUseCase(
        submitInquiry,
        { customerId: client.customerId, source: "PHONE" },
        broker.actor
      )
    ).inquiryId;
    const brokerAssigned = { userId: broker.userId, name: broker.name, broker: true };
    const offered = { userId: broker.userId, name: broker.name };

    signIn(admin, ["admin"]);
    const plain = await getPipeline({ search: client.name }, "admin");
    expect(plain.movesBrokers).toBe(false);
    expect(plain.rows.find((r) => r.id === tripId)).toMatchObject({
      assigned: brokerAssigned,
      clientBroker: null,
    });
    expect(plain.leads.find((l) => l.id === leadId)).toMatchObject({
      assigned: brokerAssigned,
      clientBroker: null,
    });
    expect((await getPipelineChoices("admin")).brokers).toContainEqual({
      ...offered,
      broker: true,
    });
    expect(
      await getAssignChoices({ customerId: client.customerId, assignedId: broker.userId })
    ).toMatchObject({ clientBroker: offered, movesBrokers: false, assignedBroker: true });
    expect(await getAssignChoices({ assignedId: admin.userId })).toMatchObject({
      clientBroker: null,
      assignedBroker: false,
    });

    signIn(founder, FOUNDER);
    const lists = await getPipeline({ search: client.name }, "admin");
    expect(lists.movesBrokers).toBe(true);
    expect(lists.rows.find((r) => r.id === tripId)).toMatchObject({
      assigned: brokerAssigned,
      clientBroker: offered,
    });
    expect(lists.leads.find((l) => l.id === leadId)).toMatchObject({ clientBroker: offered });
    expect((await getAssignChoices({ customerId: client.customerId })).movesBrokers).toBe(true);

    // The broker portal: their own rows, no tag, nothing to offer.
    signIn(broker, ["broker"]);
    const portal = await getPipeline({ search: client.name }, "broker");
    expect(portal.rows.find((r) => r.id === tripId)).toMatchObject({
      assigned: { userId: broker.userId, broker: false },
      clientBroker: null,
    });
    expect(portal.leads.find((l) => l.id === leadId)).toMatchObject({
      assigned: { broker: false },
      clientBroker: null,
    });
    expect((await getPipelineChoices("broker")).brokers).toEqual([]);
    session.user = null;
  });
});
