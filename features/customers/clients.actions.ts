"use server";

import { revalidatePath } from "next/cache";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";
import * as clientsDoor from "./clients.data";

/** A broker's Clients actions: thin wrappers over clients.data.ts, which checks access and validates. */

/** Add client. Their own client with that email or phone is found instead of added twice. */
export async function addClientAction(
  raw: unknown
): Promise<ActionResponse<{ customerId: string; created: boolean }>> {
  try {
    const added = await clientsDoor.addClient(raw);
    revalidatePath("/brokers/clients");
    return {
      success: true,
      data: added,
      message: added.created ? "Client added." : "Already your client.",
    };
  } catch (error) {
    return actionError(error, "Couldn't add the client.");
  }
}
