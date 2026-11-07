import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { brokers } from "@/database/schema";
import { setBrokerActive, updateBroker } from "@/features/commissions/use-cases";
import { listTimeline } from "@/features/history/queries/events.reads";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeBroker, makeStaff, unique } from "./setup";

/**
 * A broker's edits go on their timeline: rate, Zelle, contact and
 * deactivate changes are broker.changed events carrying data.brokerId,
 * which the person page reads with listTimeline({ brokerId }).
 */

let staff: StaffActor;
beforeAll(async () => {
  ({ actor: staff } = await makeStaff(["admin", "superadmin"]));
});

/** A broker record with no login, as one from before every broker signed in. */
async function loginlessBroker(rateBps: number | null): Promise<{ brokerId: string; name: string }> {
  const name = `Broker ${unique("broker")}`;
  const [row] = await inTransaction((tx) =>
    tx.insert(brokers).values({ name, defaultCommissionBps: rateBps }).returning({ id: brokers.id })
  );
  return { brokerId: row.id, name };
}

describe("broker edits in the history", () => {
  it("logs rate, contact and deactivate changes on the broker, and nothing for a no-op save", async () => {
    const { brokerId, name } = await loginlessBroker(1000);

    await runUseCase(
      updateBroker,
      { brokerId, patch: { defaultCommissionBps: 1200, email: `${unique("b")}@brokers.test` } },
      staff
    );
    await runUseCase(updateBroker, { brokerId, patch: { defaultCommissionBps: 1200 } }, staff);
    await runUseCase(setBrokerActive, { brokerId, active: false }, staff);

    const timeline = await listTimeline(db, { brokerId });
    expect(timeline).toHaveLength(2);
    expect(timeline.map((t) => t.kind === "event" && t.summary)).toEqual([
      `Broker changed on ${name}: deactivated`,
      `Broker changed on ${name}: rate 10% → 12%, contact (email)`,
    ]);
    expect(timeline[1]).toMatchObject({ kind: "event", type: "broker.changed", data: { brokerId } });

    // Another broker's timeline doesn't see it.
    const other = await loginlessBroker(null);
    expect(await listTimeline(db, { brokerId: other.brokerId })).toEqual([]);
  });

  it("logs a Zelle change on a broker who signs in, with the values", async () => {
    const broker = await makeBroker({ rateBps: 1000 });
    await runUseCase(updateBroker, { brokerId: broker.brokerId, patch: { zelleContact: "pay@broker.test" } }, staff);
    const [entry] = await listTimeline(db, { brokerId: broker.brokerId });
    expect(entry).toMatchObject({
      kind: "event",
      type: "broker.changed",
      summary: `Broker changed on ${broker.name}: Zelle changed`,
      data: { brokerId: broker.brokerId },
    });
  });
});
