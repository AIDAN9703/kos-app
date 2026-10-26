import { redirect } from "next/navigation";

/** /admin/people/owners, the owner faces' parent: People with the Owners pill. */
export default function OwnersPage() {
  redirect("/admin/people?role=owner");
}
