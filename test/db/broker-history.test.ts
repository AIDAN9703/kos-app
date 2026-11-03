import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { createBroker, updateBroker } from "@/features/commissions/use-cases";
import { listTimeline } from "@/features/history/queries/events.reads";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { makeStaff, unique } from "./setup";

/**
 * A broker's edits go on their timeline (wave 5): rate, team and contact
 * changes are broker.changed events carrying data.brokerId, which the
 * person page reads with listTimeline({ brokerId }).
 */

let staff: StaffActor;
beforeAll(async () => {
  ({ actor: staff } = await makeStaff(["admin", "superadmin"]));
});

describe("broker edits in the history", () => {
  it("logs rate, team and contact changes on the broker, and nothing for a no-op save", async () => {
    const name = `Broker ${unique("broker")}`;
    const { brokerId } = await runUseCase(
      createBroker,
      { name, email: null, phone: null, isTeam: false, defaultCommissionBps: 1000, notes: null },
      staff
    );

    await runUseCase(
      updateBroker,
      { brokerId, patch: { defaultCommissionBps: 1200, isTeam: true, email: `${unique("b")}@brokers.test` } },
      staff
    );
    await runUseCase(updateBroker, { brokerId, patch: { isTeam: true } }, staff);

    const timeline = await listTimeline(db, { brokerId });
    expect(timeline).toHaveLength(1);
    expect(timeline[0]).toMatchObject({
      kind: "event",
      type: "broker.changed",
      summary: `Broker changed on ${name}: rate 10% → 12%, now on the team, contact (email)`,
      data: { brokerId },
    });

    // Another broker's timeline doesn't see it.
    const other = await runUseCase(
      createBroker,
      { name: `Broker ${unique("broker")}`, email: null, phone: null, isTeam: false, defaultCommissionBps: null, notes: null },
      staff
    );
    expect(await listTimeline(db, { brokerId: other.brokerId })).toEqual([]);
  });
});
