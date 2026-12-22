import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { SettingsFrame } from "@/features/settings/components/SettingsFrame";
import { InviteToTeamButton } from "@/features/team/components/InviteToTeamButton";
import { TeamScreen } from "@/features/team/components/TeamScreen";
import { teamSearchParamsCache } from "@/features/team/searchParams";
import { getTeamPage } from "@/features/team/team.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Team · Settings · Admin" };

export const dynamic = "force-dynamic";

/**
 * Settings > Team (PORTALS 3.5): KOS's own staff, each with their access
 * level and whether they're active, invited or deactivated. Admins, super
 * admins, Operations and Finance read it; super admins invite, change
 * access, resend, withdraw and deactivate. Not the owner portal's Team.
 */
export default async function TeamPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePage(...ADMIN_PAGE_ACCESS.team);
  const { grant } = await teamSearchParamsCache.parse(searchParams);
  const team = await getTeamPage({ grant });
  return (
    <GlassPage>
      <SettingsFrame>
        <GlassHeader title="Team" actions={team.canManage ? <InviteToTeamButton /> : null} />
        <TeamScreen team={team} />
      </SettingsFrame>
    </GlassPage>
  );
}
