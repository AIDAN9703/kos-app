import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import { InviteToTeamButton } from "@/features/team/components/InviteToTeamButton";
import { TeamScreen } from "@/features/team/components/TeamScreen";
import { teamSearchParamsCache } from "@/features/team/searchParams";
import { getTeamPage } from "@/features/team/team.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Workspace members · Settings · Admin" };

export const dynamic = "force-dynamic";

/**
 * Settings > Workspace members (PORTALS 3.5): KOS's own staff, each with
 * their access level and whether they're active, invited or deactivated.
 * Admins, super admins, Operations and Finance read it; super admins
 * invite, change access, resend, withdraw and deactivate. Not the owner
 * portal's Team.
 */
export default async function WorkspaceMembersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.team);
  const { grant } = await teamSearchParamsCache.parse(searchParams);
  const team = await getTeamPage({ grant });
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader
          title="Workspace members"
          actions={team.canManage ? <InviteToTeamButton /> : null}
        />
        <TeamScreen team={team} />
      </SectionFrame>
    </GlassPage>
  );
}
