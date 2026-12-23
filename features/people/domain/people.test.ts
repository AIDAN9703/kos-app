import { describe, expect, it } from "vitest";
import {
  canonicalHref,
  clientBrokerWords,
  PEOPLE_FILTER_LABELS,
  PEOPLE_PILL_LABELS,
  PEOPLE_PILLS,
  peopleFiltersFor,
  personRoles,
  resolveCanonicalPerson,
  rolesOfPerson,
  toPersonListRow,
  tripEmailLagWords,
  type PersonFacts,
  type PersonIdLookup,
} from "./people";

const C = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
const B = "33333333-3333-4333-8333-333333333333";
const O = "44444444-4444-4444-8444-444444444444";

const none: PersonIdLookup = { customer: null, user: null, broker: null, owner: null };

function facts(over: Partial<PersonFacts> = {}): PersonFacts {
  return {
    kind: "customer",
    id: C,
    customerId: C,
    userId: null,
    brokerId: null,
    name: "Maria Alvarez",
    email: "maria@example.com",
    phone: "+13055550118",
    image: null,
    deactivated: false,
    superadmin: false,
    admin: false,
    ops: false,
    finance: false,
    marketing: false,
    broker: false,
    owner: false,
    captain: false,
    crew: false,
    guest: true,
    isHouse: false,
    lastActivityAt: new Date("2026-11-05T15:00:00Z"),
    ...over,
  };
}

describe("personRoles", () => {
  it("lists the chips in the PORTALS order", () => {
    expect(
      personRoles({
        guest: true,
        crew: false,
        captain: true,
        owner: true,
        broker: true,
        admin: false,
        superadmin: true,
        ops: false,
        finance: false,
        marketing: false,
      })
    ).toEqual(["superadmin", "broker", "owner", "captain", "guest"]);
  });
  it("puts a department role after Admin and before Broker", () => {
    const nothing = {
      guest: false,
      crew: false,
      captain: false,
      owner: false,
      broker: false,
      admin: false,
      superadmin: false,
      ops: false,
      finance: false,
      marketing: false,
    };
    expect(personRoles({ ...nothing, ops: true, captain: true })).toEqual(["ops", "captain"]);
    expect(personRoles({ ...nothing, finance: true, guest: true })).toEqual(["finance", "guest"]);
    expect(personRoles({ ...nothing, marketing: true })).toEqual(["marketing"]);
  });
  it("is empty when nothing applies", () => {
    expect(
      personRoles({
        guest: false,
        crew: false,
        captain: false,
        owner: false,
        broker: false,
        admin: false,
        superadmin: false,
        ops: false,
        finance: false,
        marketing: false,
      })
    ).toEqual([]);
  });
});

describe("rolesOfPerson", () => {
  const base = {
    userRoles: [],
    brokerRecordOnly: false,
    ownerMember: false,
    hasCustomer: false,
    dealings: false,
    listOnly: false,
  };

  it("calls a customer with trips or leads a guest, beside their other roles", () => {
    expect(
      rolesOfPerson({ ...base, userRoles: ["admin", "broker"], hasCustomer: true, dealings: true })
    ).toEqual(["admin", "broker", "guest"]);
  });

  it("gives a super admin the Super admin chip alone, though they're an admin too", () => {
    expect(rolesOfPerson({ ...base, userRoles: ["admin", "superadmin"] })).toEqual(["superadmin"]);
  });

  it("doesn't call staff a guest for a customer record with nothing on it", () => {
    expect(rolesOfPerson({ ...base, userRoles: ["admin"], hasCustomer: true })).toEqual(["admin"]);
  });

  it("calls someone with nothing else a guest", () => {
    expect(rolesOfPerson({ ...base, userRoles: ["customer"] })).toEqual(["guest"]);
    expect(rolesOfPerson({ ...base, hasCustomer: true })).toEqual(["guest"]);
  });

  it("doesn't call someone who is only on the mailing list a guest", () => {
    expect(rolesOfPerson({ ...base, hasCustomer: true, listOnly: true })).toEqual([]);
  });

  it("gives an owner member the Owner chip, and a broker record the Broker chip only", () => {
    expect(
      rolesOfPerson({ ...base, ownerMember: true, hasCustomer: true, dealings: true })
    ).toEqual(["owner", "guest"]);
    expect(rolesOfPerson({ ...base, brokerRecordOnly: true })).toEqual(["broker"]);
  });

  it("keeps captain and crew", () => {
    expect(rolesOfPerson({ ...base, userRoles: ["captain", "crew"] })).toEqual(["captain", "crew"]);
  });

  it("gives Operations, Finance and Marketing their own chip, and never calls them a guest for an empty record", () => {
    expect(rolesOfPerson({ ...base, userRoles: ["ops"], hasCustomer: true })).toEqual(["ops"]);
    expect(rolesOfPerson({ ...base, userRoles: ["finance"] })).toEqual(["finance"]);
    expect(rolesOfPerson({ ...base, userRoles: ["marketing"] })).toEqual(["marketing"]);
    expect(rolesOfPerson({ ...base, userRoles: ["ops", "captain"] })).toEqual(["ops", "captain"]);
  });
});

describe("toPersonListRow (the union mapping)", () => {
  it("opens a customer on their person page by the customer id", () => {
    const row = toPersonListRow(facts({ userId: U }));
    expect(row.href).toBe(`/admin/directory/${C}`);
    expect(row.roles).toEqual(["guest"]);
    expect(row.noLogin).toBe(false);
    expect(row.initials).toBe("MA");
  });

  it("opens a login with no customer by the user id", () => {
    const row = toPersonListRow(
      facts({
        kind: "login",
        id: U,
        customerId: null,
        userId: U,
        admin: true,
        guest: false,
      })
    );
    expect(row.href).toBe(`/admin/directory/${U}`);
    expect(row.roles).toEqual(["admin"]);
  });

  it("marks a broker record with no login", () => {
    const row = toPersonListRow(
      facts({
        kind: "broker",
        id: B,
        customerId: null,
        brokerId: B,
        name: "Coastline Concierge",
        broker: true,
        guest: false,
      })
    );
    expect(row.href).toBe(`/admin/directory/${B}`);
    expect(row.noLogin).toBe(true);
    expect(row.roles).toEqual(["broker"]);
  });

  it("sends owner records to the owner face, with Kept by KOS for KOS fleet", () => {
    const owner = facts({ kind: "owner", id: O, customerId: null, owner: true, guest: false });
    expect(toPersonListRow(owner).href).toBe(`/admin/directory/owners/${O}`);
    expect(toPersonListRow(owner).keptByKos).toBe(false);
    expect(toPersonListRow({ ...owner, isHouse: true, name: "KOS fleet" }).keptByKos).toBe(true);
  });

  it("names a blank row by its email, then 'No name'", () => {
    expect(toPersonListRow(facts({ name: "  " })).name).toBe("maria@example.com");
    expect(toPersonListRow(facts({ name: "", email: null })).name).toBe("No name");
  });

  it("reads a stand-in login address as no email", () => {
    const row = toPersonListRow(facts({ name: "", email: "leo.captain@kos.placeholder" }));
    expect(row.email).toBeNull();
    expect(row.name).toBe("No name");
  });

  it("gives one name alone a one-letter monogram", () => {
    expect(toPersonListRow(facts({ name: "jsmith88" })).initials).toBe("J");
  });

  it("keeps the deactivated flag and the ids", () => {
    const row = toPersonListRow(facts({ deactivated: true, userId: U, brokerId: B }));
    expect(row.deactivated).toBe(true);
    expect([row.customerId, row.userId, row.brokerId]).toEqual([C, U, B]);
  });
});

describe("resolveCanonicalPerson", () => {
  it("keeps a customer id", () => {
    expect(resolveCanonicalPerson(C, { ...none, customer: { id: C } })).toEqual({
      kind: "customer",
      id: C,
      redirect: false,
    });
  });

  it("sends a user id to their customer when they have one", () => {
    expect(resolveCanonicalPerson(U, { ...none, user: { id: U, customerId: C } })).toEqual({
      kind: "customer",
      id: C,
      redirect: true,
    });
  });

  it("keeps a user id with no customer", () => {
    expect(resolveCanonicalPerson(U, { ...none, user: { id: U, customerId: null } })).toEqual({
      kind: "user",
      id: U,
      redirect: false,
    });
  });

  it("sends a broker id to the broker's customer, then their user", () => {
    expect(
      resolveCanonicalPerson(B, { ...none, broker: { id: B, userId: U, userCustomerId: C } })
    ).toEqual({ kind: "customer", id: C, redirect: true });
    expect(
      resolveCanonicalPerson(B, { ...none, broker: { id: B, userId: U, userCustomerId: null } })
    ).toEqual({ kind: "user", id: U, redirect: true });
  });

  it("keeps a broker id with no login", () => {
    expect(
      resolveCanonicalPerson(B, { ...none, broker: { id: B, userId: null, userCustomerId: null } })
    ).toEqual({ kind: "broker", id: B, redirect: false });
  });

  it("prefers the customer, then the user, then the broker", () => {
    const all: PersonIdLookup = {
      customer: { id: C },
      user: { id: U, customerId: null },
      broker: { id: B, userId: null, userCustomerId: null },
      owner: null,
    };
    expect(resolveCanonicalPerson(C, all)?.kind).toBe("customer");
    expect(resolveCanonicalPerson(U, { ...all, customer: null })?.kind).toBe("user");
  });

  it("sends an owner record's id to the owner face", () => {
    const p = resolveCanonicalPerson(O, { ...none, owner: { id: O } });
    expect(p).toEqual({ kind: "owner", id: O, redirect: true });
    expect(p && canonicalHref(p)).toBe(`/admin/directory/owners/${O}`);
  });

  it("is null for nobody", () => {
    expect(resolveCanonicalPerson(C, none)).toBeNull();
  });
});

describe("peopleFiltersFor", () => {
  it("offers every filter on Everyone and Guests", () => {
    expect(peopleFiltersFor(null)).toEqual(["emailOk", "textsOk", "hasLogin", "deactivated"]);
    expect(peopleFiltersFor("guest")).toEqual(["emailOk", "textsOk", "hasLogin", "deactivated"]);
  });
  it("offers only what can narrow the other pills", () => {
    // Owner records have no login or consent; captains, crew and brokers all sign in.
    expect(peopleFiltersFor("owner")).toEqual([]);
    expect(peopleFiltersFor("crew")).toEqual(["deactivated"]);
    // The Brokers pill is brokers who sign in; a record with no login is under Everyone.
    expect(peopleFiltersFor("broker")).toEqual(["deactivated"]);
  });
});

describe("the Directory's pills and filters", () => {
  it("has no Staff pill: KOS's own staff are Settings > Workspace members", () => {
    expect(PEOPLE_PILLS).toEqual(["guest", "owner", "crew", "broker"]);
    expect(Object.keys(PEOPLE_PILL_LABELS)).toEqual(["guest", "owner", "crew", "broker"]);
  });

  it("names the consent filter so it isn't taken for the Mailing list", () => {
    expect(PEOPLE_FILTER_LABELS.emailOk).toBe("Marketing email OK");
    expect(Object.values(PEOPLE_FILTER_LABELS).join(" ")).not.toMatch(/list/i);
  });
});

describe("canonicalHref", () => {
  it("puts a person's page and an owner face in the Directory", () => {
    expect(canonicalHref({ kind: "customer", id: C })).toBe(`/admin/directory/${C}`);
    expect(canonicalHref({ kind: "user", id: U })).toBe(`/admin/directory/${U}`);
    expect(canonicalHref({ kind: "broker", id: B })).toBe(`/admin/directory/${B}`);
    expect(canonicalHref({ kind: "owner", id: O })).toBe(`/admin/directory/owners/${O}`);
  });
});

describe("tripEmailLagWords", () => {
  it("says where trip emails go, and until when", () => {
    expect(tripEmailLagWords({ to: "old@example.com", until: "confirmed" })).toBe(
      "Trip emails go to old@example.com until they confirm this one."
    );
    expect(tripEmailLagWords({ to: "old@example.com", until: "signed-in" })).toBe(
      "Trip emails go to old@example.com until they next sign in."
    );
    expect(tripEmailLagWords({ to: "old@example.com", until: "sorted-out" })).toBe(
      "Trip emails go to old@example.com: another guest record has this one."
    );
    expect(tripEmailLagWords({ to: null, until: "signed-in" })).toBe(
      "Trip emails have no address until they next sign in."
    );
  });
});

describe("clientBrokerWords", () => {
  it("says whose client a guest is, and when new work comes to KOS instead", () => {
    expect(clientBrokerWords(null)).toEqual({ value: "KOS", note: null });
    expect(clientBrokerWords({ name: "Coast Charters", working: true })).toEqual({
      value: "Client of Coast Charters",
      note: null,
    });
    expect(clientBrokerWords({ name: "Coast Charters", working: false })).toEqual({
      value: "Client of Coast Charters",
      note: "Coast Charters can't take work now, so their new trips and leads come to KOS.",
    });
  });
});
