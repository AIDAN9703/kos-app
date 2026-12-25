import { afterEach, describe, expect, it, vi } from "vitest";
import { newOwnerSchema, ownerPayoutSchema, setBoatOwnerSchema } from "./owner-accounts.validation";

/**
 * New owner and Set owner ask for basic details only (Luke's D1): how the
 * owner is paid can wait, and the invite is the form's to ask for.
 */

const BOAT = "6f1c2a52-6b0e-4a43-9d38-5a2f6f0f6b11";

describe("a new owner's basic details", () => {
  it("New owner needs only a name; the invite is off unless asked for", () => {
    expect(newOwnerSchema.parse({ name: "Jane Smith", kind: "INDIVIDUAL" })).toMatchObject({
      name: "Jane Smith",
      invite: false,
    });
    expect(
      newOwnerSchema.parse({
        name: "Jane Smith",
        kind: "INDIVIDUAL",
        contactEmail: "Jane@Example.com",
        invite: true,
      })
    ).toMatchObject({ contactEmail: "jane@example.com", invite: true });
  });

  it("Set owner takes a new owner without saying how they're paid", () => {
    const parsed = setBoatOwnerSchema.safeParse({
      boatId: BOAT,
      ownerAccountId: null,
      name: "Bayview Marine",
      contactEmail: "office@bayview.test",
      invite: true,
    });
    expect(parsed.success).toBe(true);
  });

  it("still asks for the Zelle contact when Zelle is picked, and for the email to invite", () => {
    const parsed = setBoatOwnerSchema.safeParse({
      boatId: BOAT,
      ownerAccountId: null,
      name: "Bayview Marine",
      paidBy: "ZELLE",
      invite: true,
    });
    expect(parsed.success).toBe(false);
    const fields = parsed.error?.issues.map((i) => i.path.join("."));
    expect(fields).toEqual(expect.arrayContaining(["zelleContact", "contactEmail"]));
  });
});

describe("the day owner pay was sent", () => {
  afterEach(() => vi.useRealTimers());
  const sentOn = (paidOn: string) =>
    ownerPayoutSchema.safeParse({ tripBoatId: BOAT, amountDollars: "100", paidOn });

  it("takes the team's today and days before it, never one still to come", () => {
    // 6 PM on Nov 7 in Miami: already Nov 8 in Athens.
    vi.useFakeTimers({ now: new Date("2026-11-07T23:00:00Z") });
    expect(sentOn("2026-11-07").data?.paidOn).toEqual(new Date("2026-11-07T12:00:00Z"));
    expect(sentOn("2026-10-30").success).toBe(true);
    expect(sentOn("2026-11-08").error?.issues).toEqual([
      expect.objectContaining({ path: ["paidOn"], message: "That day hasn't happened yet" }),
    ]);
    // Midnight in Miami.
    vi.setSystemTime(new Date("2026-11-08T05:00:00Z"));
    expect(sentOn("2026-11-08").success).toBe(true);
  });
});
