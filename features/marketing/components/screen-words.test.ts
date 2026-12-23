import { describe, expect, it } from "vitest";
import { SKIP_REASONS, type SkipReason } from "@/features/marketing/lib/import-file";
import {
  checkResultLine,
  checkingLabel,
  checkStoppedLine,
  consentHowWords,
  contacts,
  fileDoneLine,
  filePreviewCounts,
  keepTheirNoLine,
  fileStoppedLine,
  listOptionLabel,
  newContactsLine,
  notAddedLine,
  people,
  refusedWords,
  rowsReadLine,
  scheduleConfirmed,
  sinceLine,
  skippedCount,
  teamDay,
  teamTime,
  toCheckLine,
  unansweredNote,
  welcomeLine,
  wentLine,
} from "./screen-words";

// Noon on Tue, Dec 22, 2026 in New York.
const NOW = new Date("2026-12-22T17:00:00Z");

const campaign = (o: Partial<Parameters<typeof wentLine>[0]> = {}) => ({
  status: "SENT" as const,
  scheduledAt: null,
  sentAt: new Date("2026-10-28T13:00:00Z"),
  updatedAt: new Date("2026-10-27T12:00:00Z"),
  ...o,
});

describe("team days and times", () => {
  it("names the day on the team's calendar, with the year only when it isn't this one", () => {
    expect(teamDay(new Date("2026-10-28T13:00:00Z"), NOW)).toBe("Wed, Oct 28");
    expect(teamDay(new Date("2027-01-01T17:00:00Z"), NOW)).toBe("Fri, Jan 1, 2027");
  });

  it("reads late evening in New York as that day, not the next one in UTC", () => {
    // 11:30 PM Eastern on Oct 28 is already Oct 29 in UTC.
    expect(teamDay(new Date("2026-10-29T03:30:00Z"), NOW)).toBe("Wed, Oct 28");
  });

  it("adds the time and the zone for when a campaign goes", () => {
    expect(teamTime(new Date("2026-10-28T13:00:00Z"), NOW)).toBe("Wed, Oct 28, 9:00 AM ET");
  });
});

describe("people", () => {
  it("says person for one and groups thousands", () => {
    expect(people(1)).toBe("1 person");
    expect(people(0)).toBe("0 people");
    expect(people(4790)).toBe("4,790 people");
  });
});

describe("wentLine", () => {
  const robin = { how: "sent" as const, name: "Robin", at: NOW };

  it("says when it went, to which list and who sent it", () => {
    expect(wentLine(campaign(), "Everyone", robin, NOW)).toBe(
      "Sent Wed, Oct 28, 9:00 AM ET to Everyone, by Robin"
    );
  });

  it("says when a schedule goes, from the stored status, even once the time has passed", () => {
    const scheduledAt = new Date("2026-12-21T14:00:00Z");
    const c = campaign({ status: "SCHEDULED", scheduledAt, sentAt: null });
    expect(wentLine(c, "Leads", null, NOW)).toBe("Scheduled for Mon, Dec 21, 9:00 AM ET to Leads");
  });

  it("falls back to the schedule, then the last change, for a send with no time", () => {
    const scheduledAt = new Date("2026-10-28T13:00:00Z");
    expect(wentLine(campaign({ sentAt: null, scheduledAt }), "Everyone", null, NOW)).toContain(
      "Sent Wed, Oct 28, 9:00 AM ET"
    );
    expect(wentLine(campaign({ sentAt: null }), "Everyone", null, NOW)).toContain(
      "Sent Tue, Oct 27"
    );
  });

  it("names nobody when nobody is known", () => {
    for (const name of [null, "  "]) {
      expect(wentLine(campaign(), "Everyone", { ...robin, name }, NOW)).not.toContain("by");
    }
  });
});

describe("a campaign the email service never answered for", () => {
  it("says to look there before it's sent again, scheduled or sent", () => {
    for (const status of ["SCHEDULED", "SENT"] as const) {
      expect(unansweredNote({ status, resendBroadcastId: null })).toMatch(
        /Before you copy it and send again, look for it under Broadcasts/
      );
      expect(unansweredNote({ status, resendBroadcastId: "b_1" })).toBeNull();
    }
    expect(unansweredNote({ status: "DRAFT", resendBroadcastId: null })).toBeNull();
  });

  it("has no schedule to cancel", () => {
    expect(scheduleConfirmed({ status: "SCHEDULED", resendBroadcastId: null })).toBe(false);
    expect(scheduleConfirmed({ status: "SCHEDULED", resendBroadcastId: "b_1" })).toBe(true);
    expect(scheduleConfirmed({ status: "SENT", resendBroadcastId: "b_1" })).toBe(false);
  });
});

describe("welcomeLine", () => {
  const offer = { code: "HOLIDAY" };

  it("says how many got it and how many of them booked with its code", () => {
    expect(welcomeLine({ sent: 84, booked: 5, offer })).toBe(
      "84 people got it. 5 of them booked with HOLIDAY."
    );
    expect(welcomeLine({ sent: 1, booked: 0, offer })).toBe(
      "1 person got it. None of them booked with HOLIDAY yet."
    );
  });

  it("counts no bookings without an offer, and nothing before the first one", () => {
    expect(welcomeLine({ sent: 1204, booked: null, offer: null })).toBe("1,204 people got it.");
    expect(welcomeLine({ sent: 0, booked: 0, offer })).toBe("Nobody has had it yet.");
  });
});

describe("contacts", () => {
  it("says one contact in the singular", () => {
    expect(contacts(1)).toBe("1 contact");
    expect(contacts(1204)).toBe("1,204 contacts");
  });
});

describe("Check unsubscribes lines", () => {
  it("says how many were read and how many are newly out", () => {
    expect(checkResultLine(4790, 3)).toBe("Checked 4,790, 3 newly unsubscribed");
    expect(checkResultLine(1, 1)).toBe("Checked 1, 1 newly unsubscribed");
    expect(checkResultLine(4790, 0)).toBe("Checked 4,790, no new unsubscribes");
  });

  it("says what a stopped check found, then why", () => {
    expect(checkStoppedLine(1200, 2, "The email service is busy. Wait a minute.")).toBe(
      "Checked 1,200, 2 newly unsubscribed, then stopped. The email service is busy. Wait a minute."
    );
  });

  it("shows no count on the button until the first contacts are read", () => {
    expect(checkingLabel(0)).toBe("Checking…");
    expect(checkingLabel(1200)).toBe("Checking… 1,200");
  });
});

describe("refusedWords", () => {
  it("names the first refused address, masked, and never the service's own message", () => {
    expect(refusedWords(1, "ro…@example.com")).toBe(
      "The email service refused it (ro…@example.com)."
    );
    expect(refusedWords(3, "ro…@example.com")).toBe(
      "The email service refused them, starting with ro…@example.com."
    );
  });

  it("says it plainly when no address is known", () => {
    expect(refusedWords(1, null)).toBe("The email service refused it.");
    expect(refusedWords(2, null)).toBe("The email service refused them.");
  });
});

describe("newContactsLine", () => {
  it("counts the waiting contacts in plain words", () => {
    expect(newContactsLine(1)).toMatch(/^1 new or changed contact hasn't synced yet/);
    expect(newContactsLine(1500)).toMatch(/^1,500 new or changed contacts haven't synced yet/);
  });
});

describe("sinceLine", () => {
  const base = {
    status: "SUBSCRIBED" as const,
    consentAt: new Date("2026-10-22T15:00:00Z"),
    consentHow: "booking_form",
    unsubscribedAt: null,
    createdAt: new Date("2025-06-01T15:00:00Z"),
  };

  it("says when they said yes, in the team's day, and how", () => {
    expect(sinceLine(base, NOW)).toBe("Thu, Oct 22 · Booking form");
  });

  it("is the day KOS first had them when there's no yes on record: nobody needs one", () => {
    expect(sinceLine({ ...base, consentAt: null, consentHow: null }, NOW)).toBe("Sun, Jun 1, 2025");
  });

  it("says when someone unsubscribed", () => {
    const out = { ...base, status: "UNSUBSCRIBED" as const };
    expect(sinceLine({ ...out, unsubscribedAt: new Date("2025-03-02T15:00:00Z") }, NOW)).toBe(
      "Unsubscribed Sun, Mar 2, 2025"
    );
    expect(sinceLine(out, NOW)).toBe("Unsubscribed");
  });
});

describe("consentHowWords", () => {
  it("reads each record in plain words, and never shows a staff member's id", () => {
    expect(consentHowWords("import:Boat show: Ticked the box")).toBe("Ticked the box");
    expect(consentHowWords("import:Boat show")).toBeNull();
    expect(consentHowWords("legacy:Accounts")).toBe("From the old list: Accounts");
    expect(consentHowWords("profile settings")).toBe("Their profile");
    expect(consentHowWords("news form")).toBe("News page");
    expect(consentHowWords("staff:00000000-0000-4000-8000-00000000c0de")).toBe("By staff");
    expect(consentHowWords(null)).toBeNull();
  });
});

describe("listOptionLabel", () => {
  const list = { source: "import:Boat show", label: "Boat show", subscribed: 0, unsubscribed: 0 };

  it("says how many are on it, or how many opted out when nobody is", () => {
    expect(listOptionLabel({ ...list, subscribed: 1204, unsubscribed: 3 })).toBe(
      "Boat show · 1,204 subscribed"
    );
    expect(listOptionLabel({ ...list, unsubscribed: 212 })).toBe("Boat show · 212 unsubscribed");
  });
});

describe("a file's words", () => {
  const none = Object.fromEntries(SKIP_REASONS.map((r) => [r, 0])) as Record<SkipReason, number>;
  const would = { unchanged: 0, leftOut: 0 };
  const file = (n: number, skipped: Partial<typeof none> = {}) => ({
    people: Array.from({ length: n }, (_, i) => ({
      email: `guest${i}@guests.test`,
      firstName: null,
      lastName: null,
    })),
    skipped: { ...none, ...skipped },
  });

  it("counts what adding will do, the people it adds first", () => {
    expect(
      filePreviewCounts("ADD", file(4790, { noEmail: 12, repeat: 15 }), {
        ...would,
        unchanged: 688,
      })
    ).toEqual([
      { n: 4102, words: "new people to add" },
      { n: 688, words: "already in KOS, not changed" },
      { n: 27, words: "rows skipped", why: "12 with no email, 15 repeated in the file" },
    ]);
    expect(filePreviewCounts("ADD", file(2), { ...would, unchanged: 1 })).toEqual([
      { n: 1, words: "new person to add" },
      { n: 1, words: "already in KOS, not changed" },
    ]);
    expect(filePreviewCounts("ADD", file(688), { ...would, unchanged: 688 })[0]).toEqual({
      n: 0,
      words: "new people to add",
    });
  });

  it("counts the people the rule leaves out apart from the ones it adds", () => {
    expect(filePreviewCounts("ADD", file(10), { unchanged: 3, leftOut: 6 })).toEqual([
      { n: 1, words: "new person to add" },
      { n: 3, words: "already in KOS, not changed" },
      { n: 6, words: "not added", why: "They work with KOS, or their login is deactivated" },
    ]);
    expect(fileDoneLine("ADD", "QuickBooks", { changed: 4096, unchanged: 0, leftOut: 1 })).toBe(
      "4,096 people added to QuickBooks. 1 works with KOS or has a deactivated login, so they weren't added."
    );
  });

  it("says who the file marks as unsubscribed, and how KOS can keep that", () => {
    const marked = file(2, { askedOut: 12 });
    expect(filePreviewCounts("ADD", marked, would)[1]).toEqual({
      n: 12,
      words: "rows skipped",
      why: "12 marked unsubscribed or not to be emailed",
    });
    expect(keepTheirNoLine("ADD", marked)).toContain("add this file again with the box ticked");
    expect(keepTheirNoLine("ADD", file(2))).toBeNull();
    expect(keepTheirNoLine("OPT_OUT", marked)).toBeNull();
  });

  it("counts what unsubscribing will do", () => {
    expect(
      filePreviewCounts("OPT_OUT", file(252, { notMarkedOut: 3 }), { ...would, unchanged: 40 })
    ).toEqual([
      { n: 212, words: "people to unsubscribe" },
      { n: 40, words: "already unsubscribed" },
      { n: 3, words: "rows skipped", why: "3 not marked as unsubscribed" },
    ]);
  });

  it("counts one skipped row in the singular, and nothing for none", () => {
    expect(skippedCount({ ...none, minor: 1 })).toEqual({
      n: 1,
      words: "row skipped",
      why: "1 under 18",
    });
    expect(skippedCount(none)).toBeNull();
  });

  it("writes out the addresses it couldn't read, the first few of many", () => {
    expect(toCheckLine([])).toBeNull();
    expect(toCheckLine(["john smith@guests.test"])).toBe(
      "KOS couldn't read 1 address: john smith@guests.test. Fix it in the file, then add it again."
    );
    const many = Array.from({ length: 1205 }, (_, i) => `guest ${i}@guests.test`);
    expect(toCheckLine(many)).toMatch(
      /^KOS couldn't read 1,205 addresses: guest 0@guests\.test; .*guest 4@guests\.test; and 1,200 more\. Fix them/
    );
  });

  it("says how many rows were read, to check against the spreadsheet", () => {
    expect(rowsReadLine(4817)).toBe("4,817 rows read from this file.");
    expect(rowsReadLine(1)).toBe("1 row read from this file.");
  });

  it("says what it did", () => {
    expect(fileDoneLine("ADD", "Boat show", { changed: 4102, unchanged: 688, leftOut: 0 })).toBe(
      "4,102 people added to Boat show. 688 were already in KOS and stayed as they were."
    );
    expect(fileDoneLine("OPT_OUT", "Asked to stop", { changed: 1, unchanged: 0, leftOut: 0 })).toBe(
      "1 person unsubscribed."
    );
  });

  it("says how far a stopped one got, and that carrying on is safe", () => {
    expect(fileStoppedLine(1250, 4790, "Couldn't reach the server.")).toBe(
      "It stopped at 1,250 of 4,790 people. Couldn't reach the server. Carry on picks up from there."
    );
    expect(fileStoppedLine(0, 4790, "Couldn't reach the server.")).toBe(
      "Couldn't reach the server. Nothing was saved yet."
    );
  });
});

describe("notAddedLine", () => {
  it("says where someone already in KOS stands", () => {
    expect(notAddedLine({ result: "ALREADY_ON" }, NOW)).toBe("They're already on the list.");
    expect(
      notAddedLine({ result: "UNSUBSCRIBED", at: new Date("2026-10-28T13:00:00Z") }, NOW)
    ).toBe("They unsubscribed on Wed, Oct 28. Only they can sign up again.");
    expect(notAddedLine({ result: "LEFT_OUT", whyNot: "BROKERS_CLIENT" }, NOW)).toBe(
      "They're in KOS, but don't get marketing email: they're a broker's own client."
    );
  });
});
