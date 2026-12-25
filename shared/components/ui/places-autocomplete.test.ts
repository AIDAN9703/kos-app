import { describe, expect, it } from "vitest";
import { nameAndTown } from "./places-autocomplete";

const part = (longText: string, ...types: string[]) => ({ longText, types });
const MIAMI_BEACH = [
  part("Alton Road", "route"),
  part("Miami Beach", "locality", "political"),
  part("Florida", "administrative_area_level_1", "political"),
];

describe("nameAndTown", () => {
  it("names a marina and its town, not its street", () => {
    expect(nameAndTown("Miami Beach Marina", MIAMI_BEACH)).toBe("Miami Beach Marina, Miami Beach");
  });

  it("uses the wider area where there's no town, and the name alone with neither", () => {
    const keys = [part("Florida", "administrative_area_level_1")];
    expect(nameAndTown("Gilbert's Marina", keys)).toBe("Gilbert's Marina, Florida");
    expect(nameAndTown("Gilbert's Marina", [])).toBe("Gilbert's Marina");
  });

  it("leaves a town to its written-out address", () => {
    expect(nameAndTown("Miami Beach", MIAMI_BEACH)).toBeNull();
    expect(nameAndTown(undefined, MIAMI_BEACH)).toBeNull();
  });
});
