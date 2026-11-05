import { describe, expect, it } from "vitest";
import { brokerNavItems } from "./navigation-data";

describe("brokerNavItems", () => {
  it("shows Clients only to a broker who adds clients", () => {
    expect(brokerNavItems(true).map((p) => p.label)).toEqual([
      "Trips",
      "Clients",
      "Calendar",
      "Earnings",
    ]);
    expect(brokerNavItems(false).map((p) => p.label)).toEqual(["Trips", "Calendar", "Earnings"]);
  });
});
