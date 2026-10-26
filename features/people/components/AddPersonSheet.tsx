"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { Loader2 } from "lucide-react";
import { createBrokerAction } from "@/features/commissions/brokers.actions";
import { NewOwnerDialog } from "@/features/owner-accounts/components/admin/NewOwnerButton";
import { RoleToggles } from "@/features/users/components/RoleToggles";
import type { AssignableRole } from "@/features/users/user-roles.constants";
import { createUser } from "@/features/users/user.actions";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/components/ui/sheet";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { addGuestAction } from "../people.actions";
import { peopleSearchParams } from "../searchParams";

type What = "guest" | "owner" | "captain" | "crew" | "broker" | "staff";

const WHAT: { value: What; label: string }[] = [
  { value: "guest", label: "Guest" },
  { value: "owner", label: "Owner" },
  { value: "captain", label: "Captain" },
  { value: "crew", label: "Crew" },
  { value: "broker", label: "Broker" },
  { value: "staff", label: "Staff" },
];

const EMPTY = {
  name: "",
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  commissionPercent: "",
};
type Field = keyof typeof EMPTY;

/** Who signs in: they get an email to choose a password. */
const needsLogin = (what: What) => what === "captain" || what === "crew" || what === "staff";

/**
 * Add person (PORTALS 9.6), from the right-hand sheet at ?new=1: name, email,
 * phone and "What are they?".
 * - A guest is a customer with no login; someone already known by that email
 *   or phone opens instead of being added twice.
 * - An owner opens the New owner sheet.
 * - Captains, crew and staff get a login and an email to choose a password;
 *   captains and crew then fill in their profile on their page.
 * - A broker here is a record with no login, with their rate. A broker who
 *   signs in is added as staff with the Broker role.
 */
export function AddPersonSheet() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useQueryState("new", peopleSearchParams.new);
  const [what, setWhat] = useState<What>("guest");
  const [values, setValues] = useState(EMPTY);
  const [roles, setRoles] = useState<AssignableRole[]>(["admin"]);
  const [isTeam, setIsTeam] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [ownerOpen, setOwnerOpen] = useState(false);

  const reset = () => {
    setWhat("guest");
    setValues(EMPTY);
    setRoles(["admin"]);
    setIsTeam(false);
    setError(null);
    setFieldErrors({});
  };
  const close = () => {
    void setOpen(null);
    reset();
  };

  function done<T>(result: ActionResponse<T>, href: (data: T) => string) {
    setSaving(false);
    if (!result.success || result.data === undefined) {
      setError(result.error ?? "That didn't save.");
      setFieldErrors(result.fieldErrors ?? {});
      return;
    }
    toast({ title: result.message ?? "Added" });
    const to = href(result.data);
    close();
    router.push(to);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (what === "owner") {
      // The sheet steps aside for the New owner sheet (the name typed carries over).
      void setOpen(null);
      setOwnerOpen(true);
      return;
    }
    if (what === "staff" && roles.length === 0) {
      setError("Pick Admin, Broker or both.");
      return;
    }
    setSaving(true);
    if (what === "guest") {
      const result = await addGuestAction({ name: values.name, email: values.email, phone: values.phone });
      done(result, (d) => `/admin/people/${d.customerId}`);
    } else if (what === "broker") {
      const result = await createBrokerAction({
        name: values.name,
        email: values.email,
        phone: values.phone,
        isTeam,
        commissionPercent: values.commissionPercent,
      });
      done(result, (d) => `/admin/people/${d.brokerId}`);
    } else {
      const result = await createUser({
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        phoneNumber: values.phone.trim() || null,
        roles: what === "staff" ? roles : [],
      });
      // Captains and crew go on to their profile, which their page opens.
      done(result, (d) => (what === "staff" ? `/admin/people/${d.id}` : `/admin/people/${d.id}?promote=${what}`));
    }
  }

  const field = (key: Field, label: string, props: React.ComponentProps<typeof Input> = {}) => {
    const message = fieldErrors[key === "phone" && needsLogin(what) ? "phoneNumber" : key]?.[0];
    return (
      <div className="space-y-1.5">
        <Label htmlFor={`add-person-${key}`} className="text-xs font-medium text-muted-foreground">
          {label}
        </Label>
        <Input
          id={`add-person-${key}`}
          value={values[key]}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          aria-invalid={message ? true : undefined}
          className={cn("rounded-xl", message && "border-destructive")}
          disabled={saving}
          autoComplete="off"
          {...props}
        />
        {message ? <p className="text-xs text-destructive">{message}</p> : null}
      </div>
    );
  };

  return (
    <>
      <Sheet open={open === 1} onOpenChange={(next) => (next ? void setOpen(1) : close())}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 bg-card p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-6 py-5 text-left">
            <SheetTitle>Add person</SheetTitle>
            <SheetDescription className="sr-only">Who they are and how to reach them.</SheetDescription>
          </SheetHeader>

          <form id="add-person-form" onSubmit={submit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-muted-foreground">What are they?</legend>
              <div className="-mx-1 max-w-full overflow-x-auto px-1 pt-1 [scrollbar-width:none]">
                <SegmentedPills
                  label="What are they?"
                  size="sm"
                  options={WHAT}
                  value={what}
                  onChange={(next) => {
                    setWhat(next);
                    setError(null);
                    setFieldErrors({});
                  }}
                />
              </div>
            </fieldset>

            {what === "owner" ? (
              <p className="text-sm text-muted-foreground">
                An owner is a person or a business whose boats KOS runs. Continue to set them up.
              </p>
            ) : needsLogin(what) ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {field("firstName", "First name", { required: true, autoFocus: true })}
                  {field("lastName", "Last name", { required: true })}
                </div>
                {field("email", "Email", { type: "email", required: true })}
                {field("phone", "Phone (optional)", { type: "tel", placeholder: "+1 305 555 0123" })}
                {what === "staff" ? (
                  <fieldset className="space-y-2">
                    <legend className="text-xs font-medium text-muted-foreground">Access</legend>
                    <RoleToggles value={roles} onChange={setRoles} disabled={saving} />
                  </fieldset>
                ) : null}
                <p className="text-xs text-muted-foreground">They&apos;ll get an email to choose their password.</p>
              </>
            ) : (
              <>
                {field("name", what === "broker" ? "Name or agency" : "Name", { required: true, autoFocus: true })}
                {field("email", "Email (optional)", { type: "email" })}
                {field("phone", "Phone (optional)", { type: "tel", placeholder: "+1 305 555 0123" })}
                {what === "broker" ? (
                  <>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Team or outside</p>
                      <SegmentedPills
                        label="Team or outside"
                        size="sm"
                        options={[
                          { value: "outside", label: "Outside" },
                          { value: "team", label: "Team" },
                        ]}
                        value={isTeam ? "team" : "outside"}
                        onChange={(v) => setIsTeam(v === "team")}
                      />
                    </div>
                    {field("commissionPercent", "Commission % (optional)", { inputMode: "decimal", placeholder: "10" })}
                    <p className="text-xs text-muted-foreground">
                      No login. To give a broker the broker portal, add them as Staff with the Broker role.
                    </p>
                  </>
                ) : null}
              </>
            )}

            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </form>

          <div className="flex justify-end gap-2 border-t border-border px-6 py-4">
            <Button type="button" variant="glass" className="border-0" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form="add-person-form" className="rounded-full px-5" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              {what === "owner" ? "Continue" : saving ? "Adding…" : "Add"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <NewOwnerDialog
        open={ownerOpen}
        onOpenChange={(next) => {
          setOwnerOpen(next);
          if (!next) reset();
        }}
        initialName={values.name}
        onCreated={(owner) => {
          reset();
          router.push(`/admin/people/owners/${owner.id}`);
        }}
      />
    </>
  );
}
