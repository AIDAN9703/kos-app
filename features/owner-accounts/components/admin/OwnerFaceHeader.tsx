import type { ReactNode } from "react";
import { OpenAsOwnerButton } from "@/features/owner-dashboard/components/OpenAsOwnerButton";
import { ContactBand } from "@/features/people/components/ContactBand";
import { PersonRoleChips, PersonTag } from "@/features/people/components/PersonRoleChips";
import { BackButton } from "@/shared/admin/components/BackButton";
import { GlassHero } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { zelleLabel } from "../../owner-accounts.constants";
import type { OwnerAccountDetail } from "../../owner-accounts.types";
import { OwnerMenu } from "./OwnerMenu";

/** Between the facts; hidden on a phone, where they stack. */
function Dot() {
  return (
    <span aria-hidden className="hidden text-muted-foreground sm:inline">
      ·
    </span>
  );
}

/**
 * "Paid by direct deposit •••4421", "Paid by Zelle (305) 555-0172", or "Not set up" in amber.
 * The owner face's header and the boat page's owner line.
 */
export function paidBy(
  a: Pick<OwnerAccountDetail, "payoutMethod" | "zelleContact" | "stripeReady" | "stripeBankLast4">
): ReactNode {
  if (a.payoutMethod === "ZELLE") {
    return (
      <span>
        Paid by Zelle
        {a.zelleContact ? (
          <b className="font-semibold tabular-nums"> {zelleLabel(a.zelleContact)}</b>
        ) : null}
      </span>
    );
  }
  if (a.payoutMethod === "STRIPE" && a.stripeReady) {
    return (
      <span>
        Paid by direct deposit
        {a.stripeBankLast4 ? (
          <b className="font-semibold tabular-nums"> •••{a.stripeBankLast4}</b>
        ) : null}
      </span>
    );
  }
  return <span className="font-semibold text-warning">Not set up</span>;
}

/** "Portal: 2 people", "Portal: invited", "Portal: no one yet". */
function portal(a: OwnerAccountDetail): ReactNode {
  const n = a.members.length;
  if (n > 0) {
    return (
      <span>
        Portal: <b className="font-semibold">{n === 1 ? "1 person" : `${n} people`}</b>
      </span>
    );
  }
  return <span>Portal: {a.invites.length > 0 ? "invited" : "no one yet"}</span>;
}

/**
 * The owner face's header (PORTALS 9.7), a GlassHero with no photo (people
 * pages have none): the back arrow, the owner's name with its chip, one line
 * of facts (how they're paid, who uses the portal), then how to reach them on
 * the left and the actions on the right. KOS fleet carries "Kept by KOS" and
 * no payout facts. With no way to reach them, a line under says so, with the
 * gold Add contact.
 */
export function OwnerFaceHeader({ account }: { account: OwnerAccountDetail }) {
  const noContact = !account.isHouse && !account.contactEmail && !account.contactPhone;
  const canDelete = !account.isHouse && account.boats.length === 0;
  return (
    <GlassHero labelledBy="owner-title" className="mb-4">
      <div className="flex flex-col gap-5 p-5 md:p-8">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <BackButton href="/admin/people?role=owner" />
            <h1
              id="owner-title"
              className="min-w-0 text-3xl font-semibold leading-tight tracking-tight text-foreground md:text-[40px]"
            >
              {account.name}
            </h1>
            <PersonRoleChips roles={["owner"]}>
              {account.isHouse ? <PersonTag>Kept by KOS</PersonTag> : null}
            </PersonRoleChips>
          </div>
          <p className="flex flex-col gap-1 text-[15px] text-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
            {account.isHouse ? (
              <span>
                {account.boats.length} {account.boats.length === 1 ? "boat" : "boats"} KOS owns or
                holds
              </span>
            ) : (
              <>
                {paidBy(account)}
                <Dot />
                {portal(account)}
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <ContactBand email={account.contactEmail} phone={account.contactPhone} />
          {account.isHouse ? null : (
            <div className="flex flex-wrap items-center gap-2">
              <OpenAsOwnerButton accountId={account.id} />
              {canDelete ? <OwnerMenu accountId={account.id} name={account.name} /> : null}
            </div>
          )}
        </div>
      </div>
      {noContact ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-glass-border px-5 py-4 md:px-8">
          <span className="min-w-0 flex-1 basis-56 text-sm font-semibold text-destructive">
            Add an email or phone so the app can ask for OKs
          </span>
          <Button asChild className="h-10 rounded-full px-5 font-semibold">
            <a href="#owner-details">Add contact</a>
          </Button>
        </div>
      ) : null}
    </GlassHero>
  );
}
