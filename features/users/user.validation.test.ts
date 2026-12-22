import { describe, expect, it } from "vitest";
import { assignableRolesSchema, createUserSchema, inviteToTeamSchema } from "./user.validation";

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

describe("createUserSchema (Add person: captains and crew)", () => {
  it("takes who they are and no roles: a role sent with it is dropped", () => {
    expect(createUserSchema.parse({ ...person, roles: ["admin", "superadmin"] })).toEqual(person);
  });
});

describe("inviteToTeamSchema (Settings > Workspace members > Invite)", () => {
  it("takes one of the five levels, and isn't an existing login unless said", () => {
    for (const access of ["superadmin", "admin", "ops", "finance", "marketing"] as const) {
      expect(inviteToTeamSchema.parse({ ...person, access })).toEqual({
        ...person,
        access,
        existing: false,
      });
    }
    expect(inviteToTeamSchema.parse({ ...person, access: "ops", existing: true }).existing).toBe(
      true
    );
  });

  it("refuses Broker, a captain, two levels or none", () => {
    for (const access of ["broker", "captain", "customer", ["ops", "admin"], undefined]) {
      const issues = inviteToTeamSchema.safeParse({ ...person, access }).error?.issues;
      expect(
        issues?.find((i) => i.path[0] === "access")?.message,
        JSON.stringify(access ?? null)
      ).toBe("Pick what they can open.");
    }
  });
});
