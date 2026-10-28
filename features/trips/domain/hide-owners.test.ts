import { describe, expect, it } from "vitest";
import { hideOwnerNames } from "./hide-owners";

const line = (summary: string, over: Partial<Parameters<typeof hideOwnerNames>[0][number]> = {}) => ({
  kind: "event" as const,
  type: "trip.owner_confirmed",
  summary,
  content: null,
  actorName: "Jane",
  ...over,
});

describe("owner names kept from outside brokers (PORTALS 5.1)", () => {
  it("reads 'the owner' for the full and the short name", () => {
    const [a, b, c] = hideOwnerNames(
      [
        line("Bayview said yes by link"),
        line("Asked Bayview Marine LLC by text and email · answer by Fri 2:15 PM"),
        line("Recorded Bayview's OK", { content: "Called Bayview, all good" }),
      ],
      ["Bayview Marine LLC"],
      ["Kismet"]
    );
    expect(a.summary).toBe("The owner said yes by link");
    expect(b.summary).toBe("Asked the owner by text and email · answer by Fri 2:15 PM");
    expect(c.summary).toBe("Recorded the owner's OK");
    expect(c.content).toBe("Called the owner, all good");
  });

  it("keeps a boat that shares the owner's short name", () => {
    const [a] = hideOwnerNames([line("Kismet swapped for Lady Grey")], ["Kismet Charters"], ["Kismet", "Lady Grey"]);
    expect(a.summary).toBe("Kismet swapped for Lady Grey");
  });

  it("hides an owner's address on a message and signs their own answer 'Owner'", () => {
    const [m, e] = hideOwnerNames(
      [
        line("Email to ops@bayview.example: Can Kismet do Sat Nov 28?", { kind: "message", type: "owner.confirm_request" }),
        line("Bayview said no: booked elsewhere", { actorName: "Rob Hale", actorKind: "OWNER" }),
      ],
      ["Bayview Marine LLC"],
      ["Kismet"]
    );
    expect(m.summary).toBe("Email to the owner: Can Kismet do Sat Nov 28?");
    expect(e.actorName).toBe("Owner");
    expect(e.summary).toBe("The owner said no: booked elsewhere");
  });

  it("leaves a guest's message alone", () => {
    const [m] = hideOwnerNames(
      [line("Email to maria@example.com: Your quote", { kind: "message", type: "guest.quote" })],
      ["Bayview Marine LLC"],
      []
    );
    expect(m.summary).toBe("Email to maria@example.com: Your quote");
  });
});
