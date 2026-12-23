import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_NAME_MAX,
  campaignLabel,
  copyName,
  deleteSummary,
  mayHaveGoneOut,
  NO_ANSWER,
  NOT_A_DRAFT,
  scheduledOutcome,
  SEND_UNKNOWN,
  sendSummary,
  unscheduleSummary,
} from "./campaign-words";

describe("campaignLabel", () => {
  it("is the name, else the subject, else Untitled campaign", () => {
    expect(campaignLabel({ name: " June ", subject: "Boats" })).toBe("June");
    expect(campaignLabel({ name: "", subject: " Boats " })).toBe("Boats");
    expect(campaignLabel({ name: " ", subject: "" })).toBe("Untitled campaign");
  });
});

describe("copyName", () => {
  it("adds (copy), and still fits the name's limit", () => {
    expect(copyName("June open dates")).toBe("June open dates (copy)");
    const long = copyName("x".repeat(CAMPAIGN_NAME_MAX));
    expect(long).toHaveLength(CAMPAIGN_NAME_MAX);
    expect(long.endsWith(" (copy)")).toBe(true);
  });

  it("leaves an unnamed campaign's copy unnamed", () => {
    expect(copyName("  ")).toBe("");
  });

  it("copies a copy", () => {
    expect(copyName("June (copy)")).toBe("June (copy) (copy)");
  });
});

describe("the history lines", () => {
  it("say what happened, to how many, and when on the team's clock", () => {
    const base = { label: "June", recipients: 120, scheduledAt: null, answered: true };
    expect(sendSummary(base)).toBe("Sent “June” to 120 people");
    expect(sendSummary({ ...base, recipients: 1 })).toBe("Sent “June” to 1 person");
    expect(sendSummary({ ...base, recipients: null })).toBe("Sent “June”");
    expect(sendSummary({ ...base, recipients: 1200, answered: false })).toBe(
      "Sent “June” to 1,200 people, but Resend didn't answer"
    );
    expect(sendSummary({ ...base, scheduledAt: new Date("2026-07-04T13:30:00.000Z") })).toBe(
      "Scheduled “June” to 120 people for Sat, Jul 4, 9:30 AM ET"
    );
    expect(unscheduleSummary("June")).toBe("Cancelled the schedule of “June”");
    expect(deleteSummary("June")).toBe("Deleted the draft “June”");
  });
});

describe("mayHaveGoneOut", () => {
  it("is every answer that leaves it open, and no plain refusal", () => {
    for (const words of [NO_ANSWER, NOT_A_DRAFT, SEND_UNKNOWN]) {
      expect(mayHaveGoneOut(words)).toBe(true);
    }
    expect(mayHaveGoneOut("Add a subject line.")).toBe(false);
  });
});

describe("scheduledOutcome", () => {
  const due = new Date("2026-12-22T14:30:00.000Z");
  const later = (minutes: number) => new Date(due.getTime() + minutes * 60_000);

  it("follows Resend's word", () => {
    const now = later(1);
    expect(scheduledOutcome("sent", due, now)).toBe("SENT");
    // No broadcast at all: deleted in Resend, which cancels a schedule.
    expect(scheduledOutcome(null, due, now)).toBe("DRAFT");
    expect(scheduledOutcome("queued", due, now)).toBe("WAIT");
    expect(scheduledOutcome("scheduled", due, now)).toBe("WAIT");
    expect(scheduledOutcome("something_new", due, now)).toBe("WAIT");
  });

  it("waits an hour past its time before taking a draft, or a cancelled one, as unsent", () => {
    // The hourly check runs the moment a :30 schedule falls due: Resend may not have started it.
    expect(scheduledOutcome("draft", due, due)).toBe("WAIT");
    expect(scheduledOutcome("draft", due, later(59))).toBe("WAIT");
    expect(scheduledOutcome("draft", due, later(60))).toBe("DRAFT");
    expect(scheduledOutcome("draft", null, later(120))).toBe("WAIT");
    // Cancelled once it had started: Resend's counts say who got it, and need the time.
    expect(scheduledOutcome("canceled", due, later(59))).toBe("WAIT");
    expect(scheduledOutcome("canceled", due, later(60))).toBe("DRAFT");
  });

  it("takes a failed one as unsent after the same hour", () => {
    expect(scheduledOutcome("failed", due, later(59))).toBe("WAIT");
    expect(scheduledOutcome("failed", due, later(60))).toBe("FAILED");
    expect(scheduledOutcome("failed", null, later(120))).toBe("WAIT");
  });
});
