import "server-only";

import { uploadImageFlow } from "@/features/media/use-cases";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import { assertCan, assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import { mayAddPhotosTo } from "@/features/owner-listing/listing.data";
import { isProductionDeployment } from "@/shared/lib/config";
import { insuranceFolder, uploadFolder } from "./domain/insurance-file";

const MAX_BYTES = 10 * 1024 * 1024;

export async function uploadImage(input: {
  file: File | null;
  type: string | null;
  entityId?: string | null;
  entityName?: string | null;
}) {
  const me = await assertSignedIn("Unauthorized");
  const { file, type, entityId, entityName } = input;
  if (!file) throw new UserFacingError("No file provided");
  // An insurance policy may be a PDF; everything else is an image.
  const pdfOk = type === "insurance" && file.type === "application/pdf";
  if (!file.type.startsWith("image/") && !pdfOk) {
    throw new UserFacingError(type === "insurance" ? "Upload a PDF or a photo of the policy" : "Only image files are allowed");
  }
  if (file.size > MAX_BYTES) throw new UserFacingError("File size should be less than 10MB");

  let folder: string;
  const tags: string[] = [String(type)];
  switch (type) {
    case "profile":
      folder = `/users/${me.id}/profile`;
      tags.push(`user_${me.id}`);
      break;
    case "misc":
      folder = `/misc/${me.id}`;
      tags.push(`user_${me.id}`);
      break;
    case "boat": {
      if (!entityId || !entityName) {
        throw new UserFacingError("Boat ID and name are required for boat images");
      }
      // Staff, or the owner adding photos to a boat they listed themselves.
      if (!can(me, { boat: ["edit"] }) && !(await mayAddPhotosTo(me.id, entityId))) {
        throw new AccessDenied();
      }
      // A URL-friendly version of the boat name
      const safeBoatName = entityName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      folder = `/boats/${entityId}-${safeBoatName}`;
      tags.push(`boat_${entityId}`);
      break;
    }
    case "insurance": {
      // The boat's policy document (PORTALS 4.2): staff, or someone in the boat's owner account.
      if (!entityId) throw new UserFacingError("Boat ID is required for an insurance document");
      if (!can(me, { boat: ["edit"] }) && !(await mayAddPhotosTo(me.id, entityId))) {
        throw new AccessDenied();
      }
      // Private: only a signed link opens it (insurance-document.data.ts).
      folder = insuranceFolder(entityId);
      tags.push(`boat_${entityId}`);
      break;
    }
    case "marketing": {
      await assertCan({ marketing: ["send"] });
      const now = new Date();
      folder = `/marketing/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
      tags.push("marketing", `user_${me.id}`);
      break;
    }
    case "blog": {
      await assertCan({ blog: ["edit"] });
      const now = new Date();
      folder = `/blog/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
      tags.push("blog_content", `user_${me.id}`);
      break;
    }
    default:
      throw new UserFacingError("Invalid upload type");
  }

  return uploadImageFlow({
    file,
    fileName: `${type}_${Date.now()}.${file.name.split(".").pop()}`,
    folder: uploadFolder(folder, isProductionDeployment()),
    tags,
    isPrivate: type === "insurance",
  });
}
