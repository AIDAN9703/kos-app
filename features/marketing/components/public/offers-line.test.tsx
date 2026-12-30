import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/**
 * Marketing email is on for everyone who gives their email (rule 14.2), so
 * every public form that asks for one has to say so, right by its button.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/shared/lib/auth/auth-client", () => ({
  authClient: { getLastUsedLoginMethod: () => null },
  useSession: () => ({ data: null, refetch: async () => undefined }),
}));
// The forms' actions lead to the database and the sign-in server; none is called here.
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/shared/lib/auth/auth", () => ({ auth: {} }));

const { default: ExperienceRequestForm } = await import(
  "@/features/_marketing/experiences/components/ExperienceRequestForm"
);
const { EXPERIENCES } = await import("@/features/_marketing/experiences/experiences");
const { default: RequestToBook } = await import(
  "@/features/_marketing/landing/components/RequestToBook"
);
const { signInSchema, signUpSchema } = await import("@/features/auth/auth.validation");
const { default: AuthForm } = await import("@/features/auth/components/AuthForm");
const { SignInPanel } = await import("@/features/auth/components/SignInPanel");
const { BoatQuestionForm } = await import("@/features/boat-page/components/BoatQuestionForm");
const { InviteSignIn } = await import("@/features/owner-accounts/components/InviteAccept");
const { EmailOffersLine } = await import("./EmailOffersLine");
const { NewsJoined, NewsSignup } = await import("./NewsSignup");

const AGREE =
  "By continuing you agree to our Terms and Privacy Policy, and to offers and news by email. Unsubscribe anytime.";
const ALSO = "You'll also get offers and news by email. Unsubscribe anytime.";

/** What the page says, without its markup. */
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");
const count = (text: string, part: string) => text.split(part).length - 1;
const submit = async () => ({ success: true });

describe("the line itself", () => {
  it("reads as decided, at 14px, with the terms and the privacy page linked", () => {
    const html = renderToStaticMarkup(<EmailOffersLine line="agree" />);
    expect(words(html)).toBe(AGREE);
    expect(html).toContain('href="/terms-of-service"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain("text-meta");
    expect(html).not.toContain("_blank");
    expect(words(renderToStaticMarkup(<EmailOffersLine line="also" />))).toBe(ALSO);
  });

  it("keeps its size on a dark band, and opens the terms beside a booking", () => {
    const dark = renderToStaticMarkup(<EmailOffersLine line="also" className="text-white/75" />);
    expect(dark).toContain('class="text-meta text-white/75"');
    expect(
      count(renderToStaticMarkup(<EmailOffersLine line="agree" newTab />), 'target="_blank"')
    ).toBe(2);
  });
});

describe("the forms", () => {
  it("say it once where an account is made: sign up, and every way of signing in", () => {
    const signUp = renderToStaticMarkup(
      <AuthForm
        type="SIGN_UP"
        schema={signUpSchema}
        defaultValues={{ email: "", firstName: "", lastName: "", phoneNumber: "", password: "" }}
        onSubmit={submit as never}
      />
    );
    const signIn = renderToStaticMarkup(
      <AuthForm
        type="SIGN_IN"
        schema={signInSchema}
        defaultValues={{ email: "", password: "" }}
        onSubmit={submit as never}
      />
    );
    for (const html of [signUp, signIn, renderToStaticMarkup(<SignInPanel />)]) {
      expect(count(words(html), AGREE)).toBe(1);
      expect(count(words(html), "Continue with Google")).toBe(1);
    }
    // Right by the button: nothing between the line and "Create account".
    expect(words(signUp)).toContain(`${AGREE}Create accountorContinue with Google`);
    expect(words(renderToStaticMarkup(<SignInPanel />))).toContain(`Email me a code${AGREE}or`);
  });

  it("say it once on an owner's invite, whose every way in can make an account", () => {
    const html = words(
      renderToStaticMarkup(<InviteSignIn token="t" maskedEmail="r…@example.com" />)
    );
    expect(count(html, AGREE)).toBe(1);
    expect(html).toContain(`${AGREE}orContinue with Google`);
  });

  it("leaves it to the panel around a form that has one", () => {
    const html = renderToStaticMarkup(
      <AuthForm
        type="SIGN_IN"
        schema={signInSchema}
        defaultValues={{ email: "", password: "" }}
        onSubmit={submit as never}
        hideGoogle
      />
    );
    expect(words(html)).not.toContain("offers and news");
  });

  it("say it over the button of each question form, whose terms tick stands already", () => {
    const forms: [string, string][] = [
      [renderToStaticMarkup(<RequestToBook />), `${ALSO}Send request`],
      ...EXPERIENCES.map(({ slug, form }): [string, string] => [
        renderToStaticMarkup(<ExperienceRequestForm slug={slug} form={form} />),
        `${ALSO}Send request`,
      ]),
      [
        renderToStaticMarkup(<BoatQuestionForm boatId="b" boatName="Sea Glass" />),
        `${ALSO}Send question`,
      ],
    ];
    for (const [html, ending] of forms) expect(words(html)).toContain(ending);
  });

  it("the news form asks for an email and nothing else, with a field only bots fill", () => {
    const html = renderToStaticMarkup(<NewsSignup />);
    const inputs = html.match(/<input[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(2);
    const [trap, email] = inputs;
    expect(trap).toContain('name="website"');
    expect(trap).toContain('tabindex="-1"');
    expect(trap!.toLowerCase()).toContain('autocomplete="off"');
    expect(html).toMatch(
      /<div aria-hidden="true"[^>]*><label[^>]*>Leave this empty<\/label><input/
    );
    expect(email).toContain('name="email"');
    expect(email).toContain('type="email"');
    expect(html).not.toContain("checkbox");
    expect(words(html)).toContain(
      "JoinYou'll get offers and news by email. Unsubscribe anytime. See our Privacy Policy."
    );
  });

  it("the news form's answer tells everyone how to undo an unsubscribe, which it can't", () => {
    const html = renderToStaticMarkup(<NewsJoined />);
    expect(words(html)).toBe(
      "Thanks. You're on the list.Unsubscribed before? Sign in and turn on News and offers in your profile."
    );
    expect(html).toContain('href="/profile/settings#notifications"');
  });
});

describe("every public place an email is asked for", () => {
  /** Where the public forms live. Staff screens type other people's emails, and aren't here. */
  const PUBLIC = [
    "app/(root)",
    "app/(auth)",
    "app/(password-link)",
    "app/owner-invite",
    "app/o",
    "features/_marketing",
    "features/auth/components",
    "features/boat-page",
    "features/marketing/components/public",
    "features/owner-accounts/components/InviteAccept.tsx",
    "features/owner-listing",
    "features/search",
    "features/trips/components/book",
    "shared/components/layouts",
  ];
  /** The ones without the line in their own file, and why. */
  const WITHOUT: Record<string, string> = {
    "features/auth/components/EmailCodeSignIn.tsx": "SignInWays shows it, around this step",
    "features/auth/components/PhoneCodeSignIn.tsx":
      "SignInWays and InviteAccept show it, around this step",
    "features/auth/components/ForgotPasswordForm.tsx": "finds an account they already have",
    "features/auth/components/ResetPasswordForm.tsx": "finds an account they already have",
  };

  const files = (path: string): string[] =>
    statSync(path).isDirectory()
      ? readdirSync(path).flatMap((name) => files(join(path, name)))
      : /(?<!\.test)\.tsx$/.test(path)
        ? [path]
        : [];

  it("shows the line, or is listed here with the reason it doesn't", () => {
    const asks = PUBLIC.flatMap(files).filter((path) =>
      /type="email"|type: "email"|autoComplete="email"/.test(readFileSync(path, "utf8"))
    );
    const silent = asks.filter((path) => !readFileSync(path, "utf8").includes("<EmailOffersLine"));
    expect(silent.sort()).toEqual(Object.keys(WITHOUT).sort());
    // Every screen that shows one of those steps says it itself.
    const around = PUBLIC.flatMap(files).filter((path) =>
      /<(EmailCodeSignIn|PhoneCodeSignIn)\b/.test(readFileSync(path, "utf8"))
    );
    expect(around).toContain("features/owner-accounts/components/InviteAccept.tsx");
    for (const path of around) {
      expect(readFileSync(path, "utf8"), path).toContain("<EmailOffersLine");
    }
    // The sign-in page and the booking page both show the one set of steps.
    expect(around).toContain("features/auth/components/SignInWays.tsx");
    expect(asks).toContain("features/marketing/components/public/NewsSignup.tsx");
  });
});
