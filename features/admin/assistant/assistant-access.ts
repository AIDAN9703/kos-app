import type { PermissionRequest } from "@/shared/lib/auth/permissions";

/**
 * Who may ask KOS Command, the admin's assistant: staff in the admin portal
 * (portal:admin) who see every trip and KOS's economics (trip:view-all and
 * trip:view-economics), because its answers read money: margins, owner pay,
 * what KOS keeps. Admins, super admins and Finance. Its page and its route
 * both ask this, and each tool's door checks again.
 */
export const USE_ASSISTANT: PermissionRequest = {
  portal: ["admin"],
  trip: ["view-all", "view-economics"],
};
