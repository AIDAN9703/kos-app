"use client";

import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import {
  TERM_DESTINATIONS,
  TERM_LENGTHS,
  type Experience,
} from "@/features/_marketing/experiences/experiences";
import {
  experienceInquirySchema,
  type ExperienceFormData,
  type ExperienceFormInput,
} from "@/features/inquiries/inquiry.validation";
import { submitExperienceInquiryAction } from "@/features/inquiries/public-inquiry.actions";
import { EmailOffersLine } from "@/features/marketing/components/public/EmailOffersLine";
import { TextConsentBoxes } from "@/features/marketing/components/public/TextConsentBoxes";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/shared/components/ui/form";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";

type TextField = "name" | "email" | "phone" | "date" | "guests" | "budget";
type ChoiceField = "detail" | "duration" | "destination";

const labelClass = "text-meta font-medium text-foreground";
const optional = <span className="ml-1 font-normal text-muted-foreground">optional</span>;

/**
 * The request form on an experience page: who, when, how many, the page's own
 * question (the occasion, the activities, the kind of fishing; a term
 * charter's length and destination) and a note. It lands as a lead that names
 * the experience (submitExperienceInquiry). Once sent, the form gives way to a
 * line saying so.
 */
export default function ExperienceRequestForm({
  slug,
  form: { title, pick, notes },
}: Pick<Experience, "slug" | "form">) {
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const term = slug === "term-charters";
  const form = useForm<ExperienceFormInput, unknown, ExperienceFormData>({
    resolver: zodResolver(experienceInquirySchema),
    defaultValues: {
      experience: slug,
      name: "",
      email: "",
      phone: "",
      date: "",
      guests: "",
      budget: "",
      detail: "",
      duration: "",
      destination: "",
      message: "",
      termsAgreed: false,
      smsConsent: false,
      offerTextsConsent: false,
    },
  });
  const busy = form.formState.isSubmitting;

  async function send(values: ExperienceFormData) {
    setFailed(null);
    const result = await submitExperienceInquiryAction(values).catch(() => null);
    if (result?.success) return setSent(true);
    setFailed(result?.error ?? "We couldn't send that. Please try again, or call us.");
  }

  if (sent) {
    return (
      <div role="status">
        <p className="text-lead font-semibold text-foreground">Request sent</p>
        <p className="mt-1 text-body text-foreground">
          Thanks. We&apos;ll reply within 24 hours with boats that fit.
        </p>
      </div>
    );
  }

  const text = (
    name: TextField,
    label: string,
    props: React.ComponentProps<"input"> & { required?: boolean } = {}
  ) => {
    const { required, ...input } = props;
    return (
      <FormField
        control={form.control}
        name={name}
        render={({ field }) => (
          <FormItem className="space-y-1.5">
            <FormLabel className={labelClass}>
              {label}
              {required ? null : optional}
            </FormLabel>
            <FormControl>
              <Input {...input} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    );
  };

  const choice = (name: ChoiceField, label: string, options: readonly string[]) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem className="space-y-1.5">
          <FormLabel className={labelClass}>
            {label}
            {optional}
          </FormLabel>
          <Select onValueChange={field.onChange} value={field.value ?? ""}>
            <FormControl>
              <SelectTrigger>
                <SelectValue placeholder="Select" />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  return (
    <Form {...form}>
      <form noValidate onSubmit={form.handleSubmit(send)} className="space-y-4">
        <h2 className="text-heading font-semibold text-foreground">{title}</h2>

        {text("name", "Name", { autoComplete: "name", required: true })}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text("email", "Email", { type: "email", autoComplete: "email", required: true })}
          {text("phone", "Phone", { type: "tel", autoComplete: "tel", required: true })}
          {text("date", term ? "Start date" : "Date", { type: "date" })}
          {text("guests", "Guests", { type: "number", min: 1, inputMode: "numeric" })}
          {term ? choice("duration", "Length", TERM_LENGTHS) : null}
          {term ? choice("destination", "Destination", TERM_DESTINATIONS) : null}
          {pick && !pick.many ? choice("detail", pick.label, pick.options) : null}
          {text("budget", "Budget (USD)", { inputMode: "numeric" })}
        </div>

        {pick?.many ? (
          <FormField
            control={form.control}
            name="detail"
            render={({ field }) => {
              const picked = field.value ? field.value.split(", ") : [];
              return (
                <FormItem className="space-y-1.5">
                  <p className={labelClass}>
                    {pick.label}
                    {optional}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {pick.options.map((option) => {
                      const on = picked.includes(option);
                      return (
                        <Button
                          key={option}
                          type="button"
                          size="chip"
                          variant={on ? "default" : "secondary"}
                          aria-pressed={on}
                          onClick={() =>
                            field.onChange(
                              pick.options
                                .filter((o) => (o === option ? !on : picked.includes(o)))
                                .join(", ")
                            )
                          }
                        >
                          {option}
                        </Button>
                      );
                    })}
                  </div>
                </FormItem>
              );
            }}
          />
        ) : null}

        <FormField
          control={form.control}
          name="message"
          render={({ field }) => (
            <FormItem className="space-y-1.5">
              <FormLabel className={labelClass}>
                Notes
                {optional}
              </FormLabel>
              <FormControl>
                <Textarea placeholder={notes} className="min-h-20" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="termsAgreed"
          render={({ field }) => (
            <FormItem className="space-y-1.5">
              <div className="flex flex-row items-start gap-3">
                <FormControl>
                  <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                </FormControl>
                <FormLabel className="cursor-pointer text-sm font-normal text-foreground">
                  I agree to the{" "}
                  <Link href="/terms-of-service" className="font-medium text-primary underline">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link href="/privacy" className="font-medium text-primary underline">
                    Privacy Policy
                  </Link>
                </FormLabel>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
        <TextConsentBoxes />
        <EmailOffersLine line="also" />

        {failed ? (
          <p role="alert" className="text-sm text-destructive">
            {failed}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={busy} className="w-full">
          {busy ? "Sending…" : "Send request"}
        </Button>
      </form>
    </Form>
  );
}
