import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { JOB_CADENCE, jobLateAt, jobSchedule, jobTitle, keyWords, nextRunAt, stepLabel } from "./job-words";

describe("job words", () => {
  it("names the jobs and steps as Settings > Automations and Needs you show them", () => {
    expect(jobTitle("tick")).toBe("Trips and messages");
    expect(jobSchedule("tick")).toBe("Every 15 minutes");
    expect(stepLabel("not-confirmed-alerts")).toBe("Not-confirmed alerts");
    expect(stepLabel("owner-payouts")).toBe("Release owner pay");
    expect(stepLabel("trip-figures")).toBe("Trip figures: catch up");
    expect(stepLabel("trip-figures-audit")).toBe("Trip figures: check");
  });

  it("reads a job or step it doesn't know from its key", () => {
    expect(jobTitle("new-thing")).toBe("New thing");
    expect(jobSchedule("new-thing")).toBe("");
    expect(stepLabel("doStuff")).toBe("Do stuff");
    expect(keyWords("noTeamRecipient")).toBe("no team recipient");
  });
});

describe("the schedule", () => {
  it("matches vercel.json's crons", () => {
    const { crons } = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as {
      crons: { path: string; schedule: string }[];
    };
    const fromCron = (schedule: string) => {
      const [minute, hour] = schedule.split(" ");
      if (minute.startsWith("*/")) return { everyMinutes: Number(minute.slice(2)), offsetMinutes: 0 };
      if (hour === "*") return { everyMinutes: 60, offsetMinutes: Number(minute) };
      return { everyMinutes: 1440, offsetMinutes: Number(hour) * 60 + Number(minute) };
    };
    expect(Object.fromEntries(crons.map((c) => [c.path.replace("/api/cron/", ""), fromCron(c.schedule)]))).toEqual(
      JOB_CADENCE
    );
  });

  it("gives the next start after now", () => {
    expect(nextRunAt("tick", new Date("2026-10-27T14:07:00Z"))?.toISOString()).toBe("2026-10-27T14:15:00.000Z");
    // On the boundary: the one after.
    expect(nextRunAt("tick", new Date("2026-10-27T14:15:00Z"))?.toISOString()).toBe("2026-10-27T14:30:00.000Z");
    expect(nextRunAt("marketing-sync", new Date("2026-10-27T14:31:00Z"))?.toISOString()).toBe(
      "2026-10-27T15:30:00.000Z"
    );
    expect(nextRunAt("daily", new Date("2026-10-27T12:00:00Z"))?.toISOString()).toBe("2026-10-27T13:00:00.000Z");
    expect(nextRunAt("owner-payouts", new Date("2026-10-27T16:00:00Z"))?.toISOString()).toBe(
      "2026-10-28T15:00:00.000Z"
    );
    expect(nextRunAt("new-thing", new Date())).toBeNull();
  });

  it("is late after twice its interval with no run", () => {
    const last = new Date("2026-10-27T14:00:00Z");
    expect(jobLateAt("tick", last)?.toISOString()).toBe("2026-10-27T14:30:00.000Z");
    expect(jobLateAt("owner-payouts", last)?.toISOString()).toBe("2026-10-29T14:00:00.000Z");
    expect(jobLateAt("new-thing", last)).toBeNull();
  });
});
