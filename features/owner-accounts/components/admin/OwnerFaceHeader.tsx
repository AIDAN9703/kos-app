import type { ReactNode } from "react";
import { OpenAsOwnerButton } from "@/features/owner-dashboard/components/OpenAsOwnerButton";
import { ContactBand } from "@/features/people/components/ContactBand";
import { PersonRoleChips, PersonTag } from "@/features/people/components/PersonRoleChips";
import { BackButton } from "@/shared/admin/components/BackButton";
import { zelleLabel } from "../../owner-accounts.constants";
import type { OwnerAccountDetail } from "../../owner-accounts.types";

function Dot() {
  return (
    <span aria-hidden className="text-muted-foreground">
      ·
    </span>
  );
}

/**
 * "Paid by direct deposit •••4421", "Paid by Zelle (305) 555-0172", or "Not set up" in amber.
 * The owner face's header and the boat page's owner line.
 */
export function paidBy(a: Pick<OwnerAccountDetail, "payoutMethod" | "zelleContact" | "stripeReady" | "stripeBankLast4">): ReactNode {
  if (a.payoutMethod === "ZELLE") {
    return (
      <span>
        Paid by Zelle{a.zelleContact ? <b className="font-semibold tabular-nums"> {zelleLabel(a.zelleContact)}</b> : null}
      </span>
    );
  }
  if (a.payoutMethod === "STRIPE" && a.stripeReady) {
    return (
      <span>
        Paid by direct deposit
        {a.stripeBankLast4 ? <b className="font-semibold tabular-nums"> •••{a.stripeBankLast4}</b> : null}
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
 * The owner face's header (PORTALS 9.7): the owner's name with its chip, one
 * line of facts (how they're paid, who uses the portal), and how to reach
 * them. KOS fleet carries "Kept by KOS" and no payout facts.
 */
export function OwnerFaceHeader({ account }: { account: OwnerAccountDetail }) {
  const noContact = !account.isHouse && !account.contactEmail && !account.contactPhone;
  return (
    <section className="glass-panel mb-4 flex flex-col gap-4 p-5 md:p-6">
      <div className="flex flex-wrap items-center gap-4">
        <BackButton href="/admin/people?role=owner" />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-foreground md:text-3xl">{account.name}</h1>
            <PersonRoleChips roles={["owner"]}>
              {account.isHouse ? <PersonTag>Kept by KOS</PersonTag> : null}
            </PersonRoleChips>
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground/90">
            {account.isHouse ? (
              <span>
                {account.boats.length} {account.boats.length === 1 ? "boat" : "boats"} KOS owns or holds
              </span>
            ) : (
              <>
                {paidBy(account)}
                <Dot />
                {portal(account)}
              </>
            )}
          </p>
          <ContactBand email={account.contactEmail} phone={account.contactPhone} />
        </div>
        {account.isHouse ? null : <OpenAsOwnerButton accountId={account.id} />}
      </div>
      {noContact ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-destructive/10 px-4 py-3 ring-1 ring-inset ring-destructive/30">
          <span className="min-w-0 flex-1 text-sm font-semibold text-destructive">
            Add an email or phone so the app can ask for OKs
          </span>
          <a
            href="#owner-details"
            className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-105"
          >
            Add contact
          </a>
        </div>
      ) : null}
    </section>
  );
}
