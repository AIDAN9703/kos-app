"use client";

import Link from "next/link";

import { Checkbox } from "@/shared/components/ui/checkbox";

/**
 * "I agree to the Terms of Service and Cancellation Policy", the tick a guest
 * gives when they book or first pay. The server requires it and records it on
 * the trip (TERMS_VERSION).
 */
export function TermsTick({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-2.5 text-xs leading-5 text-muted-foreground">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        className="mt-0.5"
      />
      <label htmlFor={id} className="cursor-pointer">
        I agree to the{" "}
        <Link
          href="/terms-of-service"
          target="_blank"
          className="font-medium text-primary hover:underline"
        >
          Terms of Service
        </Link>{" "}
        and{" "}
        <Link
          href="/cancellation-policy"
          target="_blank"
          className="font-medium text-primary hover:underline"
        >
          Cancellation Policy
        </Link>
      </label>
    </div>
  );
}
