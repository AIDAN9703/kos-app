import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { SOCIAL_CHANNELS, type SocialChannel } from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { shownShare } from "./domain/social-shares";
import { CAPTION_MAX, daySchema, idSchema } from "./marketing.validation";
import { listShares } from "./queries/social-shares.reads";
import {
  bufferAccountsFlow,
  bufferReady,
  checkPostFlow,
  schedulePostFlow,
} from "./social-publish.flow";
import type { BufferAccount, SocialShare } from "./social-shares.types";

/**
 * Publishing planned posts through Buffer (marketing:send). What Buffer has of a post is read with
 * the post (withBuffer).
 */

const assertMarketing = () => assertCan({ marketing: ["send"] });

const schedulePostSchema = z.object({
  postId: idSchema,
  reviewed: z.object({
    day: daySchema,
    minutes: z.number().int().nullable(),
    caption: z.string().max(CAPTION_MAX),
    imageUrl: z.string().max(2000).nullable(),
  }),
  accounts: z
    .array(
      z.object({
        channel: z.enum(SOCIAL_CHANNELS),
        bufferChannelId: z.string().min(1).max(200),
      })
    )
    .max(SOCIAL_CHANNELS.length),
});

async function sharesOf(postId: string): Promise<SocialShare[]> {
  const now = new Date();
  return (await listShares(db, [postId])).map((row) => shownShare(row, now));
}

/** The accounts a post can go to, for its confirmation. */
export async function getBufferAccounts(): Promise<BufferAccount[]> {
  await assertMarketing();
  if (!bufferReady()) throw new UserFacingError("Buffer isn't connected.");
  return bufferAccountsFlow();
}

/** Schedules the post on the accounts picked, and returns what came of each channel. */
export async function schedulePost(raw: unknown): Promise<SocialShare[]> {
  const user = await assertMarketing();
  const input = parseOrThrow(schedulePostSchema, raw);
  await schedulePostFlow(input, staffActor(user));
  return sharesOf(input.postId);
}

/** Asks Buffer about a post again, and returns what it is now. */
export async function checkPost(rawId: unknown): Promise<SocialShare[]> {
  const user = await assertMarketing();
  const postId = parseOrThrow(idSchema, rawId);
  await checkPostFlow({ postId }, staffActor(user));
  return sharesOf(postId);
}

/**
 * Settings > Automations (settings:view): the channels posts can go to. Null when Buffer didn't
 * answer.
 */
export async function getSocialPublishing(): Promise<SocialChannel[] | null> {
  await assertCan({ settings: ["view"] });
  if (!bufferReady()) return [];
  const accounts = await bufferAccountsFlow().catch(() => null);
  return accounts && accounts.filter((a) => a.problem === null).map((a) => a.channel);
}
