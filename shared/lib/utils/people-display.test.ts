import { describe, expect, it } from "vitest";
import {
  adminInitials,
  initials,
  isPlaceholderEmail,
  mailableEmail,
  personInitials,
} from "./people-display";

describe("initials", () => {
  it("takes the first letters of the first two words", () => {
    expect(initials("Maria Alvarez")).toBe("MA");
    expect(initials("bayview marine llc")).toBe("BM");
  });
  it("uses two letters of a single word, and ? for nothing", () => {
    expect(initials("Kismet")).toBe("KI");
    expect(initials("A")).toBe("A");
    expect(initials("   ")).toBe("?");
  });
  it("skips punctuation", () => {
    expect(initials("(Dan) O'Neil")).toBe("DO");
  });
});

describe("personInitials", () => {
  it("takes two names' first letters, and one name's first letter alone", () => {
    expect(personInitials("Ada Reyes")).toBe("AR");
    expect(personInitials("Dan")).toBe("D");
    expect(personInitials("(Dan) O'Neil")).toBe("DO");
    expect(personInitials("  ")).toBe("?");
  });
});

describe("adminInitials", () => {
  it("takes the first letters of the first two names", () => {
    expect(adminInitials("dan ortiz lopez")).toBe("DO");
    expect(adminInitials("Luke")).toBe("L");
  });
});

describe("placeholder emails", () => {
  it("recognises a stand-in login address, whatever its case or spaces", () => {
    expect(isPlaceholderEmail("leo@kos.placeholder")).toBe(true);
    expect(isPlaceholderEmail(" Leo.Captain@KOS.Placeholder ")).toBe(true);
  });

  it("leaves real addresses, and nothing at all, alone", () => {
    expect(isPlaceholderEmail("leo@kosyachts.com")).toBe(false);
    expect(isPlaceholderEmail("placeholder@kos.com")).toBe(false);
    expect(isPlaceholderEmail(null)).toBe(false);
    expect(isPlaceholderEmail("")).toBe(false);
  });

  it("gives the address to write to, or null", () => {
    expect(mailableEmail("dan@example.com")).toBe("dan@example.com");
    expect(mailableEmail("leo@kos.placeholder")).toBeNull();
    expect(mailableEmail(null)).toBeNull();
    expect(mailableEmail("")).toBeNull();
  });
});
