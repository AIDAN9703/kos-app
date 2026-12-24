import "server-only";

import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import {
  idSchema,
  markSocialPostSchema,
  moveSocialPostSchema,
  socialPostSchema,
} from "./marketing.validation";
import * as marketingUseCases from "./use-cases";

/**
 * The social posts on Marketing's calendar (marketing:send). They're read with the calendar
 * (getMarketingCalendar) and with their campaign (getCampaignEditor).
 */

const assertMarketing = () => assertCan({ marketing: ["send"] });

/** Returns the new post's id. */
export async function createSocialPost(raw: unknown): Promise<string> {
  const user = await assertMarketing();
  const fields = parseOrThrow(socialPostSchema, raw);
  const { postId } = await runUseCase(
    marketingUseCases.createSocialPost,
    { fields },
    staffActor(user)
  );
  return postId;
}

export async function saveSocialPost(rawId: unknown, raw: unknown): Promise<void> {
  const user = await assertMarketing();
  const postId = parseOrThrow(idSchema, rawId);
  const fields = parseOrThrow(socialPostSchema, raw);
  await runUseCase(marketingUseCases.saveSocialPost, { postId, fields }, staffActor(user));
}

/** To another day: { postId, day }. */
export async function moveSocialPost(raw: unknown): Promise<void> {
  const user = await assertMarketing();
  const input = parseOrThrow(moveSocialPostSchema, raw);
  await runUseCase(marketingUseCases.moveSocialPost, input, staffActor(user));
}

/** Published, or not after all: { postId, published }. */
export async function markSocialPost(raw: unknown): Promise<void> {
  const user = await assertMarketing();
  const input = parseOrThrow(markSocialPostSchema, raw);
  await runUseCase(marketingUseCases.markSocialPost, input, staffActor(user));
}

export async function deleteSocialPost(rawId: unknown): Promise<void> {
  const user = await assertMarketing();
  const postId = parseOrThrow(idSchema, rawId);
  await runUseCase(marketingUseCases.deleteSocialPost, { postId }, staffActor(user));
}
