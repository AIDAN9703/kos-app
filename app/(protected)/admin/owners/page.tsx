import { redirect } from "next/navigation";

/** Owners are People now (PORTALS 3.4): the Owners pill. */
export default function OwnersPage() {
  redirect("/admin/people?role=owner");
}
