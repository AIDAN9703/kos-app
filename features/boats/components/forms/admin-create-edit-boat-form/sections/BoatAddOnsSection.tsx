"use client";

import { useFormContext } from "react-hook-form";
import { PackagePlus } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./GlassCard";
import { FormField, FormItem, FormMessage } from "@/shared/components/ui/form";
import { BoatAddOns } from "@/features/boats/components/forms/BoatAddOns";
import type { AddOnListItem } from "@/features/add-ons/add-on.types";

export function BoatAddOnsSection({ availableAddOns }: { availableAddOns: AddOnListItem[] }) {
  const form = useFormContext();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <PackagePlus className="h-4 w-4" />
          Add-ons offered
        </CardTitle>
        <CardDescription>
          Choose which catalog add-ons this boat offers. Set its price and cost on this boat, or mark one
          included at no charge.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FormField
          control={form.control}
          name="boatAddOns"
          render={({ field }) => (
            <FormItem>
              <BoatAddOns
                value={field.value || []}
                onChange={field.onChange}
                availableAddOns={availableAddOns}
              />
              <FormMessage />
            </FormItem>
          )}
        />
      </CardContent>
    </Card>
  );
}
