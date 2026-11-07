import { describe, expect, it } from "vitest";
import { addBrokerSchema, brokerPatchSchema } from "./broker.validation";

const dana = {
  firstName: "Dana",
  lastName: "Reyes",
  email: "dana@example.com",
  phoneNumber: null,
  commissionPercent: "10",
};

describe("addBrokerSchema (Add person > Broker)", () => {
  it("takes a first and last name, an email and a rate, as basis points", () => {
    expect(addBrokerSchema.parse(dana)).toEqual({ ...dana, commissionPercent: 1000 });
    expect(addBrokerSchema.parse({ ...dana, commissionPercent: "12.5%" }).commissionPercent).toBe(
      1250
    );
  });

  it("needs each name, a valid email and a rate", () => {
    const issues = (raw: unknown) =>
      addBrokerSchema.safeParse(raw).error?.flatten().fieldErrors ?? {};
    expect(issues({ ...dana, firstName: " " })).toHaveProperty("firstName");
    expect(issues({ ...dana, lastName: "" })).toHaveProperty("lastName");
    expect(issues({ ...dana, email: "not-an-email" })).toHaveProperty("email");
    expect(issues({ ...dana, commissionPercent: "" }).commissionPercent).toEqual([
      "Give their rate: with none, their trips earn nothing.",
    ]);
    expect(issues({ ...dana, commissionPercent: "ten" }).commissionPercent).toEqual([
      "Enter a percent, like 10 or 12.5",
    ]);
    expect(issues({ ...dana, commissionPercent: "120" }).commissionPercent).toEqual([
      "A commission can't be over 100%",
    ]);
  });
});

describe("brokerPatchSchema", () => {
  it("tidies a Zelle: an email lowercased, a US phone as +1, empty as none", () => {
    expect(brokerPatchSchema.parse({ zelleContact: " Pay@Broker.Test " })).toEqual({
      zelleContact: "pay@broker.test",
    });
    expect(brokerPatchSchema.parse({ zelleContact: "(305) 555-0142" })).toEqual({
      zelleContact: "+13055550142",
    });
    expect(brokerPatchSchema.parse({ zelleContact: "" })).toEqual({ zelleContact: null });
    expect(
      brokerPatchSchema.safeParse({ zelleContact: "12345" }).error?.flatten().fieldErrors
    ).toEqual({
      zelleContact: ["Enter the email or US phone your Zelle uses"],
    });
  });

  it("takes a rate or none, and nothing it doesn't know (team or outside is gone)", () => {
    expect(brokerPatchSchema.parse({ commissionPercent: "8" })).toEqual({ commissionPercent: 800 });
    expect(brokerPatchSchema.parse({ commissionPercent: "" })).toEqual({ commissionPercent: null });
    expect(brokerPatchSchema.safeParse({ isTeam: true }).success).toBe(false);
  });
});
