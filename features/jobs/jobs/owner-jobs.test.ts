import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PayoutLine } from "@/features/owner-payouts/payout.types";
import type { PayoutPosition } from "@/shared/money";
import type { StatementPayoutRow, StatementTripBoatRow } from "../queries/jobs.reads";

const m = vi.hoisted(() => ({
  boatsWithInsuranceEnding: vi.fn(),
  activeRegionTimezones: vi.fn(),
  statementTripBoats: vi.fn(),
  statementPayouts: vi.fn(),
  teamRecipients: vi.fn(),
  ownerPayRecipients: vi.fn(),
  payoutLines: vi.fn(),
  sendMessage: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { fake: "db" } }));
vi.mock("../queries/jobs.reads", () => ({
  boatsWithInsuranceEnding: m.boatsWithInsuranceEnding,
  activeRegionTimezones: m.activeRegionTimezones,
  statementTripBoats: m.statementTripBoats,
  statementPayouts: m.statementPayouts,
}));
vi.mock("@/features/messaging/recipients", () => ({ teamRecipients: m.teamRecipients }));
// owedNowCents is owner-payouts' own rule: the real one, so the statement is checked against it.
vi.mock("@/features/owner-payouts/queries/payouts.reads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/owner-payouts/queries/payouts.reads")>()),
  ownerPayRecipients: m.ownerPayRecipients,
  payoutLines: m.payoutLines,
}));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));

import { insuranceReminders } from "./insurance-reminders";
import { monthlyStatements } from "./monthly-statements";

const NY = "America/New_York";
const ZONES = ["America/Chicago", NY, "Europe/Athens"];
const JANE = [{ email: "jane@x.com", name: "Jane" }];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.sendMessage.mockResolvedValue("sent");
  m.teamRecipients.mockResolvedValue(["team@kos.test"]);
  m.activeRegionTimezones.mockResolvedValue(ZONES);
  m.ownerPayRecipients.mockImplementation(async (_q: unknown, id: string) =>
    id === "o1" ? JANE : []
  );
  m.payoutLines.mockResolvedValue([]);
});

describe("insuranceReminders", () => {
  const now = new Date("2026-10-22T13:00:00Z");
  const boat = (id: string, owner: string, isHouse = false) => ({
    boatId: id,
    boatName: `Boat ${id}`,
    // Midnight UTC on Nov 1 is Oct 31 in New York: the boat can't be booked from then.
    insuranceExpiry: new Date("2026-11-01T00:00:00Z"),
    timezone: NY,
    ownerAccountId: owner,
    ownerIsHouse: isHouse,
  });

  it("reminds the owner and the team, once per boat, expiry, audience and recipient", async () => {
    m.boatsWithInsuranceEnding.mockResolvedValue([boat("b1", "o1")]);

    const result = await insuranceReminders(now);

    expect(m.boatsWithInsuranceEnding).toHaveBeenCalledWith(
      { fake: "db" },
      { after: now, until: new Date("2026-11-21T13:00:00Z") }
    );
    expect(m.ownerPayRecipients).toHaveBeenCalledWith({ fake: "db" }, "o1");
    expect(m.sendMessage.mock.calls.map((c) => c[0])).toEqual([
      {
        dedupeKey: "insurance:b1:2026-10-31:owner:to:jane@x.com",
        channel: "EMAIL",
        template: "owner.insurance_expiring",
        data: {
          boatName: "Boat b1",
          expiry: "2026-10-31",
          audience: "owner",
          boatUrl: "https://kos.test/owner/boats/b1",
        },
        to: { address: "jane@x.com", name: "Jane" },
        audience: "owner",
        links: { ownerAccountId: "o1" },
      },
      {
        dedupeKey: "insurance:b1:2026-10-31:team:to:team@kos.test",
        channel: "EMAIL",
        template: "owner.insurance_expiring",
        data: {
          boatName: "Boat b1",
          expiry: "2026-10-31",
          audience: "team",
          boatUrl: "https://kos.test/admin/boats/b1",
        },
        to: { address: "team@kos.test" },
        audience: "team",
        links: { ownerAccountId: "o1" },
      },
    ]);
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, boats: 1, noOwnerRecipient: 0, noTeamRecipient: 0, sent: 2 },
    });
  });

  it("tells only the team about a house boat, and keys each of several owners", async () => {
    m.boatsWithInsuranceEnding.mockResolvedValue([
      boat("b1", "house", true),
      boat("b2", "o2"),
      boat("b3", "o3"),
    ]);
    m.ownerPayRecipients.mockImplementation(async (_q: unknown, id: string) =>
      id === "o2"
        ? [
            { email: "a@x.com", name: null },
            { email: "b@x.com", name: null },
          ]
        : []
    );

    const result = await insuranceReminders(now);

    expect(m.ownerPayRecipients.mock.calls.map((c) => c[1])).toEqual(["o2", "o3"]);
    expect(m.sendMessage.mock.calls.map((c) => c[0].dedupeKey)).toEqual([
      "insurance:b1:2026-10-31:team:to:team@kos.test",
      "insurance:b2:2026-10-31:owner:to:a@x.com",
      "insurance:b2:2026-10-31:owner:to:b@x.com",
      "insurance:b2:2026-10-31:team:to:team@kos.test",
      "insurance:b3:2026-10-31:team:to:team@kos.test",
    ]);
    expect(result.counts).toMatchObject({ noOwnerRecipient: 1, sent: 5 });
  });

  it("reads nothing more when no insurance is ending", async () => {
    m.boatsWithInsuranceEnding.mockResolvedValue([]);
    expect(await insuranceReminders(now)).toEqual({
      ok: true,
      counts: { errors: 0, boats: 0, noOwnerRecipient: 0, noTeamRecipient: 0 },
    });
    expect(m.ownerPayRecipients).not.toHaveBeenCalled();
    expect(m.sendMessage).not.toHaveBeenCalled();
  });
});

describe("monthlyStatements", () => {
  const firstOfNovember = new Date("2026-11-01T13:00:00Z");

  const tripBoat = (over: Partial<StatementTripBoatRow>): StatementTripBoatRow => ({
    tripBoatId: "tb1",
    ownerAccountId: "o1",
    ownerName: "Jane Smith",
    startsAt: new Date("2026-10-10T14:00:00Z"),
    timezone: NY,
    stage: "COMPLETED",
    removedAt: null,
    ownerPayCents: 100_000,
    ...over,
  });
  const payout = (over: Partial<StatementPayoutRow>): StatementPayoutRow => ({
    payoutId: "p1",
    ownerAccountId: "o1",
    ownerName: "Jane Smith",
    tripBoatId: "tb1",
    tripNumber: 1042,
    boatName: "Azimut",
    tripStartsAt: new Date("2026-10-10T14:00:00Z"),
    timezone: NY,
    amountCents: 60_000,
    reversedCents: 0,
    paidAt: new Date("2026-10-11T15:00:00Z"),
    ...over,
  });
  const position = (owed: number, paid: number): PayoutPosition => ({
    owedCents: owed,
    paidCents: paid,
    heldCents: 0,
    pendingCents: 0,
    unpaidCents: owed - paid,
    uncoveredCents: owed - paid,
  });
  /** What owner-payouts' payoutLines says about one trip boat. */
  const line = (over: Partial<PayoutLine> & { tripBoatId: string }): PayoutLine => ({
    tripId: "t1",
    tripRef: "KOS-1042",
    ownerAccountId: "o1",
    boatName: "Azimut",
    startsAt: new Date("2026-10-10T14:00:00Z"),
    endsAt: new Date("2026-10-10T18:00:00Z"),
    timezone: NY,
    stage: "COMPLETED",
    position: position(100_000, 0),
    hold: null,
    payable: true,
    autoPaid: false,
    releasedAt: null,
    payeeApproved: true,
    bankApproved: true,
    isHouse: false,
    suggestedAfterCancelCents: null,
    ...over,
  });
  const withLines = (lines: PayoutLine[]) =>
    m.payoutLines.mockImplementation(async (_q: unknown, f: { tripBoatIds: string[] }) =>
      lines.filter((l) => f.tripBoatIds.includes(l.tripBoatId))
    );

  it("does nothing after the 3rd of the month", async () => {
    const result = await monthlyStatements(new Date("2026-11-04T13:00:00Z"));
    expect(m.statementTripBoats).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, owners: 0, awaitingDecision: 0, noRecipient: 0 },
      notes: [
        "Statements go out on days 1 to 3 of the month, once last month is over in every region.",
      ],
    });
  });

  it("sends each owner last month's trips, payouts and what's owed now, as Earnings counts it", async () => {
    m.statementTripBoats.mockResolvedValue([
      tripBoat({}),
      // 01:00Z on Nov 1 is still Oct 31 in New York: October.
      tripBoat({
        tripBoatId: "tb2",
        startsAt: new Date("2026-11-01T01:00:00Z"),
        ownerPayCents: 50_000,
      }),
      // Already November locally: not on this statement.
      tripBoat({ tripBoatId: "tb3", startsAt: new Date("2026-11-01T05:00:00Z") }),
      // Cancelled with no owner pay kept: not on it.
      tripBoat({ tripBoatId: "tb4", stage: "CANCELLED", ownerPayCents: null }),
      // Another owner, with no one to send to.
      tripBoat({ tripBoatId: "tb5", ownerAccountId: "o2", ownerName: "Bob" }),
      // A dispute holds the pay: listed, but not owed now.
      tripBoat({
        tripBoatId: "tb7",
        startsAt: new Date("2026-10-20T14:00:00Z"),
        ownerPayCents: 30_000,
      }),
    ]);
    withLines([
      line({ tripBoatId: "tb1", position: position(100_000, 60_000) }),
      line({
        tripBoatId: "tb2",
        tripRef: "KOS-1043",
        startsAt: new Date("2026-11-01T01:00:00Z"),
        position: position(50_000, 0),
      }),
      line({ tripBoatId: "tb5", ownerAccountId: "o2" }),
      line({
        tripBoatId: "tb7",
        tripRef: "KOS-1045",
        boatName: "Sea Ray",
        startsAt: new Date("2026-10-20T14:00:00Z"),
        position: position(30_000, 0),
        hold: "DISPUTE_OPEN",
        payable: false,
      }),
    ]);
    m.statementPayouts.mockResolvedValue([
      payout({}),
      payout({ payoutId: "p2", paidAt: new Date("2026-09-30T15:00:00Z") }), // September
    ]);

    const result = await monthlyStatements(firstOfNovember);

    const range = { from: new Date("2026-09-30T00:00:00Z"), to: new Date("2026-11-02T00:00:00Z") };
    expect(m.statementTripBoats).toHaveBeenCalledWith({ fake: "db" }, range);
    expect(m.payoutLines).toHaveBeenCalledTimes(1);
    expect(m.payoutLines).toHaveBeenCalledWith(
      { fake: "db" },
      { tripBoatIds: ["tb1", "tb2", "tb5", "tb7"] },
      firstOfNovember
    );
    expect(m.ownerPayRecipients.mock.calls.map((c) => c[1])).toEqual(["o1", "o2"]);
    expect(m.sendMessage).toHaveBeenCalledTimes(1);
    expect(m.sendMessage).toHaveBeenCalledWith({
      dedupeKey: "owner_statement:o1:2026-10:to:jane@x.com",
      channel: "EMAIL",
      template: "owner.monthly_statement",
      data: {
        ownerName: "Jane",
        earningsUrl: "https://kos.test/owner/earnings",
        month: "2026-10",
        trips: [
          { tripRef: "KOS-1042", boatName: "Azimut", tripDate: "2026-10-10", amountCents: 100_000 },
          { tripRef: "KOS-1045", boatName: "Sea Ray", tripDate: "2026-10-20", amountCents: 30_000 },
          { tripRef: "KOS-1043", boatName: "Azimut", tripDate: "2026-10-31", amountCents: 50_000 },
        ],
        ownerPayCents: 180_000,
        paidCents: 60_000,
        owedCents: 90_000,
        payouts: [
          { tripRef: "KOS-1042", boatName: "Azimut", tripDate: "2026-10-10", amountCents: 60_000 },
        ],
      },
      to: { address: "jane@x.com", name: "Jane" },
      audience: "owner",
      links: { ownerAccountId: "o1" },
    });
    expect(result).toEqual({
      ok: true,
      counts: { errors: 0, owners: 2, awaitingDecision: 0, noRecipient: 1, sent: 1 },
    });
  });

  it("leaves out a cancelled trip until staff decide the owner pay (rule 9.3)", async () => {
    // Cancelled in October; the trip boat still carries the pay from before the cancellation.
    m.statementTripBoats.mockResolvedValue([
      tripBoat({ stage: "CANCELLED", ownerPayCents: 100_000 }),
    ]);
    m.statementPayouts.mockResolvedValue([]);
    withLines([
      line({
        tripBoatId: "tb1",
        stage: "CANCELLED",
        hold: "CANCELLED_AWAITING_DECISION",
        payable: false,
        suggestedAfterCancelCents: 25_000,
      }),
    ]);

    const waiting = await monthlyStatements(firstOfNovember);
    expect(m.sendMessage).not.toHaveBeenCalled();
    expect(waiting.counts).toMatchObject({ owners: 0, awaitingDecision: 1 });

    // Once staff set it (to 25,000), it's on the statement at the decided amount.
    m.statementTripBoats.mockResolvedValue([
      tripBoat({ stage: "CANCELLED", ownerPayCents: 25_000 }),
    ]);
    withLines([line({ tripBoatId: "tb1", stage: "CANCELLED", position: position(25_000, 0) })]);
    const decided = await monthlyStatements(firstOfNovember);
    expect(m.sendMessage.mock.calls[0][0].data).toMatchObject({
      trips: [{ tripRef: "KOS-1042", amountCents: 25_000 }],
      ownerPayCents: 25_000,
      owedCents: 25_000,
    });
    expect(decided.counts).toMatchObject({ owners: 1, awaitingDecision: 0, sent: 1 });
  });

  it("makes up a run missed on the 1st on the 2nd, under the same key", async () => {
    m.statementTripBoats.mockResolvedValue([tripBoat({})]);
    m.statementPayouts.mockResolvedValue([]);
    withLines([line({ tripBoatId: "tb1" })]);
    m.sendMessage.mockResolvedValueOnce("sent").mockResolvedValueOnce("duplicate");

    await monthlyStatements(new Date("2026-11-02T13:00:00Z"));
    const again = await monthlyStatements(new Date("2026-11-03T13:00:00Z"));

    expect(m.sendMessage.mock.calls.map((c) => [c[0].dedupeKey, c[0].data.month])).toEqual([
      ["owner_statement:o1:2026-10:to:jane@x.com", "2026-10"],
      ["owner_statement:o1:2026-10:to:jane@x.com", "2026-10"],
    ]);
    expect(again.counts).toMatchObject({ duplicate: 1 });
  });

  it("isn't held back by a region far to the east, and lists each trip in one month only", async () => {
    // 13:00Z on Nov 1 is already Nov 2 in Auckland.
    m.activeRegionTimezones.mockResolvedValue([...ZONES, "Pacific/Auckland"]);
    // 12:00Z on Oct 31 is Nov 1 in Auckland, and still October in New York.
    const edge = new Date("2026-10-31T12:00:00Z");
    m.statementTripBoats.mockResolvedValue([
      tripBoat({ startsAt: edge }),
      tripBoat({ tripBoatId: "tb9", startsAt: edge, timezone: "Pacific/Auckland" }),
    ]);
    m.statementPayouts.mockResolvedValue([]);
    withLines([
      line({ tripBoatId: "tb1", startsAt: edge }),
      line({
        tripBoatId: "tb9",
        tripRef: "KOS-1050",
        startsAt: edge,
        timezone: "Pacific/Auckland",
      }),
    ]);

    await monthlyStatements(firstOfNovember);
    await monthlyStatements(new Date("2026-12-01T13:00:00Z"));

    const sent = m.sendMessage.mock.calls.map((c) => [
      c[0].dedupeKey,
      c[0].data.trips.map((t: { tripRef: string }) => t.tripRef),
    ]);
    expect(sent).toEqual([
      ["owner_statement:o1:2026-10:to:jane@x.com", ["KOS-1042"]],
      ["owner_statement:o1:2026-11:to:jane@x.com", ["KOS-1050"]],
    ]);
  });

  it("sends nothing when no owner had a trip or a payout", async () => {
    m.statementTripBoats.mockResolvedValue([]);
    m.statementPayouts.mockResolvedValue([]);
    const result = await monthlyStatements(firstOfNovember);
    expect(m.ownerPayRecipients).not.toHaveBeenCalled();
    expect(result.counts).toMatchObject({ owners: 0 });
  });
});
