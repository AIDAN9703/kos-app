import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TripEmailData } from "@/features/trips/trip-email.types";
import { DEFAULT_POLICY } from "@/shared/domain/policy";
import type { TripStage } from "@/shared/domain/values";
import type { TripMoney } from "@/shared/money";

const m = vi.hoisted(() => ({
  tripsNeedingWork: vi.fn(),
  getTrip: vi.fn(),
  getTripBoats: vi.fn(),
  captainClashTripBoatIds: vi.fn(async () => new Set<string>()),
  getTripEmailData: vi.fn(),
  sendMessage: vi.fn(),
  alertTeam: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { fake: "db" } }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => DEFAULT_POLICY,
}));
vi.mock("@/features/trips/queries/trips.reads", () => ({
  getTrip: m.getTrip,
  tripsNeedingWork: m.tripsNeedingWork,
}));
vi.mock("@/features/trips/queries/trip-boats.reads", () => ({
  getTripBoats: m.getTripBoats,
  captainClashTripBoatIds: m.captainClashTripBoatIds,
}));
vi.mock("@/features/trips/queries/trip-views.reads", () => ({
  getTripEmailData: m.getTripEmailData,
}));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));

import { balanceReminders } from "./balance-reminders";
import { notConfirmedAlerts } from "./not-confirmed-alerts";
import { thankYouEmails } from "./thank-you";
import { tripDetailsEmails } from "./trip-details";

const NY = "America/New_York";

interface TripFixture {
  id: string;
  stage: TripStage;
  noShow?: boolean;
  payLater?: boolean;
  boats: {
    id: string;
    startsAt: string;
    endsAt: string;
    removed?: boolean;
    ownerOk?: boolean;
    captain?: boolean;
  }[];
  email?: string | null;
  dueDate?: string | null;
  balanceCents?: number;
  /** A bank debit still clearing (PROCESSING). */
  clearingCents?: number;
}

const trips = new Map<string, TripFixture>();

function money(t: TripFixture): TripMoney {
  return {
    totalCents: 100_000,
    feeCents: 0,
    receivedCents: 100_000 - (t.balanceCents ?? 0),
    refundedCents: 0,
    paidCents: 100_000 - (t.balanceCents ?? 0),
    clearingCents: t.clearingCents ?? 0,
    balanceCents: t.balanceCents ?? 0,
    refundDueCents: 0,
    depositCents: 50_000,
    dueDate: t.dueDate ?? null,
    requiredToReserveCents: 50_000,
    status: "DEPOSIT_PAID",
    overdue: false,
    disputed: false,
    options: [],
  };
}

function emailData(t: TripFixture): TripEmailData {
  return {
    tripId: t.id,
    tripRef: `KOS-${t.id}`,
    customerName: "Ana Diaz",
    customerEmail: t.email === undefined ? "ana@example.com" : t.email,
    customerPhone: null,
    tripUrl: `https://kos.test/profile/trips/${t.id}`,
    boats: t.boats.map((b) => ({
      tripBoatId: b.id,
      name: `Boat ${b.id}`,
      localWhen: "Sat, Oct 24, 10:00 AM",
      dockInfo: null,
      parkingInfo: null,
      pickupLocation: null,
      guestCount: 6,
    })),
    lines: [],
    money: money(t),
    occasion: null,
    timezone: NY,
  };
}

function addTrip(t: TripFixture) {
  trips.set(t.id, t);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  trips.clear();
  m.getTrip.mockImplementation(async (_q: unknown, id: string) => {
    const t = trips.get(id);
    return t
      ? {
          id: t.id,
          stage: t.stage,
          customerId: `cust-${t.id}`,
          noShow: t.noShow ?? false,
          payLaterSetAt: t.payLater ? new Date("2026-10-01T00:00:00Z") : null,
        }
      : null;
  });
  m.getTripBoats.mockImplementation(async (_q: unknown, id: string) =>
    (trips.get(id)?.boats ?? []).map((b) => ({
      id: b.id,
      boatName: `Boat ${b.id}`,
      startsAt: new Date(b.startsAt),
      endsAt: new Date(b.endsAt),
      removedAt: b.removed ? new Date("2026-10-01T00:00:00Z") : null,
      ownerConfirmedAt: b.ownerOk ? new Date("2026-10-01T00:00:00Z") : null,
      captainUserId: b.captain ? "captain-1" : null,
    }))
  );
  m.getTripEmailData.mockImplementation(async (_q: unknown, id: string) =>
    emailData(trips.get(id)!)
  );
  m.sendMessage.mockResolvedValue("sent");
  m.alertTeam.mockResolvedValue(["sent"]);
});

describe("notConfirmedAlerts", () => {
  const now = new Date("2026-10-22T13:00:00Z");

  it("alerts the team once per Reserved trip starting soon, with what's missing", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats: [
        {
          id: "b1",
          startsAt: "2026-10-24T14:00:00Z",
          endsAt: "2026-10-24T18:00:00Z",
          ownerOk: true,
        },
        { id: "b2", startsAt: "2026-10-23T14:00:00Z", endsAt: "2026-10-23T18:00:00Z" },
      ],
    });
    // The read keys the alert by the trip's first start; the same item twice is one alert.
    const dueKey = "team:not_confirmed:t1:2026-10-23T14:00:00.000Z";
    m.tripsNeedingWork.mockResolvedValue([
      { tripId: "t1", dueKey },
      { tripId: "t1", dueKey },
    ]);

    const result = await notConfirmedAlerts(now);

    expect(m.tripsNeedingWork).toHaveBeenCalledWith(
      { fake: "db" },
      "not_confirmed",
      now,
      DEFAULT_POLICY
    );
    expect(m.alertTeam).toHaveBeenCalledTimes(1);
    const alert = m.alertTeam.mock.calls[0][0];
    expect(alert).toMatchObject({
      kind: "not_confirmed",
      tripId: "t1",
      dedupeKey: "team:not_confirmed:t1:2026-10-23T14:00:00.000Z",
      link: "https://kos.test/admin/trips/t1",
    });
    expect(alert.lines).toEqual(
      expect.arrayContaining([
        { label: "Boat b1", value: "Needs a captain" },
        { label: "Boat b2", value: "Needs the owner's OK and a captain" },
      ])
    );
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, candidates: 1, notDue: 0, noTeamRecipient: 0, sent: 1 },
    });
  });

  it("names a captain who's on another trip then, when that's all that's left", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats: [
        {
          id: "b1",
          startsAt: "2026-10-23T14:00:00Z",
          endsAt: "2026-10-23T18:00:00Z",
          ownerOk: true,
          captain: true,
        },
      ],
    });
    m.tripsNeedingWork.mockResolvedValue([
      { tripId: "t1", dueKey: "team:not_confirmed:t1:2026-10-23T14:00:00.000Z" },
    ]);
    m.captainClashTripBoatIds.mockResolvedValueOnce(new Set(["b1"]));
    await notConfirmedAlerts(now);
    expect(m.alertTeam.mock.calls[0][0].lines).toContainEqual({
      label: "Boat b1",
      value: "Needs another captain (this one is on another trip then)",
    });
  });

  it("counts what each recipient's alert did, not that an alert was attempted", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats: [{ id: "b1", startsAt: "2026-10-23T14:00:00Z", endsAt: "2026-10-23T18:00:00Z" }],
    });
    m.tripsNeedingWork.mockResolvedValue([
      { tripId: "t1", dueKey: "team:not_confirmed:t1:2026-10-23T14:00:00.000Z" },
    ]);

    // The first tick in the window, to two staff, off production.
    m.alertTeam.mockResolvedValueOnce(["redirected", "redirected"]);
    expect((await notConfirmedAlerts(now)).counts).toEqual({
      errors: 0,
      candidates: 1,
      notDue: 0,
      noTeamRecipient: 0,
      redirected: 2,
    });

    // Every later tick in the window: the dedupe key holds, nothing goes out.
    m.alertTeam.mockResolvedValueOnce(["duplicate", "duplicate"]);
    const repeat = await notConfirmedAlerts(now);
    expect(repeat).toEqual({
      ok: true,
      counts: { errors: 0, candidates: 1, notDue: 0, noTeamRecipient: 0, duplicate: 2 },
    });

    // Nobody to alert (no staff owner, ADMIN_ALERT_EMAIL unset off production).
    m.alertTeam.mockResolvedValueOnce([]);
    expect((await notConfirmedAlerts(now)).counts).toEqual({
      errors: 0,
      candidates: 1,
      notDue: 0,
      noTeamRecipient: 1,
    });

    // An alert that couldn't go out makes the run not ok.
    m.alertTeam.mockResolvedValueOnce(["failed"]);
    const failed = await notConfirmedAlerts(now);
    expect(failed.ok).toBe(false);
    expect(failed.counts).toMatchObject({ failed: 1 });
  });

  it("skips trips confirmed or rescheduled since the read, and keeps going past a failing trip", async () => {
    addTrip({
      id: "t1",
      stage: "CONFIRMED",
      boats: [{ id: "b1", startsAt: "2026-10-23T14:00:00Z", endsAt: "2026-10-23T18:00:00Z" }],
    });
    // Moved to the 30th after the read keyed it for the 23rd.
    addTrip({
      id: "t2",
      stage: "RESERVED",
      boats: [{ id: "b2", startsAt: "2026-10-30T14:00:00Z", endsAt: "2026-10-30T18:00:00Z" }],
    });
    addTrip({
      id: "t4",
      stage: "RESERVED",
      boats: [{ id: "b4", startsAt: "2026-10-23T14:00:00Z", endsAt: "2026-10-23T18:00:00Z" }],
    });
    m.tripsNeedingWork.mockResolvedValue(
      ["t1", "t2", "t3", "t4"].map((tripId) => ({
        tripId,
        dueKey: `team:not_confirmed:${tripId}:2026-10-23T14:00:00.000Z`,
      }))
    );
    m.getTrip.mockImplementation(async (_q: unknown, id: string) => {
      if (id === "t3") throw new Error("read failed");
      const t = trips.get(id)!;
      return { id, stage: t.stage, customerId: "c", noShow: false, payLaterSetAt: null };
    });

    const result = await notConfirmedAlerts(now);

    expect(m.alertTeam).toHaveBeenCalledTimes(1);
    expect(m.alertTeam.mock.calls[0][0].tripId).toBe("t4");
    expect(result.ok).toBe(false);
    expect(result.counts).toMatchObject({ candidates: 4, notDue: 2, errors: 1, sent: 1 });
    expect(result.notes).toEqual(["trip t3: read failed"]);
  });
});

describe("tripDetailsEmails", () => {
  const now = new Date("2026-10-23T13:30:00Z"); // 9:30 EDT
  const detailsKey = (tripBoatId: string, startsAt = "2026-10-24T14:00:00.000Z") =>
    `trip_details:${tripBoatId}:${startsAt}`;

  it("emails the guest once per boat starting within 48 hours", async () => {
    addTrip({
      id: "t1",
      stage: "CONFIRMED",
      boats: [
        { id: "b1", startsAt: "2026-10-24T14:00:00Z", endsAt: "2026-10-24T18:00:00Z" },
        { id: "b2", startsAt: "2026-10-28T14:00:00Z", endsAt: "2026-10-28T18:00:00Z" },
      ],
    });
    m.tripsNeedingWork.mockResolvedValue([
      { tripId: "t1", tripBoatId: "b1", dueKey: detailsKey("b1") },
    ]);
    m.sendMessage.mockResolvedValueOnce("duplicate");

    const result = await tripDetailsEmails(now);

    expect(m.sendMessage).toHaveBeenCalledTimes(1);
    expect(m.sendMessage).toHaveBeenCalledWith({
      dedupeKey: "trip_details:b1:2026-10-24T14:00:00.000Z",
      channel: "EMAIL",
      template: "guest.trip_details",
      data: { trip: emailData(trips.get("t1")!), tripBoatId: "b1" },
      to: { address: "ana@example.com", name: "Ana Diaz" },
      audience: "guest",
      links: { customerId: "cust-t1", tripId: "t1" },
    });
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, candidates: 1, notDue: 0, noEmail: 0, duplicate: 1 },
    });
  });

  it("sends for the boats the read named, at the start it keyed", async () => {
    const boats = [
      { id: "b1", startsAt: "2026-10-24T14:00:00Z", endsAt: "2026-10-24T18:00:00Z" },
      { id: "b2", startsAt: "2026-10-24T15:00:00Z", endsAt: "2026-10-24T19:00:00Z" },
    ];
    addTrip({ id: "t1", stage: "RESERVED", boats });
    m.tripsNeedingWork.mockResolvedValue([
      { tripId: "t1", tripBoatId: "b2", dueKey: detailsKey("b2", "2026-10-24T15:00:00.000Z") },
    ]);
    await tripDetailsEmails(now);
    expect(m.sendMessage.mock.calls.map((c) => [c[0].data.tripBoatId, c[0].dedupeKey])).toEqual([
      ["b2", "trip_details:b2:2026-10-24T15:00:00.000Z"],
    ]);

    m.sendMessage.mockClear();
    m.tripsNeedingWork.mockResolvedValue([
      // Rescheduled since the read keyed it: the next run sends the new details.
      { tripId: "t1", tripBoatId: "b1", dueKey: detailsKey("b1", "2026-10-24T13:00:00.000Z") },
      { tripId: "t1", tripBoatId: "b2", dueKey: detailsKey("b2", "2026-10-24T15:00:00.000Z") },
      { tripId: "t1", dueKey: "trip_details:?" },
    ]);
    const result = await tripDetailsEmails(now);
    expect(m.sendMessage.mock.calls.map((c) => c[0].data.tripBoatId)).toEqual(["b2"]);
    expect(result.counts).toMatchObject({ candidates: 3, notDue: 2, sent: 1 });
  });

  it("skips guests with no email, and boats dropped since the read", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats: [{ id: "b1", startsAt: "2026-10-24T14:00:00Z", endsAt: "2026-10-24T18:00:00Z" }],
    });
    addTrip({
      id: "t2",
      stage: "RESERVED",
      email: null,
      boats: [{ id: "b2", startsAt: "2026-10-24T14:00:00Z", endsAt: "2026-10-24T18:00:00Z" }],
    });
    addTrip({
      id: "t3",
      stage: "CONFIRMED",
      boats: [
        {
          id: "b3",
          startsAt: "2026-10-24T14:00:00Z",
          endsAt: "2026-10-24T18:00:00Z",
          removed: true,
        },
      ],
    });
    m.tripsNeedingWork.mockResolvedValue([
      { tripId: "t1", tripBoatId: "b1", dueKey: detailsKey("b1") },
      { tripId: "t2", tripBoatId: "b2", dueKey: detailsKey("b2") },
      { tripId: "t3", tripBoatId: "b3", dueKey: detailsKey("b3") },
    ]);

    const result = await tripDetailsEmails(now);
    expect(result.counts).toMatchObject({ sent: 1, noEmail: 1, notDue: 1 });
    expect(m.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("is not ok when a send failed (retry-messages re-sends it)", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats: [{ id: "b1", startsAt: "2026-10-24T14:00:00Z", endsAt: "2026-10-24T18:00:00Z" }],
    });
    m.tripsNeedingWork.mockResolvedValue([
      { tripId: "t1", tripBoatId: "b1", dueKey: detailsKey("b1") },
    ]);
    m.sendMessage.mockResolvedValue("failed");
    expect((await tripDetailsEmails(now)).ok).toBe(false);
  });
});

describe("balanceReminders", () => {
  const boats = [{ id: "b1", startsAt: "2026-11-17T15:00:00Z", endsAt: "2026-11-17T19:00:00Z" }];
  const tenAm = (d: string) => new Date(`${d}T15:00:00Z`); // EST
  const work = (dueKey: string) => m.tripsNeedingWork.mockResolvedValue([{ tripId: "t1", dueKey }]);

  beforeEach(() => {
    addTrip({ id: "t1", stage: "RESERVED", boats, dueDate: "2026-11-10", balanceCents: 50_000 });
  });

  it("sends the reminder the read asked for, keyed by trip and due date", async () => {
    // Any day from the reminder date to the due date: the read's window, not the job's.
    work("balance_reminder:t1:2026-11-10");
    const result = await balanceReminders(tenAm("2026-11-08"));
    expect(m.tripsNeedingWork).toHaveBeenCalledWith(
      { fake: "db" },
      "balance",
      tenAm("2026-11-08"),
      DEFAULT_POLICY
    );
    expect(m.sendMessage).toHaveBeenCalledWith({
      dedupeKey: "balance_reminder:t1:2026-11-10",
      channel: "EMAIL",
      template: "guest.balance_reminder",
      data: { trip: emailData(trips.get("t1")!), dueDate: "2026-11-10" },
      to: { address: "ana@example.com", name: "Ana Diaz" },
      audience: "guest",
      links: { customerId: "cust-t1", tripId: "t1" },
    });
    expect(result.counts).toMatchObject({ reminders: 1, sent: 1 });
  });

  it("sends balance due on the day", async () => {
    work("balance_due:t1:2026-11-10");
    await balanceReminders(tenAm("2026-11-10"));
    expect(m.sendMessage.mock.calls[0][0]).toMatchObject({
      dedupeKey: "balance_due:t1:2026-11-10",
      template: "guest.balance_due",
    });
  });

  it("alerts the team after the due date, never the guest, and names no amount", async () => {
    work("team:overdue:t1:2026-11-10");
    const result = await balanceReminders(tenAm("2026-11-11"));
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "overdue",
        tripId: "t1",
        dedupeKey: "team:overdue:t1:2026-11-10",
        lines: expect.arrayContaining([{ label: "Clearing", value: null }]),
        note: "Decide whether to remind the guest, move the due date or cancel.",
        figures: "trip",
      })
    );
    // Team alerts carry no amounts: the trip page shows the balance.
    expect(JSON.stringify(m.alertTeam.mock.calls[0][0])).not.toContain("$");
    expect(result.counts).toMatchObject({ overdueAlerts: 1, sent: 1 });
  });

  it("says there's no pay link to send when a bank payment is clearing for part of an overdue balance", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats,
      dueDate: "2026-11-10",
      balanceCents: 50_000,
      clearingCents: 20_000,
    });
    work("team:overdue:t1:2026-11-10");
    await balanceReminders(tenAm("2026-11-11"));
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "overdue",
        lines: expect.arrayContaining([{ label: "Clearing", value: "A bank payment is clearing" }]),
        note: "A bank payment is clearing for part of this balance. The guest can pay the rest online once it lands: collect it another way, move the due date or wait.",
      })
    );
    expect(JSON.stringify(m.alertTeam.mock.calls[0][0])).not.toContain("$");
  });

  it("counts an overdue alert already sent as a duplicate, and nobody to alert", async () => {
    work("team:overdue:t1:2026-11-10");
    m.alertTeam.mockResolvedValueOnce(["duplicate"]);
    const repeat = await balanceReminders(tenAm("2026-11-12"));
    expect(repeat.ok).toBe(true);
    expect(repeat.counts).toMatchObject({ overdueAlerts: 1, duplicate: 1, noTeamRecipient: 0 });
    expect(repeat.counts).not.toHaveProperty("sent");

    m.alertTeam.mockResolvedValueOnce([]);
    const nobody = await balanceReminders(tenAm("2026-11-12"));
    expect(nobody.counts).toMatchObject({ overdueAlerts: 1, noTeamRecipient: 1 });
    expect(nobody.counts).not.toHaveProperty("sent");
  });

  it("leaves alone a balance that a bank debit still clearing covers", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats,
      dueDate: "2026-11-10",
      balanceCents: 50_000,
      clearingCents: 50_000,
    });
    work("balance_due:t1:2026-11-10");
    const due = await balanceReminders(tenAm("2026-11-10"));
    work("team:overdue:t1:2026-11-10");
    const overdue = await balanceReminders(tenAm("2026-11-11"));
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(m.alertTeam).not.toHaveBeenCalled();
    expect(due.counts).toMatchObject({ notDue: 1 });
    expect(overdue.counts).toMatchObject({ notDue: 1 });
  });

  it("waits for the next run when staff moved the due date after the read", async () => {
    work("balance_due:t1:2026-11-07");
    const result = await balanceReminders(tenAm("2026-11-07"));
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(result.counts).toMatchObject({ notDue: 1 });
  });

  it("leaves pay-later trips to the team", async () => {
    addTrip({
      id: "t1",
      stage: "RESERVED",
      boats,
      dueDate: "2026-11-10",
      balanceCents: 50_000,
      payLater: true,
    });
    work("balance_due:t1:2026-11-10");
    const result = await balanceReminders(tenAm("2026-11-10"));
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(result.counts).toMatchObject({ notDue: 1 });
  });
});

describe("thankYouEmails", () => {
  const boats = [{ id: "b1", startsAt: "2026-10-20T14:00:00Z", endsAt: "2026-10-20T22:00:00Z" }];
  const now = new Date("2026-10-21T14:30:00Z"); // 10:30 EDT the day after

  it("thanks the guest once per trip, with the review link when set", async () => {
    vi.stubEnv("GUEST_REVIEW_URL", "https://g.page/kos/review");
    addTrip({ id: "t1", stage: "COMPLETED", boats });
    m.tripsNeedingWork.mockResolvedValue([{ tripId: "t1", dueKey: "thank_you:t1" }]);

    const result = await thankYouEmails(now);

    expect(m.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        dedupeKey: "thank_you:t1",
        template: "guest.thank_you",
        data: { trip: emailData(trips.get("t1")!), reviewUrl: "https://g.page/kos/review" },
      })
    );
    expect(result.counts).toMatchObject({ sent: 1 });
    vi.unstubAllEnvs();
  });

  it("never thanks a no-show", async () => {
    addTrip({ id: "t1", stage: "COMPLETED", noShow: true, boats });
    m.tripsNeedingWork.mockResolvedValue([{ tripId: "t1", dueKey: "thank_you:t1" }]);
    const result = await thankYouEmails(now);
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(result.counts).toMatchObject({ notDue: 1 });
  });
});
