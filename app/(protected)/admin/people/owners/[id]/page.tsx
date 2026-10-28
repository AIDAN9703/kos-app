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
import { GlassPage } from "@/shared/admin/components/glass";
import { requireAuth } from "@/shared/lib/utils/auth-utils";

/**
 * The owner face (PORTALS 9.7): an owner's whole relationship with KOS on
 * one page. Who's waiting on their OK, their boats, the money (what KOS owes
 * and has paid them, per trip), their team, and their details. KOS fleet has
 * no team or payout setup.
 */
export default async function OwnerFacePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, session] = await Promise.all([params, requireAuth()]);
  const account = await getOwnerAccount(id);
  if (!account) notFound();
  const [movable, owners, payouts, extras, keptByKos] = await Promise.all([
    listMovableBoats(),
    listOwnerAccountOptions(),
    getOwnerPayouts(account.id),
    getOwnerFaceExtras(account.id),
    account.isHouse ? getKeptByKosThisMonth() : null,
  ]);
  const now = new Date();
  // Last on a phone; on a wide screen an owner's activity moves under the money, the shorter
  // column (their team and details run long). KOS fleet's boat list is the long one, so it stays.
  const activity = (
    <ActivityTimeline
      items={extras.timeline}
      now={now}
      emptyText="Asks, answers and payouts will show here."
    />
  );

  return (
    <GlassPage>
      <OwnerFaceHeader account={account} />

      {extras.waiting.length > 0 ? (
        <div className="mb-4">
          <OwnerWaitingPanel
            ownerName={account.name}
            isHouse={account.isHouse}
            rows={extras.waiting}
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-7">
          <OwnerBoatsPanel
            accountId={account.id}
            isHouse={account.isHouse}
            boats={account.boats}
            movable={movable}
            owners={owners}
          />
          <OwnerPayoutsPanel
            accountId={account.id}
            ownerName={account.name}
            isHouse={account.isHouse}
            setup={account}
            payouts={payouts}
            keptByKos={keptByKos}
          />
          {account.isHouse ? null : <div className="hidden xl:contents">{activity}</div>}
        </div>
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-5">
          {account.isHouse ? null : (
            <TeamPanel
              title="Team"
              team={{ members: account.members, invites: account.invites }}
              canManage
              currentUserId={session.user.id}
              suggestedEmail={account.contactEmail}
              actions={{
                invite: inviteToOwnerAction.bind(null, account.id),
                resend: resendOwnerInviteAction.bind(null, account.id),
                cancel: cancelOwnerInviteAction.bind(null, account.id),
                setRole: setOwnerMemberRoleAction.bind(null, account.id),
                remove: removeOwnerMemberAction.bind(null, account.id),
              }}
            />
          )}
          <OwnerDetailsPanel account={account} />
          {account.isHouse ? activity : <div className="xl:hidden">{activity}</div>}
        </div>
      </div>
    </GlassPage>
  );
}
