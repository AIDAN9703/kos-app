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
import { Textarea } from "@/shared/components/ui/textarea";
import {
  Form,
  FormControl,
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
    defaultValues: { adminNotes: "" },
  });

  useEffect(() => {
    if (!open) {
      form.reset({ adminNotes: "" });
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
        title: "That didn't work",
        description: res.error ?? "Unknown error",
        variant: "destructive",
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Make {displayName} a captain</DialogTitle>
          <DialogDescription>
            They can go on trips once their license expiry is on file. Add it in Captain details on
            their page.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="adminNotes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes (optional, only staff see these)</FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      value={field.value || ""}
                      placeholder="Anything ops should know"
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
