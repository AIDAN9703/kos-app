import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Twilio's two requests, signed as Twilio signs them, against fake records. */
const m = vi.hoisted(() => ({ runUseCase: vi.fn() }));

vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/pipeline/use-cases", () => ({ recordInboundText: "recordInboundText" }));
vi.mock("./use-cases", () => ({
  recordSmsKeyword: "recordSmsKeyword",
  recordTextReport: "recordTextReport",
}));

const { receiveTextStatus, receiveTwilioInbound } = await import("./sms-webhook.data");

const TOKEN = "token_test";
const INBOUND = "https://www.example.com/api/webhook/twilio";
const MESSAGE = "00000000-0000-4000-8000-000000000001";
const STATUS = `https://www.example.com/api/webhook/twilio/status?m=${MESSAGE}`;
const PHONE = "+13055550100";

function sign(url: string, form: URLSearchParams, token = TOKEN): string {
  const data = [...form].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, value]) => name + value);
  return createHmac("sha1", token)
    .update(url + data.join(""), "utf8")
    .digest("base64");
}
const inbound = (body: string, more: Record<string, string> = {}) => {
  const form = new URLSearchParams({ From: PHONE, Body: body, MessageSid: "SM_1", ...more });
  return receiveTwilioInbound(form, sign(INBOUND, form), INBOUND);
};
const status = (fields: Record<string, string>, url = STATUS) => {
  const form = new URLSearchParams({ MessageSid: "SM_1", ...fields });
  return receiveTextStatus(form, sign(url, form), url);
};
/** What was run, with what. */
const ran = () => m.runUseCase.mock.calls.map(([useCase, input]) => [useCase, input]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("TWILIO_AUTH_TOKEN", TOKEN);
  vi.spyOn(console, "info").mockImplementation(() => {});
  m.runUseCase.mockImplementation(async (useCase: string) =>
    useCase === "recordSmsKeyword" ? { customers: 1, owners: 0 } : { landed: "trip" }
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a text from a phone", () => {
  const passedOn = (body: string, o: { tripOnly?: boolean; asksToStop?: boolean } = {}) => [
    "recordInboundText",
    { phone: PHONE, body, sid: "SM_1", pictures: 0, tripOnly: false, asksToStop: false, ...o },
  ];
  const stop = ["recordSmsKeyword", { phone: PHONE, keyword: "STOP" }];

  it("is refused unless Twilio signed it", async () => {
    const form = new URLSearchParams({ From: PHONE, Body: "STOP", MessageSid: "SM_1" });
    for (const signature of [null, "", sign(INBOUND, form, "another_token")]) {
      await expect(receiveTwilioInbound(form, signature, INBOUND)).rejects.toMatchObject({
        status: 403,
      });
    }
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("goes to the team when it isn't a keyword", async () => {
    expect(await inbound("Can we bring a cake?")).toContain("<Response></Response>");
    expect(ran()).toEqual([passedOn("Can we bring a cake?")]);
  });

  it("is only recorded when it's STOP, START or HELP", async () => {
    await inbound("Stop.");
    expect(ran()).toEqual([stop]);
    m.runUseCase.mockClear();
    await inbound("start");
    expect(ran()).toEqual([["recordSmsKeyword", { phone: PHONE, keyword: "START" }]]);
    m.runUseCase.mockClear();
    await inbound("HELP");
    expect(ran()).toEqual([]);
  });

  it("is an answer too when CANCEL may be about a trip, or YES lifted no STOP", async () => {
    await inbound("Cancel");
    expect(ran()).toEqual([stop, passedOn("Cancel", { tripOnly: true })]);
    m.runUseCase.mockClear();
    m.runUseCase.mockImplementation(async (useCase: string) =>
      useCase === "recordSmsKeyword" ? { customers: 0, owners: 0 } : { landed: "trip" }
    );
    await inbound("yes");
    expect(ran().at(-1)).toEqual(passedOn("yes"));
  });

  it.each([
    "please stop texting me",
    "Please stop sending me these",
    "STOP TEXTING",
    "Don’t text me again",
    "do not contact me anymore",
    "don't message me",
    "Quit texting me!!",
    "No more texts please",
    "unsubscribe me",
    "I want to opt out",
    "opt me out of this",
    "Remove me from your list",
    "take me off this list",
    "please remove my number",
    "Remove me.",
    "do not text",
    "Take me off the texting list",
    "stop these\nmessages",
    "Don't send me any more texts",
  ])("stops texts when asked in plain words, and the team reads it: %s", async (body) => {
    await inbound(body);
    expect(ran()).toEqual([stop, passedOn(body, { asksToStop: true })]);
  });

  it.each([
    "don't stop at the marina, keep going",
    "What time do we stop for lunch?",
    "Can we stop by the sandbar?",
    "Can you take me off at the marina?",
    "Please remove me from the guest list, my sister is coming instead",
    "Don't text my wife, it's a surprise",
    "Do not contact the captain, I already did",
    "Stop sending the boat to pier 5, we are at pier 6",
    "Should I opt for the bigger boat?",
    "I don't text much, call me",
    "Sorry, I missed your text message",
    "Take us off the dock around 5",
    "Send no more than 8 life jackets",
    "Do we end at the same dock?",
  ])("doesn't take an ordinary message for a STOP: %s", async (body) => {
    await inbound(body);
    expect(ran()).toEqual([passedOn(body)]);
  });
});

describe("what became of a text", () => {
  it("is refused unless Twilio signed it, the message's id included", async () => {
    const form = new URLSearchParams({ MessageStatus: "delivered" });
    const other = STATUS.replace("0001", "0002");
    for (const [signature, url] of [
      [null, STATUS],
      [sign(STATUS, form, "another_token"), STATUS],
      [sign(STATUS, form), other],
    ] as const) {
      await expect(receiveTextStatus(form, signature, url)).rejects.toMatchObject({ status: 403 });
    }
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("is kept when it arrived, or failed with Twilio's reason in words", async () => {
    await status({ MessageStatus: "delivered" });
    await status({ MessageStatus: "undelivered", ErrorCode: "30006" });
    await status({ MessageStatus: "failed", ErrorCode: "39999" });
    await status({ MessageStatus: "failed" });
    // The number had texted STOP: Twilio says so only here.
    await status({ MessageStatus: "failed", ErrorCode: "21610" });
    const kept = (report: object) => ["recordTextReport", { messageId: MESSAGE, report }];
    const failed = (error: string) => kept({ outcome: "FAILED", error });
    expect(ran()).toEqual([
      kept({ outcome: "DELIVERED" }),
      failed("The number is a landline or can't get texts (Twilio 30006)"),
      failed("Not delivered (Twilio 39999)"),
      failed("Not delivered"),
      kept({ outcome: "OPTED_OUT" }),
    ]);
  });

  it("ignores in-between reports, and what isn't a report", async () => {
    for (const MessageStatus of ["queued", "sending", "sent"]) await status({ MessageStatus });
    await status({});
    await status({ MessageStatus: "delivered" }, STATUS.replace(MESSAGE, "nope"));
    await status({ MessageStatus: "delivered" }, STATUS.split("?")[0]);
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});
