"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { submitGeneralInquiryAction } from "@/features/inquiries/public-inquiry.actions";
import { EmailOffersLine } from "@/features/marketing/components/public/EmailOffersLine";
import { toast } from "@/shared/lib/hooks/use-toast";
import {
  requestToBookSchema,
  type RequestToBookFormData,
  type RequestToBookFormInput,
} from "@/features/inquiries/inquiry.validation";

//UI Imports
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/shared/components/ui/form";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Button } from "@/shared/components/ui/button";
import { FloatingInput, FloatingTextarea } from "@/shared/components/ui/floating-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";

/* The time picker, dressed to match the floating-label fields beside it
   (FloatingInput, tone "onDark"): no box, one hairline, the same text. */
const selectClass =
  "h-auto w-full rounded-none border-0 border-b border-white/25 bg-transparent px-0 pt-6 pb-2 text-body text-white shadow-none " +
  "hover:border-white/50 focus-visible:border-gold-glow focus-visible:ring-0 " +
  "data-[placeholder]:text-white/55 [&>span]:line-clamp-1";

/* Checkboxes need their own dark treatment — the default navy fill vanishes
   on this background; checked state goes gold like the admin's primary. */
const checkboxClass =
  "border-white/30 data-[state=checked]:border-gold data-[state=checked]:bg-gold data-[state=checked]:text-dark-bg";

const TIME_OF_DAY_OPTIONS = [
  { value: "MORNING", label: "Morning" },
  { value: "AFTERNOON", label: "Afternoon" },
  { value: "EVENING", label: "Evening" },
  { value: "FLEXIBLE", label: "Flexible" },
] as const;

/**
 * The landing page's closing section: one flat navy band, no card. The form
 * sits directly on the section: floating-label fields over hairlines, a
 * single vertical hairline for structure, and one gold CTA.
 */
export default function RequestToBook() {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const form = useForm<RequestToBookFormInput, unknown, RequestToBookFormData>({
    resolver: zodResolver(requestToBookSchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      date: "",
      timeOfDay: undefined,
      budget: "",
      guests: "",
      message: "",
      termsAgreed: false,
      smsConsent: false,
    },
  });

  async function onSubmit(values: RequestToBookFormData) {
    try {
      setIsSubmitting(true);

      const result = await submitGeneralInquiryAction({
        name: values.name,
        email: values.email,
        phone: values.phone,
        date: values.date || undefined,
        timeOfDay: values.timeOfDay || undefined,
        budget: values.budget || undefined,
        guests: values.guests || undefined,
        message: values.message || undefined,
        termsAgreed: values.termsAgreed,
        smsConsent: values.smsConsent,
      });

      if (result.success) {
        toast({
          title: "Request sent",
          description: result.message ?? "We'll reply within 24 hours.",
        });
        form.reset();
      } else {
        toast({
          title: "Couldn't send",
          description: result.error ?? "Please try again.",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Error",
        description: "Something went wrong. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    /* py-16 matches the other navy band (Testimonials); the inner container
       mirrors the page shell (max-w-[1200px] px-4 sm:px-8) so content edges
       line up section to section. [color-scheme:dark] keeps native widgets
       (date picker glyph) legible on navy. */
    <section
      id="request-to-book"
      className="w-full scroll-mt-4 bg-primary py-16 [color-scheme:dark]"
    >
      <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-8">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center lg:gap-0">
          {/* ── The pitch ── */}
          <div className="lg:col-span-5 lg:pr-16">
            {/* Same scale as every other landing-section heading. */}
            <h2 className="text-2xl font-bold leading-tight text-white sm:text-4xl">
              Ready for your next adventure?
            </h2>
            <p className="mt-5 max-w-md text-sm font-light leading-relaxed text-white/70 sm:text-base">
              Tell us the date, group size and budget. We&apos;ll reply within 24 hours with the
              right boat, captain and route. No payment until you approve the plan.
            </p>
            <p className="mt-8 text-sm text-white/60">
              Rather browse and book instantly?{" "}
              <Link
                href="/boats/search"
                className="font-medium text-white underline decoration-gold/60 underline-offset-4 transition-colors hover:decoration-gold"
              >
                Explore the fleet
              </Link>
            </p>
          </div>

          {/* ── The form, directly on the band ── */}
          <div className="lg:col-span-7 lg:border-l lg:border-white/10 lg:pl-16">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field, fieldState }) => (
                      <FloatingInput
                        label="Full name"
                        tone="onDark"
                        autoComplete="name"
                        error={fieldState.error?.message}
                        {...field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field, fieldState }) => (
                      <FloatingInput
                        label="Email"
                        type="email"
                        tone="onDark"
                        autoComplete="email"
                        error={fieldState.error?.message}
                        {...field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="phone"
                    render={({ field, fieldState }) => (
                      <FloatingInput
                        label="Phone"
                        type="tel"
                        tone="onDark"
                        autoComplete="tel"
                        error={fieldState.error?.message}
                        {...field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="guests"
                    render={({ field, fieldState }) => (
                      <FloatingInput
                        label="Guests"
                        type="number"
                        min={1}
                        tone="onDark"
                        error={fieldState.error?.message}
                        {...field}
                      />
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-3">
                  <FormField
                    control={form.control}
                    name="date"
                    render={({ field, fieldState }) => (
                      <FloatingInput
                        label="Preferred date"
                        type="date"
                        tone="onDark"
                        error={fieldState.error?.message}
                        {...field}
                      />
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="timeOfDay"
                    render={({ field }) => (
                      <FormItem className="relative gap-0">
                        {/* A picker always shows a choice, so its label stays lifted. */}
                        <FormLabel className="absolute top-0.5 left-0 text-xs font-normal text-white/55">
                          Time
                        </FormLabel>
                        <FormControl>
                          <Select onValueChange={field.onChange} value={field.value ?? ""}>
                            <SelectTrigger className={selectClass}>
                              <SelectValue placeholder="Flexible" />
                            </SelectTrigger>
                            <SelectContent>
                              {TIME_OF_DAY_OPTIONS.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage className="text-red-300" />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="budget"
                    render={({ field, fieldState }) => (
                      <FloatingInput
                        label="Budget (USD)"
                        inputMode="numeric"
                        tone="onDark"
                        error={fieldState.error?.message}
                        {...field}
                      />
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="message"
                  render={({ field, fieldState }) => (
                    <FloatingTextarea
                      label="Anything else? Occasion, destination, special requests"
                      tone="onDark"
                      error={fieldState.error?.message}
                      {...field}
                    />
                  )}
                />

                <div className="space-y-2.5 border-t border-white/10 pt-5">
                  <FormField
                    control={form.control}
                    name="termsAgreed"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start gap-2.5">
                        <FormControl>
                          <Checkbox
                            className={checkboxClass}
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel className="cursor-pointer text-xs font-normal leading-relaxed text-white/60">
                          I agree to the{" "}
                          <Link
                            href="/terms-of-service"
                            className="font-medium text-white hover:underline"
                          >
                            Terms of Service
                          </Link>{" "}
                          and{" "}
                          <Link href="/privacy" className="font-medium text-white hover:underline">
                            Privacy Policy
                          </Link>
                        </FormLabel>
                        <FormMessage className="text-red-300" />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="smsConsent"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-start gap-2.5">
                        <FormControl>
                          <Checkbox
                            className={checkboxClass}
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel className="cursor-pointer text-xs font-normal leading-relaxed text-white/60">
                          I agree to receive SMS updates. Message &amp; data rates may apply.
                        </FormLabel>
                        <FormMessage className="text-red-300" />
                      </FormItem>
                    )}
                  />
                </div>

                <EmailOffersLine line="also" className="text-white/75" />

                {/* The band's one strong accent — gold, like the admin's main CTA */}
                <Button
                  type="submit"
                  size="lg"
                  className="h-11 w-full rounded-xl bg-gold text-[15px] font-semibold text-dark-bg hover:bg-gold-glow"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "Sending…" : "Send request"}
                </Button>
              </form>
            </Form>
          </div>
        </div>
      </div>
    </section>
  );
}
