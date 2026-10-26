"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormContext } from "react-hook-form";
import { User } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./GlassCard";
import { FormField, FormItem, FormLabel, FormControl, FormMessage, FormDescription } from "@/shared/components/ui/form";
import { Textarea } from "@/shared/components/ui/textarea";
import { OwnerAccountPicker } from "@/features/owner-accounts/components/OwnerAccountPicker";
import { NewOwnerDialog } from "@/features/owner-accounts/components/admin/NewOwnerButton";
import type { OwnerAccountOption } from "@/features/owner-accounts/owner-accounts.types";

/**
 * Who the boat belongs to. A new boat must pick its owner here (there's no
 * default); one that isn't set up yet is added from the picker's New owner,
 * without leaving the form, and chosen. After that the owner moves on the
 * owner's page (change or correct the owner), which keeps the payouts and
 * history right.
 */
export function OwnerSection({ owners, editable = true }: { owners: OwnerAccountOption[]; editable?: boolean }) {
  const form = useFormContext();
  // Owners added here, until the page is loaded again.
  const [added, setAdded] = useState<OwnerAccountOption[]>([]);
  const [adding, setAdding] = useState<{ name: string } | null>(null);
  const options = [...owners, ...added.filter((a) => !owners.some((o) => o.id === a.id))];
  const ownerId = form.getValues("ownerAccountId") as string | undefined;
  const current = options.find((o) => o.id === ownerId);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <User className="h-4 w-4" />
          Owner
        </CardTitle>
        <CardDescription>Who the boat belongs to and who KOS pays</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!editable ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-glass-inset px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{current?.name}</p>
              <p className="text-xs text-muted-foreground">To move the boat to another owner, use the owner&apos;s page.</p>
            </div>
            {ownerId ? (
              <Link href={`/admin/people/owners/${ownerId}`} className="text-sm font-medium text-foreground underline-offset-4 hover:underline">
                Open owner
              </Link>
            ) : null}
          </div>
        ) : null}
        <div className={editable ? "grid grid-cols-1 gap-6 lg:grid-cols-2" : "hidden"}>
          <FormField
            control={form.control}
            name="ownerAccountId"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel className="text-sm font-medium">
                  Owner <span className="text-red-500">*</span>
                </FormLabel>
                <FormControl>
                  <OwnerAccountPicker
                    owners={options}
                    value={field.value || ""}
                    onChange={field.onChange}
                    onNewOwner={(name) => setAdding({ name })}
                    invalid={Boolean(fieldState.error)}
                    className="h-11 rounded-lg"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <NewOwnerDialog
          open={adding !== null}
          onOpenChange={(open) => {
            if (!open) setAdding(null);
          }}
          initialName={adding?.name ?? ""}
          onCreated={(owner) => {
            setAdded((list) => [...list, owner]);
            form.setValue("ownerAccountId", owner.id, { shouldDirty: true, shouldValidate: true });
          }}
        />

        <FormField control={form.control} name="ownerNotes" render={({ field }) => (
          <FormItem>
            <FormLabel className="text-sm font-medium">Owner Notes</FormLabel>
            <FormControl>
              <Textarea
                {...field}
                value={field.value || ""}
                placeholder="Internal notes about the owner or boat for admin use..."
                className="min-h-[100px] resize-none"
              />
            </FormControl>
            <FormDescription className="text-xs text-muted-foreground">
              Internal notes about the owner or special requirements (visible only to admins)
            </FormDescription>
            <FormMessage />
          </FormItem>
        )} />
      </CardContent>
    </Card>
  );
}
