import { describe, expect, it } from "vitest";
import type { AdminSearchHit } from "@/features/admin/admin-search.types";
import {
  canonicalPersonId,
  groupHits,
  hitScore,
  mergePeople,
  parseAmountCents,
  parseTripNumber,
  rankHits,
  searchAmountCents,
  tripAmountMatch,
} from "./admin-search.rank";

const hit = (
  h: Partial<AdminSearchHit> & Pick<AdminSearchHit, "kind" | "id" | "title">
): AdminSearchHit => ({
  url: `/x/${h.id}`,
  match: "text",
  ...h,
});

describe("parseAmountCents", () => {
  it.each([
    ["1850", 185000],
    ["1,850", 185000],
    ["$1,850.00", 185000],
    ["$ 1850", 185000],
    ["1850.5", 185050],
    ["1850.05", 185005],
    ["12", 1200],
    ["1,234,567.89", 123456789],
  ])("reads %s as %i cents", (text, cents) => {
    expect(parseAmountCents(text)).toBe(cents);
  });

  it.each([
    "KOS-1850",
    "18,50",
    "1.2.3",
    "1850.505",
    "$",
    "",
    "0",
    "0.00",
    "maria",
    "305 555 1212",
    "3055551212",
  ])("isn't an amount: %s", (text) => {
    expect(parseAmountCents(text)).toBeNull();
  });
});

describe("parseTripNumber", () => {
  it("reads a reference or 4 to 9 digits, as the board's search does", () => {
    expect(parseTripNumber("KOS-1051")).toBe(1051);
    expect(parseTripNumber("kos 1051")).toBe(1051);
    expect(parseTripNumber("#1051")).toBe(1051);
    expect(parseTripNumber("1051")).toBe(1051);
    expect(parseTripNumber("105")).toBeNull();
    expect(parseTripNumber("$1051")).toBeNull();
    expect(parseTripNumber("1,051")).toBeNull();
  });
});

describe("searchAmountCents", () => {
  it("always looks up what's written as money", () => {
    expect(searchAmountCents("$2,140", true)).toBe(214000);
    expect(searchAmountCents("1,051", true)).toBe(105100);
    expect(searchAmountCents("1051.00", true)).toBe(105100);
  });

  it("looks up bare digits only when they aren't a trip that exists", () => {
    expect(searchAmountCents("1051", true)).toBeNull();
    expect(searchAmountCents("2140", false)).toBe(214000);
    expect(searchAmountCents("305", true)).toBe(30500);
  });

  it("never looks up two digits, a phone number or a trip reference", () => {
    expect(searchAmountCents("12", false)).toBeNull();
    expect(searchAmountCents("3055551212", false)).toBeNull();
    expect(searchAmountCents("KOS-1051", false)).toBeNull();
  });
});

describe("tripAmountMatch", () => {
  const quoted = {
    totalCents: 370000,
    paidCents: 0,
    balanceCents: 370000,
    clearingCents: 0,
    depositCents: 185000,
  };

  it("matches what's owed first, then the deposit before anything is paid, then the total", () => {
    expect(tripAmountMatch(quoted, 370000)).toBe("balance");
    expect(tripAmountMatch(quoted, 185000)).toBe("deposit");
    const paidDeposit = { ...quoted, paidCents: 185000, balanceCents: 185000 };
    expect(tripAmountMatch(paidDeposit, 185000)).toBe("balance");
    expect(tripAmountMatch(paidDeposit, 370000)).toBe("total");
  });

  it("doesn't match a deposit once money has landed, or nothing at all", () => {
    expect(
      tripAmountMatch({ ...quoted, paidCents: 50000, balanceCents: 320000 }, 185000)
    ).toBeNull();
    expect(tripAmountMatch(quoted, 1)).toBeNull();
    expect(
      tripAmountMatch(
        { totalCents: 0, paidCents: 0, balanceCents: 0, clearingCents: 0, depositCents: 0 },
        0
      )
    ).toBeNull();
  });

  it("says a balance a bank payment covers is clearing, not owed", () => {
    const paidDeposit = { ...quoted, paidCents: 185000, balanceCents: 185000 };
    expect(tripAmountMatch({ ...paidDeposit, clearingCents: 185000 }, 185000)).toBe("clearing");
    // A payment that covers only part of it: the trip still waits for the balance.
    expect(tripAmountMatch({ ...paidDeposit, clearingCents: 100000 }, 185000)).toBe("balance");
  });

  it("leaves the deposit and the total as they are while a payment clears", () => {
    // A deposit by bank on a quoted trip: the balance is the total, and only part of it is clearing.
    const depositClearing = { ...quoted, clearingCents: 185000 };
    expect(tripAmountMatch(depositClearing, 185000)).toBe("deposit");
    expect(tripAmountMatch(depositClearing, 370000)).toBe("balance");
    const balanceClearing = {
      ...quoted,
      paidCents: 185000,
      balanceCents: 185000,
      clearingCents: 185000,
    };
    expect(tripAmountMatch(balanceClearing, 370000)).toBe("total");
  });
});

describe("canonicalPersonId and mergePeople", () => {
  it("prefers the customer, then the login, then the broker record", () => {
    expect(canonicalPersonId({ customerId: "c1", userId: "u1", brokerId: "b1" })).toBe("c1");
    expect(canonicalPersonId({ customerId: null, userId: "u1", brokerId: "b1" })).toBe("u1");
    expect(canonicalPersonId({ customerId: null, userId: null, brokerId: "b1" })).toBe("b1");
    expect(canonicalPersonId({ customerId: null, userId: null, brokerId: null })).toBeNull();
  });

  it("keeps one row per person: a customer found again through their login or broker record is one hit", () => {
    const rows = [
      { customerId: "c1", userId: "u1", brokerId: null, name: "Maria (customer)" },
      { customerId: "c2", userId: null, brokerId: null, name: "Ben" },
      { customerId: "c1", userId: "u1", brokerId: null, name: "Maria (login)" },
      { customerId: null, userId: "u9", brokerId: "b9", name: "Dan (login)" },
      { customerId: null, userId: "u9", brokerId: "b9", name: "Dan (broker)" },
      { customerId: null, userId: null, brokerId: "b3", name: "Outside broker" },
      { customerId: null, userId: null, brokerId: null, name: "Nobody" },
    ];
    expect(mergePeople(rows).map((p) => [p.personId, p.name])).toEqual([
      ["c1", "Maria (customer)"],
      ["c2", "Ben"],
      ["u9", "Dan (login)"],
      ["b3", "Outside broker"],
    ]);
  });
});

describe("hitScore", () => {
  it("ranks the trip number, then an amount, then the title", () => {
    expect(hitScore("1051", { match: "number", title: "KOS-1051 · Maria" })).toBe(100);
    expect(hitScore("1850", { match: "amount", title: "KOS-1036 · Ben" })).toBe(90);
    expect(hitScore("maria alvarez", { match: "text", title: "Maria  Alvarez" })).toBe(80);
    expect(hitScore("mar", { match: "text", title: "Maria Alvarez" })).toBe(60);
    expect(hitScore("alv", { match: "text", title: "Maria Alvarez" })).toBe(60);
    expect(hitScore("maria alv", { match: "text", title: "KOS-1051 · Maria Alvarez" })).toBe(60);
    expect(hitScore("gmail", { match: "text", title: "Maria Alvarez" })).toBe(40);
  });

  it("puts someone who is only on the mailing list under every other hit, even with the exact name", () => {
    expect(hitScore("robin lane", { match: "text", title: "Robin Lane", listOnly: true })).toBe(20);
  });
});

describe("rankHits", () => {
  it("puts the exact trip number first, before every other kind", () => {
    const ranked = rankHits("1051", [
      hit({ kind: "person", id: "p1", title: "1051 Ocean LLC" }),
      hit({ kind: "trip", id: "t2", title: "KOS-2000 · Sam", match: "text" }),
      hit({ kind: "trip", id: "t1", title: "KOS-1051 · Maria", match: "number" }),
    ]);
    expect(ranked.map((h) => h.id)).toEqual(["t1", "t2", "p1"]);
  });

  it("puts trips an amount belongs to before trips that only mention it", () => {
    const ranked = rankHits("1850", [
      hit({ kind: "trip", id: "phone", title: "KOS-1001 · Lena", match: "text" }),
      hit({ kind: "trip", id: "owes", title: "KOS-1036 · Ben", match: "amount" }),
      hit({ kind: "trip", id: "num", title: "KOS-1850 · Tom", match: "number" }),
    ]);
    expect(ranked.map((h) => h.id)).toEqual(["num", "owes", "phone"]);
  });

  it("orders groups by their best hit, and ties by trips, leads, people, owners, boats", () => {
    const ranked = rankHits("bluefin", [
      hit({ kind: "boat", id: "b1", title: "Bluefin" }),
      hit({ kind: "trip", id: "t1", title: "KOS-1050 · Lena", match: "text" }),
      hit({ kind: "owner", id: "o1", title: "Harbor Line" }),
      hit({ kind: "lead", id: "l1", title: "Chris Lee" }),
    ]);
    expect(ranked.map((h) => h.id)).toEqual(["b1", "t1", "l1", "o1"]);
  });

  it("keeps each record once, with its better match, and at most perKind per group", () => {
    const ranked = rankHits(
      "1850",
      [
        hit({ kind: "trip", id: "t1", title: "KOS-1001 · A", match: "text" }),
        hit({ kind: "trip", id: "t1", title: "KOS-1001 · A", match: "amount" }),
        hit({ kind: "trip", id: "t2", title: "KOS-1002 · B" }),
        hit({ kind: "trip", id: "t3", title: "KOS-1003 · C" }),
      ],
      2
    );
    expect(ranked.map((h) => [h.id, h.match])).toEqual([
      ["t1", "amount"],
      ["t2", "text"],
    ]);
  });

  it("lists the guests before the mailing list, which only fills what room is left", () => {
    const list = (id: string) => hit({ kind: "person", id, title: "Robin", listOnly: true });
    const guest = (id: string) => hit({ kind: "person", id, title: `Dana Robin ${id}` });
    const people = [list("l1"), guest("g1"), list("l2"), guest("g2")];
    expect(rankHits("robin", people, 3).map((h) => h.id)).toEqual(["g1", "g2", "l1"]);
    const lead = hit({ kind: "lead", id: "lead", title: "Sam", match: "text" });
    expect(rankHits("robin", [list("l1"), lead]).map((h) => h.id)).toEqual(["lead", "l1"]);
  });

  it("returns nothing for nothing", () => {
    expect(rankHits("x", [])).toEqual([]);
  });
});

describe("groupHits", () => {
  it("splits ranked hits into runs of one kind", () => {
    const groups = groupHits([
      hit({ kind: "trip", id: "t1", title: "a" }),
      hit({ kind: "trip", id: "t2", title: "b" }),
      hit({ kind: "person", id: "p1", title: "c" }),
      hit({ kind: "boat", id: "b1", title: "d" }),
    ]);
    expect(groups.map((g) => [g.kind, g.hits.map((h) => h.id)])).toEqual([
      ["trip", ["t1", "t2"]],
      ["person", ["p1"]],
      ["boat", ["b1"]],
    ]);
  });
});
