import { describe, expect, it } from "vitest";
import { splitNews } from "./split-news";

const post = (id: string, isFeatured: boolean) => ({ id, isFeatured });

describe("splitNews", () => {
  it("puts the newest featured post on top and loses none of the others", () => {
    const posts = [post("a", false), post("b", true), post("c", true), post("d", false)];
    const { featuredPost, regularPosts } = splitNews(posts);
    expect(featuredPost?.id).toBe("b");
    expect(regularPosts.map((p) => p.id)).toEqual(["a", "c", "d"]);
  });

  it("shows them all below when none is featured", () => {
    const posts = [post("a", false), post("b", false)];
    expect(splitNews(posts)).toEqual({ featuredPost: undefined, regularPosts: posts });
  });
});
