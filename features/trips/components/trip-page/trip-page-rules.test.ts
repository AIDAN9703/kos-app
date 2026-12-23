import { describe, expect, it } from "vitest";
import type { TripStage } from "@/shared/domain/values";
import type { TripPageVM } from "../../trip-page.types";
import { codeChange, pageRights } from "./trip-page-rules";

/** Only what pageRights reads: the stage, who has the trip, and the viewer's trip:edit. */
function trip(stage: TripStage, staffUserId: string | null, canEdit: boolean): TripPageVM {
  return {
    stage,
    staff: staffUserId ? { userId: staffUserId, name: "Someone" } : null,
    viewer: { userId: "u-broker", canEdit },
  } as TripPageVM;
}

describe("pageRights", () => {
  it("lets the team send and change any trip, booked ones too", () => {
    expect(pageRights(trip("CONFIRMED", "u-other", true))).toEqual({
      canSend: true,
      canChange: true,
      open: true,
      editOpen: true,
      canPrice: true,
    });
    expect(pageRights(trip("COMPLETED", null, true))).toMatchObject({
      canChange: true,
      editOpen: false,
      canPrice: true,
    });
  });

  it("lets a broker change their own trip only until it's booked, and send any time", () => {
    for (const stage of ["REQUESTED", "QUOTED"] as const) {
      expect(pageRights(trip(stage, "u-broker", false))).toMatchObject({
        canSend: true,
        canChange: true,
        editOpen: true,
        canPrice: true,
      });
    }
    for (const stage of ["RESERVED", "CONFIRMED", "COMPLETED"] as const) {
      expect(pageRights(trip(stage, "u-broker", false))).toMatchObject({
        canSend: true,
        canChange: false,
        editOpen: false,
        canPrice: false,
      });
    }
  });

  it("offers nothing on a trip that isn't theirs (an admin in the broker portal)", () => {
    expect(pageRights(trip("QUOTED", "u-other", false))).toMatchObject({
      canSend: false,
      canChange: false,
      editOpen: false,
      canPrice: false,
    });
    expect(pageRights(trip("REQUESTED", null, false)).canSend).toBe(false);
  });
});

describe("the price editor's code box", () => {
  it("leaves the trip's own code alone, however it's typed", () => {
    expect(codeChange("HOLIDAY", " holiday ")).toEqual({ kind: "KEPT" });
    expect(codeChange(null, "  ")).toEqual({ kind: "KEPT" });
  });

  it("takes it off when the box is emptied, and checks any other code", () => {
    expect(codeChange("HOLIDAY", "")).toEqual({ kind: "TAKEN_OFF" });
    expect(codeChange("HOLIDAY", "sail200")).toEqual({ kind: "NEW", code: "SAIL200" });
    expect(codeChange(null, "SAIL200")).toEqual({ kind: "NEW", code: "SAIL200" });
  });
});
