import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { blogPosts } from "@/database/schema";
import { blogService } from "@/features/blog/blog.service";
import { publishDuePostsFlow } from "@/features/blog/publish-due-posts.flow";
import { unique } from "./setup";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

/** The tick's publish-news step: a scheduled post goes up when its time comes, and not before. */

// Long before anything on the branch, so the runs below touch only these posts.
const NOW = new Date("2001-03-01T15:00:00Z");
const made: string[] = [];

async function post(status: "SCHEDULED" | "DRAFT", scheduledFor: Date): Promise<string> {
  const { id } = await blogService.createPost({
    title: "Test post",
    slug: unique("test-post").toLowerCase(),
    excerpt: "Test",
    content: "Test",
    status,
    category: "EVENTS",
    author: "Test",
    isFeatured: false,
    scheduledFor,
  });
  made.push(id);
  return id;
}

const read = async (id: string) =>
  (await db.select().from(blogPosts).where(eq(blogPosts.id, id)))[0];

afterAll(async () => {
  if (made.length > 0) await db.delete(blogPosts).where(inArray(blogPosts.id, made));
});

describe("scheduled news posts", () => {
  it("go up once their time has come, dated then; later ones and drafts stay", async () => {
    const due = new Date("2001-03-01T14:50:00Z");
    const later = new Date("2001-03-01T15:10:00Z");
    const [ready, waiting, draft] = [
      await post("SCHEDULED", due),
      await post("SCHEDULED", later),
      await post("DRAFT", due),
    ];

    expect(await publishDuePostsFlow(NOW)).toEqual({ ok: true, counts: { published: 1 } });
    expect(await read(ready)).toMatchObject({ status: "PUBLISHED", publishedAt: due });
    expect(await read(waiting)).toMatchObject({ status: "SCHEDULED", publishedAt: null });
    expect(await read(draft)).toMatchObject({ status: "DRAFT", publishedAt: null });

    expect(await publishDuePostsFlow(NOW)).toEqual({ ok: true, counts: { published: 0 } });
  });
});
