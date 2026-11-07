import { describe, expect, it } from "vitest";
import {
  markReadSchema,
  MESSAGE_MAX_LENGTH,
  messageBodySchema,
  feedRequestSchema,
  sendMessageSchema,
} from "./chat.validation";

const ID = "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("messageBodySchema", () => {
  it("trims the words", () => {
    expect(messageBodySchema.parse("  Can we move Saturday to 2pm?\n")).toBe(
      "Can we move Saturday to 2pm?"
    );
  });

  it("refuses an empty or blank message", () => {
    expect(messageBodySchema.safeParse("").error?.issues[0]?.message).toBe(
      "Write a message first."
    );
    expect(messageBodySchema.safeParse(" \n\t ").success).toBe(false);
  });

  it("takes up to 4,000 characters, after trimming", () => {
    expect(messageBodySchema.safeParse("a".repeat(MESSAGE_MAX_LENGTH)).success).toBe(true);
    expect(messageBodySchema.safeParse(` ${"a".repeat(MESSAGE_MAX_LENGTH)} `).success).toBe(true);
    expect(
      messageBodySchema.safeParse("a".repeat(MESSAGE_MAX_LENGTH + 1)).error?.issues[0]?.message
    ).toBe("A message can be up to 4,000 characters.");
  });
});

describe("sendMessageSchema and markReadSchema", () => {
  it("need the trip, the side and, to send, the message's own id", () => {
    const send = { tripId: ID, side: "guest", messageId: ID, body: "Hi" };
    expect(sendMessageSchema.safeParse(send).success).toBe(true);
    expect(sendMessageSchema.safeParse({ ...send, side: "team" }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ ...send, tripId: "nope" }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ ...send, side: "owner" }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ ...send, messageId: undefined }).success).toBe(false);
    expect(markReadSchema.safeParse({ tripId: ID, side: "team" }).success).toBe(true);
    expect(markReadSchema.safeParse({ tripId: ID }).success).toBe(false);
  });
});

describe("feedRequestSchema", () => {
  it("takes a thread on either side, or any of the three inboxes or their counts", () => {
    for (const feed of [
      { kind: "thread", tripId: ID, side: "guest" },
      { kind: "thread", tripId: ID, side: "team" },
      { kind: "inbox", inbox: "guest" },
      { kind: "inbox", inbox: "team" },
      { kind: "inbox", inbox: "assigned" },
      { kind: "unread", inbox: "guest" },
      { kind: "unread", inbox: "team" },
    ]) {
      expect(feedRequestSchema.safeParse({ userId: "u1", feed }).success).toBe(true);
    }
  });

  it("refuses a thread with no trip or side, or a query it doesn't know", () => {
    expect(
      feedRequestSchema.safeParse({ userId: "u1", feed: { kind: "thread", tripId: ID } }).success
    ).toBe(false);
    expect(
      feedRequestSchema.safeParse({ userId: "u1", feed: { kind: "inbox", inbox: "everyone" } })
        .success
    ).toBe(false);
    expect(feedRequestSchema.safeParse({ feed: { kind: "inbox", inbox: "guest" } }).success).toBe(
      false
    );
  });
});
