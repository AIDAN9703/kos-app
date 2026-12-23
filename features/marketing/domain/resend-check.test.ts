import { describe, expect, it } from "vitest";
import { unsubscribedInScope } from "./resend-check";

describe("unsubscribedInScope", () => {
  const contacts = [
    { id: "rc_1", email: "Robin@Example.com", unsubscribed: true },
    { id: "rc_2", email: "dana@example.com", unsubscribed: false },
    { id: "rc_3", email: "bounced@resend.dev", unsubscribed: true },
    { id: "rc_4", email: " ", unsubscribed: true },
  ];

  it("in production, looks at every address, lower-cased", () => {
    expect(unsubscribedInScope(contacts, null)).toEqual({
      inScope: 3,
      unsubscribed: [
        { id: "rc_1", email: "robin@example.com", unsubscribed: true },
        { id: "rc_3", email: "bounced@resend.dev", unsubscribed: true },
      ],
    });
  });

  it("outside production, only at test addresses", () => {
    expect(unsubscribedInScope(contacts, "@resend.dev")).toEqual({
      inScope: 1,
      unsubscribed: [{ id: "rc_3", email: "bounced@resend.dev", unsubscribed: true }],
    });
  });
});
