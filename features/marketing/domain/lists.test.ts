import { describe, expect, it } from "vitest";
import {
  AUDIENCE_ALL,
  checkImportListName,
  importConsentSource,
  importedName,
  importSource,
  listLabel,
  marketingStatus,
  maskEmail,
  resendNameParts,
  segmentName,
} from "./lists";
import {
  campaignProblem,
  emptyAudienceProblem,
  pendingProblem,
  scheduleProblem,
} from "./campaign-rules";

describe("listLabel and segmentName", () => {
  it("names lists on screen in the app's words", () => {
    expect(listLabel("import:QuickBooks")).toBe("QuickBooks");
    expect(listLabel("account")).toBe("Accounts");
    expect(listLabel("booking")).toBe("Bookings");
    expect(listLabel(AUDIENCE_ALL)).toBe("Everyone");
    expect(listLabel("inquiry")).toBe("Leads");
    expect(listLabel("something-new")).toBe("something-new");
  });

  it("keeps the Resend segment names the old sync created", () => {
    expect(segmentName("import:QuickBooks", true)).toBe("KOS · QuickBooks");
    expect(segmentName(AUDIENCE_ALL, true)).toBe("KOS · Everyone");
    expect(segmentName("inquiry", true)).toBe("KOS · Inquiries");
    expect(segmentName("import:", true)).toBe("KOS · Import");
  });

  it("keeps test segments apart outside production", () => {
    expect(segmentName("account", false)).toBe("[test] KOS · Accounts");
  });
});

describe("checkImportListName", () => {
  it("trims and accepts a new name", () => {
    expect(checkImportListName("  Boat  show 2026 ")).toEqual({ ok: true, name: "Boat show 2026" });
  });

  it("refuses blanks, long names and the lists KOS keeps", () => {
    expect(checkImportListName("  ").ok).toBe(false);
    expect(checkImportListName("x".repeat(61)).ok).toBe(false);
    for (const reserved of [
      "ALL",
      "everyone",
      "Accounts",
      "bookings",
      "Inquiries",
      "leads",
      "Added by staff",
    ]) {
      expect(checkImportListName(reserved).ok).toBe(false);
    }
  });
});

describe("consent sources", () => {
  it("records the list and the team's words", () => {
    expect(importSource("QuickBooks")).toBe("import:QuickBooks");
    expect(importConsentSource("QuickBooks", "  Signed   the waiver ", " Mar  2026 ")).toBe(
      "import:QuickBooks: Signed the waiver (agreed Mar 2026)"
    );
  });
});

describe("marketingStatus", () => {
  const at = (iso: string) => new Date(iso);
  it("is subscribed when consent is newer than any unsubscribe (rule 14.2)", () => {
    expect(
      marketingStatus({ marketingConsentAt: at("2026-01-01"), marketingUnsubscribedAt: null })
    ).toBe("SUBSCRIBED");
    expect(
      marketingStatus({
        marketingConsentAt: at("2026-03-01"),
        marketingUnsubscribedAt: at("2026-02-01"),
      })
    ).toBe("SUBSCRIBED");
  });

  it("is unsubscribed after an unsubscribe, and none without a record", () => {
    expect(
      marketingStatus({
        marketingConsentAt: at("2026-01-01"),
        marketingUnsubscribedAt: at("2026-02-01"),
      })
    ).toBe("UNSUBSCRIBED");
    expect(
      marketingStatus({ marketingConsentAt: null, marketingUnsubscribedAt: at("2026-02-01") })
    ).toBe("UNSUBSCRIBED");
    expect(marketingStatus({ marketingConsentAt: null, marketingUnsubscribedAt: null })).toBe(
      "NONE"
    );
  });
});

describe("names", () => {
  it("greets by the real name only", () => {
    expect(resendNameParts("Maria  de la Cruz", "maria@x.com")).toEqual({
      firstName: "Maria",
      lastName: "de la Cruz",
    });
    expect(resendNameParts("Maria", "maria@x.com")).toEqual({ firstName: null, lastName: null });
    expect(resendNameParts("jsmith88", "JSmith88@x.com")).toEqual({
      firstName: null,
      lastName: null,
    });
    expect(resendNameParts("Guest", "a@x.com")).toEqual({ firstName: null, lastName: null });
    expect(resendNameParts("Ana", "a@x.com")).toEqual({ firstName: "Ana", lastName: null });
  });

  it("names an imported customer from the file, else the address", () => {
    expect(importedName({ email: "a@x.com", firstName: " Ana ", lastName: "Ruiz" })).toBe(
      "Ana Ruiz"
    );
    expect(importedName({ email: "ana.r@x.com", firstName: null, lastName: null })).toBe("ana.r");
  });

  it("masks an address for logs", () => {
    expect(maskEmail("john@gmail.com")).toBe("jo…@gmail.com");
    expect(maskEmail("j@x.com")).toBe("j…@x.com");
    expect(maskEmail("nope")).toBe("…");
  });
});

describe("campaign rules", () => {
  const ready = { subject: "Hi", heading: "", body: "Text", buttonLabel: null, buttonUrl: null };

  it("needs a mailing address, a subject, words and a whole button", () => {
    expect(campaignProblem(ready, "1 Dock St")).toBeNull();
    expect(campaignProblem(ready, null)).toMatch(/mailing address/);
    expect(campaignProblem({ ...ready, subject: " " }, "1 Dock St")).toMatch(/subject/);
    expect(campaignProblem({ ...ready, body: "" }, "1 Dock St")).toMatch(/Write/);
    expect(campaignProblem({ ...ready, buttonLabel: "Book" }, "1 Dock St")).toMatch(/link/);
    expect(campaignProblem({ ...ready, buttonUrl: "https://k.com" }, "1 Dock St")).toMatch(/label/);
  });

  it("schedules between 5 minutes and 30 days out", () => {
    const now = new Date("2026-10-22T12:00:00Z");
    expect(scheduleProblem(new Date("2026-10-22T12:04:00Z"), now)).toMatch(/5 minutes/);
    expect(scheduleProblem(new Date("2026-10-22T12:06:00Z"), now)).toBeNull();
    expect(scheduleProblem(new Date("2026-11-22T12:06:00Z"), now)).toMatch(/30 days/);
    expect(scheduleProblem(new Date("nope"), now)).toMatch(/5 minutes/);
  });

  it("waits for every unsubscribe to sync, in the Send dialog's words", () => {
    expect(pendingProblem(0)).toBeNull();
    expect(pendingProblem(1)).toBe(
      "1 unsubscribe is waiting to sync. Sync first, so nobody who unsubscribed gets this."
    );
    expect(pendingProblem(1200)).toMatch(/^1,200 unsubscribes are waiting to sync\./);
  });

  it("says why a list is empty off the live site", () => {
    expect(emptyAudienceProblem(false)).toBe("Nobody on that list is subscribed.");
    expect(emptyAudienceProblem(true)).toMatch(/only test addresses \(…@resend\.dev\)/);
  });
});
