import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { brokers, inboundEmails, inquiries } from "@/database/schema";
import {
  assignInquiry,
  convertInquiry,
  submitInquiry,
  type SubmitInquiryInput,
} from "@/features/inquiries/use-cases";
import { recordMarketplaceLead } from "@/features/inquiries/use-cases/record-marketplace-lead";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import { assignTrip } from "@/features/trips/use-cases/assign-trip";
import { claimTrip } from "@/features/trips/use-cases/claim-trip";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { requestToBook } from "@/features/trips/use-cases/request-to-book";
import {
  assignDefaultLabel,
  initialDraft,
  leadInput,
  saveTripInput,
} from "@/features/trips/components/composer/composer-state";
import type { BookingSource } from "@/shared/domain/values";
import { systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  brokerLogin,
  makeBoat,
  makeBroker,
  makeClient,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  sessionOf,
  TOTAL_CENTS,
  tripRow,
  tripWindow,
  unique,
  TICKED,
} from "./setup";

/**
 * Who a trip or a lead is assigned to (BUSINESS-RULES 5.2, 13.3): an admin,
 * or the guest's own broker, nobody else.
 * - Every new trip and lead for a broker's client goes to that broker: the
 *   website's request to book, Instant Book and forms (the guest matched by
 *   their login or email, never by phone alone), and the team's phone or
 *   Instagram ones. Not a marketplace's, and not to a broker who can't take
 *   work (retired, a team record, no login).
 * - Nobody gives KOS's guest, or another broker's client, to a broker.
 * - Taking one from a broker, or giving one to them, is a super admin's.
 * - A lead becoming a trip keeps the lead's assignee; an unassigned lead's
 *   trip goes where a new one would.
 * - The team's composer, Assigned to left alone, sends no one: the server's
 *   default (the lead's assignee, or the client's broker) decides.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      if (!session.user) throw new AccessDenied("Not signed in", 401);
      if (!rolesCan(session.user.roles, request)) throw new AccessDenied();
      return session.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const tripDoor = await import("@/features/trips/trip.data");
const leadDoor = await import("@/features/inquiries/inquiries.data");

/** How the composer saves: unpriced, nothing sent. */
const SAVE = { canSetOwnerPay: true, priced: false, send: null, acknowledgeWarnings: false };

const PICK = "Pick someone on the KOS team, or the guest's own broker.";
const SUPER_ADMIN = "Only a super admin can move a trip or lead to or from a broker.";
const TEAM_ONLY = "Only the KOS team can do that.";

async function leadRow(inquiryId: string) {
  const [row] = await db.select().from(inquiries).where(eq(inquiries.id, inquiryId));
  return row;
}

/** A website form from these contact details. */
function websiteLead(contact: { email?: string; phone?: string }, source: BookingSource = "WEBSITE") {
  const input: SubmitInquiryInput = {
    contact: { name: "Website Guest", ...contact, source: "inquiry" },
    source,
    websiteForm: source === "WEBSITE" ? "CONTACT" : null,
  };
  return runUseCase(submitInquiry, input, systemActor("public form"));
}

/** A phone trip the team logs for the guest, given to `staffUserId` when asked. */
async function teamTrip(
  by: StaffActor,
  customerId: string,
  o: { days?: number; source?: BookingSource; staffUserId?: string } = {}
) {
  const boat = await makeBoat();
  const made = await runUseCase(
    createTrip,
    {
      customer: { customerId },
      boats: [{ boatId: boat.boatId, ...tripWindow(o.days ?? 30), guestCount: 6 }],
      source: o.source ?? "PHONE",
      staffUserId: o.staffUserId,
    },
    by
  );
  return made.tripId;
}

describe("A broker's client's new trips and leads", () => {
  it("go to the broker from the website: a request, an Instant Book, a form found by email", async () => {
    const broker = await makeBroker();
    const guest = await makeGuest();
    const client = await makeClient(broker.brokerId, { userId: guest.userId, email: guest.email });

    const boat = await makeBoat();
    const request = await runUseCase(
      requestToBook,
      {
        boat: { boatId: boat.boatId, ...tripWindow(30), guestCount: 6 },
        addOns: [],
        expectedTotalCents: TOTAL_CENTS,
        terms: TICKED,
      },
      guest.actor
    );
    expect(await tripRow(request.tripId)).toMatchObject({
      customerId: client.customerId,
      staffUserId: broker.userId,
    });

    const instant = await makeBoat({ instantBook: true });
    const started = await startInstantBookFlow(
      {
        boat: { boatId: instant.boatId, ...tripWindow(31), guestCount: 4 },
        addOns: [],
        expectedTotalCents: TOTAL_CENTS,
        option: "FULL",
        terms: TICKED,
      },
      guest.actor
    );
    expect(await tripRow(started.tripId)).toMatchObject({
      customerId: client.customerId,
      staffUserId: broker.userId,
      hiddenUntilPaid: true,
    });

    const form = await websiteLead({ email: client.email });
    expect(await leadRow(form.inquiryId)).toMatchObject({
      customerId: client.customerId,
      staffUserId: broker.userId,
    });
  });

  it("stay the team's when only the phone matched, or from a marketplace", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);

    // Anyone can type a phone number: the lead is the client's, but nobody's yet.
    const byPhone = await websiteLead({ phone: client.phone });
    expect(await leadRow(byPhone.inquiryId)).toMatchObject({
      customerId: client.customerId,
      staffUserId: null,
    });

    // Boatsetter and GetMyBoat are KOS's, even when the broker last worked the guest.
    await teamTrip(admin.actor, client.customerId);
    const [email] = await inTransaction((tx) =>
      tx
        .insert(inboundEmails)
        .values({
          messageId: `<${unique("msg")}@boatsetter.test>`,
          fromAddress: "leads@boatsetter.com",
          subject: "New lead",
        })
        .returning({ id: inboundEmails.id })
    );
    const marketplace = await runUseCase(
      recordMarketplaceLead,
      {
        inboundEmailId: email.id,
        lead: {
          source: "BOATSETTER",
          name: client.name,
          email: client.email,
          phone: null,
          relayEmail: null,
          preferredDate: null,
          guestCount: 6,
          boatName: null,
          message: "Back again",
          threadUrl: null,
        },
        method: "PARSED",
        bodyText: "",
      },
      systemActor("inbound-email")
    );
    expect(await leadRow(marketplace.inquiryId)).toMatchObject({
      customerId: client.customerId,
      staffUserId: null,
    });
    const getMyBoat = await websiteLead({ email: client.email }, "GETMYBOAT");
    expect((await leadRow(getMyBoat.inquiryId)).staffUserId).toBeNull();
  });

  it("go to the broker when the team logs them, unless a super admin gives them to an admin", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);

    expect((await tripRow(await teamTrip(admin.actor, client.customerId)))?.staffUserId).toBe(
      broker.userId
    );
    const lead = await runUseCase(
      submitInquiry,
      { customerId: client.customerId, source: "INSTAGRAM" },
      admin.actor
    );
    expect((await leadRow(lead.inquiryId)).staffUserId).toBe(broker.userId);
    // A Boatsetter trip the team logs is theirs.
    const boatsetter = await teamTrip(admin.actor, client.customerId, { source: "BOATSETTER" });
    expect((await tripRow(boatsetter))?.staffUserId).toBe(admin.userId);

    await expect(
      teamTrip(admin.actor, client.customerId, { staffUserId: admin.userId })
    ).rejects.toThrow(SUPER_ADMIN);
    const kept = await teamTrip(founder.actor, client.customerId, { staffUserId: admin.userId });
    expect((await tripRow(kept))?.staffUserId).toBe(admin.userId);
  });

  it("stay with whoever logs them when the broker can't take work: retired, a team record, no login", async () => {
    const admin = await makeStaff();
    const retired = await makeBroker({ isActive: false });
    const team = await makeBroker({ isTeam: true });
    const [noLogin] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ name: `Broker ${unique("broker")}`, isTeam: false })
        .returning({ id: brokers.id })
    );
    for (const brokerId of [retired.brokerId, team.brokerId, noLogin.id]) {
      const client = await makeClient(brokerId);
      expect(
        (await leadRow((await websiteLead({ email: client.email })).inquiryId)).staffUserId
      ).toBeNull();
      expect((await tripRow(await teamTrip(admin.actor, client.customerId)))?.staffUserId).toBe(
        admin.userId
      );
    }

    // Nor do they add trips themselves.
    const boat = await makeBoat();
    for (const who of [retired, team, await brokerLogin()]) {
      await expect(
        runUseCase(
          createTrip,
          {
            customer: { name: "New Guest", email: `${unique("new")}@guests.test`, source: "staff" },
            boats: [{ boatId: boat.boatId, ...tripWindow(32), guestCount: 6 }],
            source: "PHONE",
          },
          who.actor
        )
      ).rejects.toThrow(TEAM_ONLY);
    }
  });

  it("keep the lead's assignee when the lead becomes a trip", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    const lead = await websiteLead({ email: client.email });
    const boat = await makeBoat();
    const trip = await runUseCase(
      convertInquiry,
      {
        inquiryId: lead.inquiryId,
        trip: {
          boats: [{ boatId: boat.boatId, ...tripWindow(33), guestCount: 6 }],
          source: "WEBSITE",
        },
      },
      admin.actor
    );
    expect((await tripRow(trip.tripId))?.staffUserId).toBe(broker.userId);
  });
});

describe("The team's composer, Assigned to left alone", () => {
  it("gives a broker's client's trip and lead to the broker, for an admin and a super admin", async () => {
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    const kos = await makeClient(null);
    for (const roles of [["admin"], ["admin", "superadmin"]] satisfies Role[][]) {
      const staff = await makeStaff(roles);
      session.user = sessionOf(staff.userId, roles);
      const boat = await makeBoat();
      const date = tripWindow(35).startsAt.toISOString().slice(0, 10);
      const vm = await tripDoor.getComposerData({
        customerId: client.customerId,
        boatId: boat.boatId,
        date,
      });
      const draft = initialDraft(vm);
      expect(draft.staffUserId).toBeNull();
      expect(assignDefaultLabel(vm, draft)).toBe(`${broker.name} (their broker)`);

      const trip = await tripDoor.createTrip(saveTripInput(draft, null, SAVE));
      expect((await tripRow(trip.tripId))?.staffUserId).toBe(broker.userId);
      const lead = await leadDoor.saveLead(leadInput(draft));
      expect((await leadRow(lead.inquiryId)).staffUserId).toBe(broker.userId);

      // KOS's own guest's is the one who logs it.
      const own = initialDraft(
        await tripDoor.getComposerData({ customerId: kos.customerId, boatId: boat.boatId, date })
      );
      const ownLead = await leadDoor.saveLead(leadInput(own));
      expect((await leadRow(ownLead.inquiryId)).staffUserId).toBe(staff.userId);
    }
    session.user = null;
  });

  it("keeps a broker's lead with them when a plain admin builds its trip", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    const lead = await runUseCase(
      submitInquiry,
      { customerId: client.customerId, source: "PHONE" },
      broker.actor
    );
    expect((await leadRow(lead.inquiryId)).staffUserId).toBe(broker.userId);

    session.user = sessionOf(admin.userId, ["admin"]);
    const boat = await makeBoat();
    const vm = await tripDoor.getComposerData({
      inquiryId: lead.inquiryId,
      boatId: boat.boatId,
      date: tripWindow(36).startsAt.toISOString().slice(0, 10),
    });
    const draft = initialDraft(vm);
    expect(assignDefaultLabel(vm, draft)).toBe(`${broker.name} (their broker)`);
    const trip = await leadDoor.convertInquiry(saveTripInput(draft, lead.inquiryId, SAVE));
    expect((await tripRow(trip.tripId))?.staffUserId).toBe(broker.userId);
    session.user = null;
  });

  it("gives the trip from a broker's client's unassigned lead to the broker, not the admin who builds it", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    // A website form matched by phone alone stays Unassigned; the admin who builds its trip knows the guest.
    const lead = await websiteLead({ phone: client.phone });
    expect(await leadRow(lead.inquiryId)).toMatchObject({
      customerId: client.customerId,
      staffUserId: null,
    });

    session.user = sessionOf(admin.userId, ["admin"]);
    const boat = await makeBoat();
    const vm = await tripDoor.getComposerData({
      inquiryId: lead.inquiryId,
      boatId: boat.boatId,
      date: tripWindow(37).startsAt.toISOString().slice(0, 10),
    });
    const draft = initialDraft(vm);
    expect(assignDefaultLabel(vm, draft)).toBe(`${broker.name} (their broker)`);
    const trip = await leadDoor.convertInquiry(saveTripInput(draft, lead.inquiryId, SAVE));
    expect((await tripRow(trip.tripId))?.staffUserId).toBe(broker.userId);
    session.user = null;
  });
});

describe("Assigning a trip or a lead", () => {
  it("never gives a broker KOS's guest or another broker's client", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(["admin", "superadmin"]);
    const mine = await makeBroker();
    const other = await makeBroker();
    const login = await brokerLogin();

    const boat = await makeBoat();
    const kos = await makeQuotedTrip(admin.actor, boat.boatId);
    for (const by of [admin.actor, founder.actor]) {
      for (const to of [mine.userId, login.userId]) {
        await expect(
          runUseCase(assignTrip, { tripId: kos.tripId, staffUserId: to }, by)
        ).rejects.toThrow(PICK);
      }
    }

    const client = await makeClient(mine.brokerId);
    const tripId = await teamTrip(admin.actor, client.customerId);
    await expect(
      runUseCase(assignTrip, { tripId, staffUserId: other.userId }, founder.actor)
    ).rejects.toThrow(PICK);
    const lead = await websiteLead({ email: client.email });
    await expect(
      runUseCase(
        assignInquiry,
        { inquiryId: lead.inquiryId, staffUserId: other.userId },
        founder.actor
      )
    ).rejects.toThrow(PICK);
    expect((await tripRow(tripId))?.staffUserId).toBe(mine.userId);
    expect((await tripRow(kos.tripId))?.staffUserId).toBe(admin.userId);
  });

  it("lets admins move KOS's trips among admins, and only a super admin take one from a broker", async () => {
    const admin = await makeStaff();
    const other = await makeStaff();
    const founder = await makeStaff(["admin", "superadmin"]);
    const broker = await makeBroker();

    const boat = await makeBoat();
    const kos = await makeQuotedTrip(admin.actor, boat.boatId);
    await runUseCase(assignTrip, { tripId: kos.tripId, staffUserId: other.userId }, admin.actor);
    await runUseCase(assignTrip, { tripId: kos.tripId, staffUserId: null }, admin.actor);
    expect((await tripRow(kos.tripId))?.staffUserId).toBeNull();

    const client = await makeClient(broker.brokerId);
    const tripId = await teamTrip(admin.actor, client.customerId);
    await expect(
      runUseCase(assignTrip, { tripId, staffUserId: other.userId }, admin.actor)
    ).rejects.toThrow(SUPER_ADMIN);
    await expect(
      runUseCase(assignTrip, { tripId, staffUserId: null }, admin.actor)
    ).rejects.toThrow(SUPER_ADMIN);
    await expect(runUseCase(claimTrip, { tripId }, admin.actor)).rejects.toThrow(
      "is already someone else's"
    );
    expect((await tripRow(tripId))?.staffUserId).toBe(broker.userId);

    await runUseCase(assignTrip, { tripId, staffUserId: other.userId }, founder.actor);
    expect((await tripRow(tripId))?.staffUserId).toBe(other.userId);
    // Giving it back is a super admin's too.
    await expect(
      runUseCase(assignTrip, { tripId, staffUserId: broker.userId }, admin.actor)
    ).rejects.toThrow(SUPER_ADMIN);
    await runUseCase(assignTrip, { tripId, staffUserId: broker.userId }, founder.actor);
    expect((await tripRow(tripId))?.staffUserId).toBe(broker.userId);
  });
});
