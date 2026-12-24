import { recordTextStatus } from "@/features/messaging/queries/messages.writes";
import type { UseCase } from "@/shared/lib/use-case";
import { recordSmsKeyword } from "./record-sms-keyword";

/** What Twilio says became of a text of ours. */
export type TextReport =
  | { outcome: "DELIVERED" }
  | { outcome: "FAILED"; error: string }
  | { outcome: "OPTED_OUT" };

/**
 * Keeps Twilio's report on a text's row (rule 14.4). One that failed because the number had texted
 * STOP (21610) records that STOP too. A text we don't know, or that already arrived, changes nothing.
 */
export const recordTextReport: UseCase<{ messageId: string; report: TextReport }, void> = async (
  ctx,
  { messageId, report }
) => {
  const text = await recordTextStatus(ctx.tx, messageId, { ...report, at: ctx.now });
  if (text && report.outcome === "OPTED_OUT") {
    await recordSmsKeyword(ctx, { phone: text.toAddress, keyword: "STOP" });
  }
};
