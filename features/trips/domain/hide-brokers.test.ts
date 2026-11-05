import { describe, expect, it } from "vitest";
import { hideOtherBrokers } from "./hide-brokers";

const line = (
  summary: string,
  over: { content?: string | null; actorName?: string | null } = {}
) => ({
  summary,
  content: null,
  actorName: "Jane Admin",
  ...over,
});
const names = ["Coast Broker", "coast@brokers.test", "Coast Charters"];

describe("other brokers kept from a broker's trip page (rule 13.4)", () => {
  it("reads 'another broker' for their names and email, and as who acted", () => {
    const [a, b, c] = hideOtherBrokers(
      [
        line("Assigned to Coast Broker"),
        line("Coast Charters's commission cancelled: the trip was reassigned"),
        line("Quote sent", { actorName: "Coast Broker", content: "Ask coast@brokers.test" }),
      ],
      names
    );
    expect(a.summary).toBe("Assigned to another broker");
    expect(b.summary).toBe("Another broker's commission cancelled: the trip was reassigned");
    expect(c).toMatchObject({ actorName: "Another broker", content: "Ask another broker" });
  });

  it("leaves everyone else alone", () => {
    const items = [line("Assigned to Ana Broker"), line("Email to maria@example.com: Your quote")];
    expect(hideOtherBrokers(items, names)).toEqual(items);
    expect(hideOtherBrokers(items, [])).toEqual(items);
  });
});
