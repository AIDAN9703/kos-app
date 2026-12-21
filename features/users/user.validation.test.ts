import { describe, expect, it } from "vitest";
import { assignableRolesSchema, createUserSchema } from "./user.validation";

const person = {
  firstName: "Dana",
  lastName: "Reyes",
  email: "dana@example.com",
  phoneNumber: null,
};

describe("assignableRolesSchema (a person's Access row)", () => {
  it("takes Admin, Super admin with Admin, or Broker", () => {
    expect(assignableRolesSchema.parse(["admin"])).toEqual(["admin"]);
    expect(assignableRolesSchema.parse(["admin", "superadmin"])).toEqual(["admin", "superadmin"]);
    expect(assignableRolesSchema.parse(["broker"])).toEqual(["broker"]);
    expect(assignableRolesSchema.parse([])).toEqual([]);
  });

  it("refuses an admin who is also a broker: admins never earn", () => {
    for (const roles of [
      ["admin", "broker"],
      ["admin", "superadmin", "broker"],
    ]) {
      expect(assignableRolesSchema.safeParse(roles).error?.issues[0]?.message).toBe(
        "Admins don't earn commission: pick Admin or Broker, not both."
      );
    }
    expect(assignableRolesSchema.safeParse(["superadmin"]).success).toBe(false);
  });

  it("takes Operations, Finance or Marketing on its own", () => {
    for (const role of ["ops", "finance", "marketing"] as const) {
      expect(assignableRolesSchema.parse([role])).toEqual([role]);
    }
  });

  it("refuses two department roles, or one with Admin, Super admin or Broker", () => {
    for (const roles of [
      ["ops", "finance"],
      ["finance", "marketing"],
      ["ops", "admin"],
      ["ops", "admin", "superadmin"],
      ["marketing", "superadmin"],
      ["finance", "broker"],
    ]) {
      const messages = assignableRolesSchema.safeParse(roles).error?.issues.map((i) => i.message);
      expect(messages, roles.join("+")).toContain(
        "Operations, Finance and Marketing each stand alone: pick one, without Admin, Super admin or Broker."
      );
    }
  });
});

describe("createUserSchema (Add person: staff, captains, crew)", () => {
  it("adds staff as Admin or Super admin, and a broker only through Add person > Broker", () => {
    expect(createUserSchema.parse({ ...person, roles: ["admin", "superadmin"] }).roles).toEqual([
      "admin",
      "superadmin",
    ]);
    expect(createUserSchema.parse(person).roles).toEqual([]);
    expect(
      createUserSchema.safeParse({ ...person, roles: ["broker"] }).error?.issues[0]?.message
    ).toBe("Add a broker with Add person > Broker, which takes their rate.");
  });

  it("adds staff as Operations, Finance or Marketing, one at a time", () => {
    expect(createUserSchema.parse({ ...person, roles: ["ops"] }).roles).toEqual(["ops"]);
    expect(createUserSchema.parse({ ...person, roles: ["finance"] }).roles).toEqual(["finance"]);
    expect(createUserSchema.parse({ ...person, roles: ["marketing"] }).roles).toEqual([
      "marketing",
    ]);
    expect(createUserSchema.safeParse({ ...person, roles: ["ops", "admin"] }).success).toBe(false);
  });
});
