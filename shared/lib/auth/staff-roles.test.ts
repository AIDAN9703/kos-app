import { describe, expect, it } from "vitest";
import { roles, rolesCan, statement, type PermissionRequest, type Role } from "./permissions";

/**
 * The permission matrix (staff roles spec, "The roles"): every statement of
 * every role, written out. A change to any role's statements fails here
 * until the table is changed too, on purpose. Super admins keep exactly what
 * they had; Operations, Finance and Marketing hold exactly the spec's
 * statements. Admins hold only the Better Auth user statements the app's
 * doors use (2026-12-22): set-role (captain and crew on any login), never
 * impersonate, set-password or the session statements.
 */

type Resource = keyof typeof statement;
type Held = { [R in Resource]?: readonly (typeof statement)[R][number][] };

/** Better Auth's whole admin set (adminAc), which super admins keep. */
const ALL_USER = [
  "create",
  "list",
  "set-role",
  "ban",
  "impersonate",
  "delete",
  "set-password",
  "set-email",
  "set-phone",
  "get",
  "update",
] as const;

/** An admin's: read, add and change logins (email too), captain and crew, deactivate and delete them. */
const ADMIN_USER = [
  "list",
  "get",
  "create",
  "update",
  "set-email",
  "set-role",
  "ban",
  "delete",
] as const;

const ADMIN: Held = {
  user: ADMIN_USER,
  portal: ["admin"],
  inquiry: [...statement.inquiry],
  customer: [...statement.customer],
  trip: [...statement.trip],
  payment: ["record-manual", "correct"],
  payout: ["view"],
  owner: [...statement.owner],
  commission: ["view-own", "view-all"],
  boat: [...statement.boat],
  blog: ["edit"],
  marketing: ["send"],
  settings: ["view"],
};

const MATRIX: Record<Role, Held> = {
  admin: ADMIN,
  superadmin: {
    ...ADMIN,
    user: ALL_USER,
    session: ["list", "revoke", "delete"],
    payment: [...statement.payment],
    payout: [...statement.payout],
    commission: [...statement.commission],
    settings: [...statement.settings],
    team: [...statement.team],
    company: [...statement.company],
  },
  ops: {
    portal: ["admin"],
    user: ["list", "get", "create", "update"],
    inquiry: ["view", "view-all", "create", "edit", "claim", "assign"],
    customer: ["view", "view-all", "edit"],
    trip: [
      "view",
      "view-all",
      "create",
      "draft",
      "edit",
      "price",
      "send",
      "claim",
      "assign",
      "confirm",
      "mark-lost",
      "set-schedule",
    ],
    owner: ["view", "edit"],
    boat: ["view", "edit", "block"],
    settings: ["view"],
  },
  finance: {
    portal: ["admin"],
    user: ["list", "get"],
    customer: ["view", "view-all"],
    inquiry: ["view", "view-all"],
    trip: ["view", "view-all", "view-economics"],
    owner: ["view"],
    // No boat:view (2026-12-22): it opens only the staff boat pickers, which Finance
    // never reach (no trip:create, no trip:edit).
    payment: ["record-manual", "correct"],
    payout: ["view"],
    commission: ["view-all"],
    company: ["view"],
    settings: ["view"],
  },
  marketing: {
    portal: ["admin"],
    marketing: ["send"],
    blog: ["edit"],
  },
  broker: {
    inquiry: ["view", "create", "edit"],
    customer: ["view", "edit"],
    trip: ["view", "create", "draft", "price", "send"],
    commission: ["view-own"],
    boat: ["view"],
  },
  captain: {},
  crew: {},
  customer: {},
};

const RESOURCES = Object.keys(statement) as Resource[];
const ROLES = Object.keys(roles) as Role[];
const one = (resource: Resource, action: string) => ({ [resource]: [action] }) as PermissionRequest;

describe("the permission matrix", () => {
  it("covers every role", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...ROLES].sort());
  });

  for (const role of ROLES) {
    it(`gives ${role} exactly its statements, each checked on its own`, () => {
      for (const resource of RESOURCES) {
        const held = (MATRIX[role][resource] ?? []) as readonly string[];
        for (const action of statement[resource] as readonly string[]) {
          expect(rolesCan([role], one(resource, action)), `${role} ${resource}:${action}`).toBe(
            held.includes(action)
          );
        }
      }
    });
  }
});

describe("the department roles", () => {
  const DEPARTMENTS = ["ops", "finance", "marketing"] as const;

  /** Never a department role's: Access, logins, an owner's team, moving pay, the margin, paying out. */
  const NEVER: PermissionRequest[] = [
    { owner: ["members"] },
    { owner: ["move-boats"] },
    { boat: ["edit-rates"] },
    { boat: ["delete"] },
    { payout: ["manage"] },
    { team: ["manage"] },
    { commission: ["manage"] },
    { settings: ["edit"] },
    { company: ["manage"] },
    { payment: ["refund"] },
    { customer: ["delete"] },
    { trip: ["discount"] },
    { trip: ["pay-later"] },
    { trip: ["cancel-paid"] },
    { trip: ["owner-pay"] },
    { user: ["set-role"] },
    { user: ["set-email"] },
    { user: ["set-phone"] },
    { user: ["delete"] },
    { user: ["ban"] },
    { user: ["impersonate"] },
    { user: ["impersonate-admins"] },
    { user: ["set-password"] },
    { session: ["list"] },
    { session: ["revoke"] },
    { session: ["delete"] },
  ];

  it("never gives one of them Access, a login's email, an owner's team, the margin or money going out", () => {
    for (const role of DEPARTMENTS) {
      for (const request of NEVER) {
        expect(rolesCan([role], request), `${role} ${JSON.stringify(request)}`).toBe(false);
      }
    }
  });

  it("keeps every KOS money statement off Operations", () => {
    const MONEY: PermissionRequest[] = [
      { trip: ["view-economics"] },
      { trip: ["owner-pay"] },
      { payout: ["view"] },
      { commission: ["view-own"] },
      { commission: ["view-all"] },
      { company: ["view"] },
      { payment: ["record-manual"] },
      { payment: ["correct"] },
    ];
    for (const request of MONEY) {
      expect(rolesCan(["ops"], request), JSON.stringify(request)).toBe(false);
    }
    // The guest's side of the money is every trip's: the price, what they paid, their balance.
    expect(rolesCan(["ops"], { trip: ["view", "view-all", "price", "set-schedule"] })).toBe(true);
  });

  it("lets Finance read all the money and record and correct a manual payment, and change nothing else", () => {
    expect(
      rolesCan(["finance"], {
        trip: ["view-all", "view-economics"],
        payout: ["view"],
        commission: ["view-all"],
        company: ["view"],
        payment: ["record-manual", "correct"],
      })
    ).toBe(true);
    const CHANGES: PermissionRequest[] = [
      { trip: ["edit"] },
      { trip: ["draft"] },
      { trip: ["create"] },
      { trip: ["price"] },
      { inquiry: ["edit"] },
      { customer: ["edit"] },
      { owner: ["edit"] },
      { boat: ["edit"] },
      { boat: ["block"] },
      { user: ["create"] },
      { user: ["update"] },
    ];
    for (const request of CHANGES) {
      expect(rolesCan(["finance"], request), JSON.stringify(request)).toBe(false);
    }
  });

  it("gives Marketing Campaigns and the Blog, and nothing to read beyond them", () => {
    expect(
      rolesCan(["marketing"], { portal: ["admin"], marketing: ["send"], blog: ["edit"] })
    ).toBe(true);
    for (const resource of RESOURCES) {
      if (resource === "portal" || resource === "marketing" || resource === "blog") continue;
      for (const action of statement[resource] as readonly string[]) {
        expect(rolesCan(["marketing"], one(resource, action)), `${resource}:${action}`).toBe(false);
      }
    }
  });

  it("lets Operations be given and claim trips and leads, and see every trip", () => {
    expect(
      rolesCan(["ops"], {
        trip: ["claim", "assign", "view-all", "confirm"],
        inquiry: ["claim", "assign"],
      })
    ).toBe(true);
  });

  it("gives Operations the user statements to add people and change names and phones, nothing more", () => {
    expect(rolesCan(["ops"], { user: ["list", "get", "create", "update"] })).toBe(true);
    for (const action of ["set-role", "set-email", "delete", "ban", "set-password"] as const) {
      expect(rolesCan(["ops"], { user: [action] }), action).toBe(false);
    }
  });
});
