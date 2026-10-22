import { describe, expect, it } from "vitest";
import { confirmationGaps, readyToConfirm } from "./confirmation";

const ok = new Date("2026-07-01T12:00:00Z");
const boat = (
  tripBoatId: string,
  b: { removedAt?: Date | null; ownerConfirmedAt?: Date | null; captainUserId?: string | null } = {}
) => ({
  tripBoatId,
  removedAt: null,
  ownerConfirmedAt: ok,
  captainUserId: "captain-1",
  ...b,
});

describe("confirmationGaps", () => {
  it("lists what each boat still needs", () => {
    expect(
      confirmationGaps([
        boat("tb1"),
        boat("tb2", { ownerConfirmedAt: null }),
        boat("tb3", { captainUserId: null }),
        boat("tb4", { ownerConfirmedAt: null, captainUserId: null }),
      ])
    ).toEqual([
      { tripBoatId: "tb2", missing: ["OWNER_OK"] },
      { tripBoatId: "tb3", missing: ["CAPTAIN"] },
      { tripBoatId: "tb4", missing: ["OWNER_OK", "CAPTAIN"] },
    ]);
  });

  it("skips dropped boats", () => {
    expect(
      confirmationGaps([
        boat("tb1"),
        boat("tb2", { removedAt: ok, ownerConfirmedAt: null, captainUserId: null }),
      ])
    ).toEqual([]);
  });
});

describe("readyToConfirm", () => {
  it("is true only with no gaps", () => {
    expect(readyToConfirm([])).toBe(true);
    expect(readyToConfirm([{ tripBoatId: "tb1", missing: ["CAPTAIN"] }])).toBe(false);
  });
});
