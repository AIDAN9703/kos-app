import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActivityTimeline } from "@/features/inquiries/components/ActivityTimeline";
import {
  cancelOwnerInviteAction,
  inviteToOwnerAction,
  removeOwnerMemberAction,
  resendOwnerInviteAction,
  setOwnerMemberRoleAction,
} from "@/features/owner-accounts/owner-accounts.actions";
import {
  contactGetsOwnerPay,
  MOVE_BOATS,
  OPEN_AS_OWNER,
  OWNER_MEMBERS,
  OWNER_TEAM,
} from "@/features/owner-accounts/domain/staff-access";
import {
  getOwnerAccount,
  listMovableBoats,
  listOwnerAccountOptions,
} from "@/features/owner-accounts/owner-accounts.data";
import { OwnerBoatsPanel } from "@/features/owner-accounts/components/admin/OwnerBoatsPanel";
import { OwnerDetailsPanel } from "@/features/owner-accounts/components/admin/OwnerDetailsPanel";
import { OwnerFaceHeader } from "@/features/owner-accounts/components/admin/OwnerFaceHeader";
import { OwnerWaitingPanel } from "@/features/owner-accounts/components/admin/OwnerWaitingPanel";
import { TeamPanel } from "@/features/owner-accounts/components/TeamPanel";
import { getKeptByKosThisMonth } from "@/features/money/money.data";
import { OwnerPayoutsPanel } from "@/features/owner-payouts/components/OwnerPayoutsPanel";
import { getOwnerPayouts } from "@/features/owner-payouts/owner-payouts.data";
import { getOwnerFaceExtras } from "@/features/people/owner-face.data";
import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";
import { SEE_ECONOMICS, SEE_PAYOUTS } from "@/shared/lib/auth/money-access";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";

/** The owner's name · Admin: the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const account = await getOwnerAccount(id).catch(() => null);
  return { title: account ? `${account.name} · Admin` : "Owner · Admin" };
}

/**
 * The owner face (PORTALS 9.7): an owner's whole relationship with KOS on
 * one page. Who's waiting on their OK, their boats, the money (what KOS owes
 * and has paid them, per trip), their team, and their details. KOS fleet has
 * no team or payout setup. Two independent columns (GlassColumns): the boats,
 * the money and an owner's details (the long panel), then their team and
 * activity beside them. KOS fleet's short details take the team's place.
 * On a phone the team comes first until someone joins, so the invite is the
 * first thing there. Open as owner and moving boats show only to a viewer
 * whose permissions allow them (their doors check again). The money loads
 * block by block, each only for a viewer whose permissions allow it, so a
 * missing one leaves its block out and the rest of the page stands: how
 * they're paid and their payouts (payout:view), and KOS fleet's Kept by
 * KOS (trip:view-all and trip:view-economics).
 */
export default async function OwnerFacePage({ params }: { params: Promise<{ id: string }> }) {
  // The page as a whole needs every trip (getOwnerFaceExtras): a role without it gets the
  // "not for your role" page.
  const [{ id }, session] = await Promise.all([params, requirePage(...ADMIN_PAGE_ACCESS.owner)]);
  const account = await getOwnerAccount(id);
  if (!account) notFound();
  const me = session.user;
  const seesKept = can(me, { trip: ["view-all"] }) && can(me, SEE_ECONOMICS);
  const [movable, owners, payouts, extras, keptByKos] = await Promise.all([
    listMovableBoats(),
    listOwnerAccountOptions(),
    can(me, SEE_PAYOUTS) ? getOwnerPayouts(account.id) : null,
    getOwnerFaceExtras(account.id),
    account.isHouse && seesKept ? getKeptByKosThisMonth() : null,
  ]);
  const now = new Date();
  // Shown only with something in it, at the end of the side.
  const activity =
    extras.timeline.length > 0 ? <ActivityTimeline items={extras.timeline} now={now} /> : null;
  // Pencils only where the doors would take the change (updateOwnerAccount, setOwnerTextsAgreed):
  // owner:edit, and while nobody is in the Owner role, owner:members for the contact.
  const contactPays = contactGetsOwnerPay(
    account.members.filter((m) => m.role === "OWNER").map((m) => m.email)
  );
  const details = (
    <OwnerDetailsPanel
      account={account}
      may={{
        edit: can(me, { owner: ["edit"] }),
        contact: !contactPays || can(me, OWNER_MEMBERS),
      }}
    />
  );

  return (
    <GlassPage>
      <div className="flex flex-col gap-5">
        <OwnerFaceHeader account={account} canOpenAsOwner={can(session.user, OPEN_AS_OWNER)} />

        {extras.waiting.length > 0 ? (
          <OwnerWaitingPanel
            ownerName={account.name}
            isHouse={account.isHouse}
            rows={extras.waiting}
          />
        ) : null}

        <GlassColumns
          split="7/5"
          sideFirst={!account.isHouse && account.members.length === 0}
          side={
            <>
              {account.isHouse ? (
                details
              ) : (
                <TeamPanel
                  title="Team"
                  team={{ members: account.members, invites: account.invites }}
                  currentUserId={session.user.id}
                  suggestedEmail={account.contactEmail}
                  memberHrefBase="/admin/directory/"
                  readOnly={!can(me, OWNER_TEAM)}
                  actions={{
                    invite: inviteToOwnerAction.bind(null, account.id),
                    resend: resendOwnerInviteAction.bind(null, account.id),
                    cancel: cancelOwnerInviteAction.bind(null, account.id),
                    setRole: setOwnerMemberRoleAction.bind(null, account.id),
                    remove: removeOwnerMemberAction.bind(null, account.id),
                  }}
                />
              )}
              {activity}
            </>
          }
          sideLabel="About them"
        >
          <OwnerBoatsPanel
            accountId={account.id}
            isHouse={account.isHouse}
            boats={account.boats}
            movable={movable}
            owners={owners}
            canMove={can(session.user, MOVE_BOATS)}
          />
          {payouts && account.payoutSetup ? (
            <OwnerPayoutsPanel
              ownerAccountId={account.id}
              ownerName={account.name}
              isHouse={account.isHouse}
              setup={account.payoutSetup}
              payouts={payouts}
              keptByKos={keptByKos}
            />
          ) : null}
          {account.isHouse ? null : details}
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
