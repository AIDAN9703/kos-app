import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PayoutPosition } from "@/shared/money";
import type { PayoutLine } from "../payout.types";

const m = vi.hoisted(() => ({
  alertTeam: vi.fn(),
  runUseCase: vi.fn(),
  getPayoutAccount: vi.fn(),
  heldForPausedOwners: vi.fn(),
  heldForPreviousOwners: vi.fn(),
  heldRowsForRelease: vi.fn(),
  linesHoldingTooMuch: vi.fn(),
  stripeReadyOwners: vi.fn(),
  stuckPendingTransfers: vi.fn(),
  tripBoatLabels: vi.fn(),
  unsettledLines: vi.fn(),
  findTransferForPayout: vi.fn(),
  kosAvailableCents: vi.fn(),
  releaseToBank: vi.fn(),
  claimMadeUpTransfer: vi.fn(),
  reverseHeld: vi.fn(),
  sendClaimedTransfer: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("../queries/payouts.reads", () => ({
  getPayoutAccount: m.getPayoutAccount,
  heldForPausedOwners: m.heldForPausedOwners,
  heldForPreviousOwners: m.heldForPreviousOwners,
  heldRowsForRelease: m.heldRowsForRelease,
  linesHoldingTooMuch: m.linesHoldingTooMuch,
  stripeReadyOwners: m.stripeReadyOwners,
  stuckPendingTransfers: m.stuckPendingTransfers,
  tripBoatLabels: m.tripBoatLabels,
  unsettledLines: m.unsettledLines,
}));
vi.mock("../stripe-connect", () => ({
  findTransferForPayout: m.findTransferForPayout,
  kosAvailableCents: m.kosAvailableCents,
  releaseToBank: m.releaseToBank,
}));
vi.mock("./claim-made-up-transfer", () => ({ claimMadeUpTransfer: m.claimMadeUpTransfer }));
vi.mock("./money-moves.flow", () => ({
  reverseHeld: m.reverseHeld,
  sendClaimedTransfer: m.sendClaimedTransfer,
}));
vi.mock("./record-bank-release", () => ({ recordBankRelease: "recordBankRelease" }));
vi.mock("./record-transfer-result", () => ({ recordTransferResult: "recordTransferResult" }));

const { runDailyPayoutsFlow } = await import("./run-daily-payouts.flow");

const MIAMI = "America/New_York";
const CHICAGO = "America/Chicago";
const PAY = 240_000;

/** Sunday Nov 8's run: 10:00 AM EST, 9:00 AM CST. */
const SUNDAY_RUN = new Date("2026-11-08T15:00:00Z");
const MONDAY_RUN = new Date("2026-11-09T15:00:00Z");

const held: PayoutPosition = {
  owedCents: PAY,
  paidCents: 0,
  heldCents: PAY,
  pendingCents: 0,
  unpaidCents: PAY,
  uncoveredCents: 0,
};

function line(tripBoatId: string, endsAt: string, timezone: string): PayoutLine {
  const ends = new Date(endsAt);
  return {
    tripBoatId,
    tripId: `trip-${tripBoatId}`,
    tripRef: "KOS-1042",
    ownerAccountId: "owner-a",
    boatName: "Kismet",
    startsAt: new Date(ends.getTime() - 4 * 3_600_000),
    endsAt: ends,
    timezone,
    stage: "CONFIRMED",
    position: held,
    hold: null,
    payable: true,
    autoPaid: true,
    releasedAt: ends,
    payeeApproved: true,
    bankApproved: true,
    isHouse: false,
    suggestedAfterCancelCents: null,
  };
}

/** Owner A's held pay, ending Saturday afternoon, after midnight, and late Saturday in Chicago. */
const LINES = [
  line("tb-sat-afternoon", "2026-11-07T19:00:00Z", MIAMI), // 2:00 PM EST Sat
  line("tb-after-midnight", "2026-11-08T05:30:00Z", MIAMI), // 12:30 AM EST Sun
  line("tb-chicago-late", "2026-11-08T05:30:00Z", CHICAGO), // 11:30 PM CST Sat
];

/** What each run released, per owner. */
const released = () =>
  m.heldRowsForRelease.mock.calls.map(([, owner, tripBoatIds]) => ({ owner, tripBoatIds }));

beforeEach(() => {
  vi.clearAllMocks();
  m.stuckPendingTransfers.mockResolvedValue([]);
  m.heldForPreviousOwners.mockResolvedValue([]);
  m.linesHoldingTooMuch.mockResolvedValue([]);
  m.heldForPausedOwners.mockResolvedValue([]);
  m.tripBoatLabels.mockResolvedValue(new Map());
  m.stripeReadyOwners.mockResolvedValue([
    { id: "owner-a", name: "Bayview Marine LLC", stripeAccountId: "acct_a" },
  ]);
  m.unsettledLines.mockImplementation(async (_q: unknown, f: { endedBy: Date }) =>
    LINES.filter((l) => l.endsAt.getTime() <= f.endedBy.getTime())
  );
  m.heldRowsForRelease.mockImplementation(async (_q: unknown, _o: string, ids: string[]) =>
    ids.map((id) => ({ id: `row-${id}`, tripBoatId: id, netCents: PAY, updatedAt: new Date(0) }))
  );
  m.releaseToBank.mockResolvedValue({ payoutId: "po_1" });
  m.runUseCase.mockImplementation(async (_uc: unknown, input: { tripBoatIds: string[] }) =>
    input.tripBoatIds.map((tripBoatId) => ({ tripBoatId, cents: PAY }))
  );
});

describe("runDailyPayoutsFlow and the payout date (8.6)", () => {
  it("releases the trips whose local day after has begun, and only those", async () => {
    const run = await runDailyPayoutsFlow(SUNDAY_RUN);
    // Every trip that's over is read; the payout date picks.
    expect(m.unsettledLines).toHaveBeenCalledWith(
      {},
      { ownerAccountIds: ["owner-a"], endedBy: SUNDAY_RUN },
      SUNDAY_RUN
    );
    expect(released()).toEqual([
      { owner: "owner-a", tripBoatIds: ["tb-sat-afternoon", "tb-chicago-late"] },
    ]);
    expect(m.releaseToBank).toHaveBeenCalledTimes(1);
    expect(m.releaseToBank).toHaveBeenCalledWith(
      expect.objectContaining({ stripeAccount: "acct_a", amountCents: 2 * PAY })
    );
    expect(run).toMatchObject({ released: 2, releasedCents: 2 * PAY, waiting: 0, failed: 0 });
    // A trip that isn't due yet isn't a problem.
    expect(m.alertTeam).not.toHaveBeenCalled();
  });

  it("releases the trip that ended after midnight on Monday's run", async () => {
    await runDailyPayoutsFlow(MONDAY_RUN);
    expect(released()).toEqual([
      {
        owner: "owner-a",
        tripBoatIds: ["tb-sat-afternoon", "tb-after-midnight", "tb-chicago-late"],
      },
    ]);
  });

  it("releases nothing on the trip's own day, however late the run", async () => {
    await runDailyPayoutsFlow(new Date("2026-11-08T04:00:00Z")); // 11:00 PM EST Sat
    expect(released()).toEqual([]);
    expect(m.releaseToBank).not.toHaveBeenCalled();
  });

  it("raises a paused owner's held pay once it's due, not before", async () => {
    m.heldForPausedOwners.mockResolvedValue([
      {
        ownerAccountId: "owner-b",
        ownerName: "Paused Owner",
        tripBoatId: "tb-due",
        tripId: "t1",
        cents: PAY,
      },
      {
        ownerAccountId: "owner-b",
        ownerName: "Paused Owner",
        tripBoatId: "tb-not-due",
        tripId: "t2",
        cents: PAY,
      },
    ]);
    const label = (tripBoatId: string, endsAt: string) => ({
      tripBoatId,
      tripId: "t",
      tripRef: "KOS-1050",
      boatName: "Sea Ray 42",
      startsAt: new Date(new Date(endsAt).getTime() - 4 * 3_600_000),
      endsAt: new Date(endsAt),
      timezone: MIAMI,
    });
    m.tripBoatLabels.mockResolvedValue(
      new Map([
        ["tb-due", label("tb-due", "2026-11-07T19:00:00Z")],
        ["tb-not-due", label("tb-not-due", "2026-11-08T05:30:00Z")],
      ])
    );
    await runDailyPayoutsFlow(SUNDAY_RUN);
    expect(m.heldForPausedOwners).toHaveBeenCalledWith({}, SUNDAY_RUN, ["owner-a"]);
    const alert = m.alertTeam.mock.calls[0][0] as { lines: { label: string; value: string }[] };
    expect(alert.lines).toHaveLength(1);
    expect(alert.lines[0]).toMatchObject({ label: "Paused Owner" });
    expect(alert.lines[0].value).toContain("Sea Ray 42, Sat, Nov 7");
    // Team alerts carry no amounts: the owner's page has the figures.
    expect(JSON.stringify(alert)).not.toContain("$");
  });
});

describe("runDailyPayoutsFlow and a super admin's Release and Approve (B37, B39)", () => {
  it("sends only pay a super admin released, and says nothing about the rest", async () => {
    m.unsettledLines.mockResolvedValue([{ ...LINES[0], releasedAt: null }, LINES[2]]);
    const run = await runDailyPayoutsFlow(SUNDAY_RUN);
    expect(released()).toEqual([{ owner: "owner-a", tripBoatIds: ["tb-chicago-late"] }]);
    expect(m.releaseToBank).toHaveBeenCalledWith(expect.objectContaining({ amountCents: PAY }));
    expect(run).toMatchObject({ released: 1, waiting: 1 });
    // Waiting for a Release is Needs you's and Money's to show, not a problem.
    expect(m.alertTeam).not.toHaveBeenCalled();
  });

  it("holds released pay when their bank changed since it was approved, and tells the team", async () => {
    m.unsettledLines.mockResolvedValue([
      { ...LINES[0], payeeApproved: false, bankApproved: false },
    ]);
    const run = await runDailyPayoutsFlow(SUNDAY_RUN);
    expect(m.heldRowsForRelease).not.toHaveBeenCalled();
    expect(m.releaseToBank).not.toHaveBeenCalled();
    expect(run).toMatchObject({ released: 0, waiting: 1 });
    const alert = m.alertTeam.mock.calls[0][0] as { lines: { label: string; value: string }[] };
    expect(alert.lines[0]).toMatchObject({ label: "Bayview Marine LLC" });
    expect(alert.lines[0].value).toContain("new or changed since a super admin approved it");
  });

  it("makes up nothing from KOS's balance for pay that isn't released", async () => {
    m.unsettledLines.mockResolvedValue([
      {
        ...LINES[0],
        releasedAt: null,
        position: { ...held, heldCents: 0, uncoveredCents: PAY },
      },
    ]);
    await runDailyPayoutsFlow(SUNDAY_RUN);
    expect(m.kosAvailableCents).not.toHaveBeenCalled();
    expect(m.claimMadeUpTransfer).not.toHaveBeenCalled();
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("deposits what's held for a Zelle owner once released, and leaves Zelle with nothing held alone", async () => {
    // Held in their Stripe from a card payment split before they chose Zelle.
    const zelle = { ...LINES[0], autoPaid: false, payeeApproved: false };
    m.unsettledLines.mockResolvedValue([
      zelle,
      { ...LINES[1], autoPaid: false, releasedAt: null },
      { ...LINES[2], autoPaid: false, position: { ...held, heldCents: 0, uncoveredCents: PAY } },
    ]);
    const run = await runDailyPayoutsFlow(MONDAY_RUN);
    expect(released()).toEqual([{ owner: "owner-a", tripBoatIds: ["tb-sat-afternoon"] }]);
    expect(m.kosAvailableCents).not.toHaveBeenCalled();
    // The unreleased one waits for its Release; the Zelle with nothing held is sent by hand.
    expect(run).toMatchObject({ released: 1, waiting: 1 });
    expect(m.alertTeam).not.toHaveBeenCalled();
  });
});
