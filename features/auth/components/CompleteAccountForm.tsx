"use client";

import { useId, useState } from "react";
import { Loader2 } from "lucide-react";

import { completeAccountDetails } from "@/features/profile/account.actions";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { missingDetails, type AccountDetails } from "@/shared/lib/auth/account-details";
import { useSession } from "@/shared/lib/auth/auth-client";
import { authInputClass, authPrimaryButtonClass } from "./auth-ui";

/** A name typed all in lower case gets its capitals ("chad johnson" reads "Chad Johnson"); any other is kept as typed. */
function tidyName(typed: string): string {
  const name = typed.trim();
  return name === name.toLowerCase()
    ? name.replace(/(^|[\s-])\p{L}/gu, (start) => start.toUpperCase())
    : name;
}

/**
 * The name and phone number an account still lacks (missingDetails), asked
 * once: after any sign-in (/complete-account) and on the booking page
 * (AccountDialog). Only what's missing is shown; an account with a first name
 * and no last name sees both, the first filled in. `onDone` runs once the
 * details are saved and the browser's session carries them.
 */
export function CompleteAccountForm({
  account,
  onDone,
}: {
  /** The account as it is now. */
  account: AccountDetails;
  onDone: () => void;
}) {
  const id = useId();
  const { refetch } = useSession();
  // Held as it was when the form opened: the session catches up before `onDone`, mid-save.
  const [missing] = useState(() => missingDetails(account));
  const [firstName, setFirstName] = useState(account.firstName ?? "");
  const [lastName, setLastName] = useState(account.lastName ?? "");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!missing) return null;

  async function save() {
    setBusy(true);
    setErrors({});
    const result = await completeAccountDetails({
      ...(missing?.name ? { firstName: tidyName(firstName), lastName: tidyName(lastName) } : {}),
      ...(missing?.phone ? { phoneNumber: phone } : {}),
    });
    if (!result.success) {
      setBusy(false);
      const fields = Object.entries(result.fieldErrors ?? {}).map(([field, said]) => [
        field,
        said[0],
      ]);
      return setErrors(
        fields.length > 0
          ? Object.fromEntries(fields)
          : { form: result.error ?? "We couldn't save that. Please try again." }
      );
    }
    await refetch();
    // Stays busy: whoever shows the form moves on.
    onDone();
  }

  const problem = (field: string) =>
    errors[field] ? (
      <p id={`${id}-${field}-problem`} role="alert" className="text-sm text-destructive">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {missing.name ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor={`${id}-first`} className="text-sm font-semibold text-foreground">
              First name
            </Label>
            <Input
              id={`${id}-first`}
              autoComplete="given-name"
              required
              value={firstName}
              onChange={(event) => setFirstName(event.target.value)}
              className={authInputClass}
            />
            {problem("firstName")}
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-last`} className="text-sm font-semibold text-foreground">
              Last name
            </Label>
            <Input
              id={`${id}-last`}
              autoComplete="family-name"
              required
              value={lastName}
              onChange={(event) => setLastName(event.target.value)}
              className={authInputClass}
            />
            {problem("lastName")}
          </div>
        </div>
      ) : null}
      {missing.phone ? (
        <div className="space-y-2">
          <Label htmlFor={`${id}-phone`} className="text-sm font-semibold text-foreground">
            Phone number
          </Label>
          <Input
            id={`${id}-phone`}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            placeholder="(555) 555-5555"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            className={authInputClass}
          />
          {problem("phoneNumber") ?? (
            <p className="text-sm text-muted-foreground">
              So the crew can reach you about your trip.
            </p>
          )}
        </div>
      ) : null}
      {problem("form")}
      <Button type="submit" className={authPrimaryButtonClass} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Saving" /> : "Continue"}
      </Button>
    </form>
  );
}
