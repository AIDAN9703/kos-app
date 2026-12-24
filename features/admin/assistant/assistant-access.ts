import type { PermissionRequest } from "@/shared/lib/auth/permissions";

/**
 * Who may ask the KOS Agent: staff in the admin portal
 * (portal:admin) who see every trip and KOS's economics (trip:view-all and
 * trip:view-economics), because its answers read money: margins, owner pay,
 * what KOS keeps. Admins, super admins and Finance. Its page and its route
 * both ask this, and each tool's door checks again.
 */
export const USE_ASSISTANT: PermissionRequest = {
  portal: ["admin"],
  trip: ["view-all", "view-economics"],
};

/** Who among them also asks it about campaigns and offers: not Finance. */
export const READ_MARKETING: PermissionRequest = { marketing: ["send"] };
