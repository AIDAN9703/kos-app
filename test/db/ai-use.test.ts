import { eq, gte } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { aiUses } from "@/database/schema";
import { startAiUse } from "@/features/ai/ai-use.data";
import * as useCases from "@/features/ai/use-cases";
import type { AiOutcome } from "@/shared/domain/values";
import { systemActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { makeStaff } from "./setup";

/** The AI's use log and its daily limits, against a real database. Claude is never asked. */

const ACTOR = systemActor("db-test");
// Noon Eastern on days of their own, so no other test's uses count here.
const day = (n: number) => new Date(`2091-06-${String(n).padStart(2, "0")}T16:00:00Z`);

const start = (userId: string, now: Date) =>
  runUseCase(useCases.startAiUse, { feature: "STUDIO", userId }, ACTOR, { now });

const used = (userId: string, count: number, now: Date, outcome: AiOutcome = "OK") =>
  db.insert(aiUses).values(
    Array.from({ length: count }, () => ({
      userId,
      feature: "STUDIO" as const,
      model: "test",
      outcome,
      createdAt: now,
    }))
  );

// A day's count takes in everything after it, so none of these may be left for another test's day.
const clear = () => db.delete(aiUses).where(gte(aiUses.createdAt, day(1)));
beforeAll(clear);
afterEach(clear);

describe("the AI's daily limits", () => {
  it("refuses the 31st Idea Studio request of a day, and starts over at midnight Eastern", async () => {
    const { userId } = await makeStaff();
    await used(userId, 29, day(1));
    expect(await start(userId, day(1))).not.toBeNull();
    expect(await start(userId, day(1))).toBeNull();
    // 11:59 PM, then midnight, Eastern.
    expect(await start(userId, new Date("2091-06-02T03:59:00Z"))).toBeNull();
    expect(await start(userId, new Date("2091-06-02T04:00:00Z"))).not.toBeNull();
  });

  it("lets one of two through when they ask for the last one together", async () => {
    const { userId } = await makeStaff();
    await used(userId, 29, day(3));
    const both = await Promise.all([start(userId, day(3)), start(userId, day(3))]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });

  it("counts one that never finished, and none that was turned away", async () => {
    const { userId } = await makeStaff();
    await used(userId, 28, day(4));
    await used(userId, 20, day(4), "BUSY");
    await used(userId, 20, day(4), "FAILED");
    await used(userId, 1, day(4), "STARTED");
    expect(await start(userId, day(4))).not.toBeNull();
    expect(await start(userId, day(4))).toBeNull();
  });

  it("stops everyone at the company's limit", async () => {
    const { userId: robin } = await makeStaff();
    const { userId: dana } = await makeStaff();
    await used(robin, 100, day(5));
    expect(await start(dana, day(5))).toBeNull();
  });

  it("keeps the first ending it's told", async () => {
    const { userId } = await makeStaff();
    const use = await startAiUse({ feature: "AGENT", userId });
    await use!.finish({ outcome: "OK", model: "claude-served", inputTokens: 100, outputTokens: 9 });
    await use!.finish({ outcome: "TIMED_OUT" });
    const [row] = await db.select().from(aiUses).where(eq(aiUses.userId, userId));
    expect(row).toMatchObject({
      outcome: "OK",
      model: "claude-served",
      inputTokens: 100,
      outputTokens: 9,
      cachedTokens: 0,
    });
    expect(row.finishedAt).not.toBeNull();
  });
});
