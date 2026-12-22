"use client";

import { useQueryState } from "nuqs";
import { SettingsNewButton } from "@/features/settings/components/SettingsNewButton";
import { teamSearchParams } from "../searchParams";

/** Team's gold "Invite" (in the section's title row, super admins only): opens the Invite sheet. */
export function InviteToTeamButton() {
  const [, setInvite] = useQueryState("invite", teamSearchParams.invite);
  return <SettingsNewButton label="Invite" onClick={() => void setInvite(1)} />;
}
