import type { ReactNode } from "react";

export const metadata = { title: "Create an account" };

/** The sign-up page is a client page, so its tab title is set here. */
export default function SignUpLayout({ children }: { children: ReactNode }) {
  return children;
}
