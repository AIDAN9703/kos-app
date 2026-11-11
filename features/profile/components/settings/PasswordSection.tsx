"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { PasswordInput } from "@/shared/components/ui/password-input";
import { Label } from "@/shared/components/ui/label";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { changePassword } from "@/features/profile/account.actions";

/**
 * Password row: change it, or set a first one for accounts that sign in with
 * Google or a texted code. Saving signs out every other device.
 */
export function PasswordSection({ hasPassword }: { hasPassword: boolean }) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });

  const reset = () => {
    setForm({ currentPassword: "", newPassword: "", confirm: "" });
    setError(null);
    setFieldErrors({});
  };

  if (!editing) {
    return (
      <div className="flex items-start justify-between gap-4 border-b border-border py-4">
        <div>
          <p className="text-meta text-muted-foreground">Password</p>
          {hasPassword ? (
            <p className="mt-0.5 text-body tracking-widest">••••••••</p>
          ) : (
            <p className="mt-0.5 text-body text-muted-foreground">
              Not set. Add one to sign in with your email too.
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => {
            reset();
            setEditing(true);
          }}
        >
          {hasPassword ? "Change" : "Set password"}
        </Button>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) {
      setFieldErrors({ confirm: ["Passwords don't match"] });
      return;
    }
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const result = await changePassword({
      currentPassword: hasPassword ? form.currentPassword : undefined,
      newPassword: form.newPassword,
    });
    setSaving(false);
    if (result.success) {
      setEditing(false);
      reset();
      toast({
        title: hasPassword ? "Password updated" : "Password set",
        description: hasPassword ? "Other devices have been signed out." : undefined,
      });
    } else {
      setError(result.error ?? "We couldn't update your password. Please try again.");
      setFieldErrors(result.fieldErrors ?? {});
    }
  };

  const field = (key: keyof typeof form, label: string, autoComplete: string) => {
    const err = fieldErrors[key]?.[0];
    const id = `password-${key}`;
    return (
      <div>
        <Label htmlFor={id} className="mb-1.5 block">
          {label}
        </Label>
        <PasswordInput
          id={id}
          autoComplete={autoComplete}
          value={form[key]}
          disabled={saving}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          aria-invalid={err ? true : undefined}
        />
        {err ? <p className="mt-1 text-caption text-destructive">{err}</p> : null}
      </div>
    );
  };

  return (
    <form onSubmit={submit} className="border-b border-border py-4">
      <p className="text-body font-semibold">
        {hasPassword ? "Change password" : "Set a password"}
      </p>
      <div className="mt-3 max-w-sm space-y-3">
        {hasPassword ? field("currentPassword", "Current password", "current-password") : null}
        {field("newPassword", "New password", "new-password")}
        {field("confirm", "Confirm new password", "new-password")}
      </div>
      <p className="mt-2 text-caption text-muted-foreground">
        At least 8 characters, with an uppercase letter, a lowercase letter, a number and a symbol.
      </p>
      {error ? <p className="mt-3 text-meta text-destructive">{error}</p> : null}
      <div className="mt-4 flex items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={saving || (hasPassword && !form.currentPassword) || !form.newPassword}
        >
          {saving ? <Loader2 className="animate-spin" /> : null}
          {saving ? "Saving…" : hasPassword ? "Update password" : "Set password"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setEditing(false)}
          disabled={saving}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
