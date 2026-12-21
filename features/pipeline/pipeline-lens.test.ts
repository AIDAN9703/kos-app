import { describe, expect, it } from "vitest";
import type { Role } from "@/shared/lib/auth/permissions";
import { pipelineLens } from "./pipeline-lens";

const viewer = (...roles: Role[]) => ({ id: "u-1", roles });

describe("pipelineLens", () => {
  it("gives an admin every row and the company's numbers in /admin, and a super admin refunds", () => {
    expect(pipelineLens(viewer("admin", "broker"), "admin")).toEqual({
      scope: {
        trips: { userId: "u-1", viewAll: true },
        leads: { userId: "u-1", viewAll: true },
      },
      seesEconomics: true,
      seesAllOwners: true,
      canAssign: true,
      movesBrokers: false,
      canEdit: true,
      canConfirm: true,
      canRefund: false,
      canCreate: true,
    });
    const founder = pipelineLens(viewer("admin", "superadmin"), "admin");
    expect(founder.canRefund).toBe(true);
    expect(founder.movesBrokers).toBe(true);
  });

  it("gives an admin a broker's list in /brokers: only their own rows", () => {
    for (const user of [
      viewer("admin"),
      viewer("admin", "broker"),
      viewer("admin", "superadmin"),
    ]) {
      expect(pipelineLens(user, "broker")).toEqual({
        scope: {
          trips: { userId: "u-1", viewAll: false },
          leads: { userId: "u-1", viewAll: false },
        },
        seesEconomics: false,
        seesAllOwners: false,
        canAssign: false,
        movesBrokers: false,
        canEdit: false,
        canConfirm: false,
        canRefund: false,
        // A broker starts their own clients' trips and leads, so an admin there does too.
        canCreate: true,
      });
    }
  });

  it("never gives a broker more than their role, whatever the portal", () => {
    const broker = pipelineLens(viewer("broker"), "broker");
    expect(pipelineLens(viewer("broker"), "admin")).toEqual(broker);
    expect(broker.scope.trips.viewAll).toBe(false);
    expect(broker.seesEconomics).toBe(false);
    expect(broker.canAssign).toBe(false);
    expect(broker.movesBrokers).toBe(false);
    expect(broker.canEdit).toBe(false);
    expect(broker.canConfirm).toBe(false);
  });

  it("lets Finance read every trip and lead but start none; Operations start them", () => {
    const finance = pipelineLens(viewer("finance"), "admin");
    expect(finance.scope.trips.viewAll).toBe(true);
    expect(finance.canCreate).toBe(false);
    expect(finance.canEdit).toBe(false);
    expect(pipelineLens(viewer("ops"), "admin").canCreate).toBe(true);
    expect(pipelineLens(viewer("broker"), "broker").canCreate).toBe(true);
  });

  it("reads no leads for someone who can't see them", () => {
    expect(pipelineLens(viewer("captain"), "broker").scope.leads).toBeNull();
  });
});
