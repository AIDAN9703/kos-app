"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useNow } from "@/features/admin/hooks/useNow";
import { planIdeas, undoPlan } from "@/features/marketing/studio.actions";
import type { Idea, IdeaRun, StudioPage } from "@/features/marketing/studio.types";
import type { BriefInput, IdeaKind } from "@/features/marketing/studio.validation";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassColumns } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { toast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { askStudio } from "./ask-studio";
import { BrandVoiceSheet } from "./BrandVoiceSheet";
import type { BriefForm as Brief } from "./brief";
import { BriefForm, type NotWritten } from "./BriefForm";
import { EmailIdeaCard } from "./EmailIdeaCard";
import { IDEAS_TITLE_ID, refocusIdea, revealIdea } from "./focus-idea";
import type { IdeaCardEvents } from "./IdeaCard";
import { PostIdeaCard } from "./PostIdeaCard";
import { IdeaCardsSkeleton } from "./skeletons";
import {
  toPlan,
  withChange,
  withoutIdea,
  withoutPosts,
  withPosts,
  withRevised,
  withRun,
  type StudioIdeas,
} from "./studio-ideas";
import { sayNotDone, sayPlanned } from "./studio-toasts";
import { runWords } from "./studio-words";

type View = "RECENT" | "SAVED";

/**
 * Idea Studio: a brief on one side, what came of it on the other. Recent has the viewer's last
 * runs, the newest one open; Saved is the team's. Everything written is saved on the server as it
 * arrives, so the ideas here are the page's own, brought up to date by each press.
 */
export function IdeaStudio({
  page,
  start,
  readAt,
}: {
  page: StudioPage;
  /** What the brief opens with. */
  start: Brief;
  /** When the page was read. */
  readAt: Date;
}) {
  const router = useRouter();
  const now = useNow(readAt);
  const [read, setRead] = useState(page);
  const [ideas, setIdeas] = useState<StudioIdeas>(page);
  if (read !== page) {
    setRead(page);
    setIdeas(page);
  }
  const [view, setView] = useState<View>("RECENT");
  const [writing, setWriting] = useState<IdeaKind | null>(null);
  /** The ideas being added to the calendar. */
  const [planning, setPlanning] = useState<string[]>([]);
  const [editingVoice, setEditingVoice] = useState(false);

  async function generate(brief: BriefInput): Promise<NotWritten | null> {
    setView("RECENT");
    setWriting(brief.kind);
    const answer = await askStudio({ brief });
    flushSync(() => {
      setWriting(null);
      if (answer.ok) setIdeas((all) => withRun(all, answer.run));
    });
    // Refused too: a run whose answer got lost on the way is on the page once it's read again.
    router.refresh();
    if (!answer.ok) return answer;
    const [first] = answer.run.ideas;
    if (first) revealIdea(first.id);
    return null;
  }

  async function plan(chosen: Idea[]) {
    const ids = chosen.map((idea) => idea.id);
    // Only this press's own ideas: another one may be running beside it.
    setPlanning((all) => [...all, ...ids]);
    const result = await planIdeas(ids).catch(() => null);
    setPlanning((all) => all.filter((id) => !ids.includes(id)));
    if (!result?.success || !result.data) {
      return sayNotDone(ids.length === 1 ? "Post not added" : "Posts not added", result?.error);
    }
    const { posts } = result.data;
    flushSync(() => setIdeas((all) => withPosts(all, ids, posts)));
    // The button pressed is gone.
    refocusIdea(ids[0]);
    sayPlanned(posts.length, posts[0].month, () => void undo(posts.map((post) => post.id)));
  }

  async function undo(postIds: string[]) {
    const result = await undoPlan(postIds).catch(() => null);
    if (!result?.success) {
      return sayNotDone("Posts still on the calendar", result?.error);
    }
    setIdeas((all) => withoutPosts(all, postIds));
    toast({ title: `${plural(postIds.length, "post")} removed from the calendar` });
  }

  function eventsOf(idea: Idea): IdeaCardEvents {
    return {
      onlySaved: !ideas.recent.some((run) => run.ideas.some((i) => i.id === idea.id)),
      onChange: (change) => {
        flushSync(() => setIdeas((all) => withChange(all, idea.id, change)));
        // Taken off Saved, it's gone from there.
        if (view === "SAVED" && change.savedAt === null) refocusIdea(idea.id);
      },
      onRevised: (revised) => {
        setIdeas((all) => withRevised(all, idea, revised));
        router.refresh();
      },
      onRemoved: () => setIdeas((all) => withoutIdea(all, idea.id)),
    };
  }

  const cardOf = (idea: Idea) => {
    const { content } = idea;
    return content.kind === "POST" ? (
      <PostIdeaCard
        key={idea.id}
        idea={idea}
        content={content}
        now={now}
        planning={planning.includes(idea.id)}
        onPlan={() => void plan([idea])}
        {...eventsOf(idea)}
      />
    ) : (
      <EmailIdeaCard
        key={idea.id}
        idea={idea}
        content={content}
        now={now}
        sms={page.sms}
        {...eventsOf(idea)}
      />
    );
  };

  const unplanned = view === "RECENT" && writing === null ? toPlan(ideas) : [];
  return (
    <GlassColumns
      split="7/5"
      sideFirst
      sticky
      sideLabel="New ideas"
      side={
        <BriefForm
          page={page}
          start={start}
          writing={writing !== null}
          now={now}
          onGenerate={generate}
          onEditVoice={() => setEditingVoice(true)}
        />
      }
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-3">
        <h2
          id={IDEAS_TITLE_ID}
          tabIndex={-1}
          className="rounded-sm text-[15px] font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ideas
        </h2>
        <SegmentedPills
          label="Ideas"
          size="sm"
          options={[
            { value: "RECENT", label: "Recent" },
            { value: "SAVED", label: "Saved", count: ideas.saved.length },
          ]}
          value={view}
          onChange={setView}
        />
        {unplanned.length > 1 ? (
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            className="ml-auto max-sm:w-full"
            disabled={planning.length > 0}
            onClick={() => void plan(unplanned)}
          >
            {unplanned.every((idea) => planning.includes(idea.id))
              ? "Adding…"
              : "Add all to calendar"}
          </Button>
        ) : null}
      </div>
      <p role="status" className="text-[13px] text-muted-foreground empty:hidden">
        {writing ? "Writing ideas…" : null}
      </p>
      {view === "SAVED" ? (
        ideas.saved.length > 0 ? (
          ideas.saved.map(cardOf)
        ) : (
          <EmptyState title="No saved ideas">Saved ideas are shared with the team.</EmptyState>
        )
      ) : (
        <>
          {writing ? <IdeaCardsSkeleton kind={writing} /> : null}
          {ideas.recent.length > 0 || writing ? null : (
            <EmptyState title="No ideas yet">Generated ideas appear here.</EmptyState>
          )}
          {ideas.recent.map((run, i) => (
            <Run key={run.runId} run={run} newest={i === 0} now={now} cardOf={cardOf} />
          ))}
        </>
      )}
      {editingVoice ? (
        <BrandVoiceSheet voice={page.voice} onClose={() => setEditingVoice(false)} />
      ) : null}
    </GlassColumns>
  );
}

/**
 * A run: its line, then its ideas. The newest one is open; the line of one before it opens and
 * closes it. The newest stays open once another one comes, with what someone was doing in it.
 */
function Run({
  run,
  newest,
  now,
  cardOf,
}: {
  run: IdeaRun;
  newest: boolean;
  now: Date;
  cardOf: (idea: Idea) => React.ReactNode;
}) {
  const [open, setOpen] = useState(newest);
  // Also one that is the newest because the run above it was deleted.
  if (newest && !open) setOpen(true);
  return (
    <>
      {newest ? (
        <p className="-mb-2 text-[13px] text-muted-foreground">{runWords(run, now)}</p>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex w-full items-center justify-between gap-4 rounded-card bg-glass-inset px-5 py-3.5 text-left text-sm ring-1 ring-glass-border transition-colors outline-none ring-inset hover:bg-glass-strong focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0 wrap-anywhere">{runWords(run, now)}</span>
          <span className="flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground">
            {plural(run.ideas.length, "idea")}
            <ChevronDown
              aria-hidden
              className={cn("size-4 transition-transform", open && "rotate-180")}
            />
          </span>
        </button>
      )}
      {open ? run.ideas.map(cardOf) : null}
    </>
  );
}
