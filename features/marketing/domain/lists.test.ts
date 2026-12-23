import { describe, expect, it } from "vitest";
import { WEBSITE_FORMS } from "@/shared/domain/values";
import {
  AUDIENCE_ALL,
  checkImportListName,
  importedName,
  importSource,
  isOurSegment,
  listLabel,
  maskEmail,
  resendNameParts,
  segmentName,
} from "./lists";
import {
  campaignProblem,
  emptyAudienceProblem,
  NOTHING_TO_PRESS,
  pendingProblem,
  scheduleProblem,
  reachable,
} from "./campaign-rules";
import { STARTERS } from "./starters";

describe("listLabel and segmentName", () => {
  it("names lists on screen in the app's words", () => {
    expect(listLabel("import:QuickBooks")).toBe("QuickBooks");
    expect(listLabel("account")).toBe("Accounts");
    expect(listLabel("booking")).toBe("Bookings");
    expect(listLabel(AUDIENCE_ALL)).toBe("All subscribers");
    expect(listLabel("inquiry")).toBe("Leads");
    expect(listLabel("news")).toBe("News page");
    expect(listLabel("added")).toBe("Added manually");
    expect(listLabel("staff")).toBe("Customers added by staff");
    expect(listLabel("something-new")).toBe("something-new");
  });

  it("names every website form a lead can come from", () => {
    for (const form of WEBSITE_FORMS) {
      expect(listLabel(`website:${form.toLowerCase()}`), form).toMatch(/ form$/);
    }
  });

  it("keeps the Resend segment names the old sync created", () => {
    expect(segmentName("import:QuickBooks", true)).toBe("KOS · QuickBooks");
    expect(segmentName(AUDIENCE_ALL, true)).toBe("KOS · Everyone");
    expect(segmentName("inquiry", true)).toBe("KOS · Inquiries");
    expect(segmentName("import:", true)).toBe("KOS · Import");
    expect(segmentName("website:home", true)).toBe("KOS · website:home");
  });

  it("names the segments of the news form and Add person", () => {
    expect(segmentName("news", true)).toBe("KOS · News page");
    expect(segmentName("added", true)).toBe("KOS · Added by hand");
  });

  it("keeps test segments apart outside production", () => {
    expect(segmentName("account", false)).toBe("[test] KOS · Accounts");
    for (const audience of [AUDIENCE_ALL, "account", "import:Boat show"]) {
      for (const production of [true, false]) {
        const name = segmentName(audience, production);
        expect(isOurSegment(name, production), name).toBe(true);
        expect(isOurSegment(name, !production), name).toBe(false);
      }
    }
    expect(isOurSegment("Owners' newsletter", true)).toBe(false);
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
      "All subscribers",
      "Accounts",
      "bookings",
      "Inquiries",
      "leads",
      "Added by staff",
      "Customers added by staff",
      "news page",
      "Added by hand",
      "Added manually",
      "Boat page form",
    ]) {
      expect(checkImportListName(reserved).ok).toBe(false);
    }
  });
});

describe("importSource", () => {
  it("is the list's name, as customer.source keeps it", () => {
    expect(importSource("QuickBooks")).toBe("import:QuickBooks");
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

describe("reachable", () => {
  const size = { all: 500, ready: 40 };
  const now = new Date("2026-12-23T19:35:00Z");
  const at = (time: string) => new Date(`2026-12-23T${time}:00Z`);

  it("is only the synced ones for a send now, or before the next sync at half past", () => {
    expect(reachable(size, null, now)).toBe(40);
    expect(reachable(size, at("20:00"), now)).toBe(40);
    expect(reachable(size, at("20:30"), now)).toBe(40);
  });

  it("is everyone once a sync runs before it goes", () => {
    expect(reachable(size, at("21:00"), now)).toBe(500);
    expect(reachable(size, at("20:00"), at("19:10"))).toBe(500);
    // At half past itself the sync is running: the next one is an hour away.
    expect(reachable(size, at("20:00"), at("19:30"))).toBe(40);
    expect(reachable(size, new Date("2026-12-24T05:00:00Z"), at("23:45"))).toBe(500);
  });
});

describe("campaign rules", () => {
  const ready = {
    subject: "Hi",
    previewText: "",
    heading: "",
    body: "Text",
    buttonLabel: null,
    buttonUrl: null,
    offerId: "offer-1",
  };

  it("needs a mailing address, a subject, words and a whole button", () => {
    expect(campaignProblem(ready, "1 Dock St")).toBeNull();
    expect(campaignProblem(ready, null)).toMatch(/mailing address/);
    expect(campaignProblem({ ...ready, subject: " " }, "1 Dock St")).toMatch(/subject/);
    expect(campaignProblem({ ...ready, body: "" }, "1 Dock St")).toMatch(/headline or body/);
    expect(campaignProblem({ ...ready, buttonLabel: "Book" }, "1 Dock St")).toMatch(/link/);
    expect(campaignProblem({ ...ready, buttonUrl: "https://k.com" }, "1 Dock St")).toMatch(
      /button text/
    );
  });

  it("needs something to press: an offer, a button, or a link, address or number in the words", () => {
    const words = { ...ready, offerId: null };
    const holiday = { ...words, ...STARTERS.HOLIDAY };
    expect(campaignProblem(words, "1 Dock St")).toBe(NOTHING_TO_PRESS);
    expect(campaignProblem(holiday, "1 Dock St")).toBe(NOTHING_TO_PRESS);
    expect(campaignProblem({ ...holiday, offerId: "offer-1" }, "1 Dock St")).toBeNull();
    const button = { buttonLabel: "Book", buttonUrl: "https://www.kosyachts.com" };
    expect(campaignProblem({ ...words, ...button }, "1 Dock St")).toBeNull();
    for (const body of [
      "[Pick a boat](https://www.kosyachts.com)",
      "See www.kosyachts.com",
      "Write to robin@example.com",
      "Call (305) 555-0100",
      "Text 305-555-0100",
    ]) {
      expect(campaignProblem({ ...words, body }, "1 Dock St")).toBeNull();
    }
  });

  it("waits while a starter's gap is left, wherever it is", () => {
    const gap = "Replace the placeholder [add the boat's name].";
    for (const field of ["subject", "previewText", "heading", "body", "buttonLabel"] as const) {
      const words = { ...ready, [field]: "See [add the boat's name] now", buttonUrl: null };
      expect(campaignProblem(words, "1 Dock St")).toBe(gap);
    }
    // A link's text isn't a gap.
    const link = "[Add a guest](https://www.kosyachts.com)";
    expect(campaignProblem({ ...ready, body: link }, "1 Dock St")).toBeNull();
  });

  it("starts the boat email with gaps, and the holiday one ready to read", () => {
    const words = (s: "HOLIDAY" | "NEW_BOAT") => ({ ...ready, ...STARTERS[s] });
    expect(campaignProblem(words("HOLIDAY"), "1 Dock St")).toBeNull();
    expect(campaignProblem(words("NEW_BOAT"), "1 Dock St")).toMatch(/^Replace the placeholder/);
  });

  it("schedules between 5 minutes and 30 days out", () => {
    const now = new Date("2026-10-22T12:00:00Z");
    expect(scheduleProblem(new Date("2026-10-22T12:04:00Z"), now)).toMatch(/5 minutes/);
    expect(scheduleProblem(new Date("2026-10-22T12:06:00Z"), now)).toBeNull();
    expect(scheduleProblem(new Date("2026-11-22T12:06:00Z"), now)).toMatch(/30 days/);
    expect(scheduleProblem(new Date("nope"), now)).toMatch(/5 minutes/);
  });

  it("waits for everyone who has to come off to sync, in the Send dialog's words", () => {
    expect(pendingProblem(0)).toBeNull();
    expect(pendingProblem(1)).toBe(
      "1 contact has to be removed from Resend, the email service, before this can be sent."
    );
    expect(pendingProblem(1200)).toMatch(/^1,200 contacts have to be removed from Resend/);
  });

  it("says why an audience is empty off the live site", () => {
    expect(emptyAudienceProblem(false)).toBe("This audience has no subscribers.");
    expect(emptyAudienceProblem(true)).toMatch(/^Only test addresses \(…@resend\.dev\)/);
  });
});
