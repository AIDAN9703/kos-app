import { describe, expect, it } from "vitest";
import { rolesCan, type PermissionRequest, type Role } from "@/shared/lib/auth/permissions";
import { MONEY_TAB_ACCESS, moneyTabsFor } from "./money-tabs";

const as = (roles: Role[]) => (request: PermissionRequest) => rolesCan(roles, request);

/** A viewer holding every statement but the ones withheld, as a narrower role would. */
const without =
  (roles: Role[], withheld: Record<string, string[]>) => (request: PermissionRequest) =>
    rolesCan(roles, request) &&
    !Object.entries(request).some(([resource, actions]) =>
      (actions as string[]).some((a) => withheld[resource]?.includes(a))
    );

describe("Money's tabs by permission", () => {
  it("gives admins and super admins every tab, as today", () => {
    expect(moneyTabsFor(as(["admin"]))).toEqual(["collect", "pay", "commissions", "financials"]);
    expect(moneyTabsFor(as(["admin", "superadmin"]))).toEqual([
      "collect",
      "pay",
      "commissions",
      "financials",
    ]);
  });

  it("gives brokers, captains, crew and guests none", () => {
    for (const roles of [["broker"], ["captain"], ["crew"], ["customer"]] as Role[][]) {
      expect(moneyTabsFor(as(roles))).toEqual([]);
    }
  });

  it("leaves out only the tab whose permission is missing", () => {
    expect(moneyTabsFor(without(["admin"], { payout: ["view"] }))).toEqual([
      "collect",
      "commissions",
      "financials",
    ]);
    expect(moneyTabsFor(without(["admin"], { commission: ["view-all"] }))).toEqual([
      "collect",
      "pay",
      "financials",
    ]);
    expect(moneyTabsFor(without(["admin"], { trip: ["view-economics"] }))).toEqual([
      "collect",
      "pay",
      "commissions",
    ]);
  });

  it("asks what each tab's door asks", () => {
    expect(MONEY_TAB_ACCESS).toEqual({
      collect: { trip: ["view-all"] },
      pay: { payout: ["view"] },
      commissions: { commission: ["view-all"] },
      financials: { trip: ["view-all", "view-economics"] },
    });
  });
});
