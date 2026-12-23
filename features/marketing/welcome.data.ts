import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { toCampaignOffer } from "./domain/campaign-offer";
import { welcomeOfferProblem } from "./domain/welcome-email";
import type { WelcomeEmail } from "./marketing.types";
import { idSchema } from "./marketing.validation";
import { getWelcomeSettings, welcomeResults } from "./queries/welcome.reads";
import * as marketingUseCases from "./use-cases/welcome-email";

/** Marketing > Welcome email (rule 14.6; marketing:send). The job that sends it is features/jobs/jobs/welcome-email.ts. */

/** The switch, or the offer: what's left out stays as it is. */
const saveSchema = z.object({
  on: z.boolean().optional(),
  offerId: idSchema.nullable().optional(),
});
export type SaveWelcomeInput = z.input<typeof saveSchema>;

/** `mailingAddress` is what the email shows at its foot; while it's null, it can't be turned on. */
export async function getWelcomeEmail(): Promise<WelcomeEmail & { mailingAddress: string | null }> {
  await assertCan({ marketing: ["send"] });
  const now = new Date();
  const { onAt, offerId, mailingAddress } = await getWelcomeSettings(db);
  const [found, results] = await Promise.all([
    offerId === null ? null : getOfferSummary(db, offerId, now),
    welcomeResults(db, offerId),
  ]);
  const offer = found && toCampaignOffer(found);
  return {
    onAt,
    offer,
    ...results,
    offerProblem: offer && welcomeOfferProblem(offer, now),
    mailingAddress: mailingAddress?.trim() || null,
  };
}

export async function saveWelcomeEmail(input: SaveWelcomeInput): Promise<void> {
  const me = await assertCan({ marketing: ["send"] });
  await runUseCase(
    marketingUseCases.saveWelcomeEmail,
    parseOrThrow(saveSchema, input),
    staffActor(me)
  );
}
