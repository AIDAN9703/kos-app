import type { z } from "zod";
import type { startAiUse } from "@/features/ai/ai-use.data";
import { askClaude, type AiFailure } from "@/features/ai/ask-claude";
import type { RegionId } from "@/shared/domain/values";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { cleanCaption, cleanIdeas } from "./domain/studio-clean";
import {
  captionPrompt,
  revisePrompt,
  runPrompt,
  runTopic,
  type CaptionFacts,
} from "./domain/studio-context";
import { STUDIO_INSTRUCTIONS } from "./domain/studio-prompt";
import type { KeptIdea } from "./queries/studio.reads";
import type { StudioFacts } from "./studio.types";
import {
  captionOutput,
  emailIdeasOutput,
  postIdeasOutput,
  type Brief,
  type captionSchema,
  type IdeaKind,
  type ModelEmail,
  type ModelPost,
} from "./studio.validation";
import * as useCases from "./use-cases/studio";

/**
 * Asking the model, and keeping what it answers: with no transaction open while it thinks, and the
 * answer kept the moment it's here. The door has checked access and counted the request
 * (studio.data.ts).
 */

/** What was kept, or why nothing was. */
export type Asked<T> = { ok: true; value: T } | { ok: false; outcome: AiFailure };

/** Writes down how a counted request ended. */
export type Finish = NonNullable<Awaited<ReturnType<typeof startAiUse>>>["finish"];

const MAX_OUTPUT_TOKENS = 12_000;

/** `keep` cleans and stores the answer. Null: there was nothing in it to use. */
async function ask<A, T>(
  question: { prompt: string; schema: z.ZodType<A>; finish: Finish },
  keep: (answer: A) => T | null | Promise<T | null>
): Promise<Asked<T>> {
  const { prompt, schema, finish } = question;
  let use = {};
  const answer = await askClaude({
    instructions: STUDIO_INSTRUCTIONS,
    prompt,
    schema,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onUse: (spent) => {
      use = spent;
    },
  });
  let outcome: AiFailure | "OK" = answer.ok ? "OK" : answer.outcome;
  try {
    const value = answer.ok ? await keep(answer.value) : null;
    if (value !== null) return { ok: true, value };
    if (outcome === "OK") outcome = "UNUSABLE";
    return { ok: false, outcome };
  } finally {
    await finish({ outcome, ...use });
  }
}

const IDEAS_OUTPUT: Record<IdeaKind, z.ZodType<{ ideas: (ModelPost | ModelEmail)[] }>> = {
  POST: postIdeasOutput,
  EMAIL: emailIdeasOutput,
};

interface Request {
  facts: StudioFacts;
  /** Where KOS has listed boats. */
  regions: readonly RegionId[];
  finish: Finish;
}

/** "Generate ideas": a run, kept. */
export function generateIdeasFlow(
  { facts, regions, finish, brief }: Request & { brief: Brief },
  actor: StaffActor
): Promise<Asked<KeptIdea[]>> {
  const prompt = runPrompt(facts, regions, brief);
  return ask({ prompt, schema: IDEAS_OUTPUT[brief.kind], finish }, async ({ ideas }) => {
    const contents = cleanIdeas(ideas, facts, brief);
    if (contents.length === 0) return null;
    return runUseCase(useCases.keepRun, { topic: runTopic(brief, facts), contents }, actor);
  });
}

/** "Revise": gives the id of the idea that has the new words. */
export function reviseIdeaFlow(
  { facts, regions, finish, idea, changes }: Request & { idea: KeptIdea; changes: string },
  actor: StaffActor
): Promise<Asked<{ ideaId: string }>> {
  const { kind } = idea.content;
  const prompt = revisePrompt(facts, regions, idea.content, changes);
  return ask({ prompt, schema: IDEAS_OUTPUT[kind], finish }, async ({ ideas }) => {
    // The changes may ask for another boat, offer or channel, or for none.
    const asked = { kind, channels: [], boatId: null, offerId: null };
    const [content] = cleanIdeas(ideas, facts, asked);
    if (!content) return null;
    return runUseCase(
      useCases.reviseKeptIdea,
      { ideaId: idea.id, was: idea.content, content },
      actor
    );
  });
}

/** "Generate" beside a post's caption: it goes back to the form, and nothing is kept. */
export function writeCaptionFlow({
  facts,
  post,
  finish,
}: {
  facts: CaptionFacts;
  post: z.output<typeof captionSchema>;
  finish: Finish;
}): Promise<Asked<string>> {
  const prompt = captionPrompt(facts, post);
  return ask(
    { prompt, schema: captionOutput, finish },
    (answer) => cleanCaption(answer, facts.voice.hashtags) || null
  );
}
