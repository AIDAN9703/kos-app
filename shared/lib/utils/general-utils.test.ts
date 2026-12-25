import { describe, expect, it } from "vitest";
import { cn, formatDate, isLoginId, isUuid } from "./general-utils";

describe("cn", () => {
  it("keeps a type token beside a text color", () => {
    expect(cn("text-body", "text-foreground")).toBe("text-body text-foreground");
    expect(cn("text-meta text-muted-foreground")).toBe("text-meta text-muted-foreground");
  });

  it("lets a later size replace a type token, and the other way round", () => {
    expect(cn("text-body", "text-lead")).toBe("text-lead");
    expect(cn("text-meta", "text-[13px]")).toBe("text-[13px]");
    expect(cn("text-sm", "text-caption")).toBe("text-caption");
  });

  it("treats the radius tokens as radii", () => {
    expect(cn("rounded-control", "rounded-full")).toBe("rounded-full");
    expect(cn("rounded-2xl", "rounded-card")).toBe("rounded-card");
    expect(cn("rounded-control", "rounded-panel")).toBe("rounded-panel");
  });

  it("treats the shadow tokens as shadows, not shadow colors", () => {
    expect(cn("shadow-xl", "shadow-overlay")).toBe("shadow-overlay");
    expect(cn("shadow-overlay", "shadow-raised")).toBe("shadow-raised");
  });

  it("still merges ordinary colors", () => {
    expect(cn("bg-muted", "bg-glass-inset")).toBe("bg-glass-inset");
  });
});

describe("formatDate", () => {
  it("dates an evening post on the team's day, though it's tomorrow in UTC", () => {
    // 9 PM on Dec 24 in Miami.
    expect(formatDate(new Date("2026-12-25T02:00:00Z"))).toBe("Dec 24, 2026");
    expect(formatDate("2026-12-25T17:00:00Z")).toBe("Dec 25, 2026");
    expect(formatDate(null)).toBe("Not available");
  });
});

describe("isLoginId", () => {
  const id = "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b";

  it("takes a login's id as the database writes it, in lower case", () => {
    expect(isLoginId(id)).toBe(true);
  });

  it("refuses the same id in capitals, though it's still a uuid", () => {
    expect(isUuid(id.toUpperCase())).toBe(true);
    expect(isLoginId(id.toUpperCase())).toBe(false);
  });

  it("refuses anything that isn't a uuid", () => {
    expect(isLoginId("not-an-id")).toBe(false);
    expect(isLoginId("")).toBe(false);
  });
});
