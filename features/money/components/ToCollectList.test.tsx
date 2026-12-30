import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { groupToCollect, type BalanceFact } from "../domain/money-groups";
import { ToCollectList } from "./ToCollectList";

// The buttons call server actions; here they only need to say they're there.
vi.mock("./SendBalanceLinkButton", () => ({ SendBalanceLinkButton: () => <span>Send link</span> }));
vi.mock("./CopyTripLinkButton", () => ({ CopyTripLinkButton: () => <span>Copy pay link</span> }));

const NOW = new Date("2026-11-05T15:00:00Z");

function balance(over: Partial<BalanceFact>): BalanceFact {
  return {
    tripId: "t1",
    tripRef: "KOS-1042",
    customerName: "Maria Lopez",
    balanceCents: 104_000,
    clearingCents: 0,
    dueDate: "2026-11-03",
    overdue: true,
    timezone: "America/New_York",
    contact: { email: true, sms: false },
    ...over,
  };
}

const words = (rows: BalanceFact[]) =>
  renderToStaticMarkup(<ToCollectList data={{ ...groupToCollect(rows, NOW), behind: 0 }} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

/**
 * Money > To collect while a bank payment is clearing (KOS-1054): the guest
 * can pay nothing online until it lands, so a row offers no link to send or
 * copy, and one only partly covered says how much is on its way.
 */
describe("To collect's rows", () => {
  it("offers Send link and Copy pay link on an overdue balance with nothing clearing", () => {
    const text = words([balance({})]);
    expect(text).toContain("Overdue 2 days");
    expect(text).toContain("Send link");
    expect(text).toContain("Copy pay link");
    expect(text).not.toContain("clearing");
  });

  it("offers only Copy pay link when the guest can't be reached", () => {
    const text = words([balance({ contact: null })]);
    expect(text).not.toContain("Send link");
    expect(text).toContain("Copy pay link");
  });

  it("says what is clearing, and offers no link, while a bank payment covers part", () => {
    const text = words([balance({ clearingCents: 50_000 })]);
    expect(text).toContain("Overdue 2 days");
    expect(text).toContain("$500.00 clearing");
    expect(text).not.toContain("Send link");
    expect(text).not.toContain("Copy pay link");
  });

  it("lists a covered balance as clearing, with no link and no second chip", () => {
    const text = words([balance({ clearingCents: 104_000 })]);
    expect(text).toContain("Clearing");
    expect(text).not.toContain("$1,040.00 clearing");
    expect(text).not.toContain("Overdue");
    expect(text).not.toContain("Send link");
    expect(text).not.toContain("Copy pay link");
  });
});
