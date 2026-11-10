import { describe, expect, it } from "vitest";
import { newOwnerSchema, setBoatOwnerSchema } from "./owner-accounts.validation";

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
      ownerApproval: "ASK",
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
      ownerApproval: "ASK",
      invite: true,
    });
    expect(parsed.success).toBe(false);
    const fields = parsed.error?.issues.map((i) => i.path.join("."));
    expect(fields).toEqual(expect.arrayContaining(["zelleContact", "contactEmail"]));
  });
});
