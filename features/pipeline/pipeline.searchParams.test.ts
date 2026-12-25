import { describe, expect, it } from "vitest";
import { pipelineSearchParams } from "./pipeline.searchParams";
import { pipelineQuerySchema } from "./pipeline.validation";

/** The Trips list's region filter: any region staff added, read from the address and by its door alike. */
describe("?region=", () => {
  it("is any region's id", () => {
    for (const id of ["miami", "dominican-republic", "a-region-added-later"]) {
      const region = pipelineSearchParams.region.parse(id);
      expect(region).toBe(id);
      expect(pipelineQuerySchema.parse({ region }).region).toBe(id);
    }
  });

  it("is no filter when it can't be an id", () => {
    expect(pipelineSearchParams.region.parse("Not a region!")).toBeNull();
    expect(pipelineQuerySchema.parse({ region: null }).region).toBeNull();
  });
});
