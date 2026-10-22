import { afterEach, describe, expect, it, vi } from "vitest";
import {
  emailBodyText,
  marketplaceChannelOf,
  parseMarketplaceEmail,
  templateParse,
} from "../marketplace-email";

/** The marketplace email parser (features/inquiries/marketplace-email.ts), with no LLM key: the fallback is skipped. */
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("marketplaceChannelOf", () => {
  it("knows the senders and their subdomains, nobody else", () => {
    expect(marketplaceChannelOf("Boatsetter <notifications@boatsetter.com>")).toBe("BOATSETTER");
    expect(marketplaceChannelOf("no-reply@mail.getmyboat.com")).toBe("GETMYBOAT");
    expect(marketplaceChannelOf("someone@notboatsetter.com")).toBeNull();
    expect(marketplaceChannelOf("friend@gmail.com")).toBeNull();
  });
});

describe("templateParse", () => {
  it("reads the name, party, date, relay address and thread", () => {
    const parsed = templateParse(
      "New inquiry from Jane Doe",
      "Jane wants a trip for 6 guests on Aug 15, 2026.\nReply to jane.d@reply.boatsetter.com\nhttps://www.boatsetter.com/inbox/abc"
    );
    expect(parsed).toMatchObject({
      name: "Jane Doe",
      guests: 6,
      preferredDate: "2026-08-15",
      email: "jane.d@reply.boatsetter.com",
      threadUrl: "https://www.boatsetter.com/inbox/abc",
    });
    expect(templateParse("Request", "Date 08/05/2026").preferredDate).toBe("2026-08-05");
  });
});

describe("emailBodyText", () => {
  it("uses the text part, else the HTML as text", () => {
    expect(emailBodyText({ text: " hi ", html: "<p>x</p>" })).toBe("hi");
    expect(emailBodyText({ text: null, html: "<p>Hello&nbsp;<b>there</b></p><br>Bye" })).toBe(
      "Hello there\nBye"
    );
  });
});

describe("parseMarketplaceEmail", () => {
  it("ignores anyone who isn't a marketplace", async () => {
    expect(
      await parseMarketplaceEmail({ from: "x@gmail.com", subject: "Hi", html: null, text: "hi" })
    ).toEqual({
      lead: null,
      method: "IGNORED",
    });
  });

  it("parses a known template and keeps the relay address apart", async () => {
    const { lead, method } = await parseMarketplaceEmail({
      from: "notify@boatsetter.com",
      subject: "Booking request from Sam Lee",
      html: null,
      text: "For 4 people on 2026-02-30. Reply: sam@relay.boatsetter.com",
    });
    expect(method).toBe("PARSED");
    expect(lead).toMatchObject({
      channel: "BOATSETTER",
      name: "Sam Lee",
      email: null,
      relayEmail: "sam@relay.boatsetter.com",
      guestCount: 4,
      // Not a real date.
      preferredDate: null,
    });
  });

  it("returns what it found as FAILED when neither pass gets a name, without calling out", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { lead, method } = await parseMarketplaceEmail({
      from: "hello@getmyboat.com",
      subject: "You have a message",
      html: null,
      text: "Party of 3 guests",
    });
    expect(method).toBe("FAILED");
    expect(lead).toMatchObject({ channel: "GETMYBOAT", name: null, guestCount: 3 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("uses the LLM's checked answer when the template can't read the name", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                name: "Ana Ruiz",
                email: "ana@example.com",
                phone: "+1 305 555 0000",
                preferredDate: "2026-12-01",
                guests: 10,
                boatName: "Sea Ray",
                message: "Anniversary",
                threadUrl: null,
              }),
            },
          ],
        })
      )
    );
    const { lead, method } = await parseMarketplaceEmail({
      from: "hello@getmyboat.com",
      subject: "You have a message",
      html: null,
      text: "…",
    });
    expect(method).toBe("FALLBACK_LLM");
    expect(lead).toMatchObject({
      name: "Ana Ruiz",
      email: "ana@example.com",
      relayEmail: null,
      guestCount: 10,
    });
  });

  it("treats a malformed LLM answer as a failed parse", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ content: [{ type: "text", text: JSON.stringify({ name: 5 }) }] })
      )
    );
    const { method } = await parseMarketplaceEmail({
      from: "a@boatsetter.com",
      subject: null,
      html: null,
      text: "?",
    });
    expect(method).toBe("FAILED");
  });
});
