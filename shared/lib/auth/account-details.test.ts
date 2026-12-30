import { describe, expect, it } from "vitest";

import { missingDetails } from "./account-details";

describe("missingDetails", () => {
  const full = { firstName: "Maria", lastName: "Lopez", phoneNumber: "+13055550100" };

  it("is null for an account with a full name and a phone number", () => {
    expect(missingDetails(full)).toBeNull();
  });

  it("says which of the two is missing", () => {
    expect(missingDetails({ ...full, phoneNumber: null })).toEqual({ name: false, phone: true });
    expect(missingDetails({ ...full, phoneNumber: "  " })).toEqual({ name: false, phone: true });
    expect(missingDetails({ ...full, firstName: null, lastName: null })).toEqual({
      name: true,
      phone: false,
    });
    expect(missingDetails({ firstName: null, lastName: null, phoneNumber: null })).toEqual({
      name: true,
      phone: true,
    });
  });

  it("counts a first name alone as no full name", () => {
    expect(missingDetails({ ...full, lastName: null })).toEqual({ name: true, phone: false });
    expect(missingDetails({ ...full, firstName: "" })).toEqual({ name: true, phone: false });
  });
});
