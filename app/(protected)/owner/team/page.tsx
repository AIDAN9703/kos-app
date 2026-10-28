import { redirect } from "next/navigation";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import {
  cancelMyInviteAction,
  inviteToMyOwnerAction,
  removeMyMemberAction,
  resendMyInviteAction,
  setMyMemberRoleAction,
} from "@/features/owner-accounts/owner-accounts.actions";
import { getMyTeam } from "@/features/owner-accounts/owner-accounts.data";
import { TeamPanel } from "@/features/owner-accounts/components/TeamPanel";
import { getMyOwnerView, requireOwnerPortal } from "@/features/owner-dashboard/owner.data";

/**
 * The people who can see this owner's boats: Owners (everything, money
 * included) and Managers (boats, calendar and charters). Owners only,
 * reached from the account menu (PORTALS 4.1).
 */
export default async function OwnerTeamPage() {
  const session = await requireOwnerPortal();
  const view = await getMyOwnerView();
  if (view.role !== "OWNER") redirect("/owner");
  const team = await getMyTeam();

  return (
    <GlassPage compact>
      {/* One centered column, like Overview and Charters. */}
      <div className="mx-auto w-full max-w-3xl">
        <GlassHeader title="Team" />
        <TeamPanel
          title={view.accountName}
          team={team}
          canManage
          currentUserId={session.user.id}
          actions={{
            invite: inviteToMyOwnerAction,
            resend: resendMyInviteAction,
            cancel: cancelMyInviteAction,
            setRole: setMyMemberRoleAction,
            remove: removeMyMemberAction,
          }}
        />
      </div>
    </GlassPage>
  );
}
