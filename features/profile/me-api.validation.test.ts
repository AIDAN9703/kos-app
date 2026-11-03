import { describe, expect, it } from "vitest";
import { meUpdateSchema } from "./me-api.validation";

function errors(raw: unknown) {
  const result = meUpdateSchema.safeParse(raw);
  return result.success ? null : result.error.flatten().formErrors;
}

describe("meUpdateSchema", () => {
  it("takes any of the fields the app edits, trimmed", () => {
    expect(meUpdateSchema.parse({ firstName: " Ana ", city: "Miami" })).toEqual({
      firstName: "Ana",
      city: "Miami",
    });
  });

  it("refuses fields the app can't change, rather than dropping them", () => {
    expect(errors({ firstName: "Ana", email: "new@example.com" })).toEqual([
      "The app can change your name, phone, city and about you.",
    ]);
    expect(errors({ role: "admin" })).not.toBeNull();
  });

  it("refuses an empty change", () => {
    expect(errors({})).toEqual(["Nothing to change."]);
    expect(errors(null)).not.toBeNull();
  });
});
