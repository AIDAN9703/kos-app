import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MarketingContactRow } from "@/features/marketing/marketing.types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({ unsubscribeContact: vi.fn() }));

const { ContactsTable } = await import("./ContactsTable");

const robin: MarketingContactRow = {
  customerId: "c1",
  name: "Robin Shore",
  email: "robin.shore.charters@example.com",
  status: "SUBSCRIBED",
  smsSubscribed: false,
  source: "booking",
  consentAt: new Date("2026-10-28T16:00:00Z"),
  consentHow: "booking_form",
  createdAt: new Date("2026-10-28T16:00:00Z"),
  unsubscribedAt: null,
};
const html = (contacts: MarketingContactRow[], filtered = false) =>
  renderToStaticMarkup(<ContactsTable contacts={contacts} filtered={filtered} />);
/** A row's cells, by whether a phone shows them. */
const cells = (out: string) =>
  [...out.matchAll(/<td[^>]*class="([^"]*)"[^>]*>(.*?)<\/td>/g)].map(([, className, inside]) => ({
    onPhone: !className.split(" ").includes("hidden"),
    text: inside.replace(/<[^>]+>/g, "|"),
  }));

describe("ContactsTable", () => {
  it("gives a phone the contact alone, with no tag for a subscriber", () => {
    const [contact, , status] = cells(html([robin]));
    expect(contact.onPhone).toBe(true);
    expect(contact.text).toContain("robin.shore.charters@example.com");
    expect(contact.text).not.toContain("Subscribed");
    expect(status.onPhone).toBe(false);
    expect(status.text).toContain("Subscribed");
  });

  it("puts Unsubscribed and its day under the email on a phone", () => {
    const out = html([
      { ...robin, status: "UNSUBSCRIBED", unsubscribedAt: new Date("2026-11-02T17:00:00Z") },
    ]);
    const [contact, , status] = cells(out);
    for (const cell of [contact, status]) {
      expect(cell.text).toMatch(/Unsubscribed.*Mon, Nov 2/);
    }
  });

  it("marks who gets marketing SMS, on the email list or not", () => {
    expect(html([robin])).not.toContain("Subscribed to marketing SMS");
    for (const [status, says] of [
      ["SUBSCRIBED", "Subscribed"],
      ["LEFT_OUT", "Not subscribed"],
    ] as const) {
      const [contact, , tags] = cells(html([{ ...robin, status, smsSubscribed: true }]));
      for (const cell of [contact, tags]) {
        expect(cell.text).toMatch(new RegExp(`\\|${says}\\|.*\\|SMS\\|`));
      }
    }
  });

  it("offers Unsubscribe only for what reaches them", () => {
    const menu = (over: Partial<MarketingContactRow>) =>
      html([{ ...robin, ...over }]).includes('aria-haspopup="menu"');
    expect(menu({})).toBe(true);
    expect(menu({ status: "UNSUBSCRIBED", smsSubscribed: true })).toBe(true);
    expect(menu({ status: "UNSUBSCRIBED" })).toBe(false);
  });

  it("keeps every column but the first to one width", () => {
    const heads = [...html([robin]).matchAll(/<th [^>]*class="([^"]*)"/g)].map(([, c]) =>
      /(^| )w-\d/.test(c)
    );
    expect(heads).toEqual([false, true, true, true, true]);
  });

  it("says what fills an empty list, or that nothing matches", () => {
    expect(html([])).toContain(
      "Customers are added when they book, sign up or submit a form. Add contacts to import an existing list."
    );
    expect(html([], true)).toContain("No contacts match");
  });
});
