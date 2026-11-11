import { describe, expect, it } from "vitest";

import { profileUpdateSchema } from "./profile.validation";

describe("profileUpdateSchema", () => {
  it("takes one letter and refuses an empty name", () => {
    const profile = { firstName: "A", lastName: "B", email: "al@example.com", phoneNumber: null };
    expect(profileUpdateSchema.safeParse(profile).success).toBe(true);
    expect(profileUpdateSchema.safeParse({ ...profile, firstName: "" }).success).toBe(false);
  });
});
