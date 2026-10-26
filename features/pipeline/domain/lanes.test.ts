import { describe, expect, it } from "vitest";
import { effectiveLane, inLane, isOpenLane, laneCounts, leadLane, tripLane } from "./lanes";

describe("lanes (PORTALS 9.2)", () => {
  it("puts leads in New or Closed, and a converted lead nowhere (its trip is listed)", () => {
    expect(leadLane("NEW")).toBe("new");
    expect(leadLane("REPLIED")).toBe("new");
    expect(leadLane("CLOSED")).toBe("closed");
    expect(leadLane("CONVERTED")).toBeNull();
  });

  it("puts each trip stage in its lane", () => {
    expect(tripLane("REQUESTED")).toBe("new");
    expect(tripLane("QUOTED")).toBe("quoted");
    expect(tripLane("RESERVED")).toBe("booked");
    expect(tripLane("CONFIRMED")).toBe("booked");
    expect(tripLane("COMPLETED")).toBe("done");
    expect(tripLane("LOST")).toBe("closed");
    expect(tripLane("CANCELLED")).toBe("closed");
  });

  it("Open is New, Quoted and Booked", () => {
    expect(["new", "quoted", "booked", "done", "closed"].map((l) => isOpenLane(l as never))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(inLane("quoted", "open")).toBe(true);
    expect(inLane("done", "open")).toBe(false);
    expect(inLane("done", "done")).toBe(true);
    expect(inLane("new", "quoted")).toBe(false);
  });

  it("counts every pill, Open included", () => {
    const counts = laneCounts([{ lane: "new" }, { lane: "new" }, { lane: "quoted" }, { lane: "booked" }, { lane: "done" }, { lane: "closed" }]);
    expect(counts).toEqual({ open: 4, new: 2, quoted: 1, booked: 1, done: 1, closed: 1 });
    expect(laneCounts([])).toEqual({ open: 0, new: 0, quoted: 0, booked: 0, done: 0, closed: 0 });
  });

  it("shows Open by default, and every lane while searching with no lane picked", () => {
    expect(effectiveLane(null, false)).toBe("open");
    expect(effectiveLane(null, true)).toBe("all");
    expect(effectiveLane("done", true)).toBe("done");
    expect(effectiveLane("open", true)).toBe("open");
  });
});
