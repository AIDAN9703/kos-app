import { describe, expect, it } from "vitest";
import { TRIP_STAGES, type TripStage } from "@/shared/domain/values";
import { StageError } from "@/shared/lib/errors";
import {
  STAGE_MOVES,
  assertMove,
  canMove,
  closeStageFor,
  holdsDates,
  isBooked,
  isOpen,
} from "./stages";

/** Every allowed move: "any" money, "none" received, or "some" received. */
const ALLOWED: Record<TripStage, Partial<Record<TripStage, "any" | "none" | "some">>> = {
  REQUESTED: { QUOTED: "any", RESERVED: "any", LOST: "none", CANCELLED: "some" },
  QUOTED: { QUOTED: "any", RESERVED: "any", LOST: "none", CANCELLED: "some" },
  RESERVED: { CONFIRMED: "any", COMPLETED: "any", CANCELLED: "some", LOST: "none" },
  CONFIRMED: { RESERVED: "any", COMPLETED: "any", CANCELLED: "some", LOST: "none" },
  COMPLETED: {},
  LOST: { REQUESTED: "any" },
  CANCELLED: {},
};

describe("every stage move", () => {
  for (const from of TRIP_STAGES) {
    for (const to of TRIP_STAGES) {
      for (const receivedCents of [0, 50_000]) {
        const rule = ALLOWED[from][to];
        const allowed =
          rule === "any" ||
          (rule === "none" && receivedCents === 0) ||
          (rule === "some" && receivedCents > 0);
        it(`${from} → ${to} with ${receivedCents} received is ${allowed ? "allowed" : "refused"}`, () => {
          expect(canMove(from, to, { receivedCents })).toBe(allowed);
          if (allowed) expect(() => assertMove(from, to, { receivedCents })).not.toThrow();
          else expect(() => assertMove(from, to, { receivedCents })).toThrow(StageError);
        });
      }
    }
  }

  it("lists the same moves as STAGE_MOVES", () => {
    for (const from of TRIP_STAGES) {
      expect([...STAGE_MOVES[from]].sort()).toEqual(Object.keys(ALLOWED[from]).sort());
    }
  });
});

describe("assertMove", () => {
  const reason = (from: TripStage, to: TripStage, receivedCents = 0) => {
    try {
      assertMove(from, to, { receivedCents });
    } catch (error) {
      expect(error).toBeInstanceOf(StageError);
      expect((error as StageError).status).toBe(409);
      return (error as StageError).message;
    }
    throw new Error("expected a StageError");
  };

  it("explains each refusal", () => {
    expect(reason("COMPLETED", "RESERVED")).toBe("This trip is Completed: its stage can't change.");
    expect(reason("CANCELLED", "REQUESTED")).toBe(
      "This trip is Cancelled: its stage can't change."
    );
    expect(reason("LOST", "QUOTED")).toBe("This trip is Lost: reopen it first.");
    expect(reason("RESERVED", "QUOTED")).toBe("A Reserved trip can't move to Quoted.");
    expect(reason("QUOTED", "LOST", 100)).toBe(
      "Money was received on this trip: cancel it instead."
    );
    expect(reason("RESERVED", "CANCELLED")).toBe(
      "Nothing was received on this trip: mark it lost instead."
    );
  });
});

describe("closeStageFor", () => {
  it("is CANCELLED with money received and LOST without", () => {
    expect(closeStageFor(1)).toBe("CANCELLED");
    expect(closeStageFor(0)).toBe("LOST");
    expect(closeStageFor(-100)).toBe("LOST");
  });
});

describe("isBooked, isOpen and holdsDates", () => {
  it("follow the stage lists", () => {
    const booked = TRIP_STAGES.filter(isBooked);
    const open = TRIP_STAGES.filter(isOpen);
    const holding = TRIP_STAGES.filter(holdsDates);
    expect(booked).toEqual(["RESERVED", "CONFIRMED", "COMPLETED"]);
    expect(open).toEqual(["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED"]);
    expect(holding).toEqual(["QUOTED", "RESERVED", "CONFIRMED"]);
  });
});
