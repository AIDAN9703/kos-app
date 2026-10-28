/**
 * A boat's insurance policy is a private ImageKit file (PORTALS 4.2): it
 * lives in the boat's own folder, and is only ever opened through a signed
 * link that expires. Pure.
 */

/** How long a signed link to the policy works. */
export const INSURANCE_LINK_SECONDS = 5 * 60;

/** The boat's insurance folder in ImageKit. */
export function insuranceFolder(boatId: string): string {
  return `/boats/${boatId}/insurance`;
}

/**
 * The file's path under the ImageKit endpoint, when the stored URL is a file
 * in this boat's insurance folder; otherwise null, so a URL pasted from
 * elsewhere (or another boat's policy) is never signed.
 */
export function insuranceFilePath(storedUrl: string, urlEndpoint: string, boatId: string): string | null {
  const base = urlEndpoint.replace(/\/+$/, "");
  if (!base || !storedUrl.startsWith(`${base}/`)) return null;
  const path = storedUrl.slice(base.length).split(/[?#]/)[0];
  const folder = `${insuranceFolder(boatId)}/`;
  if (!path.startsWith(folder) || path.length === folder.length) return null;
  if (path.includes("/../") || path.includes("/./") || path.slice(folder.length).includes("/")) return null;
  return path;
}
