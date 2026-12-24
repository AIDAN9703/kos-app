"use client";

import { useFormContext } from "react-hook-form";
import {
  OFFER_TEXTS_LABEL,
  TEXT_TERMS,
  TRIP_TEXTS_LABEL,
} from "@/features/marketing/domain/text-words";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { FormControl, FormField, FormItem, FormLabel } from "@/shared/components/ui/form";
import { cn } from "@/shared/lib/utils/general-utils";

interface TextConsent {
  smsConsent?: boolean;
  offerTextsConsent?: boolean;
}

const BOXES = [
  { name: "smsConsent", label: TRIP_TEXTS_LABEL },
  { name: "offerTextsConsent", label: OFFER_TEXTS_LABEL },
] as const;

/**
 * The two boxes a public form has for texts (rules 14.1, 14.9), trips and offers, both empty and
 * neither needed to send the form, and the line carriers ask for under them. For a form whose
 * values have `smsConsent` and `offerTextsConsent`, inside its <Form>. The classes are the form's
 * own look.
 */
export function TextConsentBoxes({
  className,
  itemClassName = "gap-3",
  boxClassName,
  labelClassName = "text-sm text-foreground",
  termsClassName = "text-muted-foreground",
}: {
  className?: string;
  itemClassName?: string;
  boxClassName?: string;
  labelClassName?: string;
  termsClassName?: string;
}) {
  const { control } = useFormContext<TextConsent>();
  return (
    <div className={cn("space-y-2.5", className)}>
      {BOXES.map(({ name, label }) => (
        <FormField
          key={name}
          control={control}
          name={name}
          render={({ field }) => (
            <FormItem className={cn("flex flex-row items-start", itemClassName)}>
              <FormControl>
                <Checkbox
                  className={boxClassName}
                  checked={field.value ?? false}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
              </FormControl>
              <FormLabel className={cn("cursor-pointer font-normal", labelClassName)}>
                {label}
              </FormLabel>
            </FormItem>
          )}
        />
      ))}
      <p className={cn("text-xs leading-relaxed", termsClassName)}>{TEXT_TERMS}</p>
    </div>
  );
}
