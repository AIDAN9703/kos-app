import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { ParameterValue, VEvent } from "node-ical";
import { addDays, startOfLocalDay } from "@/shared/domain/local-time";

/**
 * The iCal import's fetch and parse. No database: the sync flow calls this
 * outside any transaction, then stores what it returns.
 *
 * - Recurring events are expanded into their occurrences inside the window
 *   (RRULE, EXDATE and RECURRENCE-ID overrides, handled by node-ical).
 * - Cancelled events are left out.
 * - A missing or backwards end becomes a one-hour event.
 * - A time with no zone is on the calendar's own clock when it names one,
 *   else the boat's (see placeZonelessTimes).
 * - All-day events are rebuilt around the boat's local midnight (see
 *   allDayBounds).
 * - A feed is fetched only from the public internet: a host that is, or
 *   resolves to, a loopback, private or link-local address is refused, at
 *   every redirect (see assertPublicHost).
 */

export interface CalendarEvent {
  uid: string | null;
  summary: string | null;
  startsAt: Date;
  endsAt: Date;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** A little behind (for trips under way) and a year ahead. */
const SYNC_LOOKBACK_DAYS = 1;
const SYNC_LOOKAHEAD_DAYS = 365;
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const MAX_EVENTS_PER_CALENDAR = 5_000;

/** The window one sync imports. */
export function syncWindow(now: Date): { from: Date; to: Date } {
  return {
    from: new Date(now.getTime() - SYNC_LOOKBACK_DAYS * DAY_MS),
    to: new Date(now.getTime() + SYNC_LOOKAHEAD_DAYS * DAY_MS),
  };
}

/** An iCal URL as stored: trimmed, webcal:// as https://, http(s) only. Null when it isn't one. */
export function normalizeIcalUrl(raw: string): string | null {
  let url = raw.trim();
  if (!url) return null;
  if (url.toLowerCase().startsWith("webcal://")) url = "https://" + url.slice("webcal://".length);
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Fetches a feed and returns its busy events in the window. `timezone` is the
 * boat's: all-day events are placed in it, and times with no zone when the
 * calendar names none. Throws when the feed can't be
 * fetched or isn't iCal, so the caller keeps the events it already has.
 */
export async function fetchCalendarEvents(
  icalUrl: string,
  window: { from: Date; to: Date },
  timezone: string
): Promise<CalendarEvent[]> {
  const text = await fetchIcsText(icalUrl);
  return parseCalendarEvents(text, window, timezone);
}

/** node-ical gives a text property as a string or as `{ val, params }`. */
function paramValueToString(value: ParameterValue | undefined): string | null {
  if (value == null) return null;
  if (typeof value === "string") return value;
  return typeof value.val === "string" ? value.val : null;
}

/** A missing end, or one at or before the start, makes a one-hour event. */
function clampEnd(start: Date, end: Date | undefined): Date {
  if (!end || end.getTime() <= start.getTime()) return new Date(start.getTime() + HOUR_MS);
  return end;
}

/**
 * All-day iCal events (VALUE=DATE) carry no time or zone, and node-ical hands
 * back midnight in the SERVER's zone. On a UTC host that would start an "all
 * day Saturday" block at 8pm Friday Miami time and leave Saturday evening
 * open. So the block is rebuilt from the event's calendar date in the BOAT's
 * zone, local midnight to local midnight. DTEND on an all-day event is
 * exclusive (the morning after).
 */
function allDayBounds(
  start: Date,
  end: Date | undefined,
  timezone: string
): { start: Date; end: Date } {
  const first = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  // Rounded: the server's own clock change can make two of its midnights an hour off whole days.
  const days = end ? Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY_MS)) : 1;
  return {
    start: startOfLocalDay(first, timezone),
    end: startOfLocalDay(addDays(first, days), timezone),
  };
}

/** The dates of an event that carry a time. */
const EVENT_TIME = /^(DTSTART|DTEND|EXDATE|RECURRENCE-ID)((?:;[^:]*)?):(.*\dT\d{6}(?!Z).*)$/;
const TZID = /;TZID=("[^"]*"|[^;:]*)/;
/** "-05:00", "GMT-5", "(UTC-05:00) Eastern Time": node-ical reads the offset out of the name. */
const FIXED_OFFSET = /^(\(.*|UTC|GMT)?[+-]\d/i;

const isZone = (name: string): boolean => {
  try {
    return Boolean(name && new Intl.DateTimeFormat("en-US", { timeZone: name }));
  } catch {
    return false;
  }
};

/**
 * A time may come with no zone at all ("10:00"), and node-ical reads it on
 * the SERVER's clock, UTC: a 10 AM charter in Miami would land at 5 AM and
 * leave the boat free at 10. So before parsing, such a time is given the zone
 * the calendar names (X-WR-TIMEZONE), else the boat's. Done on the text, a
 * repeating event keeps its clock time across a clock change, and the dates
 * it leaves out (EXDATE) and moves (RECURRENCE-ID) still match. `unknown`:
 * zone names node-ical couldn't read, whose times count as having none.
 */
function placeZonelessTimes(
  icsText: string,
  timezone: string,
  unknown: ReadonlySet<string> = new Set()
): string {
  const lines = icsText.replace(/\r?\n[ \t]/g, "").split(/\r?\n/); // long lines come folded
  const named = /^X-WR-TIMEZONE(?:;[^:]*)?:(.*)$/;
  const calendarZone = lines.map((l) => named.exec(l)?.[1].trim()).find((z) => z !== undefined);
  const zone = calendarZone && isZone(calendarZone) ? calendarZone : timezone;
  let inZoneRules = false; // a VTIMEZONE's own DTSTARTs have no zone by design
  return lines
    .map((line) => {
      if (/^(BEGIN|END):VTIMEZONE/.test(line)) inZoneRules = line.startsWith("BEGIN");
      const time = inZoneRules ? null : EVENT_TIME.exec(line);
      if (!time) return line;
      const [, name, params, value] = time;
      const given = TZID.exec(params)?.[1].replaceAll('"', "");
      if (given && !unknown.has(given)) return line;
      return `${name}${params.replace(TZID, "")};TZID=${zone}:${value}`;
    })
    .join("\r\n");
}

/** Raw iCal text → the busy events inside the window (at most 5,000). */
export async function parseCalendarEvents(
  icsText: string,
  window: { from: Date; to: Date },
  timezone: string
): Promise<CalendarEvent[]> {
  // Loaded on demand: node-ical is large and only the sync needs it. It's
  // CommonJS: Node's own loader puts its exports on `default`, bundlers spread them.
  const loaded = await import("node-ical");
  const ical =
    typeof loaded.parseICS === "function"
      ? loaded
      : (loaded as unknown as { default: typeof loaded }).default;
  let data = ical.parseICS(placeZonelessTimes(icsText, timezone));
  // node-ical leaves a zone name it can't read on the date, and the time on the server's clock.
  const unknown = new Set(
    Object.values(data).flatMap((c) => {
      const tz = c?.type === "VEVENT" ? (c as VEvent).start?.tz : undefined;
      return tz && !isZone(tz) && !FIXED_OFFSET.test(tz) ? [tz] : [];
    })
  );
  if (unknown.size > 0) data = ical.parseICS(placeZonelessTimes(icsText, timezone, unknown));
  const out: CalendarEvent[] = [];

  for (const key of Object.keys(data)) {
    const component = data[key];
    if (!component || component.type !== "VEVENT") continue;

    const event = component as VEvent;
    if ((event.status ?? "").toUpperCase() === "CANCELLED") continue;
    if (!event.start) continue;

    const summary = paramValueToString(event.summary);
    const allDay = event.datetype === "date";

    if (event.rrule) {
      let instances: ReturnType<typeof ical.expandRecurringEvent> = [];
      try {
        instances = ical.expandRecurringEvent(event, { from: window.from, to: window.to });
      } catch {
        instances = [];
      }
      for (const instance of instances) {
        if (!instance.start) continue;
        const instanceEnd = instance.end as Date | undefined;
        let start = instance.start as Date;
        let end = clampEnd(start, instanceEnd);
        if (allDay) ({ start, end } = allDayBounds(start, instanceEnd, timezone));
        out.push({
          uid: event.uid ?? null,
          summary: paramValueToString(instance.summary) ?? summary,
          startsAt: start,
          endsAt: end,
        });
        if (out.length >= MAX_EVENTS_PER_CALENDAR) return out;
      }
      continue;
    }

    const eventEnd = event.end as Date | undefined;
    let start = event.start as Date;
    let end = clampEnd(start, eventEnd);
    if (allDay) ({ start, end } = allDayBounds(start, eventEnd, timezone));
    // Only what overlaps the window (half-open, like every busy time).
    if (end.getTime() <= window.from.getTime() || start.getTime() >= window.to.getTime()) continue;

    out.push({ uid: event.uid ?? null, summary, startsAt: start, endsAt: end });
    if (out.length >= MAX_EVENTS_PER_CALENDAR) return out;
  }

  return out;
}

/**
 * Whether a feed may never be fetched from this IP address: "this network"
 * (0.0.0.0/8, which reaches the host itself), loopback, private (10/8,
 * 172.16/12, 192.168/16), carrier-grade NAT (100.64/10), link-local
 * (169.254/16, fe80::/10), unique-local (fc00::/7), multicast and reserved.
 * An IPv6 address that carries an IPv4 one (::ffff:a.b.c.d, ::a.b.c.d,
 * 64:ff9b::a.b.c.d) is judged by that. Anything that isn't an address counts
 * as private.
 */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return privateV4(address.split(".").map(Number));
  if (version !== 6) return true;
  const g = ipv6Groups(address);
  if (!g) return true;
  const zeros = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  const mapped = zeros(0, 5) && (g[5] === 0 || g[5] === 0xffff);
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6);
  if (mapped || nat64) return privateV4([g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff]);
  return (
    (g[0] & 0xffc0) === 0xfe80 || // link-local
    (g[0] & 0xfe00) === 0xfc00 || // unique-local
    (g[0] & 0xff00) === 0xff00 // multicast
  );
}

function privateV4([a, b]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/** A valid IPv6 address as its 8 groups, or null. A trailing a.b.c.d is two groups. */
function ipv6Groups(address: string): number[] | null {
  let s = address.toLowerCase().replace(/%.*$/, "");
  const tail = s.slice(s.lastIndexOf(":") + 1);
  if (tail.includes(".")) {
    const [a, b, c, d] = tail.split(".").map(Number);
    s = `${s.slice(0, s.length - tail.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, rest] = s.split("::");
  const left = head ? head.split(":") : [];
  const right = rest ? rest.split(":") : [];
  const fill = rest === undefined ? 0 : 8 - left.length - right.length;
  if (fill < 0) return null;
  const groups = [...left, ...Array<string>(fill).fill("0"), ...right].map((x) => parseInt(x, 16));
  return groups.length === 8 && groups.every((x) => x >= 0 && x <= 0xffff) ? groups : null;
}

/**
 * Refuses a feed whose host is, or resolves to, an address isPrivateAddress
 * refuses. A plain Error, so the sync records it on the calendar.
 */
async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  if (isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = (await lookup(host, { all: true })).map((a) => a.address);
    } catch {
      throw new Error(`Couldn't find the feed's host (${host})`);
    }
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new Error("The feed's address isn't on the public internet");
  }
}

/**
 * The feed's text, with a timeout, checked to look like iCal. Redirects are
 * followed by hand, at most 3, and every hop's host is checked first.
 */
async function fetchIcsText(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let current = new URL(url);
    for (let redirects = 0; ; redirects += 1) {
      if (current.protocol !== "http:" && current.protocol !== "https:") {
        throw new Error("The feed sent us to a link that isn't http(s)");
      }
      await assertPublicHost(current);
      const res = await fetch(current.toString(), {
        signal: controller.signal,
        headers: { "User-Agent": "KOSYachts-CalendarSync/1.0" },
        cache: "no-store",
        redirect: "manual",
      });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (location) {
        await res.body?.cancel().catch(() => undefined);
        if (redirects >= MAX_REDIRECTS) throw new Error("The feed redirected too many times");
        current = new URL(location, current);
        continue;
      }
      if (!res.ok) throw new Error(`The feed returned HTTP ${res.status}`);
      const text = await res.text();
      if (!text.includes("BEGIN:VCALENDAR")) {
        throw new Error("The URL didn't return an iCal (.ics) feed");
      }
      return text;
    }
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The feed took too long to answer");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
