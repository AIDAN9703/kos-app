import { eq } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { appSettings } from "@/database/schema";
import { welcomeColumns, type WelcomeSettings } from "./welcome.reads";

/** The welcome email's settings, locked so two saves go one after the other. */
export async function lockWelcomeSettings(tx: Tx): Promise<WelcomeSettings> {
  const [row] = await tx
    .select(welcomeColumns)
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .for("update");
  if (!row) throw new Error("The app_setting row is missing (migration 0086 inserts it)");
  return row;
}

/** updated_at stays: Settings shows it as when the business rules last changed. */
export async function updateWelcomeSettings(
  tx: Tx,
  s: Pick<WelcomeSettings, "onAt" | "offerId">
): Promise<void> {
  await tx
    .update(appSettings)
    .set({ welcomeEmailOnAt: s.onAt, welcomeOfferId: s.offerId })
    .where(eq(appSettings.id, 1));
}
