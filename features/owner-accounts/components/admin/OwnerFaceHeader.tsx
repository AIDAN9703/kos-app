import type { ReactNode } from "react";
import { OpenAsOwnerButton } from "@/features/owner-dashboard/components/OpenAsOwnerButton";
import { ContactButtons } from "@/features/people/components/ContactButtons";
import { PersonRoleChips, PersonTag } from "@/features/people/components/PersonRoleChips";
import { GlassHero, RecordTitle } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { zelleLabel } from "../../owner-accounts.constants";
import type { OwnerAccountDetail } from "../../owner-accounts.types";
import { OwnerMenu } from "./OwnerMenu";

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
 * pages have none): RecordTitle with the owner's chips above the name and
 * one line of facts under it (how they're paid, who uses the portal), then
 * Email and Call on the left and the actions on the right. KOS fleet carries
 * "Kept by KOS" and no payout facts. With no way to reach them, a line under
 * says so, with the gold Add contact. The address and number themselves are
 * the Details rows, where they're edited.
 */
export function OwnerFaceHeader({ account }: { account: OwnerAccountDetail }) {
  const noContact = !account.isHouse && !account.contactEmail && !account.contactPhone;
  const canDelete = !account.isHouse && account.boats.length === 0;
  const boats = `${account.boats.length} ${account.boats.length === 1 ? "boat" : "boats"}`;
  return (
    <GlassHero labelledBy="owner-title">
      <div className="flex flex-col gap-5 p-5">
        <RecordTitle
          id="owner-title"
          back="/admin/people?role=owner"
          above={
            <PersonRoleChips roles={["owner"]}>
              {account.isHouse ? <PersonTag>Kept by KOS</PersonTag> : null}
            </PersonRoleChips>
          }
          title={account.name}
          meta={
            <p>
              {account.isHouse ? (
                `${boats} KOS owns or holds`
              ) : (
                <>
                  <span className="whitespace-nowrap">{paidBy(account)}</span>
                  {" · "}
                  <span className="whitespace-nowrap">{portal(account)}</span>
                </>
              )}
            </p>
          }
        />
        {account.isHouse && !account.contactEmail && !account.contactPhone ? null : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ContactButtons email={account.contactEmail} phone={account.contactPhone} />
            {account.isHouse ? null : (
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <OpenAsOwnerButton accountId={account.id} />
                {canDelete ? <OwnerMenu accountId={account.id} name={account.name} /> : null}
              </div>
            )}
          </div>
        )}
      </div>
      {noContact ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-glass-border px-5 py-4">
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
