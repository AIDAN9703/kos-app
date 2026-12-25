import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getPostById: vi.fn(), updatePost: vi.fn() }));
vi.mock("@/shared/lib/utils/auth-utils", () => ({ assertCan: vi.fn() }));
vi.mock("./blog.service", () => ({ blogService: m }));

const { updatePost } = await import("./blog.data");

const ID = "5b0f3a2e-8f9c-4d1a-9a57-000000000001";
const form = (scheduledFor: Date) => ({
  title: "Winter in Miami",
  slug: "winter-in-miami",
  excerpt: "Test",
  content: "Test",
  status: "SCHEDULED" as const,
  category: "EVENTS" as const,
  author: "Test",
  isFeatured: false,
  scheduledFor,
});
const saved = () => m.updatePost.mock.calls[0][1].status;

beforeEach(() => vi.clearAllMocks());

describe("saving a post from a form opened while it was scheduled", () => {
  it("leaves it up when it went live meanwhile", async () => {
    m.getPostById.mockResolvedValue({ status: "PUBLISHED", publishedAt: new Date("2026-12-01") });
    await updatePost(ID, form(new Date("2026-12-01T15:00:00Z")));
    expect(saved()).toBe("PUBLISHED");
  });

  it("schedules a live post again for a time ahead, and keeps one that hasn't gone up", async () => {
    m.getPostById.mockResolvedValue({ status: "PUBLISHED", publishedAt: new Date("2026-12-01") });
    await updatePost(ID, form(new Date(Date.now() + 86_400_000)));
    expect(saved()).toBe("SCHEDULED");

    m.updatePost.mockClear();
    m.getPostById.mockResolvedValue({ status: "SCHEDULED", publishedAt: null });
    await updatePost(ID, form(new Date("2026-12-01T15:00:00Z")));
    expect(saved()).toBe("SCHEDULED");
  });
});
