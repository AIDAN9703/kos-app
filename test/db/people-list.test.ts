import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { brokers, customers, events, inquiries, ownerAccountMembers, ownerAccounts, users } from "@/database/schema";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import {
  rolesOfPerson,
  toPersonListRow,
  type PersonRole,
  type PersonRoleFacts,
} from "@/features/people/domain/people";
import { listPeople, ownerNumbers } from "@/features/people/queries/people.reads";
import { listStaffLogins } from "@/features/team/queries/team.reads";
import { recordRoleChange } from "@/features/users/use-cases";
import { recordLoginDetailsChange } from "@/features/users/use-cases/record-login-details-change";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeQuotedTrip, makeStaff, unique } from "./setup";

/**
 * People's union read (PORTALS 9.6) against real rows: one row per person,
 * the guest rule, an owner-only login listed with the Owner chip, a broker
 * record with no login, an owner member who is also a guest, the owner
 * record only under Owners (with its team's names), Staff as the super
 * admins and admins only, and Brokers as the outside brokers who sign in.
 * Each row's chips are compared with rolesOfPerson (the person page's
 * chips) for the same facts,
 * so the SQL and the TypeScript can't drift apart unnoticed. And
 * hasNoRecords, the person page's Delete.
 */

// user.service brings in the Better Auth instance; hasNoRecords is SQL alone.
vi.mock("@/shared/lib/auth/auth", () => ({ auth: {} }));

const { userService } = await import("@/features/users/user.service");

interface Person {
  /** The row's name, as the list shows it. */
  name: string;
  /** The person page's facts. */
  facts: PersonRoleFacts;
  chips: PersonRole[];
}

const none: PersonRoleFacts = {
  userRoles: [],
  brokerRecordOnly: false,
  ownerMember: false,
  hasCustomer: false,
  dealings: false,
  listOnly: false,
};

describe("listPeople", () => {
  it("lists each person once, with the chips their person page shows", async () => {
    // Letters only: a search with 3 digits also matches phone numbers, which other rows have.
    const tag = `ppl${Math.random().toString(36).replace(/[^a-z]/g, "")}`.slice(0, 14);
    // customer_email_normalized: an email is stored lower-cased and trimmed.
    const email = (who: string) => `${tag}-${who.toLowerCase().replace(/[^a-z0-9]+/g, "-")}@people.test`;
    const named = (who: string) => `${tag} ${who}`;

    const { people, ownerId } = await inTransaction(async (tx) => {
      const login = async (who: string, role: string) => {
        const [u] = await tx
          .insert(users)
          .values({ email: email(who), name: named(who), role, emailVerified: true })
          .returning({ id: users.id });
        return u.id;
      };
      const customer = async (who: string, userId: string | null = null) => {
        const [c] = await tx
          .insert(customers)
          .values({ name: named(who), email: email(who), source: "staff", userId })
          .returning({ id: customers.id });
        return c.id;
      };
      const lead = async (customerId: string) => {
        await tx.insert(inquiries).values({ customerId, source: "PHONE" });
      };

      const [owner] = await tx
        .insert(ownerAccounts)
        .values({ name: named("Harbor Line"), payoutMethod: "ZELLE", zelleContact: email("harbor") })
        .returning({ id: ownerAccounts.id });

      // A guest with a lead, and a customer with nothing yet: both guests.
      await lead(await customer("Guest with a lead"));
      await customer("Customer, nothing yet");
      // Staff with a customer record and no dealings: staff only. A super admin: Super admin only.
      await customer("Staff member", await login("staff", "admin"));
      await login("super-admin", "admin,superadmin");
      // Logins with no customer: a captain, and a sign-up with no role.
      await login("captain", "captain");
      await login("signup", "customer");
      // A login that is only in an owner (the owner portal): a person like any other, an Owner.
      const ownerOnly = await login("owner-only", "customer");
      await tx.insert(ownerAccountMembers).values({ ownerAccountId: owner.id, userId: ownerOnly, role: "OWNER" });
      // An owner member who is also a guest (a lead as a customer): one row, both chips.
      const memberGuest = await login("member-guest", "customer");
      await lead(await customer("Member and guest", memberGuest));
      await tx.insert(ownerAccountMembers).values({ ownerAccountId: owner.id, userId: memberGuest, role: "MANAGER" });
      // A broker record nobody signs in with, and a broker who signs in.
      await tx.insert(brokers).values({ name: named("Outside broker"), email: email("outside-broker") });
      const brokerLogin = await login("broker", "broker");
      await tx.insert(brokers).values({ name: named("broker"), email: email("broker"), userId: brokerLogin });

      const listed = [
        { name: named("Guest with a lead"), facts: { ...none, hasCustomer: true, dealings: true }, chips: ["guest"] },
        { name: named("Customer, nothing yet"), facts: { ...none, hasCustomer: true }, chips: ["guest"] },
        { name: named("Staff member"), facts: { ...none, userRoles: ["admin"], hasCustomer: true }, chips: ["admin"] },
        { name: named("super-admin"), facts: { ...none, userRoles: ["admin", "superadmin"] }, chips: ["superadmin"] },
        { name: named("captain"), facts: { ...none, userRoles: ["captain"] }, chips: ["captain"] },
        { name: named("signup"), facts: { ...none, userRoles: ["customer"] }, chips: ["guest"] },
        {
          name: named("Member and guest"),
          facts: { ...none, userRoles: ["customer"], ownerMember: true, hasCustomer: true, dealings: true },
          chips: ["owner", "guest"],
        },
        {
          name: named("owner-only"),
          facts: { ...none, userRoles: ["customer"], ownerMember: true },
          chips: ["owner"],
        },
        { name: named("Outside broker"), facts: { ...none, brokerRecordOnly: true }, chips: ["broker"] },
        { name: named("broker"), facts: { ...none, userRoles: ["broker"] }, chips: ["broker"] },
      ] satisfies Person[];
      return { people: listed, ownerId: owner.id };
    });

    const { rows, total } = await listPeople(db, {
      text: tag,
      pill: null,
      only: [],
      page: 1,
      pageSize: 100,
    });
    const listed = rows.map(toPersonListRow);

    // One row per person, the owner-only login too; Everyone has no owner records.
    expect(listed.map((r) => r.name).sort()).toEqual(people.map((p) => p.name).sort());
    expect(total).toBe(people.length);
    expect(listed.some((r) => r.kind === "owner" || r.name === named("Harbor Line"))).toBe(false);

    for (const person of people) {
      const row = listed.find((r) => r.name === person.name);
      expect(row?.roles, person.name).toEqual(person.chips);
      expect(rolesOfPerson(person.facts), person.name).toEqual(row?.roles);
    }
    expect(listed.find((r) => r.name === named("Outside broker"))).toMatchObject({ kind: "broker", noLogin: true });
    expect(listed.find((r) => r.name === named("owner-only"))).toMatchObject({ kind: "login", href: expect.stringMatching(/^\/admin\/directory\/[^/]+$/) });

    // KOS's own staff have no pill: Settings > Workspace members lists them (its logins, by
    // their login's name), the super admin and the admin; a broker who signs in is under Brokers.
    const team = (await listStaffLogins(db)).filter((r) => r.email.startsWith(`${tag}-`));
    expect(team.map((r) => r.name).sort()).toEqual([named("staff"), named("super-admin")].sort());

    // The Owners pill: the owner records only, with their team by name, owners before managers.
    const owners = await listPeople(db, { text: tag, pill: "owner", only: [], page: 1, pageSize: 100 });
    expect(owners.total).toBe(1);
    expect(owners.rows.map(toPersonListRow)).toEqual([
      expect.objectContaining({ kind: "owner", id: ownerId, name: named("Harbor Line"), keptByKos: false, roles: ["owner"] }),
    ]);
    const numbers = (await ownerNumbers(db, [ownerId], new Date())).get(ownerId);
    expect(numbers).toMatchObject({ people: [named("owner-only"), named("member-guest")] });
  });
});

describe("The Brokers pill", () => {
  it("lists the outside brokers who sign in, deactivated ones with their chip, and no one else", async () => {
    const tag = `brk${Math.random().toString(36).replace(/[^a-z]/g, "")}`.slice(0, 14);
    const email = (who: string) => `${tag}-${who}@people.test`;
    const named = (who: string) => `${tag} ${who}`;

    await inTransaction(async (tx) => {
      const login = async (who: string, role: string, banned = false) => {
        const [u] = await tx
          .insert(users)
          .values({ email: email(who), name: named(who), role, emailVerified: true, banned })
          .returning({ id: users.id });
        return u.id;
      };
      const record = async (who: string, userId: string | null, isTeam = false) => {
        await tx.insert(brokers).values({ name: named(who), email: email(who), userId, isTeam });
      };
      await record("outside", await login("outside", "broker"));
      // A broker whose login has a guest record: the customer row, still a broker.
      const guestBroker = await login("guest-broker", "broker");
      await record("guest-broker", guestBroker);
      await tx.insert(customers).values({ name: named("guest-broker"), email: email("guest-broker"), source: "staff", userId: guestBroker });
      await record("deactivated", await login("deactivated", "broker", true));
      // Not brokers who earn: a record with no login, an admin with Broker, a team record.
      await record("no-login", null);
      await record("admin-broker", await login("admin-broker", "admin,broker"), true);
      await record("team", await login("team", "broker"), true);
    });

    const pill = async (only: "deactivated"[] = []) =>
      (await listPeople(db, { text: tag, pill: "broker", only, page: 1, pageSize: 100 })).rows.map(toPersonListRow);
    const listed = await pill();
    expect(listed.map((r) => r.name).sort()).toEqual(
      [named("outside"), named("guest-broker"), named("deactivated")].sort()
    );
    expect(listed.find((r) => r.name === named("guest-broker"))).toMatchObject({ kind: "customer" });
    expect(listed.find((r) => r.name === named("deactivated"))).toMatchObject({ deactivated: true });
    expect((await pill(["deactivated"])).map((r) => r.name)).toEqual([named("deactivated")]);

    // The record with no login is found under Everyone, with the Broker chip and No login.
    const everyone = (await listPeople(db, { text: tag, pill: null, only: [], page: 1, pageSize: 100 })).rows.map(
      toPersonListRow
    );
    expect(everyone.find((r) => r.name === named("no-login"))).toMatchObject({
      kind: "broker",
      noLogin: true,
      roles: ["broker"],
    });
  });
});

describe("hasNoRecords", () => {
  it("lets a login with only role and detail changes go, but not one linked to a customer or named on a trip", async () => {
    const admin = await makeStaff();
    const login = async (email = `${unique("login")}@people.test`) => {
      const name = unique("login");
      const [u] = await inTransaction((tx) =>
        tx
          .insert(users)
          .values({ email, name, role: "customer", emailVerified: true })
          .returning({ id: users.id })
      );
      return u.id;
    };

    // Add user logs the roles it gave, and a later change logs another, as does staff fixing
    // its email on the person page: nothing else's history.
    const mistake = await login();
    await runUseCase(recordRoleChange, { userId: mistake, before: [], after: ["captain"] }, admin.actor);
    await runUseCase(recordRoleChange, { userId: mistake, before: ["captain"], after: ["crew"] }, admin.actor);
    const changes = [{ field: "email" as const, was: "typo@people.test", now: "fixed@people.test" }];
    await runUseCase(recordLoginDetailsChange, { userId: mistake, changes }, admin.actor);
    expect(await userService.hasNoRecords(mistake)).toBe(true);

    // A verified email that links a customer record (customer.linked), with nothing booked yet.
    const email = `${unique("linked")}@people.test`;
    await inTransaction((tx) => tx.insert(customers).values({ name: "Linked Guest", email, source: "staff" }));
    const linked = await login(email);
    expect((await runUseCase(linkCustomerToUser, { userId: linked }, systemActor("auth"))).linked).toBe(true);
    expect(await userService.hasNoRecords(linked)).toBe(false);

    // A role change on a row that names a trip is on that trip's timeline.
    const boat = await makeBoat();
    const { tripId } = await makeQuotedTrip(admin.actor, boat.boatId);
    const onTrip = await login();
    await inTransaction((tx) =>
      tx.insert(events).values({
        tripId,
        subjectUserId: onTrip,
        type: EVENT_TYPES.ROLES_CHANGED,
        actorKind: "STAFF",
        actorUserId: admin.userId,
        summary: "Roles changed: added crew",
      })
    );
    expect(await userService.hasNoRecords(onTrip)).toBe(false);
  });
});
