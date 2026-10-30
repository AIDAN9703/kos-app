import type { Metadata } from "next";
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

export const metadata: Metadata = { title: "Team · Owner portal" };

/**
 * The people who can see this owner's boats: Owners (everything, money
 * included) and Managers (boats, calendar and charters). Owners only,
 * reached from the account menu (PORTALS 4.1), so it has a back arrow to
 * Overview; the owner's name is in the top bar.
 */
export default async function OwnerTeamPage() {
  const session = await requireOwnerPortal();
  const view = await getMyOwnerView();
  if (view.role !== "OWNER") redirect("/owner");
  const team = await getMyTeam();

  return (
    <GlassPage width="site">
      <GlassHeader back="/owner" title="Team" />
      <TeamPanel
        title="People with access"
        team={team}
        canManage
        // "Open as owner": the same rows, nothing to invite, change or remove.
        readOnly={view.viewOnly}
        currentUserId={session.user.id}
        actions={{
          invite: inviteToMyOwnerAction,
          resend: resendMyInviteAction,
          cancel: cancelMyInviteAction,
          setRole: setMyMemberRoleAction,
          remove: removeMyMemberAction,
        }}
      />
    </GlassPage>
  );
}
