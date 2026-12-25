/**
 * A boat's insurance policy is a private ImageKit file (PORTALS 4.2): it
 * lives in the boat's own folder, and is only ever opened through a signed
 * link that expires. Pure.
 */

/** How long a signed link to the policy works. */
export const INSURANCE_LINK_SECONDS = 5 * 60;

/**
 * Where a file goes in ImageKit: the live site and every test copy share one account, so an upload
 * from anywhere but the live site goes under /dev and never lands among real boats' files.
 */
export function uploadFolder(folder: string, isProduction: boolean): string {
  return isProduction ? folder : `/dev${folder}`;
}

/** The boat's insurance folder in ImageKit. */
export function insuranceFolder(boatId: string): string {
  return `/boats/${boatId}/insurance`;
}

/**
 * The file's path under the ImageKit endpoint, when the stored URL is a file
 * in this boat's insurance folder (or that folder under /dev, uploaded on a
 * test copy); otherwise null, so a URL pasted from elsewhere (or another
 * boat's policy) is never signed.
 */
export function insuranceFilePath(storedUrl: string, urlEndpoint: string, boatId: string): string | null {
  const base = urlEndpoint.replace(/\/+$/, "");
  if (!base || !storedUrl.startsWith(`${base}/`)) return null;
  const path = storedUrl.slice(base.length).split(/[?#]/)[0];
  const own = `${insuranceFolder(boatId)}/`;
  const folder = [own, uploadFolder(own, false)].find((f) => path.startsWith(f));
  if (!folder || path.length === folder.length) return null;
  if (path.includes("/../") || path.includes("/./") || path.slice(folder.length).includes("/")) return null;
  return path;
}
