import { beforeEach, describe, expect, it, vi } from "vitest";

/** pushContact against a fake Resend: the unsubscribe rules, not the HTTP. */
const r = vi.hoisted(() => {
  const ok = <T>(data: T) => ({ data, error: null, headers: null });
  const err = (statusCode: number, message: string, name = "validation_error") => ({
    data: null,
    error: { statusCode, message, name },
    headers: null,
  });
  return {
    ok,
    err,
    contacts: {
      get: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      remove: vi.fn(),
      list: vi.fn(),
      segments: { add: vi.fn() },
    },
    broadcasts: { create: vi.fn(), remove: vi.fn(), get: vi.fn() },
    production: true,
    segments: {
      list: vi.fn(async () =>
        ok({ data: [{ id: "seg-all", name: "KOS · Everyone" }], has_more: false })
      ),
      create: vi.fn(async ({ name }: { name: string }) => ok({ id: `seg:${name}` })),
    },
  };
});

vi.mock("@/shared/lib/services/resend.client", () => ({
  getResend: () => ({ contacts: r.contacts, segments: r.segments, broadcasts: r.broadcasts }),
}));
vi.mock("./marketing.config", () => ({
  MARKETING_FROM: "KOS Yachts <marketing@kosyachts.com>",
  MARKETING_REPLY_TO: "contact@kosyachts.com",
  marketingIsProduction: () => r.production,
}));

import {
  BroadcastOutcomeUnknownError,
  cancelBroadcast,
  createBroadcast,
  getBroadcastState,
  listEveryoneContacts,
  pushContact,
  ResendCallError,
} from "./resend-marketing.service";

const base = {
  email: "ana@x.com",
  name: "Ana Ruiz",
  source: "import:Boat show",
  resendContactId: null,
  reconsented: false,
};

beforeEach(() => {
  r.contacts.get.mockReset();
  r.contacts.update.mockReset();
  r.contacts.create.mockReset();
  r.contacts.remove.mockReset();
  r.contacts.segments.add.mockReset();
  r.contacts.list.mockReset();
  r.broadcasts.create.mockReset();
  r.broadcasts.remove.mockReset();
  r.broadcasts.get.mockReset();
  r.production = true;
});

describe("pushContact", () => {
  it("creates a new subscriber in Everyone and its list", async () => {
    r.contacts.get.mockResolvedValue(r.err(404, "Contact not found", "not_found"));
    r.contacts.create.mockResolvedValue(r.ok({ id: "rc_1" }));
    expect(await pushContact({ ...base, subscribed: true })).toEqual({
      resendContactId: "rc_1",
      unsubscribedInResend: false,
    });
    expect(r.contacts.create).toHaveBeenCalledWith({
      email: "ana@x.com",
      firstName: "Ana",
      lastName: "Ruiz",
      unsubscribed: false,
      segments: [{ id: "seg-all" }, { id: "seg:KOS · Boat show" }],
    });
  });

  it("never subscribes again a contact Resend has unsubscribed", async () => {
    r.contacts.get.mockResolvedValue(r.ok({ id: "rc_9", email: "ana@x.com", unsubscribed: true }));
    expect(await pushContact({ ...base, subscribed: true })).toEqual({
      resendContactId: "rc_9",
      unsubscribedInResend: true,
    });
    expect(r.contacts.update).not.toHaveBeenCalled();
    expect(r.contacts.create).not.toHaveBeenCalled();
  });

  it("counts a contact deleted in Resend as unsubscribed", async () => {
    r.contacts.get.mockResolvedValue(r.err(404, "Contact not found", "not_found"));
    expect(await pushContact({ ...base, subscribed: true, resendContactId: "rc_gone" })).toEqual({
      resendContactId: null,
      unsubscribedInResend: true,
    });
    expect(r.contacts.get).toHaveBeenCalledWith({ id: "rc_gone" });
  });

  it("updates a subscriber Resend already had from elsewhere, and puts it on our segments", async () => {
    r.contacts.get.mockResolvedValue(r.ok({ id: "rc_2", email: "ana@x.com", unsubscribed: false }));
    r.contacts.update.mockResolvedValue(r.ok({ id: "rc_2" }));
    r.contacts.segments.add
      .mockResolvedValueOnce(r.ok({ id: "x" }))
      .mockResolvedValueOnce(r.err(409, "Already exists"));
    expect(await pushContact({ ...base, subscribed: true })).toEqual({
      resendContactId: "rc_2",
      unsubscribedInResend: false,
    });
    expect(r.contacts.update).toHaveBeenCalledWith({
      id: "rc_2",
      unsubscribed: false,
      firstName: "Ana",
      lastName: "Ruiz",
    });
    expect(r.contacts.segments.add).toHaveBeenCalledTimes(2);
  });

  it("tells Resend about an unsubscribe only when it has the contact", async () => {
    r.contacts.update.mockResolvedValueOnce(r.ok({ id: "rc_3" }));
    expect(await pushContact({ ...base, subscribed: false, resendContactId: "rc_3" })).toEqual({
      resendContactId: "rc_3",
      unsubscribedInResend: false,
    });
    expect(r.contacts.update).toHaveBeenCalledWith({ id: "rc_3", unsubscribed: true });

    r.contacts.update.mockResolvedValueOnce(r.err(404, "Contact not found", "not_found"));
    expect(await pushContact({ ...base, subscribed: false })).toEqual({
      resendContactId: null,
      unsubscribedInResend: false,
    });
    expect(r.contacts.create).not.toHaveBeenCalled();
  });

  it("lifts an old unsubscribe KOS recorded, once they agreed again", async () => {
    r.contacts.get.mockResolvedValue(r.ok({ id: "rc_9", email: "ana@x.com", unsubscribed: true }));
    r.contacts.update.mockResolvedValue(r.ok({ id: "rc_9" }));
    r.contacts.segments.add.mockResolvedValue(r.ok({ id: "x" }));
    expect(
      await pushContact({ ...base, subscribed: true, resendContactId: "rc_9", reconsented: true })
    ).toEqual({ resendContactId: "rc_9", unsubscribedInResend: false });
    expect(r.contacts.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: "rc_9", unsubscribed: false })
    );
    expect(r.contacts.segments.add).not.toHaveBeenCalled();
  });

  it("starts over from the address when a re-consented contact was deleted in Resend", async () => {
    r.contacts.get
      .mockResolvedValueOnce(r.err(404, "Contact not found", "not_found"))
      .mockResolvedValueOnce(r.err(404, "Contact not found", "not_found"));
    r.contacts.create.mockResolvedValue(r.ok({ id: "rc_new" }));
    expect(
      await pushContact({
        ...base,
        subscribed: true,
        resendContactId: "rc_gone",
        reconsented: true,
      })
    ).toEqual({ resendContactId: "rc_new", unsubscribedInResend: false });
    expect(r.contacts.get).toHaveBeenLastCalledWith({ email: "ana@x.com" });
  });

  it("moves a contact to the new address when the customer's email changed", async () => {
    r.contacts.get
      .mockResolvedValueOnce(r.ok({ id: "rc_old", email: "ana@gmial.co", unsubscribed: false }))
      .mockResolvedValueOnce(r.err(404, "Contact not found", "not_found"));
    r.contacts.remove.mockResolvedValue(r.ok({ deleted: true }));
    r.contacts.create.mockResolvedValue(r.ok({ id: "rc_new" }));
    expect(await pushContact({ ...base, subscribed: true, resendContactId: "rc_old" })).toEqual({
      resendContactId: "rc_new",
      unsubscribedInResend: false,
    });
    expect(r.contacts.remove).toHaveBeenCalledWith({ id: "rc_old" });
    expect(r.contacts.get).toHaveBeenLastCalledWith({ email: "ana@x.com" });
    expect(r.contacts.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ana@x.com", unsubscribed: false })
    );
  });

  it("keeps an unsubscribe made under the old address", async () => {
    r.contacts.get.mockResolvedValue(
      r.ok({ id: "rc_old", email: "ana@gmial.co", unsubscribed: true })
    );
    expect(await pushContact({ ...base, subscribed: true, resendContactId: "rc_old" })).toEqual({
      resendContactId: "rc_old",
      unsubscribedInResend: true,
    });
    expect(r.contacts.remove).not.toHaveBeenCalled();
    expect(r.contacts.create).not.toHaveBeenCalled();
  });

  it("counts an unsubscribe of an address Resend won't hold as done", async () => {
    r.contacts.update.mockResolvedValueOnce(
      r.err(422, "Invalid `email` field", "validation_error")
    );
    expect(await pushContact({ ...base, subscribed: false })).toEqual({
      resendContactId: null,
      unsubscribedInResend: false,
    });

    // A setup problem still fails, and so does a refusal for a contact Resend has.
    r.contacts.update.mockResolvedValueOnce(r.err(403, "Restricted API key", "restricted_api_key"));
    await expect(pushContact({ ...base, subscribed: false })).rejects.toBeInstanceOf(
      ResendCallError
    );
    r.contacts.update.mockResolvedValueOnce(r.err(422, "Invalid", "validation_error"));
    await expect(
      pushContact({ ...base, subscribed: false, resendContactId: "rc_3" })
    ).rejects.toBeInstanceOf(ResendCallError);
  });

  it("says whether a failure is worth retrying", async () => {
    r.contacts.get.mockResolvedValue(r.err(429, "Too many requests", "rate_limit_exceeded"));
    const limited = await pushContact({ ...base, subscribed: true }).catch((e: unknown) => e);
    expect(limited).toBeInstanceOf(ResendCallError);
    expect((limited as ResendCallError).retryable).toBe(true);

    r.contacts.get.mockResolvedValue(r.err(404, "Contact not found", "not_found"));
    r.contacts.create.mockResolvedValue(r.err(422, "Invalid email"));
    const refused = await pushContact({ ...base, subscribed: true }).catch((e: unknown) => e);
    expect((refused as ResendCallError).retryable).toBe(false);
  });
});

describe("createBroadcast", () => {
  const campaign = {
    name: "Fall",
    subject: "Fall on the water",
    previewText: "",
    html: "<p>Hi</p>",
    text: "Hi",
    audience: "ALL",
    scheduledAt: null,
  };

  it("returns the broadcast id", async () => {
    r.broadcasts.create.mockResolvedValue(r.ok({ id: "b_1" }));
    expect(await createBroadcast(campaign)).toBe("b_1");
  });

  it("tells a refusal (nothing went out) from no answer (it may be going out)", async () => {
    r.broadcasts.create.mockResolvedValueOnce(r.err(422, "Invalid from", "invalid_from_address"));
    const refused = await createBroadcast(campaign).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ResendCallError);
    expect(refused).not.toBeInstanceOf(BroadcastOutcomeUnknownError);

    r.broadcasts.create.mockResolvedValueOnce({
      data: null,
      error: { statusCode: null, message: "Unable to fetch data.", name: "application_error" },
      headers: null,
    });
    await expect(createBroadcast(campaign)).rejects.toBeInstanceOf(BroadcastOutcomeUnknownError);

    r.broadcasts.create.mockResolvedValueOnce(r.err(500, "Internal", "internal_server_error"));
    await expect(createBroadcast(campaign)).rejects.toBeInstanceOf(BroadcastOutcomeUnknownError);
  });
});

describe("cancelBroadcast", () => {
  const broadcast = (status: string, sentAt: string | null = null) =>
    r.ok({ id: "b_1", object: "broadcast", status, sent_at: sentAt });

  it("deletes the broadcast, which cancels its schedule (no POST /cancel)", async () => {
    r.broadcasts.remove.mockResolvedValue(r.ok({ id: "b_1", object: "broadcast", deleted: true }));
    expect(await cancelBroadcast("b_1")).toBe("cancelled");
    expect(r.broadcasts.remove).toHaveBeenCalledWith("b_1");
    expect(r.broadcasts.get).not.toHaveBeenCalled();
  });

  it("counts a broadcast Resend no longer has as cancelled", async () => {
    r.broadcasts.remove.mockResolvedValue(r.err(404, "Broadcast not found", "not_found"));
    expect(await cancelBroadcast("b_1")).toBe("cancelled");
  });

  it("says so when Resend refuses because it has sent or is sending it", async () => {
    r.broadcasts.remove.mockResolvedValue(r.err(422, "Can't delete a sent broadcast"));
    r.broadcasts.get.mockResolvedValueOnce(broadcast("sent", "2026-12-22T14:00:00.000Z"));
    expect(await cancelBroadcast("b_1")).toBe("sent");
    r.broadcasts.get.mockResolvedValueOnce(broadcast("queued"));
    expect(await cancelBroadcast("b_1")).toBe("queued");
    expect(r.broadcasts.get).toHaveBeenCalledWith("b_1");
  });

  it("fails on any other refusal, and on a rate limit without asking again", async () => {
    r.broadcasts.remove.mockResolvedValueOnce(r.err(422, "Something else"));
    r.broadcasts.get.mockResolvedValueOnce(broadcast("scheduled"));
    await expect(cancelBroadcast("b_1")).rejects.toBeInstanceOf(ResendCallError);

    r.broadcasts.get.mockClear();
    r.broadcasts.remove.mockResolvedValueOnce(
      r.err(429, "Too many requests", "rate_limit_exceeded")
    );
    const limited = await cancelBroadcast("b_1").catch((e: unknown) => e);
    expect((limited as ResendCallError).retryable).toBe(true);
    expect(r.broadcasts.get).not.toHaveBeenCalled();
  });

  it("refuses when Resend kept it (deleted: false)", async () => {
    r.broadcasts.remove.mockResolvedValue(r.ok({ id: "b_1", object: "broadcast", deleted: false }));
    r.broadcasts.get.mockResolvedValue(broadcast("sent"));
    expect(await cancelBroadcast("b_1")).toBe("sent");
  });
});

describe("getBroadcastState", () => {
  it("reads the status as text, with when it went", async () => {
    r.broadcasts.get.mockResolvedValueOnce(
      r.ok({ id: "b_1", status: "sent", sent_at: "2026-12-22T14:00:00.000Z" })
    );
    expect(await getBroadcastState("b_1")).toEqual({
      status: "sent",
      sentAt: new Date("2026-12-22T14:00:00.000Z"),
    });
    r.broadcasts.get.mockResolvedValueOnce(r.ok({ id: "b_1", status: "canceled", sent_at: null }));
    expect(await getBroadcastState("b_1")).toEqual({ status: "canceled", sentAt: null });
  });

  it("is null when Resend has no such broadcast, and fails otherwise", async () => {
    r.broadcasts.get.mockResolvedValueOnce(r.err(404, "Not found", "not_found"));
    expect(await getBroadcastState("b_1")).toBeNull();
    r.broadcasts.get.mockResolvedValueOnce(r.err(500, "Internal", "internal_server_error"));
    const outage = await getBroadcastState("b_1").catch((e: unknown) => e);
    expect((outage as ResendCallError).retryable).toBe(true);
  });
});

describe("listEveryoneContacts", () => {
  const contact = (id: string, unsubscribed = false) => ({
    id,
    email: `${id}@example.com`,
    unsubscribed,
    first_name: null,
    last_name: null,
    created_at: "2026-01-01",
  });

  it("outside production, reads nothing when there is no [test] segment, and never makes one", async () => {
    r.production = false;
    r.segments.create.mockClear();
    expect(await listEveryoneContacts(null)).toEqual({ contacts: [], next: null });
    expect(r.segments.create).not.toHaveBeenCalled();
    expect(r.contacts.list).not.toHaveBeenCalled();
  });

  it("reads a page of the Everyone segment and says where the next starts", async () => {
    r.contacts.list.mockResolvedValueOnce(
      r.ok({ object: "list", data: [contact("a"), contact("b", true)], has_more: true })
    );
    expect(await listEveryoneContacts(null)).toEqual({
      contacts: [
        { id: "a", email: "a@example.com", unsubscribed: false },
        { id: "b", email: "b@example.com", unsubscribed: true },
      ],
      next: "b",
    });
    expect(r.contacts.list).toHaveBeenCalledWith({ segmentId: "seg-all", limit: 100 });

    r.contacts.list.mockResolvedValueOnce(
      r.ok({ object: "list", data: [contact("c")], has_more: false })
    );
    expect((await listEveryoneContacts("b")).next).toBeNull();
    expect(r.contacts.list).toHaveBeenLastCalledWith({
      segmentId: "seg-all",
      limit: 100,
      after: "b",
    });
  });

  it("fails as a ResendCallError when Resend can't list", async () => {
    r.contacts.list.mockResolvedValueOnce(r.err(429, "Too many requests", "rate_limit_exceeded"));
    await expect(listEveryoneContacts(null)).rejects.toBeInstanceOf(ResendCallError);
  });
});
