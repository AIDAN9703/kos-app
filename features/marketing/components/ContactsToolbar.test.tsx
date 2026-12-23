import { renderToStaticMarkup } from "react-dom/server";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/marketing.actions", () => ({ checkUnsubscribesWithResend: vi.fn() }));

const { ContactsToolbar } = await import("./ContactsToolbar");

const summary = {
  subscribed: 1210,
  unsubscribed: 215,
  allLists: [
    { source: "booking", label: "Bookings", subscribed: 1210, unsubscribed: 3 },
    { source: "import:Asked to stop", label: "Asked to stop", subscribed: 0, unsubscribed: 212 },
  ],
};
const text = (searchParams: string) =>
  renderToStaticMarkup(
    <NuqsTestingAdapter searchParams={searchParams}>
      <ContactsToolbar summary={summary} />
    </NuqsTestingAdapter>
  ).replace(/<[^>]+>/g, "|");

describe("ContactsToolbar", () => {
  it("says how many are on the list and how many opted out", () => {
    expect(text("")).toMatch(/All\|+1,425\|+Subscribed\|+1,210\|+Unsubscribed\|+215/);
  });

  it("counts only the picked list", () => {
    const out = text("?source=import:Asked to stop");
    expect(out).toMatch(/All\|+212\|+Subscribed\|+0\|+Unsubscribed\|+212/);
    expect(out).toContain("List: Asked to stop");
  });

  it("drops the counts for a search, which they don't count", () => {
    expect(text("?search=robin")).toMatch(/All\|+Subscribed\|+Unsubscribed\|/);
  });

  it("shows an old link's waiting view as a chip to take off", () => {
    expect(text("")).not.toContain("Waiting to sync");
    expect(text("?filter=pending")).toContain("Waiting to sync");
  });
});
