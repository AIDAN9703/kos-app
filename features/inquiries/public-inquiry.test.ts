import { describe, expect, it, vi } from "vitest";
import { experienceInquirySchema } from "./inquiry.validation";

/** What an experience page's request says on the lead (rule 5.1). */
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/auth/auth", () => ({ auth: {} }));

const { experienceAsk } = await import("./public-inquiry.data");

const ask = (form: Record<string, unknown>) =>
  experienceAsk(
    experienceInquirySchema.parse({
      name: "Sam Rivers",
      email: "sam@example.com",
      phone: "305-555-0100",
      termsAgreed: true,
      ...form,
    })
  );

describe("an experience page's request", () => {
  it("names the experience as the occasion", () => {
    expect(
      ask({ experience: "sand-bar", date: "2027-03-06", guests: "8", budget: "3000" })
    ).toEqual({
      websiteForm: null,
      occasion: "Sandbar day",
      message: null,
      preferredDate: "2027-03-06",
      dateFlexible: false,
      durationDays: null,
      destination: null,
      guestCount: 8,
      budgetCents: 300000,
    });
    expect(ask({ experience: "sunset-cruises" })).toMatchObject({
      occasion: "Sunset cruise",
      preferredDate: null,
      dateFlexible: true,
    });
  });

  it("takes the event picked on the special events page as the occasion", () => {
    expect(ask({ experience: "special-events", detail: "Birthday" })).toMatchObject({
      occasion: "Birthday",
      message: null,
    });
    expect(ask({ experience: "special-events" }).occasion).toBe("Special event");
  });

  it("opens the message with any other page's own answer", () => {
    expect(
      ask({ experience: "watersports", detail: "Jet skis, Tubing", message: "Two kids under 10" })
    ).toMatchObject({
      occasion: "Watersports",
      message: "Asked for: Jet skis, Tubing\n\nTwo kids under 10",
    });
  });

  it("keeps the term charters form's name, length and destination", () => {
    expect(
      ask({ experience: "term-charters", duration: "2 weeks", destination: "Bahamas" })
    ).toMatchObject({
      websiteForm: "TERM_CHARTER",
      occasion: "Term charter",
      durationDays: 14,
      destination: "Bahamas",
    });
    // Only that page asks them.
    expect(
      ask({ experience: "fishing", duration: "2 weeks", destination: "Bahamas" })
    ).toMatchObject({ websiteForm: null, durationDays: null, destination: null });
  });

  it("refuses a page that doesn't exist", () => {
    expect(experienceInquirySchema.safeParse({ experience: "skydiving" }).success).toBe(false);
  });
});
