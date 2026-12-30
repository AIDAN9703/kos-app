import { describe, expect, it } from "vitest";
import { searchKey } from "./paging";

describe("the search's key", () => {
  it("is the filters and the order, whatever order the URL has them in", () => {
    expect(searchKey(new URLSearchParams("sort=price_asc&region=miami"))).toBe(
      searchKey(new URLSearchParams("region=miami&sort=price_asc"))
    );
  });

  it("leaves out the map switch and an old link's page number", () => {
    expect(searchKey(new URLSearchParams("region=miami&map=1&page=3"))).toBe("region=miami");
    expect(searchKey(new URLSearchParams("map=1"))).toBe("");
  });
});
