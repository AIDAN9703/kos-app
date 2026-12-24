import { describe, expect, it } from "vitest";
import { findKeyDate, keyDatesBetween, keyDatesByDay, upcomingKeyDates } from "./key-dates";

const on = (year: number) =>
  Object.fromEntries(
    keyDatesBetween(`${year}-01-01`, `${year}-12-31`).map((d) => [d.name, d.from])
  );

describe("key dates", () => {
  it("works out each year's holidays", () => {
    expect(on(2027)).toMatchObject({
      "New Year's Day": "2027-01-01",
      "Martin Luther King Jr. Day": "2027-01-18",
      "Valentine's Day": "2027-02-14",
      "Presidents' Day": "2027-02-15",
      "Mother's Day": "2027-05-09",
      "Memorial Day": "2027-05-31",
      "Father's Day": "2027-06-20",
      "Independence Day": "2027-07-04",
      "Labor Day": "2027-09-06",
      Thanksgiving: "2027-11-25",
      "Christmas Day": "2027-12-25",
      "New Year's Eve": "2027-12-31",
    });
    // Months that start on the day itself, and a leap year.
    expect(on(2028)).toMatchObject({
      "Martin Luther King Jr. Day": "2028-01-17",
      "Presidents' Day": "2028-02-21",
      "Memorial Day": "2028-05-29",
      "Labor Day": "2028-09-04",
      Thanksgiving: "2028-11-23",
    });
  });

  it("goes over the new year, soonest first", () => {
    expect(upcomingKeyDates("2026-12-24", 30).map((d) => d.key)).toEqual([
      "christmas-2026",
      "new-years-eve-2026",
      "new-years-day-2027",
      "mlk-day-2027",
    ]);
  });

  it("keeps an event until its last day", () => {
    expect(findKeyDate("miami-boat-show-2027", "2027-02-14")?.to).toBe("2027-02-14");
    expect(findKeyDate("miami-boat-show-2027", "2027-02-15")).toBeNull();
    expect(findKeyDate("not-a-date", "2027-02-01")).toBeNull();
  });

  it("puts an event on each of its days", () => {
    const days = keyDatesByDay(["2027-02-09", "2027-02-10", "2027-02-14", "2027-02-15"]);
    expect(days.get("2027-02-09")).toBeUndefined();
    expect(days.get("2027-02-10")?.map((d) => d.name)).toEqual(["Miami Boat Show"]);
    expect(
      days
        .get("2027-02-14")
        ?.map((d) => d.name)
        .sort()
    ).toEqual(["Miami Boat Show", "Valentine's Day"]);
    expect(keyDatesByDay([]).size).toBe(0);
  });
});
