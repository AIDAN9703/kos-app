import { beforeEach, describe, expect, it, vi } from "vitest";

/** What the transport hands Resend: the message as given, attachments base64. */

const send = vi.hoisted(() => vi.fn());
vi.mock("./resend.client", () => ({ getResend: () => ({ emails: { send } }) }));

const { deliverEmail } = await import("./email-transport");

const email = {
  to: "dan@kos.test",
  subject: "Trip sheet — KOS-1047, Wavelength",
  html: "<p>Hi</p>",
  text: "Hi",
  idempotencyKey: "msg-1",
};

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ data: { id: "re_1" }, error: null });
});

describe("deliverEmail", () => {
  it("sends the message with the message id as Resend's idempotency key", async () => {
    expect(await deliverEmail(email)).toEqual({ id: "re_1" });
    expect(send).toHaveBeenCalledTimes(1);
    const [body, options] = send.mock.calls[0]!;
    expect(body).toEqual({
      from: expect.any(String),
      to: "dan@kos.test",
      subject: email.subject,
      html: "<p>Hi</p>",
      text: "Hi",
    });
    expect(options).toEqual({ idempotencyKey: "msg-1" });
  });

  it("sends marketing email from its own address, with its Unsubscribe headers", async () => {
    const own = {
      from: "KOS Yachts <marketing@kosyachts.com>",
      replyTo: "contact@kosyachts.com",
      headers: { "List-Unsubscribe": "<https://kos.test/api/unsubscribe/token>" },
    };
    await deliverEmail({ ...email, ...own });
    expect(send.mock.calls[0]![0]).toMatchObject(own);
  });

  it("sends an attachment's text base64, with its name and type", async () => {
    const ics = "BEGIN:VCALENDAR\r\nSUMMARY:KOS-1047 · Wavelength\r\nEND:VCALENDAR\r\n";
    await deliverEmail({
      ...email,
      attachments: [{ filename: "KOS-1047.ics", contentType: "text/calendar", content: ics }],
    });
    const [body] = send.mock.calls[0]!;
    expect(body.attachments).toEqual([
      {
        filename: "KOS-1047.ics",
        contentType: "text/calendar",
        content: Buffer.from(ics, "utf8").toString("base64"),
      },
    ]);
    expect(Buffer.from(body.attachments[0].content, "base64").toString("utf8")).toBe(ics);
  });

  it("leaves attachments out when there are none", async () => {
    await deliverEmail({ ...email, attachments: [] });
    expect(send.mock.calls[0]![0]).not.toHaveProperty("attachments");
  });

  it("throws Resend's refusal, so the message row records it", async () => {
    send.mockResolvedValue({
      data: null,
      error: { name: "validation_error", message: "Invalid attachment" },
    });
    await expect(deliverEmail(email)).rejects.toThrow(
      "Resend refused the email (validation_error): Invalid attachment"
    );
  });
});
