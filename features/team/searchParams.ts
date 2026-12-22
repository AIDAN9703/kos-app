import { createSearchParamsCache, parseAsInteger, parseAsString } from "nuqs/server";

/**
 * Settings > Team's URL state, shared by the page and its sheets: ?invite=1
 * opens Invite (the gold Invite, the Add person signpost), ?member=<userId>
 * a member's Manage sheet (the person page's "Change in Team"), and
 * ?grant=<userId> giving an existing login a level (the person page's
 * "Add to the KOS team").
 */
export const teamSearchParams = {
  invite: parseAsInteger,
  member: parseAsString,
  grant: parseAsString,
};

export const teamSearchParamsCache = createSearchParamsCache(teamSearchParams);
