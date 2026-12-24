import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PostStatus } from "@/features/marketing/domain/social-posts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/features/marketing/social-posts.actions", () => ({}));

const { PostActions } = await import("./PostActions");

describe("over a post's fields", () => {
  it("can't mark one as published that Buffer has, and can always take the mark back", () => {
    const isLocked = (status: PostStatus, held: boolean) => {
      const html = renderToStaticMarkup(
        <PostActions
          post={{ id: "p1", title: "Sunset photo" } as never}
          status={status}
          held={held}
          onMarked={() => {}}
          onDeleted={() => {}}
        />
      );
      const [, attributes] = /<button([^>]*)>Mark as (?:not )?published</.exec(html) ?? [];
      return attributes.includes('disabled=""');
    };
    expect(isLocked("PLANNED", false)).toBe(false);
    expect(isLocked("SCHEDULED", true)).toBe(true);
    expect(isLocked("PUBLISHED", true)).toBe(false);
  });
});
