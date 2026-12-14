import { describe, expect, it } from "vitest";
import { boardParamsTarget, leadsListTarget, sourceOfChannel } from "./legacy-params";

describe("leadsListTarget (wave 1's leads list)", () => {
  it("is the New lane, with the search and filters kept", () => {
    expect(leadsListTarget({}, "/admin/trips", "/admin/trips/new")).toBe("/admin/trips?lane=new");
    expect(
      leadsListTarget(
        { search: "lopez", scope: "mine", source: "PHONE", page: "3", view: "open", limit: "50" },
        "/admin/trips",
        "/admin/trips/new"
      )
    ).toBe("/admin/trips?lane=new&search=lopez&scope=mine&source=PHONE&limit=50");
    // An old channel link: its source (0107).
    expect(leadsListTarget({ channel: "WALK_IN" }, "/admin/trips", "/admin/trips/new")).toBe(
      "/admin/trips?lane=new&source=DIRECT"
    );
    expect(leadsListTarget({ view: "CLOSED" }, "/brokers", "/brokers/trips/new")).toBe("/brokers?lane=closed");
    expect(leadsListTarget({ view: "REPLIED" }, "/brokers", "/brokers/trips/new")).toBe("/brokers?lane=new");
    // Converted leads are trips now, and All was every status: every lane.
    expect(leadsListTarget({ view: "CONVERTED", search: "kim" }, "/admin/trips", "/admin/trips/new")).toBe(
      "/admin/trips?search=kim"
    );
    expect(leadsListTarget({ view: "all" }, "/admin/trips", "/admin/trips/new")).toBe("/admin/trips");
    expect(leadsListTarget({ view: "bogus", staff: ["u-1", "u-2"] }, "/admin/trips", "/admin/trips/new")).toBe(
      "/admin/trips?lane=new&staff=u-1"
    );
  });

  it("?log=true (the old Log a lead) is the New trip or lead door", () => {
    expect(leadsListTarget({ log: "true", search: "x" }, "/admin/trips", "/admin/trips/new")).toBe("/admin/trips/new");
    expect(leadsListTarget({ log: "false" }, "/brokers", "/brokers/trips/new")).toBe("/brokers?lane=new");
  });
});

describe("boardParamsTarget (the old board's stage pills)", () => {
  it("leaves a URL with no old params alone", () => {
    expect(boardParamsTarget({ lane: "done", search: "x" }, "/admin/trips")).toBeNull();
  });

  it("turns a stage into its lane and drops attention and sort", () => {
    expect(boardParamsTarget({ stage: "QUOTED" }, "/admin/trips")).toBe("/admin/trips?lane=quoted");
    expect(boardParamsTarget({ stage: "CONFIRMED", staff: "u-1" }, "/admin/trips")).toBe("/admin/trips?lane=booked&staff=u-1");
    expect(boardParamsTarget({ stage: "CANCELLED" }, "/brokers")).toBe("/brokers?lane=closed");
    expect(boardParamsTarget({ stage: "open", sort: "created" }, "/admin/trips")).toBe("/admin/trips");
    expect(boardParamsTarget({ attention: "REFUND_DUE", region: "miami" }, "/admin/trips")).toBe("/admin/trips?region=miami");
    // A lane already in the URL wins over an old stage.
    expect(boardParamsTarget({ stage: "QUOTED", lane: "done" }, "/admin/trips")).toBe("/admin/trips?lane=done");
  });
});

describe("sourceOfChannel (an old ?channel= link)", () => {
  it("folds the contact methods into Direct and keeps the rest", () => {
    for (const c of ["TEXT", "EMAIL", "WHATSAPP", "WALK_IN"]) {
      expect(sourceOfChannel(c)).toBe("DIRECT");
    }
    expect(sourceOfChannel("BOATSETTER")).toBe("BOATSETTER");
    expect(sourceOfChannel("WEBSITE")).toBe("WEBSITE");
    expect(sourceOfChannel("bogus")).toBeNull();
  });

  it("turns a list link's channel into its source, the lane and a newer source kept", () => {
    expect(boardParamsTarget({ channel: "TEXT", lane: "quoted" }, "/admin/trips")).toBe(
      "/admin/trips?lane=quoted&source=DIRECT"
    );
    expect(boardParamsTarget({ channel: "PHONE" }, "/brokers")).toBe("/brokers?source=PHONE");
    expect(boardParamsTarget({ channel: "bogus", search: "x" }, "/admin/trips")).toBe(
      "/admin/trips?search=x"
    );
    expect(boardParamsTarget({ channel: "TEXT", source: "BACH" }, "/admin/trips")).toBe(
      "/admin/trips?source=BACH"
    );
  });
});
