import { createSearchParamsCache, parseAsInteger, parseAsString } from "nuqs/server";

/**
 * Settings > Workspace members' URL state, shared by the page and its
 * sheets: ?invite=1 opens Invite (the gold Invite member, the Add person
 * signpost), ?member=<userId> a member's Manage sheet (the person page's
 * "Change access"), and ?grant=<userId> giving an existing
 * login a level (the person page's "Add to workspace").
 */
export const teamSearchParams = {
  invite: parseAsInteger,
  member: parseAsString,
  grant: parseAsString,
};

export const teamSearchParamsCache = createSearchParamsCache(teamSearchParams);
