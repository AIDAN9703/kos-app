import { useState, type DragEvent } from "react";
import type { LocalDate } from "@/shared/domain/local-time";
import { canMoveTo, itemName, type CalendarItem } from "./calendar-items";

/**
 * Dragging a campaign or a post to another day with the mouse. The grid's cells carry their day in
 * `data-day`. `over`: the day under the mouse, when it may go there.
 */
export function useDayDrag(today: LocalDate, onMove: (item: CalendarItem, day: LocalDate) => void) {
  const [item, setItem] = useState<CalendarItem | null>(null);
  const [over, setOver] = useState<LocalDate | null>(null);

  function dayUnder(e: DragEvent): LocalDate | null {
    const day = (e.target as Element).closest<HTMLElement>("[data-day]")?.dataset.day;
    return item && day && canMoveTo(item, day, today) ? day : null;
  }

  function end() {
    setItem(null);
    setOver(null);
  }

  return {
    over,
    /** For a block's own onDragStart. */
    pickUp(e: DragEvent, picked: CalendarItem) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", itemName(picked));
      setItem(picked);
    },
    /** For the grid around the days. */
    grid: {
      onDragOver(e: DragEvent) {
        const day = dayUnder(e);
        // The browser refuses the drop unless this is called.
        if (day) e.preventDefault();
        setOver(day);
      },
      onDragLeave(e: DragEvent) {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
      },
      onDrop(e: DragEvent) {
        const day = dayUnder(e);
        if (item && day) {
          e.preventDefault();
          onMove(item, day);
        }
        end();
      },
      onDragEnd: end,
    },
  };
}
