"use client";

import { useQueryState } from "nuqs";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { teamSearchParams } from "../searchParams";

/**
 * Workspace members' gold "Invite member" (in the section's title row, super
 * admins only): opens the Invite sheet.
 */
export function InviteToTeamButton() {
  const [, setInvite] = useQueryState("invite", teamSearchParams.invite);
  return <SectionNewButton label="Invite member" onClick={() => void setInvite(1)} />;
}
