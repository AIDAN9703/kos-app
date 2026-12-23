import { describe, expect, it } from "vitest";
import { SKIP_REASONS, type SkipReason } from "@/features/marketing/lib/import-file";
import {
  campaignDate,
  campaignTime,
  checkResultLine,
  checkingLabel,
  checkStoppedLine,
  consentHowWords,
  contacts,
  dateAdded,
  fileCounts,
  fileDoneLine,
  keepTheirNoLine,
  fileStoppedLine,
  listOptionLabel,
  notAddedLine,
  refusedWords,
  scheduleConfirmed,
  skippedCount,
  teamDay,
  teamTime,
  toCheckLine,
  unansweredNote,
  unsyncedLine,
  welcomeLine,
} from "./screen-words";

// Noon on Tue, Dec 22, 2026 in New York.
const NOW = new Date("2026-12-22T17:00:00Z");

const campaign = (o: Partial<Parameters<typeof campaignDate>[0]> = {}) => ({
  status: "SENT" as const,
  plannedFor: null,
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

describe("campaignTime", () => {
  const scheduledAt = new Date("2026-12-21T14:00:00Z");

  it("is when it went, or a schedule's time, even once that has passed", () => {
    expect(campaignTime(campaign())).toEqual(new Date("2026-10-28T13:00:00Z"));
    expect(campaignTime(campaign({ status: "SCHEDULED", scheduledAt, sentAt: null }))).toBe(
      scheduledAt
    );
  });

  it("falls back to the schedule, then the last change, for a send with no time", () => {
    expect(campaignTime(campaign({ sentAt: null, scheduledAt }))).toBe(scheduledAt);
    expect(campaignTime(campaign({ sentAt: null }))).toEqual(new Date("2026-10-27T12:00:00Z"));
  });
});

describe("campaignDate", () => {
  it("is the day over the time", () => {
    expect(campaignDate(campaign(), NOW)).toEqual({ day: "Wed, Oct 28", note: "9:00 AM ET" });
  });

  it("is the day a draft is planned for, or that it has none", () => {
    const draft = campaign({ status: "DRAFT", sentAt: null });
    expect(campaignDate({ ...draft, plannedFor: "2026-12-31" }, NOW)).toEqual({
      day: "Thu, Dec 31",
      note: "Planned",
    });
    expect(campaignDate(draft, NOW)).toEqual({ day: "Not scheduled", note: null });
  });
});

describe("a campaign the email service never answered for", () => {
  it("says to look there before it's sent again, scheduled or sent", () => {
    for (const status of ["SCHEDULED", "SENT"] as const) {
      expect(unansweredNote({ status, resendBroadcastId: null })).toMatch(
        /Check Broadcasts in Resend before you duplicate/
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

  it("says how many were sent and how many trips were booked with its code", () => {
    expect(welcomeLine({ sent: 84, booked: 5, offer })).toBe("84 sent, 5 bookings with HOLIDAY");
    expect(welcomeLine({ sent: 1, booked: 0, offer })).toBe("1 sent, 0 bookings with HOLIDAY");
  });

  it("counts no bookings without an offer, and nothing before the first one", () => {
    expect(welcomeLine({ sent: 1204, booked: null, offer: null })).toBe("1,204 sent");
    expect(welcomeLine({ sent: 0, booked: 0, offer })).toBe("None sent yet");
  });
});

describe("contacts", () => {
  it("says one contact in the singular", () => {
    expect(contacts(1)).toBe("1 contact");
    expect(contacts(1204)).toBe("1,204 contacts");
  });
});

describe("Sync unsubscribes lines", () => {
  it("says how many were read and how many are newly out", () => {
    expect(checkResultLine(4790, 3)).toBe("4,790 contacts checked, 3 newly unsubscribed");
    expect(checkResultLine(1, 1)).toBe("1 contact checked, 1 newly unsubscribed");
    expect(checkResultLine(4790, 0)).toBe("4,790 contacts checked, no new unsubscribes");
  });

  it("says what a stopped sync found, then why", () => {
    expect(checkStoppedLine(1200, 2, "The email service is busy. Wait a minute.")).toBe(
      "Sync stopped: 1,200 contacts checked, 2 newly unsubscribed. The email service is busy. Wait a minute."
    );
  });

  it("shows no count until the first contacts are read", () => {
    expect(checkingLabel(0)).toBe("Syncing unsubscribes…");
    expect(checkingLabel(1200)).toBe("Syncing unsubscribes… 1,200");
  });
});

describe("refusedWords", () => {
  it("names the first refused address, masked, and never the service's own message", () => {
    expect(refusedWords(1, "ro…@example.com")).toBe(
      "The email service rejected 1 contact (ro…@example.com)."
    );
    expect(refusedWords(3, "ro…@example.com")).toBe(
      "The email service rejected 3 contacts, starting with ro…@example.com."
    );
  });

  it("says it plainly when no address is known", () => {
    expect(refusedWords(1, null)).toBe("The email service rejected 1 contact.");
    expect(refusedWords(2, null)).toBe("The email service rejected 2 contacts.");
  });
});

describe("unsyncedLine", () => {
  it("counts the changes a send goes without, which aren't its recipients", () => {
    const changes = { missing: 0, scheduled: false };
    expect(unsyncedLine({ ...changes, waiting: 1 })).toBe(
      "1 recent change isn't included in this send."
    );
    expect(unsyncedLine({ ...changes, waiting: 1500 })).toBe(
      "1,500 recent changes aren't included in this send."
    );
    expect(unsyncedLine({ waiting: 12, missing: 0, scheduled: true })).toBe(
      "12 recent changes aren't synced yet. Contacts sync every hour."
    );
  });

  it("counts the people it would miss, and says a schedule still has time", () => {
    const people = { waiting: 40, missing: 1, scheduled: false };
    expect(unsyncedLine(people)).toBe(
      "1 contact in this audience isn't synced yet and won't receive this campaign."
    );
    expect(unsyncedLine({ ...people, missing: 1500 })).toBe(
      "1,500 contacts in this audience aren't synced yet and won't receive this campaign."
    );
    expect(unsyncedLine({ ...people, missing: 1500, scheduled: true })).toBe(
      "1,500 contacts in this audience aren't synced yet. Contacts not synced by the send time won't receive this campaign."
    );
  });
});

describe("dateAdded", () => {
  const base = {
    consentAt: new Date("2026-10-22T15:00:00Z"),
    createdAt: new Date("2025-06-01T15:00:00Z"),
  };

  it("is the day they agreed, on the team's calendar", () => {
    expect(dateAdded(base, NOW)).toBe("Thu, Oct 22");
  });

  it("is the day KOS first had them when there's no yes on record: nobody needs one", () => {
    expect(dateAdded({ ...base, consentAt: null }, NOW)).toBe("Sun, Jun 1, 2025");
  });
});

describe("consentHowWords", () => {
  it("reads each record in plain words, and never shows a staff member's id", () => {
    expect(consentHowWords("import:Boat show: Ticked the box")).toBe("Ticked the box");
    expect(consentHowWords("import:Boat show")).toBeNull();
    expect(consentHowWords("legacy:Accounts")).toBe("Previous list: Accounts");
    expect(consentHowWords("profile settings")).toBe("Profile settings");
    expect(consentHowWords("news form")).toBe("News page");
    expect(consentHowWords("staff:00000000-0000-4000-8000-00000000c0de")).toBe("Added by staff");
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
  const did = { changed: 0, unchanged: 0, leftOut: 0 };

  it("counts what adding will do, the contacts it adds first", () => {
    const skipped = { ...none, noEmail: 12, repeat: 15 };
    expect(fileCounts("ADD", { ...did, changed: 4102, unchanged: 688 }, skipped, false)).toEqual([
      { label: "New contacts", n: 4102 },
      { label: "Already in KOS", n: 688, note: "Not changed" },
      { label: "Skipped", n: 27, note: "12 without an email address, 15 duplicates" },
    ]);
    expect(fileCounts("ADD", { ...did, unchanged: 688 }, none, false)[0]).toEqual({
      label: "New contacts",
      n: 0,
    });
  });

  it("says the same counts as done once it is", () => {
    expect(fileCounts("ADD", { ...did, changed: 4102 }, none, true)).toEqual([
      { label: "Contacts added", n: 4102 },
    ]);
    expect(fileCounts("OPT_OUT", { ...did, changed: 212 }, none, true)[0].label).toBe(
      "Contacts unsubscribed"
    );
  });

  it("counts the people the rule leaves out apart from the ones it adds", () => {
    expect(fileCounts("ADD", { changed: 1, unchanged: 3, leftOut: 6 }, none, false)).toEqual([
      { label: "New contacts", n: 1 },
      { label: "Already in KOS", n: 3, note: "Not changed" },
      { label: "Not eligible", n: 6, note: "Works with KOS or has a deactivated login" },
    ]);
  });

  it("counts what unsubscribing will do", () => {
    const skipped = { ...none, notMarkedOut: 3 };
    expect(fileCounts("OPT_OUT", { ...did, changed: 212, unchanged: 40 }, skipped, false)).toEqual([
      { label: "Contacts to unsubscribe", n: 212 },
      { label: "Already unsubscribed", n: 40 },
      { label: "Skipped", n: 3, note: "3 not marked as unsubscribed" },
    ]);
  });

  it("says who the file marks as unsubscribed, and how KOS can keep that", () => {
    const marked = { skipped: { ...none, askedOut: 12 } };
    expect(skippedCount(marked.skipped)?.note).toBe("12 opted out");
    expect(keepTheirNoLine("ADD", marked)).toContain("import this file again as Unsubscribed");
    expect(keepTheirNoLine("ADD", { skipped: none })).toBeNull();
    expect(keepTheirNoLine("OPT_OUT", marked)).toBeNull();
  });

  it("names one skipped row in the singular, and nothing for none", () => {
    expect(skippedCount({ ...none, repeat: 1, broken: 1 })).toEqual({
      label: "Skipped",
      n: 2,
      note: "1 invalid address, 1 duplicate",
    });
    expect(skippedCount(none)).toBeNull();
  });

  it("writes out the addresses it couldn't read, the first few of many", () => {
    expect(toCheckLine([])).toBeNull();
    expect(toCheckLine(["john smith@guests.test"])).toBe(
      "1 invalid address can't be unsubscribed: john smith@guests.test. Correct it in the file, then import it again."
    );
    const many = Array.from({ length: 1205 }, (_, i) => `guest ${i}@guests.test`);
    expect(toCheckLine(many)).toMatch(
      /^1,205 invalid addresses can't be unsubscribed: guest 0@guests\.test; .*guest 4@guests\.test; and 1,200 more\. Correct them/
    );
  });

  it("says what it did", () => {
    expect(fileDoneLine("ADD", "Boat show", 4102)).toBe("4,102 contacts added to Boat show.");
    expect(fileDoneLine("ADD", "Boat show", 0)).toBe("No new contacts to add.");
    expect(fileDoneLine("OPT_OUT", "Opt-outs", 1)).toBe("1 contact unsubscribed.");
  });

  it("says how far a stopped one got, and that resuming is safe", () => {
    expect(fileStoppedLine(1250, 4790, "Couldn't reach the server.")).toBe(
      "Import stopped at 1,250 of 4,790 contacts. Couldn't reach the server. Resume import continues from there."
    );
    expect(fileStoppedLine(0, 4790, "Couldn't reach the server.")).toBe(
      "Couldn't reach the server. Nothing was imported."
    );
  });
});

describe("notAddedLine", () => {
  it("says where someone already in KOS stands", () => {
    expect(notAddedLine({ result: "ALREADY_ON" }, NOW)).toBe(
      "This contact is already on the mailing list."
    );
    expect(
      notAddedLine({ result: "UNSUBSCRIBED", at: new Date("2026-10-28T13:00:00Z") }, NOW)
    ).toBe("This contact unsubscribed on Wed, Oct 28. Only the contact can resubscribe.");
    expect(notAddedLine({ result: "LEFT_OUT", whyNot: "BROKERS_CLIENT" }, NOW)).toBe(
      "This contact is in KOS but can't receive marketing email: client of a broker."
    );
  });
});
