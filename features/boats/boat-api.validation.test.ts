import { describe, expect, it } from "vitest";
import { liveBoatsQuerySchema } from "./boat-api.validation";

function errors(raw: unknown) {
  const result = liveBoatsQuerySchema.safeParse(raw);
  return result.success ? null : result.error.flatten().fieldErrors;
}

describe("liveBoatsQuerySchema", () => {
  it("reads a query string's values", () => {
    expect(
      liveBoatsQuerySchema.parse({ region: "miami", guests: "8", page: "2", pageSize: "10" })
    ).toEqual({
      region: "miami",
      guests: 8,
      page: 2,
      pageSize: 10,
    });
  });

  it("defaults to the first page of 20, with no filters", () => {
    expect(liveBoatsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it("treats empty values as not given", () => {
    expect(liveBoatsQuerySchema.parse({ region: "", guests: "", page: "", pageSize: "" })).toEqual({
      page: 1,
      pageSize: 20,
    });
  });

  it("refuses an unknown region, naming the ones there are", () => {
    expect(errors({ region: "narnia" })).toEqual({
      region: ["Pick a region: miami, chicago, connecticut, greece."],
    });
  });

  it("refuses guests that aren't a whole number from 1", () => {
    expect(errors({ guests: "abc" })?.guests).toEqual(["Guests has to be a number."]);
    expect(errors({ guests: "0" })?.guests).toEqual(["Guests has to be at least 1."]);
    expect(errors({ guests: "2.5" })?.guests).toEqual(["Guests has to be a whole number."]);
  });

  it("keeps pages in range", () => {
    expect(errors({ page: "0" })?.page).toEqual(["Pages start at 1."]);
    expect(errors({ pageSize: "51" })?.pageSize).toEqual(["Ask for 50 boats a page at most."]);
  });
});
