import { describe, expect, it } from "vitest";

import { profileUpdateSchema, signUpSchema } from "./validations";

const valid = {
  firstName: "Al",
  lastName: "Wu",
  email: "al@example.com",
  phoneNumber: "",
  password: "A-long-password-1",
};

/** The first problem's message for `field`, or undefined when the sign-up passes. */
function problem(values: Record<string, unknown>, field: string): string | undefined {
  const result = signUpSchema.safeParse({ ...valid, ...values });
  return result.success
    ? undefined
    : result.error.issues.find((issue) => issue.path[0] === field)?.message;
}

describe("signUpSchema", () => {
  it("takes names of one letter, trimmed", () => {
    const result = signUpSchema.safeParse({ ...valid, firstName: " A ", lastName: "B" });
    expect(result.success && result.data).toMatchObject({ firstName: "A", lastName: "B" });
    expect(signUpSchema.safeParse(valid).success).toBe(true);
  });

  it("asks for both names: empty or spaces only is refused", () => {
    expect(problem({ firstName: "" }, "firstName")).toBe("Enter your first name");
    expect(problem({ firstName: "   " }, "firstName")).toBe("Enter your first name");
    expect(problem({ lastName: "" }, "lastName")).toBe("Enter your last name");
    expect(problem({ lastName: "  " }, "lastName")).toBe("Enter your last name");
  });

  it("takes names up to 50 characters", () => {
    expect(problem({ firstName: "x".repeat(50) }, "firstName")).toBeUndefined();
    expect(problem({ firstName: "x".repeat(51) }, "firstName")).toBe(
      "Keep it to 50 characters or fewer"
    );
    expect(problem({ lastName: "x".repeat(51) }, "lastName")).toBe(
      "Keep it to 50 characters or fewer"
    );
  });

  it("takes no phone: empty or left out", () => {
    expect(signUpSchema.safeParse({ ...valid, phoneNumber: "" }).success).toBe(true);
    const { phoneNumber: _left, ...withoutPhone } = valid;
    expect(signUpSchema.safeParse(withoutPhone).success).toBe(true);
  });

  it("takes a phone by the usual rule, and refuses one that isn't", () => {
    for (const phone of ["305-555-0100", "(305) 555-0100", "+1 305 555 0100", "3055550100"]) {
      expect(problem({ phoneNumber: phone }, "phoneNumber")).toBeUndefined();
    }
    for (const phone of ["12", "not a phone", " "]) {
      expect(problem({ phoneNumber: phone }, "phoneNumber")).toBe(
        "Please enter a valid phone number (e.g., 555-123-4567)"
      );
    }
  });
});

describe("profileUpdateSchema (the profile and the iPhone app; unchanged)", () => {
  it("takes one letter and refuses an empty name", () => {
    const profile = { firstName: "A", lastName: "B", email: "al@example.com", phoneNumber: null };
    expect(profileUpdateSchema.safeParse(profile).success).toBe(true);
    expect(profileUpdateSchema.safeParse({ ...profile, firstName: "" }).success).toBe(false);
  });
});
