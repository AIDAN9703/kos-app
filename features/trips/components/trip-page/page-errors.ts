import { notFound, redirect } from "next/navigation";
import { UserFacingError } from "@/shared/lib/errors";

/**
 * How a trip page turns a door's refusal into a page (ARCHITECTURE 10): not
 * found (404) is the 404 page, not signed in (401) goes to sign-in and back,
 * not allowed (403) is the 403 page. Anything else is a bug and throws.
 */
export function pageError(callbackUrl: string) {
  return (error: unknown): never => {
    if (error instanceof UserFacingError) {
      if (error.status === 404) notFound();
      if (error.status === 401) redirect(`/sign-in?callbackUrl=${encodeURIComponent(callbackUrl)}`);
      if (error.status === 403) redirect("/403");
    }
    throw error;
  };
}

/** A search param as one string, or undefined. */
export function oneParam(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.trim() !== "" ? v.trim() : undefined;
}
