import { describe, expect, it } from "vitest";
import {
  ADDED_SOURCE,
  IMPORT_SOURCE_PREFIX,
  isListOnly,
  isListSource,
  NEWS_SOURCE,
} from "./list-only";

const nothing = { hasLogin: false, hasTrip: false, hasLead: false };

describe("isListOnly", () => {
  it("is an address from an import, the news form or Add person", () => {
    for (const source of [`${IMPORT_SOURCE_PREFIX}Boat show`, NEWS_SOURCE, ADDED_SOURCE]) {
      expect(isListSource(source), source).toBe(true);
      expect(isListOnly({ source, ...nothing }), source).toBe(true);
    }
  });

  it("is never someone who came as a guest, whatever they have since", () => {
    for (const source of ["account", "booking", "inquiry", "staff", "website:home", "newsletter"]) {
      expect(isListOnly({ source, ...nothing }), source).toBe(false);
    }
  });

  it("ends the moment they sign up, book or ask", () => {
    const source = `${IMPORT_SOURCE_PREFIX}Boat show`;
    expect(isListOnly({ source, ...nothing, hasLogin: true })).toBe(false);
    expect(isListOnly({ source, ...nothing, hasTrip: true })).toBe(false);
    expect(isListOnly({ source, ...nothing, hasLead: true })).toBe(false);
  });
});
