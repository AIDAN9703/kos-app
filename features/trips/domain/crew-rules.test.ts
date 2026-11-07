import { describe, expect, it } from "vitest";
import { crewViolations, jobViolation, type WorkerFacts } from "./crew-rules";

const person = (o: Partial<WorkerFacts>): WorkerFacts => ({
  userId: "u1",
  name: "Sam Lee",
  roles: ["crew"],
  banned: false,
  crewStatus: "ACTIVE",
  ...o,
});
const codes = (v: { code: string; hard: boolean }[]) => v.map((x) => [x.code, x.hard]);

describe("jobViolation", () => {
  it("lets a login with the job's role on, whatever else they hold", () => {
    expect(jobViolation(person({}), "crew")).toBeNull();
    expect(jobViolation(person({ roles: ["broker", "captain"] }), "captain")).toBeNull();
  });

  it("refuses a login without the job's role, like a customer", () => {
    expect(jobViolation(person({ roles: ["customer"] }), "crew")).toEqual({
      code: "NOT_CREW",
      message: "Sam Lee doesn't have the crew role.",
      hard: true,
    });
    // Crew isn't captain, and the other way round.
    expect(jobViolation(person({ roles: ["crew"] }), "captain")?.code).toBe("NOT_A_CAPTAIN");
    expect(jobViolation(person({ roles: ["captain"] }), "crew")?.code).toBe("NOT_CREW");
  });

  it("refuses a deactivated login, even with the role", () => {
    expect(jobViolation(person({ banned: true }), "crew")).toEqual({
      code: "CREW_DEACTIVATED",
      message: "Sam Lee is deactivated.",
      hard: true,
    });
    expect(jobViolation(person({ roles: ["captain"], banned: true }), "captain")?.code).toBe(
      "CAPTAIN_DEACTIVATED"
    );
  });

  it("names the missing role first when both are wrong", () => {
    expect(jobViolation(person({ roles: ["customer"], banned: true }), "crew")?.code).toBe(
      "NOT_CREW"
    );
  });
});

describe("crewViolations", () => {
  const amy = person({ userId: "amy", name: "Amy" });
  const bo = person({ userId: "bo", name: "Bo", roles: ["customer"] });
  const cy = person({ userId: "cy", name: "Cy", banned: true });

  it("passes crew who may work", () => {
    expect(crewViolations(["amy"], [amy])).toEqual([]);
    expect(crewViolations([], [])).toEqual([]);
  });

  it("refuses each person who can't crew, by name", () => {
    const v = crewViolations(["amy", "bo", "cy"], [amy, bo, cy]);
    expect(codes(v)).toEqual([
      ["NOT_CREW", true],
      ["CREW_DEACTIVATED", true],
    ]);
    expect(v.map((x) => x.message)).toEqual([
      "Bo doesn't have the crew role.",
      "Cy is deactivated.",
    ]);
  });

  it("refuses someone whose crew profile isn't ACTIVE (stopped), and lets one with no profile on", () => {
    const stopped = person({ userId: "dee", name: "Dee", crewStatus: "INACTIVE" });
    expect(crewViolations(["dee"], [stopped])).toEqual([
      { code: "CREW_INACTIVE", message: "Dee isn't active crew.", hard: true },
    ]);
    expect(crewViolations(["amy"], [{ ...amy, crewStatus: null }])).toEqual([]);
    // Without the role, that's the one answer.
    expect(codes(crewViolations(["dee"], [{ ...stopped, roles: ["customer"] }]))).toEqual([
      ["NOT_CREW", true],
    ]);
  });

  it("refuses ids with no login once, however many", () => {
    expect(crewViolations(["ghost-1", "amy", "ghost-2"], [amy])).toEqual([
      { code: "NOT_CREW", message: "Someone on the crew list has no login.", hard: true },
    ]);
  });

  it("checks only who it's given: a login read for someone else doesn't count", () => {
    expect(crewViolations(["amy"], [amy, bo, cy])).toEqual([]);
  });
});
