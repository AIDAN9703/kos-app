import { describe, expect, it } from "vitest";
import { cn } from "./general-utils";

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
