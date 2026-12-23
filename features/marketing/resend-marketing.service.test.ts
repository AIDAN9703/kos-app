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
      segments: { add: vi.fn(), list: vi.fn(), remove: vi.fn() },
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
  takeOffLists,
  unsubscribeContact,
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
  r.contacts.segments.add.mockResolvedValue(r.ok({ id: "x" }));
  r.contacts.segments.list.mockReset();
  r.contacts.segments.remove.mockReset();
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
    expect(await pushContact(base)).toEqual({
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
    expect(await pushContact(base)).toEqual({
      resendContactId: "rc_9",
      unsubscribedInResend: true,
    });
    expect(r.contacts.update).not.toHaveBeenCalled();
    expect(r.contacts.create).not.toHaveBeenCalled();
  });

  it("counts a contact deleted in Resend as unsubscribed", async () => {
    r.contacts.get.mockResolvedValue(r.err(404, "Contact not found", "not_found"));
    expect(await pushContact({ ...base, resendContactId: "rc_gone" })).toEqual({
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
    expect(await pushContact(base)).toEqual({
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

  it("lifts an old unsubscribe KOS recorded, once they agreed again", async () => {
    r.contacts.get.mockResolvedValue(r.ok({ id: "rc_9", email: "ana@x.com", unsubscribed: true }));
    r.contacts.update.mockResolvedValue(r.ok({ id: "rc_9" }));
    r.contacts.segments.add.mockResolvedValue(r.ok({ id: "x" }));
    expect(await pushContact({ ...base, resendContactId: "rc_9", reconsented: true })).toEqual({
      resendContactId: "rc_9",
      unsubscribedInResend: false,
    });
    expect(r.contacts.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: "rc_9", unsubscribed: false })
    );
    // On our lists either way: they may have been taken off them since.
    expect(r.contacts.segments.add.mock.calls.map(([to]) => to.segmentId)).toEqual([
      "seg-all",
      "seg:KOS · Boat show",
    ]);
  });

  it("starts over from the address when a re-consented contact was deleted in Resend", async () => {
    r.contacts.get
      .mockResolvedValueOnce(r.err(404, "Contact not found", "not_found"))
      .mockResolvedValueOnce(r.err(404, "Contact not found", "not_found"));
    r.contacts.create.mockResolvedValue(r.ok({ id: "rc_new" }));
    expect(
      await pushContact({
        ...base,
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
    expect(await pushContact({ ...base, resendContactId: "rc_old" })).toEqual({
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
    expect(await pushContact({ ...base, resendContactId: "rc_old" })).toEqual({
      resendContactId: "rc_old",
      unsubscribedInResend: true,
    });
    expect(r.contacts.remove).not.toHaveBeenCalled();
    expect(r.contacts.create).not.toHaveBeenCalled();
  });

  it("says whether a failure is worth retrying", async () => {
    r.contacts.get.mockResolvedValue(r.err(429, "Too many requests", "rate_limit_exceeded"));
    const limited = await pushContact(base).catch((e: unknown) => e);
    expect(limited).toBeInstanceOf(ResendCallError);
    expect((limited as ResendCallError).retryable).toBe(true);

    r.contacts.get.mockResolvedValue(r.err(404, "Contact not found", "not_found"));
    r.contacts.create.mockResolvedValue(r.err(422, "Invalid email"));
    const refused = await pushContact(base).catch((e: unknown) => e);
    expect((refused as ResendCallError).retryable).toBe(false);
  });
});

const leaving = (over: Partial<Parameters<typeof unsubscribeContact>[0]> = {}) => ({
  resendContactId: null,
  email: "ana@x.com",
  ...over,
});

describe("unsubscribeContact", () => {
  const gone = () => r.err(404, "Contact not found", "not_found");

  it("tells Resend on the contact KOS keeps and on the one with their address now", async () => {
    r.contacts.update
      .mockResolvedValueOnce(r.ok({ id: "rc_old" }))
      .mockResolvedValueOnce(r.ok({ id: "rc_new" }));
    expect(await unsubscribeContact(leaving({ resendContactId: "rc_old" }))).toBe("rc_new");
    expect(r.contacts.update.mock.calls).toEqual([
      [{ id: "rc_old", unsubscribed: true }],
      [{ email: "ana@x.com", unsubscribed: true }],
    ]);
  });

  it("still reaches someone whose address was cleared in KOS", async () => {
    r.contacts.update.mockResolvedValueOnce(r.ok({ id: "rc_3" }));
    expect(await unsubscribeContact({ resendContactId: "rc_3", email: null })).toBe("rc_3");
    expect(r.contacts.update.mock.calls).toEqual([[{ id: "rc_3", unsubscribed: true }]]);
  });

  it("adds nobody to Resend just to say no", async () => {
    r.contacts.update.mockResolvedValue(gone());
    expect(await unsubscribeContact(leaving())).toBeNull();
    expect(await unsubscribeContact(leaving({ resendContactId: "rc_gone" }))).toBeNull();
    expect(r.contacts.create).not.toHaveBeenCalled();
  });

  it("counts an address Resend won't hold as done, and nothing else it refuses", async () => {
    r.contacts.update.mockResolvedValueOnce(r.err(422, "Invalid `email` field"));
    expect(await unsubscribeContact(leaving())).toBeNull();

    r.contacts.update.mockResolvedValueOnce(r.err(403, "Restricted API key", "restricted_api_key"));
    await expect(unsubscribeContact(leaving())).rejects.toBeInstanceOf(ResendCallError);
    r.contacts.update.mockResolvedValueOnce(r.err(422, "Invalid"));
    await expect(unsubscribeContact(leaving({ resendContactId: "rc_3" }))).rejects.toBeInstanceOf(
      ResendCallError
    );
  });
});

describe("takeOffLists", () => {
  const lists = (...names: string[]) => names.map((name) => ({ id: `seg:${name}`, name }));

  it("takes them off every list of ours, and never says they unsubscribed", async () => {
    r.contacts.segments.list
      .mockResolvedValueOnce(
        r.ok({ data: lists("KOS · Everyone", "Owners", "[test] KOS · Everyone"), has_more: true })
      )
      .mockResolvedValueOnce(r.ok({ data: lists("KOS · Crew"), has_more: false }));
    r.contacts.segments.remove.mockResolvedValue(r.ok({ id: "x", deleted: true }));
    await takeOffLists({ resendContactId: "rc_1", email: null });
    expect(r.contacts.segments.list.mock.calls).toEqual([
      [{ contactId: "rc_1", limit: 100 }],
      [{ contactId: "rc_1", limit: 100, after: "seg:[test] KOS · Everyone" }],
    ]);
    expect(r.contacts.segments.remove.mock.calls).toEqual([
      [{ contactId: "rc_1", segmentId: "seg:KOS · Everyone" }],
      [{ contactId: "rc_1", segmentId: "seg:KOS · Crew" }],
    ]);
    expect(r.contacts.update).not.toHaveBeenCalled();
    expect(r.contacts.remove).not.toHaveBeenCalled();
  });

  it("looks under their address too, and is done when Resend has no such contact", async () => {
    r.contacts.segments.list
      .mockResolvedValueOnce(r.err(404, "Contact not found", "not_found"))
      .mockResolvedValueOnce(r.ok({ data: lists("KOS · Bookings"), has_more: false }));
    r.contacts.segments.remove.mockResolvedValue(r.err(404, "Not found", "not_found"));
    await takeOffLists(leaving({ resendContactId: "rc_gone" }));
    expect(r.contacts.segments.remove.mock.calls).toEqual([
      [{ email: "ana@x.com", segmentId: "seg:KOS · Bookings" }],
    ]);
  });

  it("touches only the test lists off the live site", async () => {
    r.production = false;
    r.contacts.segments.list.mockResolvedValue(
      r.ok({ data: lists("KOS · Everyone", "[test] KOS · Everyone"), has_more: false })
    );
    r.contacts.segments.remove.mockResolvedValue(r.ok({ id: "x", deleted: true }));
    await takeOffLists({ resendContactId: "rc_1", email: null });
    expect(r.contacts.segments.remove.mock.calls).toEqual([
      [{ contactId: "rc_1", segmentId: "seg:[test] KOS · Everyone" }],
    ]);
  });

  it("fails when Resend does, so they stay waiting", async () => {
    r.contacts.segments.list.mockResolvedValueOnce(r.err(429, "Slow down", "rate_limit_exceeded"));
    await expect(takeOffLists(leaving())).rejects.toBeInstanceOf(ResendCallError);
    r.contacts.segments.list.mockResolvedValueOnce(
      r.ok({ data: lists("KOS · Everyone"), has_more: false })
    );
    r.contacts.segments.remove.mockResolvedValueOnce(r.err(500, "Oops", "application_error"));
    await expect(takeOffLists(leaving())).rejects.toBeInstanceOf(ResendCallError);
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
