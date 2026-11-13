import { redirect } from "next/navigation";

/**
 * /profile opens on My trips: a guest's trips are why they sign in. The
 * section's other pages (Messages, KOS Club, Account settings) are in its
 * navigation.
 */
export default function ProfilePage(): never {
  redirect("/profile/trips");
}
