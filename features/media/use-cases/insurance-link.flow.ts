import { db } from "@/database/client";
import { getImageKit } from "@/shared/lib/services/imagekit-server";
import { INSURANCE_LINK_SECONDS, insuranceFilePath } from "../domain/insurance-file";
import { boatInsuranceDocument } from "../queries/insurance-document.reads";

/**
 * A short-lived signed link to the boat's insurance policy, a private
 * ImageKit file: null when there's none, or when the stored URL isn't a file
 * in this boat's insurance folder (insuranceFilePath). The door decides who
 * may have it.
 */
export async function insuranceLinkFlow(boatId: string): Promise<string | null> {
  const stored = await boatInsuranceDocument(db, boatId);
  if (!stored) return null;
  const imagekit = getImageKit();
  const path = insuranceFilePath(stored, imagekit.options.urlEndpoint, boatId);
  if (!path) return null;
  return imagekit.url({ path, signed: true, expireSeconds: INSURANCE_LINK_SECONDS });
}
