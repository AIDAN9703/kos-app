"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as ownerDoor from "./owner.data";

/** The owner portal's actions: thin wrappers over owner.data.ts, which checks who's asking. */

async function run<T>(
  work: () => Promise<T>,
  fallback: string,
  message?: string | ((data: T) => string),
  boatId?: string | null
): Promise<ActionResponse<T>> {
  try {
    const data = await work();
    revalidatePath("/owner", "layout");
    if (boatId) revalidatePath(`/boats/${boatId}`);
    return {
      success: true,
      data,
      message: typeof message === "function" ? message(data) : message,
    };
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, fallback);
  }
}

const boatIdOf = (raw: unknown) => {
  const id = (raw as { boatId?: unknown } | null)?.boatId;
  return typeof id === "string" ? id : null;
};

export async function blockMyDatesAction(raw: unknown) {
  return run(
    () => ownerDoor.blockMyDates(raw),
    "Couldn't block those dates.",
    "Dates blocked.",
    boatIdOf(raw)
  );
}

export async function unblockMyDatesAction(blockId: string) {
  return run(
    () => ownerDoor.unblockMyDates(blockId),
    "Couldn't remove the block.",
    "Block removed."
  );
}

export async function setMyNetRatesAction(raw: unknown) {
  return run(
    () => ownerDoor.setMyNetRates(raw),
    "Couldn't save your rates.",
    (r) => (r.staffNotified ? "Rates saved. The KOS team has been told." : "No changes to save."),
    boatIdOf(raw)
  );
}
