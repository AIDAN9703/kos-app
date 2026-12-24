import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VOICE } from "@/features/marketing/domain/brand";
import type { Idea, IdeaRun, StudioPage } from "@/features/marketing/studio.types";
import type { EmailIdea, PostIdea } from "@/features/marketing/studio.validation";
import { SegmentedPills } from "@/shared/admin/filters";
import type { Button as RealButton } from "@/shared/components/ui/button";
import { Textarea } from "@/shared/components/ui/textarea";

// The state of the component a test calls itself (see `using`); null leaves React's own.
const own = vi.hoisted(() => ({ state: null as unknown[] | null, at: 0 }));
vi.mock("react", async (original) => {
  const real = await original<typeof import("react")>();
  const kept = (first: unknown) => {
    const state = own.state!;
    const at = own.at++;
    if (!(at in state)) state[at] = first;
    return [
      state[at],
      (next: unknown) => (state[at] = next instanceof Function ? next(state[at]) : next),
    ];
  };
  return {
    ...real,
    useState: (first: unknown) => (own.state ? kept : real.useState)(first),
    useRef: (first: unknown) => (own.state ? kept({ current: first })[0] : real.useRef(first)),
  };
});

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/marketing/ideas",
  useRouter: () => ({ push, refresh }),
}));
// It reads the browser's clock with a hook of React's own, which a component called by a test hasn't.
vi.mock("@/features/admin/hooks/useNow", () => ({ useNow: (from: Date) => from }));
vi.mock("@/features/marketing/marketing.actions", () => ({}));
vi.mock("@/features/marketing/social-posts.actions", () => ({}));
vi.mock("@/features/marketing/studio.actions", () => ({
  createCampaignFromIdea: vi.fn(),
  deleteIdea: vi.fn(),
  planIdeas: vi.fn(),
  saveBrandVoice: vi.fn(),
  saveIdea: vi.fn(),
  undoPlan: vi.fn(),
}));
const dismiss = vi.fn();
const toast = vi.fn((_said: { title: string; description?: ReactNode }) => ({ dismiss }));
vi.mock("@/shared/lib/hooks/use-toast", () => ({ toast, useToast: () => ({ toast }) }));

// The buttons as they are, and what a press of each one does.
const buttons: ComponentProps<typeof RealButton>[] = [];
vi.mock("@/shared/components/ui/button", async (original) => {
  const real = await original<{ Button: typeof RealButton }>();
  return {
    ...real,
    Button: (props: ComponentProps<typeof RealButton>) => {
      buttons.push(props);
      return <real.Button {...props} />;
    },
  };
});

// The real one is drawn in a portal, which a string render leaves out.
vi.mock("@/shared/components/ui/dialog", () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
      open ? <div>{children}</div> : null,
    DialogContent: Part,
    DialogDescription: Part,
    DialogFooter: Part,
    DialogHeader: Part,
    DialogTitle: Part,
  };
});

const { createCampaignFromIdea, planIdeas, saveIdea, undoPlan } = await import(
  "@/features/marketing/studio.actions"
);
const { DayAgenda } = await import("../suite/DayDialog");
const { StartCampaign } = await import("../suite/StartCampaign");
const { askStudio } = await import("./ask-studio");
const { briefFrom, briefToSend } = await import("./brief");
const { BriefForm } = await import("./BriefForm");
const { GenerateCaption } = await import("./GenerateCaption");
const { IdeaCard } = await import("./IdeaCard");
const { IdeaStudio } = await import("./IdeaStudio");
const { ReviseDialog } = await import("./ReviseDialog");
const { toPlan, withChange, withoutIdea, withoutPosts, withPosts, withRevised, withRun } =
  await import("./studio-ideas");
const { bodyWords, keyDateDays, postFacts, runWords } = await import("./studio-words");

const NOW = new Date("2026-12-24T17:00:00Z");

const POST: PostIdea = {
  kind: "POST",
  title: "Golden hour at anchor",
  format: "REEL",
  channels: ["INSTAGRAM", "TIKTOK"],
  day: "2027-01-07",
  minutes: 1080,
  caption: "The light turns at 5:40.",
  visual: "Open on the anchor going down.",
  boatId: "b1",
  boatName: "Sea Ray 45",
  imageUrl: null,
  offerCode: null,
};
const { kind: _, ...KEPT_POST } = POST;
const EMAIL: EmailIdea = {
  kind: "EMAIL",
  title: "Presidents' Day on the water",
  angle: "For groups with the Monday off.",
  subject: "Monday off? The bay is quiet.",
  previewText: "Four hours, one captain.",
  heading: "A long weekend at anchor",
  body: "Hi {{first_name}},\n\nThe **Sea Ray 45** has room for twelve.",
  buttonLabel: null,
  day: "2027-02-02",
  sms: "Spend the Monday on the bay.",
  boatId: "b1",
  boatName: "Sea Ray 45",
  imageUrl: null,
  offerId: "o1",
  offerCode: "HOLIDAY",
  posts: [KEPT_POST, KEPT_POST],
};

const idea = (id: string, content: PostIdea | EmailIdea = POST, i: Partial<Idea> = {}): Idea => ({
  id,
  content,
  warnings: [],
  savedAt: null,
  createdAt: NOW,
  campaignId: null,
  post: null,
  ...i,
});
const run = (runId: string, ideas: Idea[], topic = "Sunset cruises"): IdeaRun => ({
  runId,
  topic,
  createdAt: NOW,
  ideas,
});
const page = (p: Partial<StudioPage> = {}): StudioPage => ({
  ready: true,
  boats: [{ id: "b1", name: "Sea Ray 45", lengthFt: 45, capacity: 12, imageUrl: null }],
  offers: [
    {
      id: "o1",
      code: "HOLIDAY",
      gives: "10% off",
      openTo: "ANYONE",
      startsAt: NOW,
      endsAt: null,
      booked: 0,
    },
  ],
  keyDates: [
    { key: "presidents-2027", name: "Presidents' Day", from: "2027-02-15", to: "2027-02-15" },
    { key: "boat-show-2027", name: "Boat Show", from: "2027-02-10", to: "2027-02-14" },
  ],
  voice: DEFAULT_VOICE,
  voiceSaved: false,
  sms: false,
  recent: [],
  saved: [],
  ...p,
});

const html = (element: ReactElement) => renderToStaticMarkup(element);
/** What someone reads, a space between two parts. */
const words = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ")
    .trim();
/** The gold buttons on a screen: one, or none (UI-GUIDE). */
const gold = (markup: string) =>
  markup.match(/<(a|button)[^>]*\bbg-primary(?![-/])[^>]*>[^<]*/g) ?? [];
const studio = (p: Partial<StudioPage> = {}) =>
  html(<IdeaStudio page={page(p)} start={briefFrom({}, page(p), NOW)} readAt={NOW} />);

const text = (node: ReactNode): string => words(html(<>{node}</>));
const buttonOf = (label: string) =>
  buttons.findLast((b) => !b.asChild && text(b.children).startsWith(label));
/** Presses the last button drawn that starts with these words. */
function press(label: string) {
  const button = buttonOf(label);
  if (!button?.onClick) throw new Error(`No ${label} button`);
  button.onClick({} as never);
}

/** What the studio's route answers. */
const answer = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status }))
  );

/** Calls a component itself, so that the next draw has what the presses since have changed. */
function using<P>(component: (props: P) => ReactNode) {
  const state: unknown[] = [];
  return (props: P) => {
    Object.assign(own, { state, at: 0 });
    let tree: ReactNode;
    try {
      tree = component(props);
    } finally {
      own.state = null;
    }
    buttons.length = 0;
    return { tree, said: text(tree) };
  };
}
type AnyElement = ReactElement<Record<string, never>>;
/** The first element drawn that is like this. */
function find(node: ReactNode, like: (element: AnyElement) => boolean): AnyElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = find(child, like);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<Record<string, never>>(node)) return null;
  // `side` is a GlassColumns's other column.
  return like(node) ? node : find([node.props.side, node.props.children], like);
}
/** Its props, to press or type in. */
function propsOf(tree: ReactNode, type: unknown): Record<string, (...args: unknown[]) => unknown> {
  const found = find(tree, (element) => element.type === type);
  if (!found) throw new Error("Not drawn");
  return found.props;
}

// flushSync and the focus need a page; the string render has none.
vi.mock("react-dom", async (original) => ({
  ...(await original<object>()),
  flushSync: (change: () => void) => change(),
}));

beforeEach(() => {
  buttons.length = 0;
  vi.clearAllMocks();
  vi.stubGlobal("document", { getElementById: () => null, activeElement: null, body: {} });
});
afterEach(() => vi.unstubAllGlobals());

describe("Idea Studio", () => {
  it("opens empty, with the brief in its order and one gold button", () => {
    const markup = studio();
    const said = words(markup);
    expect(said).toContain("No ideas yet");
    const labels = ["Content type", "Brief", "Channels", "Theme", "Boat", "Promo code", "Key date"];
    const at = labels.map((label) => markup.indexOf(`>${label}<`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(said).toContain("Leave out customer names and contact details.");
    expect(said).toContain("Brand voice: Default");
    expect(gold(markup)).toHaveLength(1);
    expect(gold(markup)[0]).toContain("Generate ideas");
  });

  it("says when it isn't set up, and can't be pressed then", () => {
    expect(words(studio({ ready: false }))).toContain("Idea Studio isn't set up yet.");
    expect(buttons.find((b) => b.type === "submit")?.disabled).toBe(true);
    buttons.length = 0;
    expect(words(studio())).not.toContain("isn't set up");
    expect(buttons.find((b) => b.type === "submit")?.disabled).toBe(false);
  });

  it("opens the newest run, and has the ones before it a press away", () => {
    const said = words(
      studio({
        recent: [
          run("r2", [idea("i2", { ...POST, title: "Newest idea" })]),
          run("r1", [idea("i1", { ...POST, title: "Earlier idea" })], "Birthdays"),
        ],
      })
    );
    expect(said).toContain("Today, 12:00 PM · Sunset cruises");
    expect(said).toContain("Newest idea");
    expect(said).toContain("Birthdays 1 idea");
    expect(said).not.toContain("Earlier idea");
  });

  it("has a post's caption, visual direction and what to check on its card", () => {
    const warning = "Replace the placeholder [add the marina].";
    const said = words(
      studio({ recent: [run("r1", [idea("i1", POST, { warnings: [warning] })])] })
    );
    expect(said).toContain("Reel · Instagram, TikTok · Thu, Jan 7, 2027, 6:00 PM ET · Sea Ray 45");
    expect(said).toContain("Copy caption");
    expect(said).toContain("Visual direction Open on the anchor going down.");
    expect(said).toContain(warning);
    expect(said).toContain("Add to calendar");
  });

  it("keeps an email's card short until Show email", () => {
    const said = words(studio({ sms: true, recent: [run("r1", [idea("i1", EMAIL)])] }));
    expect(said).toContain("Subject line Monday off? The bay is quiet.");
    expect(said).toContain("Hi there, The Sea Ray 45 has room for twelve.");
    expect(said).toContain("Show email");
    expect(said).not.toContain(EMAIL.previewText);
    expect(said).not.toContain(EMAIL.sms);
    expect(said).not.toContain(KEPT_POST.caption);
  });

  it("links to what an idea became, and doesn't make it twice", () => {
    const markup = studio({
      recent: [
        run("r1", [
          idea("i1", POST, { post: { id: "p1", month: "2027-01" } }),
          idea("i2", EMAIL, { campaignId: "c1" }),
        ]),
      ],
    });
    expect(markup).toContain('href="/admin/marketing/calendar?month=2027-01"');
    expect(markup).toContain('href="/admin/marketing/campaigns/c1"');
    expect(words(markup)).not.toContain("Add to calendar");
    expect(words(markup)).not.toContain("Create campaign");
  });

  it("offers Add all to calendar for two posts or more", () => {
    const one = [
      run("r1", [idea("i1"), idea("i2", POST, { post: { id: "p", month: "2027-01" } })]),
    ];
    expect(words(studio({ recent: one }))).not.toContain("Add all to calendar");
    expect(words(studio({ recent: [run("r1", [idea("i1"), idea("i2")])] }))).toContain(
      "Add all to calendar"
    );
  });

  it("adds them all, and takes back exactly those posts on Undo", async () => {
    vi.mocked(planIdeas).mockResolvedValue({
      success: true,
      data: {
        posts: [
          { id: "p1", month: "2027-01" },
          { id: "p2", month: "2027-02" },
        ],
      },
    });
    vi.mocked(undoPlan).mockResolvedValue({ success: true });
    studio({ recent: [run("r1", [idea("i1"), idea("i2")])] });
    press("Add all to calendar");
    await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    expect(planIdeas).toHaveBeenCalledWith(["i1", "i2"]);
    const [said] = toast.mock.calls[0];
    expect(said.title).toBe("2 posts added to the calendar");
    expect(html(<>{said.description}</>)).toContain(
      'href="/admin/marketing/calendar?month=2027-01"'
    );
    // Twice, as a double click does: the second would find the posts gone.
    press("Undo");
    press("Undo");
    expect(dismiss).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(2));
    expect(undoPlan).toHaveBeenCalledExactlyOnceWith(["p1", "p2"]);
  });

  it("opens the campaign it made, and says why when it couldn't", async () => {
    studio({ recent: [run("r1", [idea("i2", EMAIL)])] });
    vi.mocked(createCampaignFromIdea).mockResolvedValueOnce({
      success: true,
      data: { campaignId: "c9" },
    });
    press("Create campaign");
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/admin/marketing/campaigns/c9"));
    vi.mocked(createCampaignFromIdea).mockResolvedValueOnce({
      success: false,
      error: "This offer has ended.",
    });
    push.mockClear();
    press("Create campaign");
    await vi.waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(
        expect.objectContaining({
          title: "Campaign not created",
          description: "This offer has ended.",
        })
      )
    );
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Idea Studio in use", () => {
  const start = briefFrom({}, page(), NOW);
  const titled = (id: string, title: string, i: Partial<Idea> = {}) =>
    idea(id, { ...POST, title }, i);
  const keyed = (tree: ReactNode, key: string) => find(tree, (element) => element.key === key);
  it("keeps the ideas on screen when new ones arrive, with what's open on them", async () => {
    const draw = using(IdeaStudio);
    const props = { page: page({ recent: [run("r1", [idea("i1")])] }), start, readAt: NOW };
    const { tree } = draw(props);
    const before = keyed(tree, "r1")!;
    const drawRun = using(before.type as (props: unknown) => ReactNode);
    expect(drawRun(before.props).said).toContain(POST.title);

    answer({ ok: true, run: run("r2", [idea("i2")]) });
    await propsOf(tree, BriefForm).onGenerate(start);
    // The same component under the same key, so React keeps it, and it's still open.
    const after = keyed(draw(props).tree, "r1")!;
    expect(after.type).toBe(before.type);
    expect(after.props.newest).toBe(false);
    expect(drawRun(after.props).said).toContain(POST.title);
  });

  it("keeps them too in a run that became the newest when the one above it was deleted", () => {
    const Run = keyed(
      using(IdeaStudio)({ page: page({ recent: [run("r1", [idea("i1")])] }), start, readAt: NOW })
        .tree,
      "r1"
    )!;
    const drawRun = using(Run.type as (props: unknown) => ReactNode);
    expect(drawRun({ ...Run.props, newest: false }).said).not.toContain(POST.title);
    drawRun({ ...Run.props, newest: true });
    expect(drawRun({ ...Run.props, newest: false }).said).toContain(POST.title);
  });

  it("stays in Saved with a used idea's revision, and knows which are nowhere else", () => {
    const mine = titled("i1", "Mine", { savedAt: NOW });
    const older = titled("i9", "Older", { savedAt: NOW, post: { id: "p1", month: "2027-01" } });
    const draw = using(IdeaStudio);
    const props = {
      page: page({ recent: [run("r1", [mine])], saved: [mine, older] }),
      start,
      readAt: NOW,
    };
    propsOf(draw(props).tree, SegmentedPills).onChange("SAVED");
    const { tree } = draw(props);
    expect(keyed(tree, "i1")?.props.onlySaved).toBe(false);
    expect(keyed(tree, "i9")?.props.onlySaved).toBe(true);
    (keyed(tree, "i9")!.props.onRevised as (idea: Idea) => void)(
      titled("i10", "Shorter", { savedAt: NOW })
    );
    expect(draw(props).said).toMatch(/Shorter.*Mine.*Older/);
  });

  it("locks each idea being added until its own press is done", async () => {
    const added = [Promise.withResolvers<never>(), Promise.withResolvers<never>()];
    for (const { promise } of added) vi.mocked(planIdeas).mockReturnValueOnce(promise);
    const recent = [run("r1", [titled("i1", "One"), titled("i2", "Two"), titled("i3", "Three")])];
    const draw = using(IdeaStudio);
    const props = { page: page({ recent }), start, readAt: NOW };
    const locked = () => {
      draw(props);
      return buttons.filter((b) => b.disabled).map((b) => text(b.children));
    };
    expect(locked()).toEqual([]);
    press("Add to calendar : One");
    expect(locked()).toEqual(["Add all to calendar", "Adding… : One"]);
    press("Add to calendar : Two");
    expect(locked()).toEqual(["Add all to calendar", "Adding… : One", "Adding… : Two"]);
    added[0].resolve({ success: true, data: { posts: [{ id: "p1", month: "2027-01" }] } } as never);
    await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    expect(locked()).toEqual(["Add all to calendar", "Adding… : Two"]);
  });

  it("puts the keyboard on an idea just added, unless someone has moved on", async () => {
    const focus = vi.fn();
    const dom = { getElementById: () => ({ focus }), body: {} };
    vi.mocked(planIdeas).mockResolvedValue({
      success: true,
      data: { posts: [{ id: "p1", month: "2027-01" }] },
    });
    const add = async () => {
      toast.mockClear();
      studio({ recent: [run("r1", [idea("i1")])] });
      press("Add to calendar");
      await vi.waitFor(() => expect(toast).toHaveBeenCalledOnce());
    };
    vi.stubGlobal("document", { ...dom, activeElement: {} });
    await add();
    expect(focus).not.toHaveBeenCalled();
    vi.stubGlobal("document", { ...dom, activeElement: dom.body });
    await add();
    expect(focus).toHaveBeenCalledOnce();
  });

  it("asks before an idea that's only in Saved is taken off it", async () => {
    const onChange = vi.fn();
    const card = {
      idea: idea("i1", POST, { savedAt: NOW }),
      facts: "",
      used: null,
      action: null,
      children: null,
      onChange,
      onRevised: vi.fn(),
      onRemoved: vi.fn(),
    };
    vi.mocked(saveIdea).mockResolvedValue({ success: true, data: null });
    const draw = using(IdeaCard);
    draw({ ...card, onlySaved: true });
    press("Saved");
    expect(saveIdea).not.toHaveBeenCalled();
    expect(draw({ ...card, onlySaved: true }).said).toContain(
      "Remove from Saved? This idea will be removed for the whole team."
    );
    press("Remove");
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith({ savedAt: null }));
    expect(saveIdea).toHaveBeenCalledExactlyOnceWith("i1", false);

    // In the viewer's Recent it's still there after, so nothing is asked.
    using(IdeaCard)({ ...card, onlySaved: false });
    press("Saved");
    expect(saveIdea).toHaveBeenCalledTimes(2);
  });

  it("generates again after the offer picked has ended", async () => {
    const ended = "This offer is no longer active. Select another.";
    const offerId = "0b9f3a52-6a51-4c8e-9d2b-3f1a7c5e8d10";
    const [offer] = page().offers;
    const onGenerate = vi.fn().mockResolvedValue(null);
    onGenerate.mockResolvedValueOnce({ message: ended, fieldErrors: { offerId: [ended] } });
    const form = { writing: false, now: NOW, onGenerate, onEditVoice: vi.fn() };
    const before = {
      ...form,
      start: { ...start, offerId },
      page: page({ offers: [{ ...offer, id: offerId }] }),
    };
    const after = { ...before, page: page({ offers: [] }) };
    const draw = using(BriefForm);
    const submit = (tree: ReactNode) => propsOf(tree, "form").onSubmit({ preventDefault() {} });
    submit(draw(before).tree);
    await vi.waitFor(() => expect(draw(after).said).toContain(ended));
    submit(draw(after).tree);
    expect(onGenerate.mock.calls.map(([brief]) => brief.offerId)).toEqual([offerId, null]);
    expect(draw(after).said).not.toContain(ended);
  });
});

describe("revising an idea", () => {
  const onRevised = vi.fn();
  const onClose = vi.fn();
  const revised = idea("i1", { ...POST, title: "Shorter" });

  /** Types the changes and presses Revise idea; its answer comes when the test gives it. */
  function revise() {
    const route = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", () => route.promise);
    const draw = using(ReviseDialog);
    const props = { idea: idea("i1"), onRevised, onClose };
    propsOf(draw(props).tree, Textarea).onChange({ target: { value: "Shorter" } });
    draw(props);
    press("Revise idea");
    draw(props);
    return (body: unknown) => route.resolve(new Response(JSON.stringify(body)));
  }

  it("closes with its answer", async () => {
    revise()({ ok: true, idea: revised });
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onRevised).toHaveBeenCalledWith(revised);
    expect(toast).not.toHaveBeenCalled();
  });

  it("can be closed while it's written, and the answer is said in a toast", async () => {
    const give = revise();
    expect(buttonOf("Cancel")).toBeUndefined();
    press("Close");
    expect(onClose).toHaveBeenCalledOnce();
    give({ ok: true, idea: revised });
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Idea revised" }));
    expect(onRevised).toHaveBeenCalledWith(revised);
    // Another one may be open by now.
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says in a toast too that it couldn't", async () => {
    const give = revise();
    press("Close");
    give({ ok: false, message: "Today's limit has been reached." });
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Idea not revised",
          description: "Today's limit has been reached.",
        })
      )
    );
    expect(onRevised).not.toHaveBeenCalled();
  });
});

describe("what the brief opens with", () => {
  it("is Instagram posts about anything", () => {
    expect(briefFrom({}, page(), NOW)).toEqual({
      kind: "POST",
      about: "",
      theme: null,
      boatId: null,
      offerId: null,
      keyDate: null,
      channels: ["INSTAGRAM"],
    });
  });

  it("is the calendar's day, with the key date it falls on", () => {
    expect(briefFrom({ date: "2027-02-12" }, page(), NOW)).toMatchObject({
      about: "For Fri, Feb 12, 2027",
      keyDate: "boat-show-2027",
    });
    expect(briefFrom({ date: "2027-02-20" }, page(), NOW).keyDate).toBeNull();
  });

  it("is New campaign's email and offer", () => {
    const brief = briefFrom({ kind: "EMAIL", offer: "o1" }, page(), NOW);
    expect(brief).toMatchObject({ kind: "EMAIL", offerId: "o1" });
    expect(briefToSend(brief, page())).toMatchObject({ channels: [], offerId: "o1" });
  });

  it("is sent without what has left the page since", () => {
    const picked = { boatId: "b1", offerId: "o1", keyDate: "boat-show-2027" };
    const brief = { ...briefFrom({}, page(), NOW), ...picked };
    expect(briefToSend(brief, page())).toEqual(brief);
    expect(briefToSend(brief, page({ boats: [], offers: [], keyDates: [] }))).toMatchObject({
      boatId: null,
      offerId: null,
      keyDate: null,
    });
  });

  it("leaves out a day that has passed and what it doesn't know", () => {
    const query = { date: "2026-12-23", kind: "STORY", offer: "gone" };
    expect(briefFrom(query, page(), NOW)).toEqual(briefFrom({}, page(), NOW));
    expect(briefFrom({ date: "tomorrow" }, page(), NOW).about).toBe("");
  });
});

describe("the ideas after an answer", () => {
  const saved = idea("i1", POST, { savedAt: NOW });
  const ideas = { recent: [run("r1", [idea("i1"), idea("i2"), idea("i3", EMAIL)])], saved: [] };

  it("have the new run first, and the last five", () => {
    const five = { recent: ["1", "2", "3", "4", "5"].map((id) => run(id, [])), saved: [] };
    expect(withRun(five, run("6", [])).recent.map((r) => r.runId)).toEqual([..."61234"]);
    // Read by the page meanwhile, it isn't there twice.
    expect(withRun(five, run("1", [])).recent).toHaveLength(5);
  });

  it("are in Saved once saved, and out of it after", () => {
    const after = withChange(ideas, "i1", { savedAt: NOW });
    expect(after.saved).toEqual([saved]);
    expect(after.recent[0].ideas[0].savedAt).toEqual(NOW);
    expect(withChange(after, "i1", { savedAt: null }).saved).toEqual([]);
  });

  it("have a used idea's revision beside it", () => {
    const [first] = ideas.recent[0].ideas;
    const ids = (all: typeof ideas) => all.recent[0].ideas.map((i) => i.id);
    expect(ids(withRevised(ideas, first, idea("i9")) as typeof ideas)).toEqual([
      "i9",
      "i1",
      "i2",
      "i3",
    ]);
    // Saved too, when the used one was.
    const revised = withRevised(ideas, first, idea("i9", POST, { savedAt: NOW }));
    expect(revised.saved.map((i) => i.id)).toEqual(["i9"]);
    const other = { ...POST, title: "Shorter" };
    const same = withRevised(ideas, first, idea("i1", other));
    expect(same.recent[0].ideas[0].content.title).toBe("Shorter");
    expect(same.recent[0].ideas).toHaveLength(3);
  });

  it("know their posts, until Undo", () => {
    const planned = withPosts(
      ideas,
      ["i1", "i2"],
      [
        { id: "p1", month: "2027-01" },
        { id: "p2", month: "2027-02" },
      ]
    );
    expect(planned.recent[0].ideas.map((i) => i.post?.month)).toEqual([
      "2027-01",
      "2027-02",
      undefined,
    ]);
    expect(toPlan(ideas).map((i) => i.id)).toEqual(["i1", "i2"]);
    expect(toPlan(planned)).toEqual([]);
    expect(withoutPosts(planned, ["p1", "p2"])).toEqual(ideas);
  });

  it("lose a run with its last idea", () => {
    const one = { recent: [run("r1", [saved])], saved: [saved] };
    expect(withoutIdea(one, "i1")).toEqual({ recent: [], saved: [] });
  });
});

describe("asking for ideas", () => {
  const brief = briefFrom({}, page(), NOW);

  it("brings the dates back as dates", async () => {
    answer({ ok: true, run: run("r1", [idea("i1", POST, { savedAt: NOW })]) });
    expect(await askStudio({ brief })).toEqual({
      ok: true,
      run: run("r1", [idea("i1", POST, { savedAt: NOW })]),
    });
  });

  it("passes a refusal on as it is", async () => {
    const refusal = { ok: false, message: "Today's limit has been reached." };
    answer(refusal);
    expect(await askStudio({ brief })).toEqual(refusal);
  });

  it("has a sentence for no answer, a session that ended and no access", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await askStudio({ brief })).toEqual({
      ok: false,
      message: "Couldn't reach the server. Try again.",
    });
    answer({}, 401);
    expect(await askStudio({ brief })).toMatchObject({
      message: "Your session has ended. Sign in again.",
    });
    answer({}, 403);
    expect(await askStudio({ brief })).toMatchObject({
      message: "Your access level doesn't include Idea Studio.",
    });
  });

  it("puts a caption in an empty field, and leaves a written one alone", async () => {
    answer({ ok: true, caption: "The light turns at 5:40.", warnings: [] });
    const onCaption = vi.fn();
    const button = (hasCaption: boolean) =>
      html(
        <GenerateCaption
          input={{ channels: ["INSTAGRAM"] } as never}
          hasCaption={hasCaption}
          onCaption={onCaption}
          onRefused={vi.fn()}
          onWriting={vi.fn()}
        />
      );
    button(true);
    press("Generate");
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await new Promise((done) => setTimeout(done));
    expect(onCaption).not.toHaveBeenCalled();
    button(false);
    press("Generate");
    await vi.waitFor(() => expect(onCaption).toHaveBeenCalledWith("The light turns at 5:40.", []));
  });
});

describe("its words", () => {
  it("say when, for a post, a run and a key date", () => {
    expect(postFacts({ ...POST, minutes: null }, NOW)).toBe(
      "Reel · Instagram, TikTok · Thu, Jan 7, 2027"
    );
    expect(postFacts({ ...POST, day: null, minutes: null }, NOW)).toBe("Reel · Instagram, TikTok");
    const at = (iso: string, topic = "") => runWords({ createdAt: new Date(iso), topic }, NOW);
    // Midnight is the team's, not the server's.
    expect(at("2026-12-24T04:30:00Z", "Birthdays")).toBe("Yesterday, 11:30 PM · Birthdays");
    expect(at("2026-12-24T14:15:00Z")).toBe("Today, 9:15 AM");
    expect(keyDateDays({ from: "2027-02-10", to: "2027-02-14" }, NOW)).toBe("Feb 10–14");
    expect(keyDateDays({ from: "2027-04-30", to: "2027-05-02" }, NOW)).toBe("Apr 30–May 2");
  });

  it("show an email's body without its marks", () => {
    expect(bodyWords("Hi {{ first_name }}, the **Sea Ray** is **ready**.")).toBe(
      "Hi there, the Sea Ray is ready."
    );
  });
});

describe("the ways in", () => {
  it("are a tile in New campaign, for its day and offer", () => {
    const start = (p: { day?: string; offerId?: string }) =>
      html(
        <StartCampaign
          day={null}
          offerId={null}
          holidayOfferId={null}
          sent={[]}
          problem={null}
          now={NOW}
          {...p}
        />
      );
    expect(start({})).toContain('href="/admin/marketing/ideas?kind=EMAIL"');
    expect(start({ day: "2027-01-05", offerId: "o1" })).toContain(
      'href="/admin/marketing/ideas?kind=EMAIL&amp;date=2027-01-05&amp;offer=o1"'
    );
  });

  it("are Generate ideas on a day of the calendar that hasn't passed", () => {
    const day = (on: string) =>
      html(
        <DayAgenda
          calendar={{ month: "2026-12", campaigns: [], posts: [], offers: [] }}
          day={on}
          today="2026-12-24"
          now={NOW}
          onReschedule={() => {}}
          onEditPost={() => {}}
          onNewPost={() => {}}
        />
      );
    expect(day("2026-12-24")).toContain('href="/admin/marketing/ideas?date=2026-12-24"');
    expect(day("2026-12-23")).not.toContain("Generate ideas");
  });
});
