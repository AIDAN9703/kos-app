import { permanentRedirect } from "next/navigation";

/**
 * There's no contact page any more (2026-11): the FAQ answers first, and its
 * last section has the team's email and phone. Old links land there.
 */
export default function ContactPage(): never {
  permanentRedirect("/faq#contact");
}
