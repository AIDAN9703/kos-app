import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SocialPost } from "@/features/marketing/marketing.types";
import type { BufferAccount, SocialShare } from "@/features/marketing/social-shares.types";
import type { SocialShareStatus } from "@/shared/domain/values";

/** What Buffer answered when the dialog asked for the accounts, and how it asks. */
const query = vi.hoisted(() => ({
  data: undefined as unknown,
  error: null as Error | null,
  isFetching: false,
}));
const asked = vi.hoisted(() => ({ queryFn: async (): Promise<unknown> => null }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryFn }: typeof asked) => {
    asked.queryFn = queryFn;
    return { ...query, refetch: () => {} };
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
const loadBufferAccounts = vi.hoisted(() => vi.fn());
vi.mock("@/features/marketing/social-shares.actions", () => ({ loadBufferAccounts }));
// The real one is drawn in a portal, which a string render leaves out.
vi.mock("@/shared/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Dialog: Part,
    DialogContent: Part,
    DialogDescription: Part,
    DialogFooter: Part,
    DialogHeader: Part,
    DialogTitle: Part,
  };
});

const { BufferShare, doneWords, movedWords } = await import("./BufferShare");
const { BufferDialog } = await import("./BufferDialog");

const POST: SocialPost = {
  id: "p1",
  title: "Internal title",
  channels: ["INSTAGRAM", "FACEBOOK"],
  day: "2026-12-30",
  minutes: 18 * 60,
  format: "PHOTO",
  visual: "",
  caption: "Golden hour",
  imageUrl: "https://ik.imagekit.io/example/bow.jpg",
  campaign: null,
  publishedAt: null,
  buffer: null,
};
const share = (over: Partial<SocialShare> = {}): SocialShare => ({
  id: `s-${over.channel ?? "INSTAGRAM"}`,
  postId: "p1",
  channel: "INSTAGRAM",
  status: "SCHEDULED",
  dueAt: new Date("2026-12-30T23:00:00Z"),
  error: null,
  ...over,
});
const account = (over: Partial<BufferAccount> = {}): BufferAccount => ({
  id: "ig-1",
  channel: "INSTAGRAM",
  name: "exampleyachts",
  problem: null,
  paused: false,
  ...over,
});
const facebook = account({ id: "fb-1", channel: "FACEBOOK", name: "Example Yachts" });

const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, inside]) => words(inside));

const section = (shares: SocialShare[] = [], post: Partial<SocialPost> = {}, edited = false) =>
  renderToStaticMarkup(
    <BufferShare post={{ ...POST, ...post }} shares={shares} edited={edited} onMoved={() => {}} />
  );

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-24T17:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("a post moved in Buffer", () => {
  const now = new Date("2026-12-24T17:00:00Z");
  const later = (iso: string, over: Partial<SocialShare> = {}) =>
    share({ dueAt: new Date(iso), ...over });

  it("says which day, and nothing for another time on the same day", () => {
    expect(movedWords([share()], [later("2027-01-05T15:07:00Z")], now)).toBe(
      "Instagram moved to Tue, Jan 5, 2027"
    );
    expect(movedWords([share()], [later("2026-12-31T01:00:00Z")], now)).toBeNull();
    expect(
      movedWords([share()], [later("2027-01-05T15:07:00Z", { status: "FAILED" })], now)
    ).toBeNull();
  });
});

describe("a post's Buffer section", () => {
  it("schedules a post that isn't in Buffer", () => {
    const html = section();
    expect(buttons(html)).toEqual(["Schedule in Buffer"]);
    expect(html).not.toContain("<ul");
    // The sheet's own button is its gold one, and this one never submits its form.
    expect(html).not.toMatch(/\bbg-primary\b/);
    expect(html).toContain('type="button"');
  });

  it.each<[SocialShareStatus, string]>([
    ["SENDING", "Sending"],
    ["SCHEDULED", "Scheduled"],
    ["NEEDS_APPROVAL", "Needs approval"],
    ["PUBLISHED", "Published"],
    ["FAILED", "Not published"],
    ["UNKNOWN", "Check Buffer"],
  ])("says %s as %s", (status, label) => {
    expect(words(section([share({ status })]))).toContain(label);
  });

  it("only checks one that's in Buffer on every channel", () => {
    const html = section([share(), share({ channel: "FACEBOOK", status: "UNKNOWN" })]);
    expect(buttons(html)).toEqual(["Check status"]);
    expect(words(html)).toContain("Instagram Wed, Dec 30, 6:00 PM ET Scheduled");
  });

  it("retries the channel that failed, and says why it did", () => {
    const failed = share({ channel: "FACEBOOK", status: "FAILED", error: "Token expired" });
    const html = section([share({ status: "PUBLISHED" }), failed]);
    expect(buttons(html)).toEqual(["Retry"]);
    expect(words(html)).toContain("Facebook Token expired Not published");
  });

  it("offers nothing for a published post, or one for YouTube alone", () => {
    expect(buttons(section([], { publishedAt: new Date() }))).toEqual([]);
    expect(buttons(section([], { channels: ["YOUTUBE"] }))).toEqual([]);
  });

  it("asks for the changes to be saved in place of its button only", () => {
    const failed = share({ status: "FAILED", error: "Token expired" });
    const lost = share({ channel: "FACEBOOK", status: "UNKNOWN" });
    const html = section([failed, lost], {}, true);
    expect(words(html)).toContain("Instagram Token expired Not published");
    expect(words(html)).toContain("Save your changes to schedule this post in Buffer.");
    expect(buttons(html)).toEqual(["Check status"]);
    expect(words(section([], { publishedAt: new Date() }, true))).toBe("");
  });

  it("says the post is scheduled only once Buffer said so", () => {
    expect(doneWords([share()])).toEqual({ title: "Post scheduled" });
    const facebook = (status: SocialShareStatus) => share({ channel: "FACEBOOK", status });
    expect(doneWords([share(), facebook("NEEDS_APPROVAL")]).title).toBe("Post sent for approval");
    for (const status of ["UNKNOWN", "SENDING"] as const) {
      expect(doneWords([share(), facebook(status)])).toEqual({
        title: "Not confirmed on Facebook",
        description: "Buffer didn't confirm this post.",
        variant: "destructive",
      });
    }
  });
});

describe("the confirmation", () => {
  const dialog = (accounts: BufferAccount[] | null, post: Partial<SocialPost> = {}) => {
    query.data = accounts ?? undefined;
    return renderToStaticMarkup(
      <BufferDialog
        post={{ ...POST, ...post }}
        toSend={["INSTAGRAM", "FACEBOOK"]}
        onDone={() => {}}
        onClose={() => {}}
      />
    );
  };
  beforeEach(() => {
    query.error = null;
    query.isFetching = false;
  });

  it("names each account, the time and what goes out", () => {
    const html = dialog([account(), facebook]);
    const said = words(html);
    expect(said).toContain("Instagram exampleyachts Facebook Example Yachts");
    expect(said).toContain("Publish time Wed, Dec 30, 6:00 PM ET");
    expect(said).toContain("Caption Golden hour");
    expect(html).toContain(POST.imageUrl);
    expect(said).not.toContain("Internal title");
    expect(buttons(html)).toEqual(["Cancel", "Schedule post"]);
  });

  it("has a choice between two accounts", () => {
    const html = dialog([account(), account({ id: "ig-2", name: "examplecharters" }), facebook]);
    expect(html).toContain('aria-label="Instagram account"');
    expect(buttons(html)).toContain("Schedule post");
  });

  it("says what's wrong in place of the button", () => {
    const html = dialog([account({ problem: "DISCONNECTED" }), facebook]);
    expect(words(html)).toContain("Reconnect Instagram in Buffer.");
    expect(buttons(html)).toEqual(["Cancel"]);
    expect(words(dialog([account(), facebook], { minutes: null }))).toContain("Select a time.");
  });

  it("says a paused queue, and what YouTube needs", () => {
    const said = words(
      dialog([account({ paused: true }), facebook], {
        channels: ["INSTAGRAM", "FACEBOOK", "YOUTUBE"],
      })
    );
    expect(said).toContain("exampleyachts Queue paused in Buffer");
    expect(said).toContain("YouTube needs a video. Publish it in YouTube.");
  });

  it("can't be confirmed until Buffer names the accounts", () => {
    query.isFetching = true;
    const loading = dialog(null);
    expect(loading).toContain("Loading account");
    expect(loading).toMatch(/<button[^>]*disabled=""[^>]*>Schedule post/);

    query.isFetching = false;
    query.error = new Error("Buffer isn't responding. Try again in a few minutes.");
    const failed = dialog(null);
    expect(words(failed)).toContain("Buffer isn't responding. Try again in a few minutes. · Retry");
    expect(failed).toMatch(/<button[^>]*disabled=""[^>]*>Schedule post/);
  });

  it("has words of its own for a connection that dropped", async () => {
    dialog(null);
    loadBufferAccounts.mockRejectedValue(new TypeError("Failed to fetch"));
    query.error = (await asked.queryFn().catch((error: unknown) => error)) as Error;
    expect(words(dialog(null))).toContain("Couldn't load the accounts · Retry");
  });
});
