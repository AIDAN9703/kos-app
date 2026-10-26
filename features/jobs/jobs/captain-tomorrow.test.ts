import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptainSheetFacts } from "@/features/crew/domain/captain-sheet";

const m = vi.hoisted(() => ({
  listBookedCaptainedBoatsStarting: vi.fn(),
  getCaptainSheet: vi.fn(),
  sendMessage: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { fake: "db" } }));
vi.mock("@/features/crew/queries/captain-sheet.reads", () => ({
  listBookedCaptainedBoatsStarting: m.listBookedCaptainedBoatsStarting,
  getCaptainSheet: m.getCaptainSheet,
}));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage }));

import { sendCaptainAssignedFlow } from "@/features/crew/use-cases/captain-notices.flow";
import { captainTomorrowNotices } from "./captain-tomorrow";

/** The daily run: 13:00 UTC on Sat Nov 7 2026, 8:00 AM in Miami. */
const NOW = new Date("2026-11-07T13:00:00Z");

function boat(over: Partial<CaptainSheetFacts> = {}): CaptainSheetFacts {
  return {
    tripId: "trip-1",
    tripNumber: 1047,
    stage: "CONFIRMED",
    timezone: "America/New_York",
    occasion: null,
    guestNotes: null,
    guestName: "Maria Alvarez",
    tripBoatId: "tb-1",
    boatName: "Wavelength",
    dockInfo: "Miami Beach Marina",
    pickupLocation: null,
    startsAt: new Date("2026-11-08T18:00:00Z"),
    endsAt: new Date("2026-11-09T00:00:00Z"),
    guestCount: 14,
    removedAt: null,
    captain: {
      userId: "dan",
      name: "Dan Ortiz",
      email: "dan@kos.test",
      phone: "+13055550111",
      smsNotifications: "IMPORTANT_ONLY",
    },
    ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  m.sendMessage.mockResolvedValue("sent");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("captainTomorrowNotices", () => {
  it("reminds the captain of each boat starting tomorrow, by email and text, once per boat, captain and start", async () => {
    m.listBookedCaptainedBoatsStarting.mockResolvedValue([boat()]);
    const out = await captainTomorrowNotices(NOW);

    expect(m.listBookedCaptainedBoatsStarting).toHaveBeenCalledWith(
      { fake: "db" },
      NOW,
      new Date("2026-11-09T13:00:00Z")
    );
    const key = "captain_tomorrow:tb-1:dan:2026-11-08T18:00:00.000Z";
    expect(
      m.sendMessage.mock.calls.map(([msg]) => [msg.dedupeKey, msg.channel, msg.to.address])
    ).toEqual([
      [key, "EMAIL", "dan@kos.test"],
      [`${key}:to:+13055550111`, "SMS", "+13055550111"],
    ]);
    const [email] = m.sendMessage.mock.calls[0]!;
    expect(email).toMatchObject({
      template: "captain.trip_tomorrow",
      audience: "crew",
      links: { tripId: "trip-1" },
      data: { sheet: { tripRef: "KOS-1047", boatName: "Wavelength", booked: true } },
    });
    expect(out).toEqual({
      ok: true,
      counts: { errors: 0, candidates: 1, notTomorrow: 0, sent: 2 },
    });
  });

  it("skips boats that aren't tomorrow in their zone, and texts nobody who turned texts off", async () => {
    m.listBookedCaptainedBoatsStarting.mockResolvedValue([
      boat({ tripBoatId: "tb-today", startsAt: new Date("2026-11-07T20:00:00Z") }),
      boat({ tripBoatId: "tb-later", startsAt: new Date("2026-11-09T14:00:00Z") }),
      boat({
        tripBoatId: "tb-2",
        captain: { ...boat().captain!, smsNotifications: "NONE" },
      }),
    ]);
    const out = await captainTomorrowNotices(NOW);
    expect(m.sendMessage.mock.calls.map(([msg]) => [msg.dedupeKey, msg.channel])).toEqual([
      ["captain_tomorrow:tb-2:dan:2026-11-08T18:00:00.000Z", "EMAIL"],
    ]);
    expect(out.counts).toMatchObject({ candidates: 3, notTomorrow: 2, sent: 1 });
  });

  it("counts a failed send, and one boat throwing never stops the rest", async () => {
    m.listBookedCaptainedBoatsStarting.mockResolvedValue([
      boat({ tripBoatId: "tb-bad", timezone: "Not/AZone" }),
      boat({ captain: { ...boat().captain!, phone: null } }),
    ]);
    m.sendMessage.mockResolvedValue("failed");
    const out = await captainTomorrowNotices(NOW);
    expect(out.ok).toBe(false);
    expect(out.counts).toMatchObject({ errors: 1, failed: 1 });
  });
});

describe("sendCaptainAssignedFlow", () => {
  const input = {
    tripBoatId: "tb-1",
    captainUserId: "dan",
    dedupeKey: "captain_assigned:tb-1:dan:2026-10-22T15:04:00.000Z",
    issuedAt: "2026-10-22T15:04:00.000Z",
  };

  it("sends the trip sheet with its invite stamp, by email and text", async () => {
    m.getCaptainSheet.mockResolvedValue(boat({ stage: "QUOTED" }));
    expect(await sendCaptainAssignedFlow(input)).toEqual(["sent", "sent"]);
    const [email] = m.sendMessage.mock.calls[0]!;
    expect(email).toMatchObject({
      dedupeKey: input.dedupeKey,
      template: "captain.trip_assigned",
      data: { issuedAt: input.issuedAt, sheet: { booked: false } },
    });
    expect(m.sendMessage.mock.calls[1]![0].dedupeKey).toBe(`${input.dedupeKey}:to:+13055550111`);
  });

  it("sends nothing once the boat has another captain, is dropped or the trip closed", async () => {
    for (const facts of [
      boat({ captain: { ...boat().captain!, userId: "someone-else" } }),
      boat({ removedAt: new Date() }),
      boat({ stage: "CANCELLED" }),
      null,
    ]) {
      m.getCaptainSheet.mockResolvedValue(facts);
      expect(await sendCaptainAssignedFlow(input)).toEqual([]);
    }
    expect(m.sendMessage).not.toHaveBeenCalled();
  });

  it("never throws when the read fails", async () => {
    m.getCaptainSheet.mockRejectedValue(new Error("database down"));
    expect(await sendCaptainAssignedFlow(input)).toEqual(["failed"]);
  });
});
