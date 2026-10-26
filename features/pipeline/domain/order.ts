import { isOpenLane, type ItemLane } from "./lanes";
import { compareByNext, type Next } from "./next-move";

/**
 * The list's order (PORTALS 9.2). The lanes still being worked go by the
 * next deadline (compareByNext); Done goes newest trip first, Closed by when
 * it closed. A search across every lane shows the open rows first. Pure.
 */

export interface OrderItem {
  lane: ItemLane;
  createdAt: Date;
  firstDate: Date | null;
  closedAt: Date | null;
}

/** When a settled row happened, for the newest-first order. */
function settledAt(i: OrderItem): number {
  const at = i.lane === "closed" ? (i.closedAt ?? i.createdAt) : (i.firstDate ?? i.createdAt);
  return at.getTime();
}

const NONE: Next = { kind: "none" };

export function orderItems<T extends OrderItem>(items: readonly T[], nextOf: (item: T) => Next | undefined): T[] {
  const open = items
    .filter((i) => isOpenLane(i.lane))
    .map((item) => ({ item, next: nextOf(item) ?? NONE }))
    .sort((a, b) =>
      compareByNext(
        { next: a.next, firstDate: a.item.firstDate, createdAt: a.item.createdAt },
        { next: b.next, firstDate: b.item.firstDate, createdAt: b.item.createdAt }
      )
    )
    .map((x) => x.item);
  const settled = items
    .filter((i) => !isOpenLane(i.lane))
    .sort((a, b) => settledAt(b) - settledAt(a) || b.createdAt.getTime() - a.createdAt.getTime());
  return [...open, ...settled];
}

/** One page of rows: `page` from 1. */
export function pageOf<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const start = (Math.max(1, page) - 1) * pageSize;
  return items.slice(start, start + pageSize);
}
