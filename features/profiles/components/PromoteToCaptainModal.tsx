"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
import { Input } from "@/shared/components/ui/input";
import { Textarea } from "@/shared/components/ui/textarea";
import { Switch } from "@/shared/components/ui/switch";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/shared/components/ui/form";
import {
  promoteCaptainFormSchema,
  type PromoteCaptainFormInput,
} from "@/features/profiles/promote-captain.validation";
import { promoteUserToCaptainAction } from "@/features/users/promote-user.actions";
import { useToast } from "@/shared/lib/hooks/use-toast";

interface PromoteToCaptainModalProps {
  userId: string | null;
  displayName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Add person's next step: saving also emails a login that hasn't signed in how to sign in. */
  setUpEmail?: boolean;
}

export function PromoteToCaptainModal({
  userId,
  displayName,
  open,
  onOpenChange,
  setUpEmail = false,
}: PromoteToCaptainModalProps) {
  const router = useRouter();
  const { toast } = useToast();

  const form = useForm<PromoteCaptainFormInput>({
    resolver: zodResolver(promoteCaptainFormSchema),
    defaultValues: {
      uscgLicensed: false,
      licenseType: "",
      licenseNumber: "",
      licenseExpiry: "",
      emergencyContactName: "",
      emergencyContactPhone: "",
      yearsExperience: undefined,
      city: "",
      state: "",
      zip: "",
      adminNotes: "",
    },
  });

  useEffect(() => {
    if (!open) {
      form.reset();
    }
  }, [open, form]);

  async function onSubmit(data: PromoteCaptainFormInput) {
    if (!userId) return;
    const res = await promoteUserToCaptainAction(userId, data, setUpEmail);
    if (res.success) {
      toast({ title: "Captain profile", description: res.message });
      onOpenChange(false);
      router.refresh();
    } else {
      toast({
        title: "Could not promote",
        description: res.error ?? "Unknown error",
        variant: "destructive",
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Make {displayName} a captain</DialogTitle>
          <DialogDescription>
            Saving makes them an active captain, so they can be put on trips once their license
            expiry is on file. If they already have a captain profile, fields left blank keep
            what&apos;s on file.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="uscgLicensed"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <FormLabel>USCG licensed</FormLabel>
                    <FormDescription>Required for most charter operations</FormDescription>
                  </div>
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="licenseType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>License type</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        value={field.value || ""}
                        placeholder="USCG Master, OUPV (6-pack)"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="licenseNumber"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>License number</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="licenseExpiry"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>License expiry</FormLabel>
                  <div className="flex flex-wrap items-center gap-2">
                    <FormControl>
                      <DatePicker
                        value={field.value || null}
                        onChange={field.onChange}
                        invalid={!!fieldState.error}
                        placeholder="The day it runs out"
                        className="sm:w-56"
                      />
                    </FormControl>
                    {/* A day picker can't be emptied, and blank keeps what's on file. */}
                    {field.value ? (
                      <Button
                        type="button"
                        variant="glass"
                        size="pill-sm"
                        onClick={() => field.onChange("")}
                      >
                        Leave blank
                      </Button>
                    ) : null}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="emergencyContactName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Emergency contact name</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="emergencyContactPhone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Emergency contact phone</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="yearsExperience"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Years experience</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
                      max={80}
                      value={field.value === undefined || field.value === null ? "" : field.value}
                      onChange={(e) =>
                        field.onChange(e.target.value === "" ? undefined : e.target.value)
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-3 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="city"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>City</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="state"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>State</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="zip"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>ZIP</FormLabel>
                    <FormControl>
                      <Input {...field} value={field.value || ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="adminNotes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Internal notes</FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      value={field.value || ""}
                      placeholder="Only staff see these"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="glass" size="pill" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="pill" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Saving…" : "Make a captain"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
