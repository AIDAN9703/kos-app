import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TripEmailData } from "@/features/trips/trip-email.types";

/**
 * The send flow with its database, Resend and Twilio replaced: what it claims,
 * what it delivers where, and how it marks the row. The SQL itself is checked
 * against a real database by the DB tests.
 */

const mocks = vi.hoisted(() => ({
  claimMessage: vi.fn(),
  finishMessage: vi.fn(),
  abandonMessage: vi.fn(),
  failStuckMessages: vi.fn(),
  getRecipientConsent: vi.fn(),
  listRetryableMessages: vi.fn(),
  deliverEmail: vi.fn(),
  sendSms: vi.fn(),
  runUseCase: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({
  inTransaction: (work: (tx: unknown) => Promise<unknown>) => work({ name: "tx" }),
  runUseCase: mocks.runUseCase,
}));
vi.mock("./queries/messages.writes", () => ({
  STALE_SENDING_MINUTES: 10,
  claimMessage: mocks.claimMessage,
  finishMessage: mocks.finishMessage,
  abandonMessage: mocks.abandonMessage,
  failStuckMessages: mocks.failStuckMessages,
}));
vi.mock("./queries/messages.reads", () => ({
  getRecipientConsent: mocks.getRecipientConsent,
  listRetryableMessages: mocks.listRetryableMessages,
}));
vi.mock("@/shared/lib/services/email-transport", () => ({ deliverEmail: mocks.deliverEmail }));
vi.mock("@/shared/lib/services/twilio.service", () => ({ sendSms: mocks.sendSms }));
vi.mock("@/features/customers/use-cases", () => ({
  recordSmsKeyword: { name: "recordSmsKeyword" },
}));

const { retryFailedMessagesFlow, sendMessage, sendNow } = await import("./send");
const { sampleSheet, SAMPLES } = await import("./templates/samples");

const trip: TripEmailData = {
  tripId: "trip-1",
  tripRef: "KOS-1042",
  customerName: "Maria Lopez",
  customerEmail: "maria@example.com",
  customerPhone: "+13055550100",
  tripUrl: "https://kos.test/profile/trips/trip-1",
  boats: [
    {
      tripBoatId: "tb-1",
      name: "Azimut 60",
      localWhen: "Sat, Nov 7 · 10:00 AM – 2:00 PM",
      dockInfo: null,
      parkingInfo: null,
      pickupLocation: null,
      guestCount: 8,
    },
  ],
  lines: [{ label: "Charter", amountCents: 200_000 }],
  money: {
    totalCents: 200_000,
    feeCents: 0,
    receivedCents: 0,
    refundedCents: 0,
    paidCents: 0,
    clearingCents: 0,
    balanceCents: 200_000,
    refundDueCents: 0,
    depositCents: 100_000,
    dueDate: null,
    requiredToReserveCents: 100_000,
    status: "UNPAID",
    overdue: false,
    disputed: false,
    options: [],
  },
  occasion: null,
  timezone: "America/New_York",
};

const guestEmail = {
  dedupeKey: "trip_confirmed:trip-1:2026-10-22T00:00:00.000Z",
  channel: "EMAIL" as const,
  template: "guest.trip_confirmed" as const,
  data: { trip },
  to: { address: "maria@example.com", name: "Maria Lopez" },
  audience: "guest" as const,
  links: { tripId: "trip-1", customerId: "cust-1" },
};

const guestText = {
  ...guestEmail,
  dedupeKey: "trip_details:tb-1:2026-11-07T14:00:00.000Z",
  channel: "SMS" as const,
  template: "guest.trip_details" as const,
  data: { trip, tripBoatId: "tb-1" },
  to: { address: "+13055550100" },
};

/** What the row was marked with, last. */
const finished = () => mocks.finishMessage.mock.calls.at(-1)?.[2];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("ALLOW_REAL_EMAIL", "");
  vi.stubEnv("ALLOW_REAL_SMS", "");
  vi.stubEnv("ADMIN_ALERT_EMAIL", "");
  vi.stubEnv("NEXT_PUBLIC_BASE_URL", "https://www.example.com");
  mocks.claimMessage.mockResolvedValue({ id: "msg-1" });
  mocks.deliverEmail.mockResolvedValue({ id: "re_123" });
  mocks.sendSms.mockResolvedValue({ success: true });
  mocks.failStuckMessages.mockResolvedValue(0);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sendMessage", () => {
  it("claims the row with the payload, delivers once with the row id as the key, and marks it SENT", async () => {
    expect(await sendMessage(guestEmail)).toBe("sent");
    expect(mocks.claimMessage).toHaveBeenCalledWith(
      { name: "tx" },
      expect.objectContaining({
        dedupeKey: guestEmail.dedupeKey,
        channel: "EMAIL",
        template: "guest.trip_confirmed",
        toAddress: "maria@example.com",
        subject: "Booking confirmed — Azimut 60",
        data: { audience: "guest", requireConsent: null, toName: "Maria Lopez", payload: { trip } },
        links: guestEmail.links,
      })
    );
    expect(mocks.deliverEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "maria@example.com",
        subject: "Booking confirmed — Azimut 60",
        idempotencyKey: "msg-1",
      })
    );
    expect(finished()).toMatchObject({
      status: "SENT",
      providerMessageId: "re_123",
      redirectedTo: null,
    });
  });

  it("sends nothing when the key was already claimed", async () => {
    mocks.claimMessage.mockResolvedValue(null);
    expect(await sendMessage(guestEmail)).toBe("duplicate");
    expect(mocks.deliverEmail).not.toHaveBeenCalled();
    expect(mocks.finishMessage).not.toHaveBeenCalled();
  });

  it("sends a guest's email to the test inbox off production and records the swap", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await sendMessage(guestEmail)).toBe("redirected");
    expect(mocks.deliverEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "delivered@resend.dev" })
    );
    expect(finished()).toMatchObject({ status: "SENT", redirectedTo: "delivered@resend.dev" });
    // The held email's text, links included, is logged, so the flow can still be tested.
    expect(console.info).toHaveBeenCalledWith(
      expect.stringContaining("https://kos.test/profile/trips/trip-1")
    );
  });

  it("uses NODE_ENV off Vercel", async () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(await sendMessage(guestEmail)).toBe("redirected");
    vi.stubEnv("NODE_ENV", "production");
    expect(await sendMessage(guestEmail)).toBe("sent");
  });

  it("marks the row FAILED, and never throws, when Resend refuses", async () => {
    mocks.deliverEmail.mockRejectedValue(
      new Error("Resend refused the email (validation_error): bad")
    );
    expect(await sendMessage(guestEmail)).toBe("failed");
    expect(finished()).toMatchObject({
      status: "FAILED",
      error: expect.stringContaining("validation_error"),
    });
  });

  it("never throws when the database is down", async () => {
    mocks.claimMessage.mockRejectedValue(new Error("connection refused"));
    expect(await sendMessage(guestEmail)).toBe("failed");
  });

  it("keeps a row, FAILED, when the template can't render, so the retry job can try again", async () => {
    const broken = { ...guestEmail, data: {} as typeof guestEmail.data };
    expect(await sendMessage(broken)).toBe("failed");
    expect(mocks.claimMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ subject: null })
    );
    expect(finished()).toMatchObject({
      status: "FAILED",
      error: expect.stringMatching(/^Couldn't render/),
    });
    expect(mocks.deliverEmail).not.toHaveBeenCalled();
  });

  it("skips a text to a guest who never agreed to texts (rule 14.1)", async () => {
    mocks.getRecipientConsent.mockResolvedValue({
      smsConsentAt: null,
      smsOptedOutAt: null,
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
    });
    expect(await sendMessage(guestText)).toBe("skipped");
    expect(mocks.getRecipientConsent).toHaveBeenCalledWith(
      { name: "db" },
      guestText.links,
      "guest"
    );
    expect(finished()).toMatchObject({ status: "SKIPPED", skippedReason: "no_sms_consent" });
    expect(mocks.sendSms).not.toHaveBeenCalled();
  });

  it("sends a text to a guest who agreed", async () => {
    mocks.getRecipientConsent.mockResolvedValue({
      smsConsentAt: new Date(),
      smsOptedOutAt: null,
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
    });
    expect(await sendMessage(guestText)).toBe("sent");
    // Twilio reports back on its own row.
    expect(mocks.sendSms).toHaveBeenCalledWith(
      "+13055550100",
      expect.stringContaining("Azimut 60"),
      {
        statusCallback: "https://www.example.com/api/webhook/twilio/status?m=msg-1",
        validSeconds: undefined,
      }
    );
    expect(mocks.claimMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ subject: null })
    );
  });

  it("skips texts off production unless ALLOW_REAL_SMS=1", async () => {
    vi.stubEnv("VERCEL_ENV", "development");
    mocks.getRecipientConsent.mockResolvedValue({
      smsConsentAt: new Date(),
      smsOptedOutAt: null,
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
    });
    expect(await sendMessage(guestText)).toBe("skipped");
    expect(finished()).toMatchObject({ status: "SKIPPED", skippedReason: "not_production" });
    expect(mocks.sendSms).not.toHaveBeenCalled();

    vi.stubEnv("ALLOW_REAL_SMS", "1");
    expect(await sendMessage(guestText)).toBe("sent");
    expect(mocks.sendSms).toHaveBeenCalledTimes(1);
    // Twilio can't reach this machine, so it's asked for no report.
    expect(mocks.sendSms.mock.calls[0][2]).toMatchObject({ statusCallback: undefined });
  });

  describe("an offer by text", () => {
    const offerText = {
      dedupeKey: "campaign_text:camp-1:3055550100",
      channel: "SMS" as const,
      template: "guest.campaign_text" as const,
      data: { text: "KOS Yachts: Boats are open this weekend." },
      to: { address: "+13055550100", name: "Maria Lopez" },
      audience: "guest" as const,
      links: { customerId: "cust-1", campaignId: "camp-1" },
      requireConsent: "sms_marketing" as const,
      validSeconds: 3600,
    };
    beforeEach(() =>
      mocks.getRecipientConsent.mockResolvedValue({
        smsConsentAt: null,
        smsOptedOutAt: null,
        marketingConsentAt: null,
        marketingUnsubscribedAt: null,
        offerTextsConsentAt: new Date(),
      })
    );

    it("goes on that yes alone, and Twilio stops trying when the hours end", async () => {
      expect(await sendMessage(offerText)).toBe("sent");
      expect(mocks.sendSms).toHaveBeenCalledWith(
        "+13055550100",
        expect.stringContaining("Boats are open this weekend."),
        expect.objectContaining({ validSeconds: 3600 })
      );
    });

    it("never leaves a build that isn't the live site, whatever ALLOW_REAL_SMS says", async () => {
      vi.stubEnv("ALLOW_REAL_SMS", "1");
      // A production build on a laptop is the live site to everything else.
      for (const [vercel, node] of [
        ["preview", "production"],
        ["development", "development"],
        ["", "production"],
      ]) {
        vi.stubEnv("VERCEL_ENV", vercel);
        vi.stubEnv("NODE_ENV", node);
        expect(await sendMessage(offerText)).toBe("skipped");
        expect(finished()).toMatchObject({ status: "SKIPPED", skippedReason: "not_production" });
      }
      expect(mocks.sendSms).not.toHaveBeenCalled();
    });

    it("is refused for good by a number that can't get texts", async () => {
      mocks.sendSms.mockResolvedValue({ success: false, badNumber: true, error: "A landline" });
      expect(await sendMessage(offerText)).toBe("refused");
      expect(mocks.abandonMessage).toHaveBeenCalledWith(
        { name: "tx" },
        "msg-1",
        expect.objectContaining({ error: "A landline", attemptLimit: 5 })
      );
      expect(mocks.finishMessage).not.toHaveBeenCalled();
    });
  });

  it("keeps Twilio's id, and never tries again when its answer didn't come", async () => {
    mocks.getRecipientConsent.mockResolvedValue({
      smsConsentAt: new Date(),
      smsOptedOutAt: null,
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
    });
    mocks.sendSms.mockResolvedValue({ success: true, sid: "SM_1" });
    expect(await sendMessage(guestText)).toBe("sent");
    expect(finished()).toMatchObject({ status: "SENT", providerMessageId: "SM_1" });

    mocks.finishMessage.mockClear();
    mocks.sendSms.mockResolvedValue({ success: false, unknown: true, error: "No answer" });
    expect(await sendMessage(guestText)).toBe("failed");
    expect(mocks.finishMessage).not.toHaveBeenCalled();
    expect(mocks.abandonMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(String),
      expect.objectContaining({ error: "No answer", attemptLimit: 5 })
    );
  });

  it("records a STOP when Twilio says the number opted out (error 21610)", async () => {
    mocks.getRecipientConsent.mockResolvedValue({
      smsConsentAt: new Date(),
      smsOptedOutAt: null,
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
    });
    mocks.sendSms.mockResolvedValue({ success: false, optedOut: true, error: "opted out" });
    mocks.runUseCase.mockResolvedValue({ customers: 1 });
    expect(await sendMessage(guestText)).toBe("skipped");
    expect(mocks.runUseCase).toHaveBeenCalledWith(
      { name: "recordSmsKeyword" },
      { phone: "+13055550100", keyword: "STOP" },
      { kind: "SYSTEM", reason: "twilio_opted_out" }
    );
    expect(finished()).toMatchObject({ status: "SKIPPED", skippedReason: "sms_opted_out" });
  });

  it("checks marketing consent when asked", async () => {
    mocks.getRecipientConsent.mockResolvedValue(null);
    expect(await sendMessage({ ...guestEmail, requireConsent: "marketing" })).toBe("skipped");
    expect(finished()).toMatchObject({ status: "SKIPPED", skippedReason: "no_customer" });
  });

  it("sends the welcome email as marketing: its own address, and one press to unsubscribe", async () => {
    const answer = {
      smsConsentAt: null,
      smsOptedOutAt: null,
      marketingConsentAt: null,
      marketingUnsubscribedAt: null,
    };
    const welcome = {
      dedupeKey: "welcome:cust-1",
      channel: "EMAIL" as const,
      template: "guest.welcome" as const,
      data: SAMPLES["guest.welcome"],
      to: { address: "robin@example.com", name: "Robin" },
      audience: "guest" as const,
      links: { customerId: "cust-1" },
      requireConsent: "marketing" as const,
    };
    mocks.getRecipientConsent.mockResolvedValue(answer);
    expect(await sendMessage(welcome)).toBe("sent");
    expect(mocks.deliverEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "robin@example.com",
        from: "KOS Yachts <marketing@kosyachts.com>",
        replyTo: "contact@kosyachts.com",
        headers: {
          "List-Unsubscribe": "<https://kos.test/api/unsubscribe/token>",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      })
    );

    // They unsubscribed between the list being read and the send.
    mocks.deliverEmail.mockClear();
    mocks.getRecipientConsent.mockResolvedValue({ ...answer, marketingUnsubscribedAt: new Date() });
    expect(await sendMessage(welcome)).toBe("skipped");
    expect(finished()).toMatchObject({ skippedReason: "marketing_unsubscribed" });
    expect(mocks.deliverEmail).not.toHaveBeenCalled();
  });

  it("hands a template's file to the transport, and a captain's mail goes to the test inbox off production", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const captainEmail = {
      dedupeKey: "captain_assigned:tb-1:dan:2026-10-22T15:04:00.000Z",
      channel: "EMAIL" as const,
      template: "captain.trip_assigned" as const,
      data: { sheet: sampleSheet(), issuedAt: "2026-10-22T15:04:00.000Z" },
      to: { address: "dan@kos.test", name: "Dan Ortiz" },
      audience: "crew" as const,
      links: { tripId: "trip-1" },
    };
    expect(await sendMessage(captainEmail)).toBe("redirected");
    expect(mocks.getRecipientConsent).not.toHaveBeenCalled();
    expect(mocks.deliverEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "delivered@resend.dev",
        subject: "Trip sheet — KOS-1047, Wavelength",
        attachments: [
          expect.objectContaining({
            filename: "KOS-1047.ics",
            content: expect.stringContaining("BEGIN:VCALENDAR"),
          }),
        ],
      })
    );
    expect(mocks.claimMessage.mock.calls[0]![1].data).toMatchObject({ audience: "crew" });
  });

  it("sends no attachments field for a template without a file", async () => {
    await sendMessage(guestEmail);
    expect(mocks.deliverEmail.mock.calls[0]![0]).not.toHaveProperty("attachments");
  });
});

describe("sendNow", () => {
  const code = {
    channel: "EMAIL" as const,
    template: "auth.sign_in_code" as const,
    data: { code: "482913", expiresInMinutes: 10, purpose: "sign-in" as const },
    to: { address: "maria@example.com" },
    audience: "auth" as const,
    links: {},
  };

  it("sends right away under a key of its own, without storing the code", async () => {
    expect(await sendNow(code)).toBe(true);
    const claim = mocks.claimMessage.mock.calls[0][1];
    expect(claim.dedupeKey).toMatch(/^now:[0-9a-f-]{36}$/);
    expect(claim.data).toEqual({
      audience: "auth",
      requireConsent: null,
      toName: null,
      payload: null,
    });
    expect(mocks.deliverEmail).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining("482913") })
    );
  });

  it("returns false when it didn't go out", async () => {
    mocks.deliverEmail.mockRejectedValue(new Error("down"));
    expect(await sendNow(code)).toBe(false);
  });
});

describe("retryFailedMessagesFlow", () => {
  const now = new Date("2026-10-22T15:00:00.000Z");

  it("re-sends each row from its stored payload, the same way, and counts the results", async () => {
    mocks.listRetryableMessages.mockResolvedValue([
      {
        id: "msg-1",
        dedupeKey: guestEmail.dedupeKey,
        channel: "EMAIL",
        template: "guest.trip_confirmed",
        toAddress: "maria@example.com",
        data: JSON.parse(
          JSON.stringify({
            audience: "guest",
            requireConsent: null,
            toName: "Maria",
            payload: { trip },
          })
        ),
        links: { tripId: "trip-1" },
      },
      {
        id: "msg-2",
        dedupeKey: "x",
        channel: "EMAIL",
        template: "guest.unknown",
        toAddress: "a@b.c",
        data: {},
        links: {},
      },
    ]);
    const result = await retryFailedMessagesFlow(now);

    // The job-driven templates are left to their own job, which reads the trip fresh.
    const skipTemplates = [
      "guest.balance_reminder",
      "guest.balance_due",
      "guest.trip_details",
      "guest.thank_you",
      "guest.welcome",
      "guest.campaign_text",
      "guest.offer_texts_on",
    ];
    expect(mocks.listRetryableMessages).toHaveBeenCalledWith(
      { name: "db" },
      {
        staleBefore: new Date("2026-10-22T14:50:00.000Z"),
        createdAfter: new Date("2026-10-20T15:00:00.000Z"),
        attemptLimit: 5,
        skipTemplates,
        limit: 100,
      }
    );
    expect(mocks.failStuckMessages).toHaveBeenCalledWith(
      { name: "tx" },
      expect.objectContaining({
        staleBefore: new Date("2026-10-22T14:50:00.000Z"),
        createdAfter: new Date("2026-10-20T15:00:00.000Z"),
        attemptLimit: 5,
        skipTemplates,
      })
    );
    // Stuck rows are marked before the list is read, so a stale text marked FAILED isn't picked.
    expect(mocks.failStuckMessages.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.listRetryableMessages.mock.invocationCallOrder[0]
    );
    expect(mocks.claimMessage).toHaveBeenCalledTimes(1);
    expect(mocks.claimMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        dedupeKey: guestEmail.dedupeKey,
        subject: "Booking confirmed — Azimut 60",
      })
    );
    expect(mocks.abandonMessage).toHaveBeenCalledWith(
      expect.anything(),
      "msg-2",
      expect.objectContaining({ attemptLimit: 5 })
    );
    expect(result).toEqual({
      ok: true,
      counts: expect.objectContaining({ candidates: 2, sent: 1, unusable: 1, stuck: 0 }),
    });
  });
});
