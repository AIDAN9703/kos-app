import { describe, expect, it } from "vitest";
import { memoryDb } from "@/test/sqlite-pg";
import { countAiUses } from "./ai-use.reads";

/** What counts against a day's limit, asked of the real query (test/sqlite-pg.ts). */

const TABLE = `CREATE TABLE ai_use (id integer primary key, user_id text, feature text, outcome text, input_tokens integer default 0, created_at text)`;
const available = memoryDb(TABLE) !== null;
const TODAY = new Date("2026-12-24T05:00:00Z");

describe.skipIf(!available)("countAiUses", () => {
  it("counts today's, whatever came of them, but not the ones turned away before any work", async () => {
    const db = memoryDb(TABLE)!;
    const use = (user: string | null, outcome: string, over: Record<string, unknown> = {}) =>
      db.insert("ai_use", {
        user_id: user,
        feature: "STUDIO",
        outcome,
        created_at: "2026-12-24T15:00:00.000Z",
        ...over,
      });
    for (const outcome of ["STARTED", "OK", "REFUSED", "CUT_OFF", "UNUSABLE", "TIMED_OUT"]) {
      use("robin", outcome);
    }
    use("robin", "BUSY");
    use("robin", "FAILED");
    // Turned away partway, with work already done.
    use("robin", "BUSY", { input_tokens: 100 });
    use("dana", "OK");
    // Someone who has left the team.
    use(null, "OK");
    use("robin", "OK", { feature: "AGENT" });
    use("robin", "OK", { created_at: "2026-12-24T04:59:00.000Z" });

    const of = (userId: string) => countAiUses(db.q, { feature: "STUDIO", userId, since: TODAY });
    expect(await of("robin")).toEqual({ person: 7, company: 9 });
    expect(await of("sam")).toEqual({ person: 0, company: 9 });
  });
});
