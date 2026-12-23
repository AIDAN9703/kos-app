"use client";

import { useState } from "react";
import { updateCustomerAction } from "@/features/customers/customers.actions";
import type { ListedPerson } from "@/features/customers/domain/same-person";
import { EditableField } from "@/shared/components/EditableField";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import type { ActionResponse } from "@/shared/lib/types/types";
import type { PersonPageVM } from "../people.types";
import { samePersonWords } from "./people-presentation";
import { VerifiedChip } from "./PersonRows";

/**
 * A guest's own Email row (no login, or one whose address isn't theirs to
 * follow). When someone on the mailing list has the address staff typed, it
 * asks whether they're the same person before anything is saved: a yes makes
 * the two records one, a no leaves both as they were, with the row still open
 * to correct. `verified`: their login has the same address (null when not).
 */
export function GuestEmailRow({
  person,
  verified,
}: {
  person: PersonPageVM;
  verified: boolean | null;
}) {
  const c = person.customer!;
  // Who is asked about stays while the dialog closes, so its words don't jump.
  const [asking, setAsking] = useState<{
    listed: ListedPerson;
    answer: (same: boolean) => void;
  } | null>(null);
  const [open, setOpen] = useState(false);

  async function save(values: Record<string, string | null>): Promise<ActionResponse<null>> {
    const result = await updateCustomerAction(c.id, values);
    const listed = result.samePerson;
    if (!listed) return result;
    const same = await new Promise<boolean>((answer) => {
      setAsking({ listed, answer });
      setOpen(true);
    });
    setOpen(false);
    return same ? updateCustomerAction(c.id, values, listed.id) : result;
  }

  return (
    <>
      <EditableField
        label="Email"
        fields={[{ key: "email", label: "Email", type: "email" }]}
        values={{ email: c.email }}
        aside={verified === null ? null : <VerifiedChip verified={verified} />}
        editDescription={
          person.hasLogin
            ? "Where KOS writes to them. It doesn't change the email they sign in with."
            : "Signing in with this email links their login to them."
        }
        onSave={save}
      />
      <Dialog open={open} onOpenChange={(next) => !next && asking?.answer(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Is this the same person?</DialogTitle>
            <DialogDescription className="break-words">
              {asking ? samePersonWords(c.name, asking.listed) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="glass" size="pill" onClick={() => asking?.answer(false)}>
              Go back
            </Button>
            <Button size="pill" onClick={() => asking?.answer(true)}>
              Same person
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
