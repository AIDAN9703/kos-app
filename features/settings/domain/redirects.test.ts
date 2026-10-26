import { describe, expect, it } from "vitest";
import { withSearchParams } from "./redirects";

describe("withSearchParams", () => {
  it("carries the old link's query string to the new path", () => {
    expect(withSearchParams("/admin/settings/add-ons", { search: "kayak", page: "2" })).toBe(
      "/admin/settings/add-ons?search=kayak&page=2"
    );
  });

  it("keeps repeated keys, drops missing ones, and adds no ? for none", () => {
    expect(withSearchParams("/a", { tag: ["x", "y"], gone: undefined })).toBe("/a?tag=x&tag=y");
    expect(withSearchParams("/a", {})).toBe("/a");
  });

  it("encodes what it carries", () => {
    expect(withSearchParams("/a", { search: "a&b c" })).toBe("/a?search=a%26b+c");
  });
});
