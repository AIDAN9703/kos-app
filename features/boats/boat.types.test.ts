import { describe, expect, it } from "vitest";
import { PUBLIC_BOAT_FIELDS } from "./boat.types";

describe("PUBLIC_BOAT_FIELDS", () => {
  it("leaves out what only a booked guest or staff may read", () => {
    const shown: readonly string[] = PUBLIC_BOAT_FIELDS;
    for (const field of [
      "dockInfo",
      "parkingInfo",
      "ownerNotes",
      "ownerAccountId",
      "markupPercent",
      "registrationNumber",
      "hullId",
      "insuranceInfo",
      "insuranceDocumentUrl",
    ])
      expect(shown).not.toContain(field);
  });
});
