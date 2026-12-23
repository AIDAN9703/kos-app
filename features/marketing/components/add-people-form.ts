import type { ReactNode } from "react";
import { checkImportAddress } from "@/features/marketing/lib/import-file";

/** The one line both ways of adding contacts start with. */
export const ONLY_ADD = "Only add contacts who agreed to receive marketing email.";

/**
 * What to say under an address that isn't one, by the server's own rule, or
 * null. One that can't be used for another reason (a booking site's, a
 * disposable one) is the server's to refuse.
 */
export function emailProblem(email: string): string | null {
  const check = checkImportAddress(email, "ADD");
  return !check.ok && check.reason === "broken" ? "Enter a valid email address." : null;
}

/**
 * One way of adding contacts (a file, a single contact), as AddPeopleSheet
 * shows it: its fields, and what the sheet's button, error and notice say.
 */
export interface AddPeopleForm {
  description: string;
  submitLabel: string;
  savingLabel: string;
  saving: boolean;
  /** It has begun: the other way can't be picked until the sheet is opened again. */
  locked: boolean;
  submitDisabled: boolean;
  error: string | null;
  notice: ReactNode;
  /** What it did, once it's finished: the sheet shows only this and Close. */
  done: ReactNode;
  submit: () => void;
  fields: ReactNode;
}
