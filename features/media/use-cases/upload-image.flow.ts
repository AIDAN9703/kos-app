import { getImageKit } from "@/shared/lib/services/imagekit-server";

/**
 * Upload one image to ImageKit, into the folder and with the tags the door
 * chose for who is asking. A unique file name keeps two uploads from
 * replacing each other; auto format and quality happen on the CDN side.
 */
export async function uploadImageFlow(i: {
  file: File;
  fileName: string;
  folder: string;
  tags: string[];
}) {
  const result = await getImageKit().upload({
    file: Buffer.from(await i.file.arrayBuffer()),
    fileName: i.fileName,
    folder: i.folder,
    useUniqueFileName: true,
    tags: i.tags,
    responseFields: ["tags", "metadata"],
  });
  return {
    url: result.url,
    fileId: result.fileId,
    thumbnailUrl: result.thumbnailUrl,
    tags: result.tags,
    metadata: result.metadata,
  };
}
