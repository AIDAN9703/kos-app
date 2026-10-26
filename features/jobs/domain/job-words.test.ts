import { describe, expect, it } from "vitest";
import { jobSchedule, jobTitle, keyWords, stepLabel } from "./job-words";

describe("job words", () => {
  it("names the jobs and steps as Settings > Automations and Needs you show them", () => {
    expect(jobTitle("tick")).toBe("Trips and messages");
    expect(jobSchedule("tick")).toBe("Every 15 minutes");
    expect(stepLabel("not-confirmed-alerts")).toBe("Not-confirmed alerts");
    expect(stepLabel("owner-payouts")).toBe("Release owner pay");
  });

  it("reads a job or step it doesn't know from its key", () => {
    expect(jobTitle("new-thing")).toBe("New thing");
    expect(jobSchedule("new-thing")).toBe("");
    expect(stepLabel("doStuff")).toBe("Do stuff");
    expect(keyWords("noTeamRecipient")).toBe("no team recipient");
  });
});
