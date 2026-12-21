import { describe, expect, it } from "vitest";
import { holdsAdminPortal, type Role } from "@/shared/lib/auth/permissions";
import { parsePortal, portalCan, tripsBaseFor } from "./staff-portal";

const viewer = (...roles: Role[]) => ({ roles, isStaff: holdsAdminPortal(roles) });

describe("parsePortal", () => {
  it("reads only 'broker' as the broker portal", () => {
    expect(parsePortal("broker")).toBe("broker");
    expect(parsePortal("admin")).toBe("admin");
    expect(parsePortal(undefined)).toBe("admin");
    expect(parsePortal("owner")).toBe("admin");
  });
});

describe("portalCan", () => {
  const admin = viewer("admin");
  const adminBroker = viewer("admin", "broker");
  const broker = viewer("broker");

  it("gives an admin their own rights in the admin portal", () => {
    expect(portalCan(adminBroker, "admin", { trip: ["view-economics"] })).toBe(true);
    expect(portalCan(adminBroker, "admin", { trip: ["assign"] })).toBe(true);
    expect(portalCan(adminBroker, "admin", { payment: ["refund"] })).toBe(false);
    expect(portalCan(viewer("admin", "superadmin"), "admin", { payment: ["refund"] })).toBe(true);
  });

  it("shows an admin in the broker portal only what a broker sees", () => {
    for (const user of [admin, adminBroker]) {
      expect(portalCan(user, "broker", { trip: ["view-economics"] })).toBe(false);
      expect(portalCan(user, "broker", { trip: ["view-all"] })).toBe(false);
      expect(portalCan(user, "broker", { trip: ["assign"] })).toBe(false);
      expect(portalCan(user, "broker", { trip: ["owner-pay"] })).toBe(false);
      expect(portalCan(user, "broker", { payment: ["refund"] })).toBe(false);
      expect(portalCan(user, "broker", { boat: ["block"] })).toBe(false);
      expect(portalCan(user, "broker", { payment: ["record-manual"] })).toBe(false);
      // What a broker may do stays.
      expect(portalCan(user, "broker", { trip: ["create"] })).toBe(true);
      expect(portalCan(user, "broker", { trip: ["draft"] })).toBe(true);
    }
  });

  it("never gives a broker more than their role, whatever the portal", () => {
    for (const portal of ["admin", "broker"] as const) {
      expect(portalCan(broker, portal, { trip: ["view-economics"] })).toBe(false);
      expect(portalCan(broker, portal, { trip: ["assign"] })).toBe(false);
      expect(portalCan(broker, portal, { trip: ["claim"] })).toBe(false);
      expect(portalCan(broker, portal, { trip: ["send"] })).toBe(true);
    }
  });

  it("gives a guest nothing", () => {
    expect(portalCan(viewer("customer"), "broker", { trip: ["view"] })).toBe(false);
  });
});

describe("tripsBaseFor", () => {
  it("opens trips under the portal the page is in", () => {
    expect(tripsBaseFor(viewer("admin", "broker"), "admin")).toBe("/admin/trips");
    expect(tripsBaseFor(viewer("admin", "broker"), "broker")).toBe("/brokers/trips");
    expect(tripsBaseFor(viewer("admin"), "broker")).toBe("/brokers/trips");
  });

  it("keeps a broker under /brokers even when a caller says admin", () => {
    expect(tripsBaseFor(viewer("broker"), "admin")).toBe("/brokers/trips");
  });

  it("opens the admin's trips for staff by the portal permission, super admins included", () => {
    expect(tripsBaseFor(viewer("superadmin"), "admin")).toBe("/admin/trips");
    expect(tripsBaseFor(viewer("admin", "superadmin"), "admin")).toBe("/admin/trips");
    expect(tripsBaseFor(viewer("captain"), "admin")).toBe("/brokers/trips");
  });
});
