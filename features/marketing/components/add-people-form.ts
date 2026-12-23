import type { ReactNode } from "react";

/** The one line both ways of adding people start with. */
export const ONLY_ADD = "Only add people who said yes to hearing from KOS.";

/**
 * One way of adding people (a file, one person), as AddPeopleSheet shows it:
 * its fields, and what the sheet's button, error and notice say.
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
  notice: string | null;
  /** What it did, once it's finished: the sheet shows only this and Close, and what's left to look at. */
  done: { did: string; toCheck: string[] } | null;
  submit: () => void;
  fields: ReactNode;
}
