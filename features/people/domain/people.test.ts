import { describe, expect, it } from "vitest";
import {
  canonicalHref,
  clientBrokerWords,
  formatBps,
  monthOf,
  parsePercentToBps,
  peopleFiltersFor,
  personRoles,
  pillKeyNumber,
  resolveCanonicalPerson,
  rolesOfPerson,
  toPersonListRow,
  tripEmailLagWords,
  yearOf,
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
    hasLogin: false,
    deactivated: false,
    superadmin: false,
    admin: false,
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
      })
    ).toEqual(["superadmin", "broker", "owner", "captain", "guest"]);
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

  it("gives an owner member the Owner chip, and a broker record the Broker chip only", () => {
    expect(
      rolesOfPerson({ ...base, ownerMember: true, hasCustomer: true, dealings: true })
    ).toEqual(["owner", "guest"]);
    expect(rolesOfPerson({ ...base, brokerRecordOnly: true })).toEqual(["broker"]);
  });

  it("keeps captain and crew", () => {
    expect(rolesOfPerson({ ...base, userRoles: ["captain", "crew"] })).toEqual(["captain", "crew"]);
  });
});

describe("toPersonListRow (the union mapping)", () => {
  it("opens a customer on their person page by the customer id", () => {
    const row = toPersonListRow(facts({ userId: U, hasLogin: true }));
    expect(row.href).toBe(`/admin/people/${C}`);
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
        hasLogin: true,
      })
    );
    expect(row.href).toBe(`/admin/people/${U}`);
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
    expect(row.href).toBe(`/admin/people/${B}`);
    expect(row.noLogin).toBe(true);
    expect(row.roles).toEqual(["broker"]);
  });

  it("sends owner records to the owner face, with Kept by KOS for KOS fleet", () => {
    const owner = facts({ kind: "owner", id: O, customerId: null, owner: true, guest: false });
    expect(toPersonListRow(owner).href).toBe(`/admin/people/owners/${O}`);
    expect(toPersonListRow(owner).keptByKos).toBe(false);
    expect(toPersonListRow({ ...owner, isHouse: true, name: "KOS fleet" }).keptByKos).toBe(true);
  });

  it("names a blank row by its email, then 'No name'", () => {
    expect(toPersonListRow(facts({ name: "  " })).name).toBe("maria@example.com");
    expect(toPersonListRow(facts({ name: "", email: null })).name).toBe("No name");
  });

  it("keeps the deactivated flag and the ids", () => {
    const row = toPersonListRow(facts({ deactivated: true, userId: U, brokerId: B }));
    expect(row.deactivated).toBe(true);
    expect([row.customerId, row.userId, row.brokerId]).toEqual([C, U, B]);
  });
});

describe("pillKeyNumber", () => {
  it("picks the phone-width number per pill", () => {
    expect(pillKeyNumber("owner")).toBe("owedNow");
    expect(pillKeyNumber("crew")).toBe("nextTrip");
    expect(pillKeyNumber("guest")).toBe("trips");
    expect(pillKeyNumber("broker")).toBe("commission");
    expect(pillKeyNumber("staff")).toBe("openWork");
    expect(pillKeyNumber(null)).toBe("lastActivity");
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
    expect(p && canonicalHref(p)).toBe(`/admin/people/owners/${O}`);
  });

  it("is null for nobody", () => {
    expect(resolveCanonicalPerson(C, none)).toBeNull();
  });
});

describe("monthOf and yearOf", () => {
  it("gives the month's first day and the next month's", () => {
    expect(monthOf("2026-11-05")).toEqual({ first: "2026-11-01", next: "2026-12-01" });
    expect(monthOf("2026-12-31")).toEqual({ first: "2026-12-01", next: "2027-01-01" });
    expect(monthOf("2026-01-01")).toEqual({ first: "2026-01-01", next: "2026-02-01" });
  });
  it("gives the year's first day", () => {
    expect(yearOf("2026-11-05")).toBe("2026-01-01");
  });
});

describe("formatBps", () => {
  it("prints basis points as a percent", () => {
    expect(formatBps(1000)).toBe("10%");
    expect(formatBps(1250)).toBe("12.5%");
    expect(formatBps(1225)).toBe("12.25%");
    expect(formatBps(1205)).toBe("12.05%");
    expect(formatBps(0)).toBe("0%");
    expect(formatBps(null)).toBeNull();
  });
});

describe("parsePercentToBps", () => {
  it("reads a percent, with or without the sign", () => {
    expect(parsePercentToBps("10")).toEqual({ ok: true, bps: 1000 });
    expect(parsePercentToBps(" 12.5% ")).toEqual({ ok: true, bps: 1250 });
    expect(parsePercentToBps("0.25")).toEqual({ ok: true, bps: 25 });
  });
  it("takes blank as no default rate", () => {
    expect(parsePercentToBps("")).toEqual({ ok: true, bps: null });
    expect(parsePercentToBps(null)).toEqual({ ok: true, bps: null });
  });
  it("refuses text, too many decimals and over 100%", () => {
    expect(parsePercentToBps("ten").ok).toBe(false);
    expect(parsePercentToBps("12.555").ok).toBe(false);
    expect(parsePercentToBps("101").ok).toBe(false);
    expect(parsePercentToBps("-5").ok).toBe(false);
  });
});

describe("peopleFiltersFor", () => {
  it("offers every filter on Everyone and Guests", () => {
    expect(peopleFiltersFor(null)).toEqual(["emailOk", "textsOk", "hasLogin", "deactivated"]);
    expect(peopleFiltersFor("guest")).toEqual(["emailOk", "textsOk", "hasLogin", "deactivated"]);
  });
  it("offers only what can narrow the other pills", () => {
    // Owner records have no login or consent; captains, crew and staff all sign in.
    expect(peopleFiltersFor("owner")).toEqual([]);
    expect(peopleFiltersFor("crew")).toEqual(["deactivated"]);
    expect(peopleFiltersFor("staff")).toEqual(["deactivated"]);
    // A broker can be a record with no login.
    expect(peopleFiltersFor("broker")).toEqual(["hasLogin", "deactivated"]);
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
  it("says whose client a guest is, and when new work comes to the team instead", () => {
    expect(clientBrokerWords(null)).toEqual({ value: "KOS", note: null });
    expect(clientBrokerWords({ name: "Coast Charters", working: true })).toEqual({
      value: "Client of Coast Charters",
      note: null,
    });
    expect(clientBrokerWords({ name: "Coast Charters", working: false })).toEqual({
      value: "Client of Coast Charters",
      note: "Coast Charters can't take work now, so their new trips and leads come to the team.",
    });
  });
});
