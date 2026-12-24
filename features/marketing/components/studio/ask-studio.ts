import type {
  CaptionResult,
  Idea,
  IdeaRun,
  ReviseResult,
  RunResult,
} from "@/features/marketing/studio.types";
import type {
  BriefInput,
  CaptionInput,
  StudioRequest,
} from "@/features/marketing/studio.validation";

const IDEAS_ROUTE = "/api/admin/marketing/ideas";

const NO_ANSWER = "Couldn't reach the server. Try again.";
const NO_ACCESS: Record<number, string> = {
  401: "Your session has ended. Sign in again.",
  403: "Your access level doesn't include Idea Studio.",
};

/** JSON has the dates as text. */
const withDates = (idea: Idea): Idea => ({
  ...idea,
  createdAt: new Date(idea.createdAt),
  savedAt: idea.savedAt && new Date(idea.savedAt),
});

const runWithDates = (run: IdeaRun): IdeaRun => ({
  ...run,
  createdAt: new Date(run.createdAt),
  ideas: run.ideas.map(withDates),
});

/**
 * Asks Idea Studio to write: a run of ideas, one idea again, or a post's caption. A route and not
 * an action, since it can take a minute and actions wait for each other. Never throws: what went
 * wrong comes back as a sentence.
 */
export function askStudio(request: { brief: BriefInput }): Promise<RunResult>;
export function askStudio(request: {
  revise: { ideaId: string; changes: string };
}): Promise<ReviseResult>;
export function askStudio(request: { caption: CaptionInput }): Promise<CaptionResult>;
export async function askStudio(
  request: StudioRequest
): Promise<RunResult | ReviseResult | CaptionResult> {
  try {
    const response = await fetch(IDEAS_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    if (!response.ok) return { ok: false, message: NO_ACCESS[response.status] ?? NO_ANSWER };
    const answer = (await response.json()) as RunResult | ReviseResult | CaptionResult;
    if (!answer.ok) return answer;
    if ("run" in answer) return { ok: true, run: runWithDates(answer.run) };
    return "idea" in answer ? { ok: true, idea: withDates(answer.idea) } : answer;
  } catch {
    return { ok: false, message: NO_ANSWER };
  }
}
