import { describe, expect, it } from "vitest";
import type { ChatSender } from "@/shared/domain/values";
import type { ChatMessageRow } from "../chat.types";
import { dayDividerWords } from "./chat-words";
import { firstName, threadItems } from "./thread-items";

const ZONE = "America/New_York";
const NOW = new Date("2026-11-07T15:00:00Z"); // Sat, Nov 7, 10:00 AM in Miami

let next = 0;
function line(
  sender: ChatSender,
  at: string,
  author: string | null = sender === "UPDATE" ? null : sender.toLowerCase()
): ChatMessageRow {
  next += 1;
  return {
    id: `m${next}`,
    sender,
    body: `line ${next}`,
    by_text: false,
    created_at: new Date(at),
    author_user_id: author,
    author_name: null,
  };
}

const shape = (items: ReturnType<typeof threadItems>) =>
  items.map((item) =>
    item.kind === "group"
      ? `${item.sender}:${item.lines.map((l) => l.id).join(",")}`
      : item.kind === "day"
        ? `day:${item.label}`
        : item.kind === "update"
          ? `update:${item.line.id}`
          : "new"
  );

describe("dayDividerWords", () => {
  it("says Today and Yesterday on the reader's calendar, else the day", () => {
    expect(dayDividerWords(new Date("2026-11-07T05:00:00Z"), NOW, ZONE)).toBe("Today");
    // 11:59 PM on Nov 6 in Miami, though Nov 7 in UTC.
    expect(dayDividerWords(new Date("2026-11-07T04:59:00Z"), NOW, ZONE)).toBe("Yesterday");
    expect(dayDividerWords(new Date("2026-11-05T16:00:00Z"), NOW, ZONE)).toBe("Thu, Nov 5");
    expect(dayDividerWords(new Date("2025-12-31T16:00:00Z"), NOW, ZONE)).toBe("Wed, Dec 31, 2025");
  });

  it("keeps Yesterday across a clock change", () => {
    // Just after midnight on Mon, Mar 9, 2026 (EDT): Sun, Mar 8 was 23 hours long.
    const now = new Date("2026-03-09T04:30:00Z");
    expect(dayDividerWords(new Date("2026-03-08T05:30:00Z"), now, ZONE)).toBe("Yesterday");
  });
});

describe("threadItems", () => {
  it("groups one writer's lines within 10 minutes, and starts again after a gap", () => {
    const a = line("GUEST", "2026-11-07T14:00:00Z");
    const b = line("GUEST", "2026-11-07T14:09:00Z");
    const c = line("GUEST", "2026-11-07T14:19:30Z");
    const d = line("TEAM", "2026-11-07T14:20:00Z", "ada");
    const e = line("TEAM", "2026-11-07T14:21:00Z", "aidan");
    const items = threadItems([a, b, c, d, e], { newFrom: null, now: NOW, timeZone: ZONE });
    expect(shape(items)).toEqual([
      "day:Today",
      `GUEST:${a.id},${b.id}`,
      `GUEST:${c.id}`,
      `TEAM:${d.id}`,
      `TEAM:${e.id}`,
    ]);
  });

  it("puts a divider at each day, sets updates apart and breaks a group at either", () => {
    const a = line("TEAM", "2026-11-05T16:00:00Z", "ada");
    const b = line("TEAM", "2026-11-07T14:00:00Z", "ada");
    const u = line("UPDATE", "2026-11-07T14:01:00Z");
    const c = line("TEAM", "2026-11-07T14:02:00Z", "ada");
    const items = threadItems([a, b, u, c], { newFrom: null, now: NOW, timeZone: ZONE });
    expect(shape(items)).toEqual([
      "day:Thu, Nov 5",
      `TEAM:${a.id}`,
      "day:Today",
      `TEAM:${b.id}`,
      `update:${u.id}`,
      `TEAM:${c.id}`,
    ]);
  });

  it("puts New before the first line unread at load, splitting its group", () => {
    const a = line("TEAM", "2026-11-07T14:00:00Z", "ada");
    const b = line("TEAM", "2026-11-07T14:01:00Z", "ada");
    const items = threadItems([a, b], { newFrom: b.id, now: NOW, timeZone: ZONE });
    expect(shape(items)).toEqual(["day:Today", `TEAM:${a.id}`, "new", `TEAM:${b.id}`]);
  });

  it("has nothing for no lines", () => {
    expect(threadItems([], { newFrom: null, now: NOW, timeZone: ZONE })).toEqual([]);
  });
});

describe("firstName", () => {
  it("is the first word, or null for none", () => {
    expect(firstName("  Ada  Lovelace ")).toBe("Ada");
    expect(firstName("")).toBeNull();
    expect(firstName(null)).toBeNull();
  });
});
