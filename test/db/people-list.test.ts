import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { brokers, customers, inquiries, ownerAccountMembers, ownerAccounts, users } from "@/database/schema";
import {
  rolesOfPerson,
  toPersonListRow,
  type PersonRole,
  type PersonRoleFacts,
} from "@/features/people/domain/people";
import { listPeople } from "@/features/people/queries/people.reads";
import { inTransaction } from "@/shared/lib/use-case";

/**
 * People's union read (PORTALS 9.6) against real rows: one row per person,
 * the guest rule, an owner-only login left out, a broker record with no
 * login, an owner member who is also a guest. Each row's chips are compared
 * with rolesOfPerson (the person page's chips) for the same facts, so the
 * SQL and the TypeScript can't drift apart unnoticed.
 */

interface Person {
  /** The row's name, as the list shows it. */
  name: string;
  /** The person page's facts, or null for an owner record (the owner face has its own). */
  facts: PersonRoleFacts | null;
  chips: PersonRole[];
}

const none: PersonRoleFacts = {
  userRoles: [],
  brokerRecordOnly: false,
  ownerMember: false,
  hasCustomer: false,
  dealings: false,
};

describe("listPeople", () => {
  it("lists each person once, with the chips their person page shows", async () => {
    // Letters only: a search with 3 digits also matches phone numbers, which other rows have.
    const tag = `ppl${Math.random().toString(36).replace(/[^a-z]/g, "")}`.slice(0, 14);
    // customer_email_normalized: an email is stored lower-cased and trimmed.
    const email = (who: string) => `${tag}-${who.toLowerCase().replace(/[^a-z0-9]+/g, "-")}@people.test`;
    const named = (who: string) => `${tag} ${who}`;

    const people = await inTransaction(async (tx) => {
      const login = async (who: string, role: string) => {
        const [u] = await tx
          .insert(users)
          .values({ email: email(who), username: `${tag}-${who}`, name: named(who), role, emailVerified: true })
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
        await tx.insert(inquiries).values({ customerId, channel: "PHONE" });
      };

      const [owner] = await tx
        .insert(ownerAccounts)
        .values({ name: named("Harbor Line"), payoutMethod: "ZELLE", zelleContact: email("harbor") })
        .returning({ id: ownerAccounts.id });

      // A guest with a lead, and a customer with nothing yet: both guests.
      await lead(await customer("Guest with a lead"));
      await customer("Customer, nothing yet");
      // Staff with a customer record and no dealings: staff only.
      await customer("Staff member", await login("staff", "admin"));
      // Logins with no customer: a captain, and a sign-up with no role.
      await login("captain", "captain");
      await login("signup", "customer");
      // A login that is only in an owner (the owner portal): no row.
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

      return [
        { name: named("Guest with a lead"), facts: { ...none, hasCustomer: true, dealings: true }, chips: ["guest"] },
        { name: named("Customer, nothing yet"), facts: { ...none, hasCustomer: true }, chips: ["guest"] },
        { name: named("Staff member"), facts: { ...none, userRoles: ["admin"], hasCustomer: true }, chips: ["staff"] },
        { name: named("captain"), facts: { ...none, userRoles: ["captain"] }, chips: ["captain"] },
        { name: named("signup"), facts: { ...none, userRoles: ["customer"] }, chips: ["guest"] },
        {
          name: named("Member and guest"),
          facts: { ...none, userRoles: ["customer"], ownerMember: true, hasCustomer: true, dealings: true },
          chips: ["owner", "guest"],
        },
        { name: named("Outside broker"), facts: { ...none, brokerRecordOnly: true }, chips: ["broker"] },
        { name: named("broker"), facts: { ...none, userRoles: ["broker"] }, chips: ["broker"] },
        { name: named("Harbor Line"), facts: null, chips: ["owner"] },
      ] satisfies Person[];
    });

    const { rows, total } = await listPeople(db, {
      text: tag,
      pill: null,
      only: [],
      page: 1,
      pageSize: 100,
    });
    const listed = rows.map(toPersonListRow);

    // One row per person; the owner-only login has none.
    expect(listed.map((r) => r.name).sort()).toEqual(people.map((p) => p.name).sort());
    expect(total).toBe(people.length);
    expect(listed.some((r) => r.name === named("owner-only"))).toBe(false);

    for (const person of people) {
      const row = listed.find((r) => r.name === person.name);
      expect(row?.roles, person.name).toEqual(person.chips);
      if (person.facts) expect(rolesOfPerson(person.facts), person.name).toEqual(row?.roles);
    }
    expect(listed.find((r) => r.name === named("Outside broker"))).toMatchObject({ kind: "broker", noLogin: true });
    expect(listed.find((r) => r.name === named("Harbor Line"))).toMatchObject({ kind: "owner", keptByKos: false });
  });
});
