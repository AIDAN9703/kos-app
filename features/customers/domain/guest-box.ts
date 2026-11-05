/**
 * A broker's guest box, Add client and client edits (rule 13.3): an email
 * or phone that is anyone's but their own clients' is refused in these
 * words, and nothing about that guest is shown. refuseOthersGuests throws
 * them; the composer shows them at the guest box. Client-safe, so both
 * sides share them.
 */
export const ALREADY_A_GUEST = "Already a KOS guest. Ask the team.";

/**
 * A broker's old lead whose guest a super admin has since moved to another
 * broker or to KOS: the lead stays theirs to read, and its trip is the
 * team's to build.
 */
export const NOT_YOUR_CLIENT = "This guest isn't your client any more. Ask the team.";
