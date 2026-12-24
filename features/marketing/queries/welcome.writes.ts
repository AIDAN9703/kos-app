import { eq } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { appSettings } from "@/database/schema";
import { sameWords, WELCOME_WORDS } from "../domain/welcome-email";
import { toWelcomeSettings, welcomeColumns, type WelcomeSettings } from "./welcome.reads";

/** The welcome email's settings, locked so two saves go one after the other. */
export async function lockWelcomeSettings(tx: Tx): Promise<WelcomeSettings> {
  const [row] = await tx
    .select(welcomeColumns)
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .for("update");
  if (!row) throw new Error("The app_setting row is missing (migration 0086 inserts it)");
  return toWelcomeSettings(row);
}

/**
 * updated_at stays: Settings shows it as when the business rules last changed. The words it starts
 * with aren't kept, so a better default reaches everyone who never changed them.
 */
export async function updateWelcomeSettings(
  tx: Tx,
  s: Pick<WelcomeSettings, "onAt" | "offerId" | "words">
): Promise<void> {
  await tx
    .update(appSettings)
    .set({
      welcomeEmailOnAt: s.onAt,
      welcomeOfferId: s.offerId,
      welcomeEmailWords: sameWords(s.words, WELCOME_WORDS) ? null : s.words,
    })
    .where(eq(appSettings.id, 1));
}
