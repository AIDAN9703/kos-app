import type { Idea, IdeaRun, StudioPage } from "@/features/marketing/studio.types";

/**
 * The ideas on Idea Studio's page, and what each answer changes in them, so the page shows it at
 * once and doesn't wait for a new read. Pure.
 */
export type StudioIdeas = Pick<StudioPage, "recent" | "saved">;

/** The runs Recent keeps. */
const RUNS_KEPT = 5;

function mapIdeas(ideas: StudioIdeas, change: (idea: Idea) => Idea): StudioIdeas {
  return {
    recent: ideas.recent.map((run) => ({ ...run, ideas: run.ideas.map(change) })),
    saved: ideas.saved.map(change),
  };
}

export const withRun = (ideas: StudioIdeas, run: IdeaRun): StudioIdeas => ({
  ...ideas,
  recent: [run, ...ideas.recent.filter((r) => r.runId !== run.runId)].slice(0, RUNS_KEPT),
});

/** An idea that changed, in its run and in Saved: it joins Saved, or leaves it, with its savedAt. */
function withIdea(ideas: StudioIdeas, idea: Idea): StudioIdeas {
  const { recent, saved } = mapIdeas(ideas, (i) => (i.id === idea.id ? idea : i));
  if (idea.savedAt === null) return { recent, saved: saved.filter((i) => i.id !== idea.id) };
  return { recent, saved: saved.some((i) => i.id === idea.id) ? saved : [idea, ...saved] };
}

/** One thing about an idea that changed: it was saved, or a campaign was made from it. */
export function withChange(ideas: StudioIdeas, id: string, change: Partial<Idea>): StudioIdeas {
  const idea = [...ideas.recent.flatMap((run) => run.ideas), ...ideas.saved].find(
    (i) => i.id === id
  );
  return idea ? withIdea(ideas, { ...idea, ...change }) : ideas;
}

/** A revised idea. One that was used already comes back as a new idea, and goes before it (and in Saved, if that one was). */
export function withRevised(ideas: StudioIdeas, was: Idea, idea: Idea): StudioIdeas {
  if (idea.id === was.id) return withIdea(ideas, idea);
  return {
    recent: ideas.recent.map((run) => ({
      ...run,
      ideas: run.ideas.flatMap((i) => (i.id === was.id ? [idea, i] : [i])),
    })),
    saved: idea.savedAt === null ? ideas.saved : [idea, ...ideas.saved],
  };
}

export function withoutIdea(ideas: StudioIdeas, id: string): StudioIdeas {
  return {
    recent: ideas.recent
      .map((run) => ({ ...run, ideas: run.ideas.filter((i) => i.id !== id) }))
      .filter((run) => run.ideas.length > 0),
    saved: ideas.saved.filter((i) => i.id !== id),
  };
}

/** The posts just made from some ideas, in the ideas' order. */
export function withPosts(
  ideas: StudioIdeas,
  ideaIds: readonly string[],
  posts: readonly NonNullable<Idea["post"]>[]
): StudioIdeas {
  return mapIdeas(ideas, (idea) => {
    const post = posts[ideaIds.indexOf(idea.id)];
    return post === undefined ? idea : { ...idea, post };
  });
}

/** Undo took the posts off the calendar again. */
export function withoutPosts(ideas: StudioIdeas, postIds: readonly string[]): StudioIdeas {
  return mapIdeas(ideas, (idea) =>
    idea.post !== null && postIds.includes(idea.post.id) ? { ...idea, post: null } : idea
  );
}

/** The newest run's posts that aren't on the calendar: what Add all to calendar adds. */
export function toPlan(ideas: StudioIdeas): Idea[] {
  const [newest] = ideas.recent;
  return newest?.ideas.filter((i) => i.content.kind === "POST" && i.post === null) ?? [];
}
