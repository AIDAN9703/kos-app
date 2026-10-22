import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Tests for features/availability/ical.ts, the fetch half: only public hosts, redirects by hand. */

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));

const { lookup } = await import("node:dns/promises");
const { fetchCalendarEvents, isPrivateAddress } = await import("../ical");

const WINDOW = {
  from: new Date("2026-07-01T00:00:00Z"),
  to: new Date("2026-08-01T00:00:00Z"),
};
const ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:owner-1",
  "SUMMARY:Boatsetter",
  "DTSTART:20260710T140000Z",
  "DTEND:20260710T180000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const fetchMock = vi.fn();
const lookupMock = vi.mocked(lookup as unknown as (host: string) => Promise<unknown>);

function redirect(to: string, status = 302): Response {
  return new Response(null, { status, headers: { location: to } });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isPrivateAddress", () => {
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "224.0.0.1",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::10.0.0.1",
    "fe80::1",
    "fe80::1%en0",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "not-an-address",
  ])("refuses %s", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each([
    "93.184.216.34",
    "8.8.8.8",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700::1111",
    "::ffff:8.8.8.8",
  ])("allows %s", (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });
});

describe("fetchCalendarEvents", () => {
  it("fetches a public feed without following redirects on its own", async () => {
    fetchMock.mockResolvedValue(new Response(ICS, { status: 200 }));
    const events = await fetchCalendarEvents(
      "https://calendar.example.com/a.ics",
      WINDOW,
      "America/New_York"
    );
    expect(events).toHaveLength(1);
    expect(lookupMock).toHaveBeenCalledWith("calendar.example.com", { all: true });
    expect(fetchMock.mock.calls[0][0]).toBe("https://calendar.example.com/a.ics");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("refuses an address literal on a private network without fetching it", async () => {
    for (const url of ["http://127.0.0.1/a.ics", "http://[::1]/a.ics", "http://2130706433/a.ics"]) {
      await expect(fetchCalendarEvents(url, WINDOW, "America/New_York")).rejects.toThrow(
        "The feed's address isn't on the public internet"
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it("refuses a host that resolves to a private address", async () => {
    lookupMock.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ]);
    await expect(
      fetchCalendarEvents("https://sneaky.example.com/a.ics", WINDOW, "America/New_York")
    ).rejects.toThrow("The feed's address isn't on the public internet");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when the host can't be found", async () => {
    lookupMock.mockRejectedValue(
      Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" })
    );
    await expect(
      fetchCalendarEvents("https://gone.example.com/a.ics", WINDOW, "America/New_York")
    ).rejects.toThrow("Couldn't find the feed's host (gone.example.com)");
  });

  it("checks every redirect's host, and refuses one to a private address", async () => {
    fetchMock.mockResolvedValueOnce(redirect("/moved.ics", 301));
    fetchMock.mockResolvedValueOnce(redirect("http://169.254.169.254/latest/meta-data"));
    await expect(
      fetchCalendarEvents("https://calendar.example.com/a.ics", WINDOW, "America/New_York")
    ).rejects.toThrow("The feed's address isn't on the public internet");
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      "https://calendar.example.com/a.ics",
      "https://calendar.example.com/moved.ics",
    ]);
  });

  it("follows up to 3 redirects, and no more", async () => {
    fetchMock
      .mockResolvedValueOnce(redirect("https://a.example.com/1.ics"))
      .mockResolvedValueOnce(redirect("https://b.example.com/2.ics"))
      .mockResolvedValueOnce(redirect("https://c.example.com/3.ics"))
      .mockResolvedValueOnce(new Response(ICS, { status: 200 }));
    await expect(
      fetchCalendarEvents("https://calendar.example.com/a.ics", WINDOW, "America/New_York")
    ).resolves.toHaveLength(1);
    expect(lookupMock.mock.calls.map((c) => c[0])).toEqual([
      "calendar.example.com",
      "a.example.com",
      "b.example.com",
      "c.example.com",
    ]);

    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => redirect("https://loop.example.com/again.ics"));
    await expect(
      fetchCalendarEvents("https://calendar.example.com/a.ics", WINDOW, "America/New_York")
    ).rejects.toThrow("The feed redirected too many times");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("refuses a redirect to a link that isn't http(s)", async () => {
    fetchMock.mockResolvedValueOnce(redirect("file:///etc/passwd"));
    await expect(
      fetchCalendarEvents("https://calendar.example.com/a.ics", WINDOW, "America/New_York")
    ).rejects.toThrow("The feed sent us to a link that isn't http(s)");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still refuses a page that isn't iCal, and an error status", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html></html>", { status: 200 }));
    await expect(
      fetchCalendarEvents("https://calendar.example.com/a.ics", WINDOW, "America/New_York")
    ).rejects.toThrow("The URL didn't return an iCal (.ics) feed");
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }));
    await expect(
      fetchCalendarEvents("https://calendar.example.com/a.ics", WINDOW, "America/New_York")
    ).rejects.toThrow("The feed returned HTTP 404");
  });
});
