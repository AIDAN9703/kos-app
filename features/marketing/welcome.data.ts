import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { staffActor } from "@/shared/lib/auth/actor";
import { greetingName } from "@/shared/domain/contact";
import { parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { sendWelcomeTestFlow } from "./campaigns.flow";
import { toCampaignOffer } from "./domain/campaign-offer";
import { welcomeOfferProblem } from "./domain/welcome-email";
import { cleanEmail } from "./lib/contact-import";
import type { WelcomeEmail } from "./marketing.types";
import {
  emailWordsSchema,
  idSchema,
  welcomeTestSchema,
  type EmailWordsInput,
} from "./marketing.validation";
import { getWelcomeSettings, welcomeResults } from "./queries/welcome.reads";
import * as marketingUseCases from "./use-cases/welcome-email";

/** Marketing > Welcome email (rule 14.6; marketing:send). The job that sends it is features/jobs/jobs/welcome-email.ts. */

/** The switch, the offer or the words: what's left out stays as it is. */
const saveSchema = z.object({
  on: z.boolean().optional(),
  offerId: idSchema.nullable().optional(),
});
export type SaveWelcomeInput = z.input<typeof saveSchema> & { words?: EmailWordsInput };

/** `mailingAddress` is what the email shows at its foot; while it's null, it can't be turned on. */
export async function getWelcomeEmail(): Promise<WelcomeEmail & { mailingAddress: string | null }> {
  await assertCan({ marketing: ["send"] });
  const now = new Date();
  const { onAt, offerId, words, mailingAddress } = await getWelcomeSettings(db);
  const [found, results] = await Promise.all([
    offerId === null ? null : getOfferSummary(db, offerId, now),
    welcomeResults(db, offerId),
  ]);
  const offer = found && toCampaignOffer(found);
  return {
    onAt,
    words,
    offer,
    ...results,
    offerProblem: offer && welcomeOfferProblem(offer, now),
    mailingAddress: mailingAddress?.trim() || null,
  };
}

export async function saveWelcomeEmail({ words, ...rest }: SaveWelcomeInput): Promise<void> {
  const me = await assertCan({ marketing: ["send"] });
  await runUseCase(
    marketingUseCases.saveWelcomeEmail,
    {
      ...parseOrThrow(saveSchema, rest),
      // By itself, so what's wrong is said of its own field.
      ...(words && { words: parseOrThrow(emailWordsSchema, words) }),
    },
    staffActor(me)
  );
}

/** "Send test email": the words on screen, saved or not, to one address. */
export async function sendWelcomeTest(to: string, words: EmailWordsInput): Promise<void> {
  const me = await assertCan({ marketing: ["send"] });
  const input = parseOrThrow(welcomeTestSchema, { to, words });
  const address = cleanEmail(input.to);
  if (!address.ok) throw new UserFacingError("Enter a valid email address.");
  await sendWelcomeTestFlow(
    {
      words: input.words,
      to: address.email,
      firstName: greetingName(me.firstName || me.name),
    },
    staffActor(me)
  );
}
