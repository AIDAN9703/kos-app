import { describe, expect, it } from "vitest";
import {
  campaignRowDate,
  checkResultLine,
  checkingLabel,
  checkStoppedLine,
  consentLine,
  contacts,
  newContactsLine,
  outcomeLine,
  people,
  refusedWords,
  scheduleConfirmed,
  scheduleNote,
  senderLine,
  teamDay,
  teamTime,
} from "./screen-words";

// Noon on Tue, Dec 22, 2026 in New York.
const NOW = new Date("2026-12-22T17:00:00Z");

const campaign = (o: Partial<Parameters<typeof outcomeLine>[0]> = {}) => ({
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

describe("campaignRowDate", () => {
  it("is when a sent campaign went, falling back to its schedule", () => {
    const sentAt = new Date("2026-10-28T13:00:00Z");
    const scheduledAt = new Date("2026-10-27T13:00:00Z");
    expect(campaignRowDate(campaign({ sentAt, scheduledAt }))).toBe(sentAt);
    expect(campaignRowDate(campaign({ sentAt: null, scheduledAt }))).toBe(scheduledAt);
  });

  it("is when a schedule goes, and when a draft last changed", () => {
    const scheduledAt = new Date("2026-12-24T13:00:00Z");
    expect(campaignRowDate(campaign({ status: "SCHEDULED", scheduledAt, sentAt: null }))).toBe(
      scheduledAt
    );
    const draft = campaign({ status: "DRAFT", sentAt: null });
    expect(campaignRowDate(draft)).toBe(draft.updatedAt);
  });
});

describe("outcomeLine", () => {
  it("says when it went, to how many and which list", () => {
    expect(outcomeLine(campaign(), 4790, "Everyone", NOW)).toBe(
      "Sent Wed, Oct 28, 9:00 AM ET to 4,790 people · Everyone"
    );
  });

  it("says when a schedule goes, from the stored status, even once the time has passed", () => {
    const scheduledAt = new Date("2026-12-21T14:00:00Z");
    expect(
      outcomeLine(campaign({ status: "SCHEDULED", scheduledAt, sentAt: null }), 1, "Leads", NOW)
    ).toBe("Scheduled for Mon, Dec 21, 9:00 AM ET to 1 person · Leads");
  });

  it("falls back to the schedule, then the last change, for a send with no time", () => {
    const scheduledAt = new Date("2026-10-28T13:00:00Z");
    expect(outcomeLine(campaign({ sentAt: null, scheduledAt }), 2, "Everyone", NOW)).toContain(
      "Sent Wed, Oct 28, 9:00 AM ET"
    );
    expect(outcomeLine(campaign({ sentAt: null }), 2, "Everyone", NOW)).toContain(
      "Sent Tue, Oct 27"
    );
  });
});

describe("senderLine", () => {
  const at = new Date("2026-10-28T13:00:00Z");

  it("says who sent or scheduled it", () => {
    expect(senderLine({ how: "sent", name: "Robin", at })).toBe("Sent by Robin");
    expect(senderLine({ how: "scheduled", name: "Dana Reyes", at })).toBe(
      "Scheduled by Dana Reyes"
    );
  });

  it("says nothing when nobody is known", () => {
    expect(senderLine(null)).toBeNull();
    expect(senderLine({ how: "sent", name: null, at })).toBeNull();
    expect(senderLine({ how: "sent", name: "  ", at })).toBeNull();
  });
});

describe("scheduleNote", () => {
  const past = new Date("2026-12-22T16:00:00Z");
  const future = new Date("2026-12-22T18:00:00Z");
  const confirmed = { resendBroadcastId: "b_1" };

  it("speaks for a confirmed schedule only once its time has passed", () => {
    expect(scheduleNote({ status: "SCHEDULED", scheduledAt: past, ...confirmed }, NOW)).toMatch(
      /time has passed/
    );
    expect(
      scheduleNote({ status: "SCHEDULED", scheduledAt: future, ...confirmed }, NOW)
    ).toBeNull();
    expect(scheduleNote({ status: "SENT", scheduledAt: past, ...confirmed }, NOW)).toBeNull();
    expect(scheduleNote({ status: "SCHEDULED", scheduledAt: null, ...confirmed }, NOW)).toBeNull();
  });

  it("says when the email service never confirmed the schedule, whatever the time", () => {
    // Nothing ever moves it, so it never promises it will show as sent.
    for (const scheduledAt of [past, future]) {
      const note = scheduleNote({ status: "SCHEDULED", scheduledAt, resendBroadcastId: null }, NOW);
      expect(note).toMatch(/^We couldn't confirm this was scheduled\./);
      expect(note).toMatch(/Duplicate/);
    }
    expect(scheduleConfirmed({ status: "SCHEDULED", resendBroadcastId: null })).toBe(false);
    expect(scheduleConfirmed({ status: "SCHEDULED", resendBroadcastId: "b_1" })).toBe(true);
    expect(scheduleConfirmed({ status: "SENT", resendBroadcastId: "b_1" })).toBe(false);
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

describe("consentLine", () => {
  const base = {
    status: "SUBSCRIBED" as const,
    consentAt: new Date("2026-10-22T15:00:00Z"),
    consentHow: "Signed the waiver",
    unsubscribedAt: null,
  };

  it("says when, in the team's day, and how they agreed", () => {
    expect(consentLine(base, NOW)).toBe("Thu, Oct 22 · Signed the waiver");
  });

  it("drops an import's tag and names the old list", () => {
    expect(consentLine({ ...base, consentHow: "import:Boat show: Ticked the box" }, NOW)).toBe(
      "Thu, Oct 22 · Ticked the box"
    );
    expect(consentLine({ ...base, consentHow: "legacy:Accounts" }, NOW)).toBe(
      "Thu, Oct 22 · From the old list: Accounts"
    );
  });

  it("says when someone unsubscribed, with the year for another year", () => {
    expect(
      consentLine(
        { ...base, status: "UNSUBSCRIBED", unsubscribedAt: new Date("2025-03-02T15:00:00Z") },
        NOW
      )
    ).toBe("Unsubscribed Sun, Mar 2, 2025");
  });

  it("shows a dash when there's nothing to say", () => {
    expect(consentLine({ ...base, consentAt: null }, NOW)).toBe("—");
    expect(consentLine({ ...base, status: "UNSUBSCRIBED" }, NOW)).toBe("—");
  });
});
