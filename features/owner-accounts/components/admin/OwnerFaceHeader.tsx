import type { ReactNode } from "react";
import { OpenAsOwnerButton } from "@/features/owner-dashboard/components/OpenAsOwnerButton";
import { ContactLine } from "@/features/trips/components/shared/ContactLine";
import { GlassHero, RecordTitle } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import type { OwnerPayoutSetup } from "@/features/owner-payouts/payout.types";
import { zelleLabel } from "../../owner-accounts.constants";
import type { OwnerAccountDetail } from "../../owner-accounts.types";
import { OwnerMenu } from "./OwnerMenu";

/** " · waiting for approval" in amber, while a super admin hasn't approved it (B39). */
function waitingNote(state: OwnerPayoutSetup["zelleApproval"]): ReactNode {
  return state === "WAITING" ? (
    <span className="font-semibold text-warning"> · waiting for approval</span>
  ) : null;
}

/**
 * "Paid by direct deposit •••4421", "Paid by Zelle (305) 555-0172", or "Not set up" in amber,
 * with "· waiting for approval" while a super admin hasn't approved it. The owner face's
 * header and the boat page's owner line, for a viewer with payout:view (the setup is
 * null for anyone else, and the line isn't shown).
 */
export function paidBy(
  a: Pick<
    OwnerPayoutSetup,
    | "payoutMethod"
    | "zelleContact"
    | "stripeReady"
    | "stripeBankLast4"
    | "zelleApproval"
    | "bankApproval"
  >
): ReactNode {
  if (a.payoutMethod === "ZELLE") {
    return (
      <span>
        Paid by Zelle
        {a.zelleContact ? (
          <b className="font-semibold tabular-nums"> {zelleLabel(a.zelleContact)}</b>
        ) : null}
        {waitingNote(a.zelleApproval)}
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
        {waitingNote(a.bankApproval)}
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
 * pages have none): RecordTitle with a neutral "Owner account" tag right of
 * the name (pink Owner is only ever a person on a team) and one line of
 * facts under it (how they're paid, for a viewer with payout:view, and who
 * uses the portal), then Open as owner
 * (only for a viewer who may see the owner's money, `canOpenAsOwner`) and ⋯
 * on the right. Their email and phone run along the bottom, each
 * copying on click, like the trip page's; they're edited on the Details
 * rows. KOS fleet carries "Kept by KOS" and no payout facts or buttons. With
 * no way to reach them, the bottom line says so instead, with the gold Add
 * contact.
 */
export function OwnerFaceHeader({
  account,
  canOpenAsOwner,
}: {
  account: OwnerAccountDetail;
  canOpenAsOwner: boolean;
}) {
  const hasContact = Boolean(account.contactEmail || account.contactPhone);
  const noContact = !account.isHouse && !hasContact;
  const canDelete = !account.isHouse && account.boats.length === 0;
  const boats = `${account.boats.length} ${account.boats.length === 1 ? "boat" : "boats"}`;
  return (
    <GlassHero labelledBy="owner-title">
      <div className="flex flex-col gap-5 p-5">
        <RecordTitle
          id="owner-title"
          back="/admin/directory?role=owner"
          title={account.name}
          titleAside={
            <>
              <Badge>Owner account</Badge>
              {account.isHouse ? <Badge>Kept by KOS</Badge> : null}
            </>
          }
          meta={
            <p>
              {account.isHouse ? (
                `${boats} KOS owns or holds`
              ) : (
                <>
                  {account.payoutSetup ? (
                    <>
                      <span className="whitespace-nowrap">{paidBy(account.payoutSetup)}</span>
                      {" · "}
                    </>
                  ) : null}
                  <span className="whitespace-nowrap">{portal(account)}</span>
                </>
              )}
            </p>
          }
        />
        {account.isHouse ? null : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canOpenAsOwner ? <OpenAsOwnerButton accountId={account.id} /> : null}
            {canDelete ? <OwnerMenu accountId={account.id} name={account.name} /> : null}
          </div>
        )}
      </div>
      {hasContact ? (
        <ContactLine
          email={account.contactEmail}
          phone={formatPhoneNumberForDisplay(account.contactPhone) || null}
          assignee={null}
        />
      ) : null}
      {noContact ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-glass-border px-5 py-3">
          <span className="min-w-0 flex-1 basis-56 text-sm font-medium text-warning">
            Add an email or phone so the app can ask them for OKs.
          </span>
          <Button asChild size="pill">
            <a href="#owner-details">Add contact</a>
          </Button>
        </div>
      ) : null}
    </GlassHero>
  );
}
