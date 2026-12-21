import { describe, expect, it } from "vitest";
import {
  EDIT_CAPTAIN_COST,
  EDIT_MARGIN,
  EDIT_RATES,
  moneyLens,
  SEE_COMMISSIONS,
  SEE_COMPANY,
  SEE_ECONOMICS,
  SEE_PAYOUTS,
} from "./money-access";
import { rolesCan } from "./permissions";

/**
 * The money permissions the staff doors blank and refuse by. Today's admins
 * and super admins hold every one, so nothing changes for them; a broker
 * holds none (their own commission is commission:view-own).
 */
describe("the money permissions", () => {
  const ALL = [
    SEE_ECONOMICS,
    EDIT_RATES,
    EDIT_MARGIN,
    EDIT_CAPTAIN_COST,
    SEE_PAYOUTS,
    SEE_COMMISSIONS,
  ];

  it("are all held by admins and super admins", () => {
    for (const request of ALL) {
      expect(rolesCan(["admin"], request)).toBe(true);
      expect(rolesCan(["admin", "superadmin"], request)).toBe(true);
    }
  });

  it("are held by no broker, captain, crew or guest", () => {
    for (const role of ["broker", "captain", "crew", "customer"] as const) {
      for (const request of ALL) expect(rolesCan([role], request)).toBe(false);
    }
  });
});

describe("moneyLens", () => {
  const lensOf = (roles: Parameters<typeof rolesCan>[0]) => moneyLens((r) => rolesCan(roles, r));

  it("gives an admin the economics, payouts and commissions; a super admin the company's too", () => {
    expect(lensOf(["admin"])).toEqual({
      economics: true,
      payouts: true,
      commissions: true,
      company: false,
    });
    expect(lensOf(["admin", "superadmin"])).toEqual({
      economics: true,
      payouts: true,
      commissions: true,
      company: true,
    });
    expect(rolesCan(["admin", "superadmin"], SEE_COMPANY)).toBe(true);
  });

  it("gives a broker none", () => {
    expect(Object.values(lensOf(["broker"]))).toEqual([false, false, false, false]);
  });

  it("asks the check it's given, one permission at a time", () => {
    const asked: unknown[] = [];
    const lens = moneyLens((r) => {
      asked.push(r);
      return r === SEE_PAYOUTS;
    });
    expect(lens).toEqual({ economics: false, payouts: true, commissions: false, company: false });
    expect(asked).toEqual([SEE_ECONOMICS, SEE_PAYOUTS, SEE_COMMISSIONS, SEE_COMPANY]);
  });
});
