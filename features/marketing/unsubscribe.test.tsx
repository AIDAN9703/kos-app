import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDenied } from "@/shared/lib/errors";

/**
 * KOS's own unsubscribe link, from the page, its button and a mail app's one
 * click down to the use case, with the database faked. What the use case then
 * records is in test/db/welcome-email.test.ts.
 */
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: vi.fn() }));
vi.mock("./queries/welcome.reads", () => ({ nowAtWelcomedAddress: vi.fn() }));

const { runUseCase } = await import("@/shared/lib/use-case");
const { nowAtWelcomedAddress } = await import("./queries/welcome.reads");
const { recordConsent } = await import("@/features/customers/use-cases");
const { default: UnsubscribePage } = await import("@/app/(root)/unsubscribe/[token]/page");
const { GET, POST } = await import("@/app/api/unsubscribe/[token]/route");
const { Unsubscribed } = await import("./components/public/UnsubscribeForm");
const { unsubscribeAction } = await import("./unsubscribe.actions");
const { unsubscribeLinks } = await import("./unsubscribe-link");

const ran = vi.mocked(runUseCase);
const ROBIN = "0b9e4f2c-5d1a-4c3e-9f7b-1a2b3c4d5e6f";
const links = unsubscribeLinks(ROBIN);
const token = links.page.split("/").at(-1)!;
const FORGED = `${token.slice(0, 22)}${"A".repeat(22)}`;

const params = (t: string) => ({ params: Promise.resolve({ token: t }) });
const page = async (t: string) =>
  renderToStaticMarkup(await UnsubscribePage(params(t))).replaceAll("&#x27;", "'");
const post = (t: string) =>
  POST(
    new Request(`https://www.kosyachts.com/api/unsubscribe/${t}`, {
      method: "POST",
      body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
    }),
    params(t)
  );

beforeEach(() => {
  ran.mockReset();
  vi.mocked(nowAtWelcomedAddress).mockResolvedValue(null);
});

describe("the link", () => {
  it("is a page to open, and an address for a mail app to post to", () => {
    expect(links.page).toMatch(/^https?:\/\/[^/]+\/unsubscribe\/[A-Za-z0-9_-]{44}$/);
    expect(links.oneClick).toBe(links.page.replace("/unsubscribe/", "/api/unsubscribe/"));
  });
});

describe("the page", () => {
  it("changes nothing when it's opened, and says nothing about whose link it is", async () => {
    const html = await page(token);
    expect(html).toContain(">Unsubscribe</button>");
    expect(html).not.toContain("@");
    expect(html).not.toContain(ROBIN);
    expect(ran).not.toHaveBeenCalled();
  });

  it("tells someone with a bad link how to unsubscribe without it", async () => {
    for (const bad of [FORGED, "cut-short"]) {
      const html = await page(bad);
      expect(html).toContain("This unsubscribe link doesn't work");
      expect(html).toContain("contact@kosyachts.com");
      expect(html).toContain("(305) 521-8877");
      expect(html).toContain('href="/profile/settings#notifications"');
      expect(html).not.toContain("<button");
    }
  });

  it("says what stops, what doesn't, and how to come back", () => {
    const html = renderToStaticMarkup(<Unsubscribed />).replaceAll("&#x27;", "'");
    expect(html).toContain("You're unsubscribed");
    expect(html).toContain("We'll still email you about your own trips");
    expect(html).toContain('href="/profile/settings#notifications"');
  });
});

describe("the button", () => {
  it("records the unsubscribe on the link's customer, as the system", async () => {
    expect(await unsubscribeAction(token)).toEqual({ success: true, data: true });
    expect(ran).toHaveBeenCalledTimes(1);
    const [useCase, input, actor] = ran.mock.calls[0]!;
    expect(useCase).toBe(recordConsent);
    expect(input).toEqual({
      customerId: ROBIN,
      kind: "MARKETING_EMAIL",
      given: false,
      source: "unsubscribe link",
    });
    expect(actor).toEqual({ kind: "SYSTEM", reason: "unsubscribe link" });
  });

  it("does nothing for a link KOS didn't make, or whose record is gone", async () => {
    expect(await unsubscribeAction(FORGED)).toEqual({ success: true, data: false });
    expect(ran).not.toHaveBeenCalled();
    ran.mockRejectedValue(new AccessDenied("Customer not found.", 404));
    expect(await unsubscribeAction(token)).toEqual({ success: true, data: false });
  });

  it("unsubscribes them under their new record when the link's was deleted", async () => {
    const SAME_PERSON = "7c1d2e3f-0a1b-4c2d-8e3f-4a5b6c7d8e9f";
    ran.mockRejectedValueOnce(new AccessDenied("Customer not found.", 404));
    vi.mocked(nowAtWelcomedAddress).mockResolvedValue(SAME_PERSON);
    expect(await unsubscribeAction(token)).toEqual({ success: true, data: true });
    expect(nowAtWelcomedAddress).toHaveBeenLastCalledWith({}, ROBIN);
    expect(ran.mock.calls[1]![1]).toMatchObject({ customerId: SAME_PERSON, given: false });
  });

  it("says they're still subscribed when it couldn't be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    ran.mockRejectedValue(new Error("connection lost"));
    expect(await unsubscribeAction(token)).toEqual({
      success: false,
      error: "That didn't go through, so you're still subscribed. Please try again.",
    });
  });
});

describe("a mail app's one click", () => {
  it("unsubscribes with no cookie and no redirect", async () => {
    const response = await post(token);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(ran.mock.calls[0]![1]).toMatchObject({ customerId: ROBIN, given: false });
    expect(await response.json()).toEqual({ success: true });
  });

  it("refuses a link KOS didn't make, and asks for another try when the save fails", async () => {
    expect((await post(FORGED)).status).toBe(404);
    expect(ran).not.toHaveBeenCalled();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    ran.mockRejectedValue(new Error("connection lost"));
    expect((await post(token)).status).toBe(500);
  });

  it("opens the page, and changes nothing, for one that only follows the address", async () => {
    const response = await GET(new Request(links.oneClick), params(token));
    expect(response.headers.get("location")).toBe(links.page);
    expect(ran).not.toHaveBeenCalled();
  });
});
