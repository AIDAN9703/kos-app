import { describe, expect, it } from "vitest";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import { MONEY_BLOCKS, blocksFor, type DashboardPlan, type MoneyView } from "./dashboard-plan";

/** Every block the plan mounts, wherever it sits. */
const planned = (plan: DashboardPlan) => [
  ...plan.side.blocks,
  ...(plan.period ? [...plan.period.main, ...plan.period.side] : []),
];

/** The view getMoneyView gives these roles, with this browser's switch. */
function viewOf(roles: Role[], hidden = false): MoneyView {
  const allowed = rolesCan(roles, { trip: ["view-all", "view-economics"] });
  return {
    allowed,
    hidden: allowed && hidden,
    shown: allowed && !hidden,
    payouts: rolesCan(roles, { payout: ["view"] }),
    commissions: rolesCan(roles, { commission: ["view-all"] }),
  };
}

describe("blocksFor", () => {
  it("gives a viewer with money every block, Right now beside Upcoming and the period's below", () => {
    for (const roles of [
      ["admin"],
      ["admin", "superadmin"],
      ["superadmin"],
      ["finance"],
    ] as Role[][]) {
      expect(blocksFor(viewOf(roles))).toEqual({
        hideMoneySwitch: true,
        side: { label: "Right now", blocks: ["cash", "ownerPayouts"] },
        period: { main: ["performance", "brokers"], side: ["sources"] },
      });
    }
  });

  it("lists no money block while money is hidden, and keeps the switch", () => {
    const plan = blocksFor(viewOf(["admin", "superadmin"], true));
    expect(plan).toEqual({
      hideMoneySwitch: true,
      side: { label: undefined, blocks: ["trips", "sources"] },
      period: null,
    });
    expect(planned(plan).some((b) => MONEY_BLOCKS.has(b))).toBe(false);
  });

  it("gives Operations the money-free page, with no switch, whatever the cookie says", () => {
    for (const hidden of [false, true]) {
      const plan = blocksFor(viewOf(["ops"], hidden));
      expect(plan.hideMoneySwitch).toBe(false);
      expect(planned(plan)).toEqual(["trips", "sources"]);
      expect(plan.period).toBeNull();
    }
  });

  it("drops only Owner payouts without payout:view, and only Broker commissions without commission:view-all", () => {
    const view = viewOf(["admin"]);
    expect(planned(blocksFor({ ...view, payouts: false }))).toEqual([
      "cash",
      "performance",
      "brokers",
      "sources",
    ]);
    expect(planned(blocksFor({ ...view, commissions: false }))).toEqual([
      "cash",
      "ownerPayouts",
      "performance",
      "sources",
    ]);
  });

  it("never plans a money block unless money is shown", () => {
    for (const allowed of [false, true]) {
      for (const hidden of [false, true]) {
        for (const payouts of [false, true]) {
          for (const commissions of [false, true]) {
            const shown = allowed && !hidden;
            const plan = blocksFor({
              allowed,
              hidden: allowed && hidden,
              shown,
              payouts,
              commissions,
            });
            const money = planned(plan).filter((b) => MONEY_BLOCKS.has(b));
            if (!shown) expect(money).toEqual([]);
            else expect(money).toContain("cash");
            // Sources is on every Dashboard, once.
            expect(planned(plan).filter((b) => b === "sources")).toHaveLength(1);
          }
        }
      }
    }
  });
});
