import { describe, expect, it } from "vitest";
import { getActiveFilterTags, removeFilterTag } from "./active-filters";

describe("the region's chip", () => {
  it("shows the region by name, and removing it leaves the other filters", () => {
    const params = new URLSearchParams("region=hamptons&passengers=8&page=3");
    const tags = getActiveFilterTags(params, "Hamptons");
    expect(tags.map((tag) => tag.label)).toEqual(["8+ guests", "Hamptons"]);
    expect(removeFilterTag(params, tags[1])).toEqual({ page: "1", region: null });
  });

  it("isn't there without a region", () => {
    expect(getActiveFilterTags(new URLSearchParams("near=Naples"), null).map((t) => t.id)).toEqual([
      "place",
    ]);
  });

  it("stays when the place beside it is removed", () => {
    const params = new URLSearchParams("region=miami&near=Naples&ne_lat=1");
    const place = getActiveFilterTags(params, "Miami").find((tag) => tag.id === "place")!;
    expect(removeFilterTag(params, place)).not.toHaveProperty("region");
  });
});
