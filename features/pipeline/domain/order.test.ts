import { describe, expect, it } from "vitest";
import type { Next } from "./next-move";
import { orderItems, pageOf, type OrderItem } from "./order";

const at = (day: number) => new Date(Date.UTC(2026, 10, day, 15));

describe("orderItems", () => {
  const due = (day: number): Next => ({ kind: "do", verb: "REPLY", label: "Reply", dueAt: at(day), urgent: false, boat: null });

  it("open rows by their Next, then the settled ones newest first (Done by trip date, Closed by when it closed)", () => {
    type Row = OrderItem & { name: string };
    const row = (name: string, lane: OrderItem["lane"], o: Partial<OrderItem> = {}): Row => ({
      name,
      lane,
      createdAt: at(1),
      firstDate: null,
      closedAt: null,
      ...o,
    });
    const rows: Row[] = [
      row("done, Nov 2", "done", { firstDate: at(2) }),
      row("closed Nov 9", "closed", { closedAt: at(9) }),
      row("quoted, due Nov 8", "quoted"),
      row("done, Nov 6", "done", { firstDate: at(6) }),
      row("new, due Nov 6", "new"),
      row("closed, never closed?", "closed", { createdAt: at(3) }),
      row("booked, no Next read", "booked", { firstDate: at(20) }),
    ];
    const nexts: Record<string, Next> = { "quoted, due Nov 8": due(8), "new, due Nov 6": due(6) };
    expect(orderItems(rows, (r) => nexts[r.name]).map((r) => r.name)).toEqual([
      "new, due Nov 6",
      "quoted, due Nov 8",
      "booked, no Next read",
      "closed Nov 9",
      "done, Nov 6",
      "closed, never closed?",
      "done, Nov 2",
    ]);
  });

  it("pages from 1", () => {
    const list = [1, 2, 3, 4, 5];
    expect(pageOf(list, 1, 2)).toEqual([1, 2]);
    expect(pageOf(list, 3, 2)).toEqual([5]);
    expect(pageOf(list, 0, 2)).toEqual([1, 2]);
    expect(pageOf(list, 9, 2)).toEqual([]);
  });
});
