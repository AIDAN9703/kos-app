import { describe, expect, it } from "vitest";
import { localDate } from "@/shared/domain/local-time";
import type { TripStage } from "@/shared/domain/values";
import {
  balanceDueDate,
  checkoutOptions,
  depositCents,
  isOverdue,
  reminderDates,
  requiredToReserveCents,
} from "./schedule";
import type { ScheduleFacts } from "./types";

const schedule = (s: Partial<ScheduleFacts> = {}): ScheduleFacts => ({
  depositBps: 5000,
  balanceDueDays: 7,
  balanceDueOn: null,
  firstStartLocalDate: "2026-07-20",
  payLater: false,
  ...s,
});

describe("depositCents", () => {
  it("is the deposit share of the total, rounded half up", () => {
    expect(depositCents(100_000, 5000)).toBe(50_000);
    expect(depositCents(100_001, 5000)).toBe(50_001); // 50_000.5 → up
    expect(depositCents(33_333, 2500)).toBe(8_333); // 8_333.25
  });

  it("is never more than the total", () => {
    expect(depositCents(100_000, 10_000)).toBe(100_000);
    expect(depositCents(100_000, 12_000)).toBe(100_000);
  });

  it("is 0 on a total of 0 or less", () => {
    expect(depositCents(0, 5000)).toBe(0);
    expect(depositCents(-500, 5000)).toBe(0);
    expect(depositCents(100_000, 0)).toBe(0);
  });
});

describe("balanceDueDate", () => {
  it("is the first start date less balanceDueDays", () => {
    expect(balanceDueDate(schedule())).toBe("2026-07-13");
    expect(balanceDueDate(schedule({ balanceDueDays: 1 }))).toBe("2026-07-19");
    expect(balanceDueDate(schedule({ balanceDueDays: 0 }))).toBe("2026-07-20");
  });

  it("takes the staff override first", () => {
    expect(balanceDueDate(schedule({ balanceDueOn: "2026-07-01" }))).toBe("2026-07-01");
    expect(
      balanceDueDate(schedule({ balanceDueOn: "2026-07-01", firstStartLocalDate: null }))
    ).toBe("2026-07-01");
  });

  it("is null with no boat", () => {
    expect(balanceDueDate(schedule({ firstStartLocalDate: null }))).toBeNull();
  });

  it("counts calendar days across a DST change", () => {
    // A 9:00 trip on Sunday 2026-03-15 in Miami; the clocks went forward on 2026-03-08.
    const first = localDate(new Date("2026-03-15T13:00:00Z"), "America/New_York");
    expect(first).toBe("2026-03-15");
    expect(balanceDueDate(schedule({ firstStartLocalDate: first }))).toBe("2026-03-08");
    // A 00:30 trip just after the November change still starts on its own local date.
    const late = localDate(new Date("2026-11-08T05:30:00Z"), "America/New_York");
    expect(late).toBe("2026-11-08");
    expect(balanceDueDate(schedule({ firstStartLocalDate: late }))).toBe("2026-11-01");
  });
});

describe("requiredToReserveCents", () => {
  const due = "2026-07-13";

  it("is the deposit before the due date", () => {
    expect(
      requiredToReserveCents({
        totalCents: 100_000,
        depositBps: 5000,
        dueDate: due,
        today: "2026-07-12",
      })
    ).toBe(50_000);
  });

  it("is the total from the due date on", () => {
    expect(
      requiredToReserveCents({ totalCents: 100_000, depositBps: 5000, dueDate: due, today: due })
    ).toBe(100_000);
    expect(
      requiredToReserveCents({
        totalCents: 100_000,
        depositBps: 5000,
        dueDate: due,
        today: "2026-07-19",
      })
    ).toBe(100_000);
  });

  it("is the deposit when there's no due date yet", () => {
    expect(
      requiredToReserveCents({ totalCents: 100_000, depositBps: 5000, dueDate: null, today: due })
    ).toBe(50_000);
  });

  it("is nothing on a total of 0", () => {
    expect(
      requiredToReserveCents({ totalCents: 0, depositBps: 5000, dueDate: due, today: due })
    ).toBe(0);
  });
});

describe("checkoutOptions", () => {
  const quoted = {
    stage: "QUOTED" as TripStage,
    totalCents: 100_000,
    depositBps: 5000,
    dueDate: "2026-07-13",
  };

  it("offers the deposit and the full price on a quote before the due date", () => {
    expect(checkoutOptions({ ...quoted, paidCents: 0, today: "2026-07-12" })).toEqual([
      { option: "DEPOSIT", amountCents: 50_000 },
      { option: "FULL", amountCents: 100_000 },
    ]);
  });

  it("offers what's left of the deposit after a partial payment", () => {
    expect(checkoutOptions({ ...quoted, paidCents: 20_000, today: "2026-07-01" })).toEqual([
      { option: "DEPOSIT", amountCents: 30_000 },
      { option: "FULL", amountCents: 80_000 },
    ]);
  });

  it("drops the deposit once it's covered", () => {
    expect(checkoutOptions({ ...quoted, paidCents: 50_000, today: "2026-07-01" })).toEqual([
      { option: "FULL", amountCents: 50_000 },
    ]);
  });

  it("drops the deposit when it would be the whole amount", () => {
    expect(
      checkoutOptions({ ...quoted, depositBps: 10_000, paidCents: 0, today: "2026-07-01" })
    ).toEqual([{ option: "FULL", amountCents: 100_000 }]);
  });

  it("offers only the full price from the due date on", () => {
    expect(checkoutOptions({ ...quoted, paidCents: 0, today: "2026-07-13" })).toEqual([
      { option: "FULL", amountCents: 100_000 },
    ]);
  });

  it("treats a quote with no due date as before it", () => {
    expect(
      checkoutOptions({ ...quoted, dueDate: null, paidCents: 0, today: "2026-07-13" })
    ).toHaveLength(2);
  });

  it.each(["RESERVED", "CONFIRMED", "COMPLETED"] as const)(
    "offers the balance on a %s trip",
    (stage) => {
      expect(checkoutOptions({ ...quoted, stage, paidCents: 50_000, today: "2026-07-01" })).toEqual(
        [{ option: "BALANCE", amountCents: 50_000 }]
      );
    }
  );

  it.each(["REQUESTED", "LOST", "CANCELLED"] as const)("offers nothing on a %s trip", (stage) => {
    expect(checkoutOptions({ ...quoted, stage, paidCents: 0, today: "2026-07-01" })).toEqual([]);
  });

  it("offers nothing once paid in full, or on a total of 0", () => {
    expect(
      checkoutOptions({ ...quoted, stage: "RESERVED", paidCents: 100_000, today: "2026-07-01" })
    ).toEqual([]);
    expect(checkoutOptions({ ...quoted, paidCents: 120_000, today: "2026-07-01" })).toEqual([]);
    expect(
      checkoutOptions({ ...quoted, totalCents: 0, paidCents: 0, today: "2026-07-01" })
    ).toEqual([]);
  });
});

describe("isOverdue", () => {
  const late = {
    dueDate: "2026-07-13",
    today: "2026-07-14",
    balanceCents: 50_000,
    clearingCents: 0,
    payLater: false,
    stage: "RESERVED" as TripStage,
  };

  it("isn't overdue while a bank payment that covers it is clearing", () => {
    expect(isOverdue({ ...late, clearingCents: 50_000 })).toBe(false);
    expect(isOverdue({ ...late, clearingCents: 49_999 })).toBe(true);
  });

  it("is a booked trip owing money after its due date", () => {
    expect(isOverdue(late)).toBe(true);
    expect(isOverdue({ ...late, stage: "CONFIRMED" })).toBe(true);
    expect(isOverdue({ ...late, stage: "COMPLETED" })).toBe(true);
  });

  it("isn't overdue on the due date itself", () => {
    expect(isOverdue({ ...late, today: "2026-07-13" })).toBe(false);
  });

  it("isn't overdue without a due date, a balance, or on pay later", () => {
    expect(isOverdue({ ...late, dueDate: null })).toBe(false);
    expect(isOverdue({ ...late, balanceCents: 0 })).toBe(false);
    expect(isOverdue({ ...late, payLater: true })).toBe(false);
  });

  it.each(["REQUESTED", "QUOTED", "LOST", "CANCELLED"] as const)(
    "isn't overdue on a %s trip",
    (stage) => {
      expect(isOverdue({ ...late, stage })).toBe(false);
    }
  );
});

describe("reminderDates", () => {
  it("is daysBefore the due date, then the day", () => {
    expect(reminderDates("2026-07-13", 3)).toEqual({ reminder: "2026-07-10", due: "2026-07-13" });
    expect(reminderDates("2026-03-02", 3)).toEqual({ reminder: "2026-02-27", due: "2026-03-02" });
    expect(reminderDates("2026-07-13", 0)).toEqual({ reminder: "2026-07-13", due: "2026-07-13" });
  });
});
