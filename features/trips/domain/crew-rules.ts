import type { CrewStatus } from "@/database/types";
import type { Role } from "@/shared/lib/auth/permissions";
import type { RuleViolation } from "@/shared/lib/errors";

/**
 * Who may be put on a trip boat (SCHEMA-REVIEW 4.6). Two switches decide it:
 * the job's role ("does this job") and Better Auth's ban, which is what
 * Deactivate sets ("may sign in at all"). assignCaptain checks the captain
 * through captainViolations; setCrew checks each person it adds. Pure.
 */

export type BoatJob = "captain" | "crew";

/** A login as these checks read it. */
export interface WorkerFacts {
  userId: string;
  /** Their name, or their email when it's blank. */
  name: string;
  roles: readonly Role[];
  banned: boolean;
  /** Their crew profile's status; null with none. */
  crewStatus: CrewStatus | null;
}

/**
 * Why this login can't do this job on a trip boat, or null when it can. The
 * role comes first: without it, being deactivated is beside the point.
 */
export function jobViolation(
  person: Pick<WorkerFacts, "name" | "roles" | "banned">,
  job: BoatJob
): RuleViolation | null {
  if (!person.roles.includes(job)) {
    return {
      code: job === "captain" ? "NOT_A_CAPTAIN" : "NOT_CREW",
      message: `${person.name} doesn't have the ${job} role.`,
      hard: true,
    };
  }
  if (person.banned) {
    return {
      code: job === "captain" ? "CAPTAIN_DEACTIVATED" : "CREW_DEACTIVATED",
      message: `${person.name} is deactivated.`,
      hard: true,
    };
  }
  return null;
}

/**
 * The people setCrew is putting on the boat, each checked against the logins
 * read for them (`people`): the crew role and no ban (jobViolation), then a
 * crew profile, when they have one, that's ACTIVE (Stop being crew sets it
 * INACTIVE before the role goes). An id with no login is refused once,
 * without a name. Whoever is already on the crew isn't passed in, so staff
 * can always change a role or take someone off.
 */
export function crewViolations(
  added: readonly string[],
  people: readonly WorkerFacts[]
): RuleViolation[] {
  const byId = new Map(people.map((p) => [p.userId, p]));
  const v: RuleViolation[] = [];
  let unknown = false;
  for (const id of new Set(added)) {
    const person = byId.get(id);
    if (!person) {
      unknown = true;
      continue;
    }
    const problem = jobViolation(person, "crew");
    if (problem) v.push(problem);
    else if (person.crewStatus !== null && person.crewStatus !== "ACTIVE") {
      v.push({ code: "CREW_INACTIVE", message: `${person.name} isn't active crew.`, hard: true });
    }
  }
  if (unknown) {
    v.push({ code: "NOT_CREW", message: "Someone on the crew list has no login.", hard: true });
  }
  return v;
}
