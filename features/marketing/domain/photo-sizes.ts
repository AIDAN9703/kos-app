/** A post's photo at the sizes the apps show. ImageKit crops it, from its address alone (imagekit.io/docs). */

export const PHOTO_SIZES = {
  PORTRAIT: { label: "Portrait", width: 1080, height: 1350 },
  SQUARE: { label: "Square", width: 1080, height: 1080 },
  STORY: { label: "Story", width: 1080, height: 1920 },
} as const;
export type PhotoSize = keyof typeof PHOTO_SIZES;

/** Only a photo on our own host can be cropped. One from elsewhere stays as it is. */
export const canCrop = (url: string): boolean => url.startsWith("https://ik.imagekit.io/");

export function croppedPhoto(url: string, size: PhotoSize): string {
  if (!canCrop(url)) return url;
  const { width, height } = PHOTO_SIZES[size];
  const photo = new URL(url);
  // fo-auto keeps what the photo is about in it. f-jpg: left alone, a browser gets a WebP or an
  // AVIF, which not every app takes.
  photo.searchParams.set("tr", `w-${width},h-${height},fo-auto,f-jpg,q-90`);
  return photo.href;
}

/** The photo for an email: twice the width it's drawn at, so it's sharp and still opens fast on a phone. */
export function emailPhoto(url: string): string {
  if (!canCrop(url)) return url;
  const photo = new URL(url);
  const own = photo.searchParams.get("tr");
  const fit = "w-1200,c-at_max,f-jpg,q-80";
  photo.searchParams.set("tr", own ? `${own}:${fit}` : fit);
  return photo.href;
}

/** "Sunset charter reel" as "sunset-charter-reel" */
const fileName = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replaceAll(" ", "-") || "kos-yachts";

/** The cropped photo as a file to save. ImageKit adds ".jpg" to its name. */
export function photoDownload(url: string, size: PhotoSize, name: string): string {
  if (!canCrop(url)) return url;
  const file = new URL(croppedPhoto(url, size));
  file.searchParams.set("ik-attachment", "true");
  file.searchParams.set("ik-attachment-filename", `${fileName(name)}-${size.toLowerCase()}`);
  return file.href;
}
