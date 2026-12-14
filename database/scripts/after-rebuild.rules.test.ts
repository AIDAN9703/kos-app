import { describe, expect, it } from "vitest";
import {
  Refusal,
  disputeStatus,
  idOf,
  methodOf,
  planFor,
  resolveTarget,
} from "./after-rebuild.rules";
import { PROD_BRANCH } from "./target.rules";

const ASKED = { noStripe: false };

const PROD = "postgresql://u:p@ep-prod-123-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const TRIAL = "postgresql://u:p@ep-trial-456-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require";
const REHEARSAL = "postgresql://u:p@ep-rh-789.us-east-1.aws.neon.tech/neondb?sslmode=require";
const PROD_HOST = "ep-prod-123.us-east-1.aws.neon.tech";
// Made-up keys of the right shape: nothing here reaches Stripe.
const TEST_KEY = "sk_test_made_up";
const LIVE_KEY = "sk_live_made_up";
const env = {
  DATABASE_URL: TRIAL,
  PROD_DATABASE_URL: PROD,
  REHEARSAL_DATABASE_URL: REHEARSAL,
  STRIPE_SECRET_KEY: TEST_KEY,
  STRIPE_LIVE_SECRET_KEY: LIVE_KEY,
};
const onRelease = () => PROD_BRANCH;
const neverAsked = () => {
  throw new Error("the branch was asked for");
};
const base = { live: false, noStripe: false, env, branch: neverAsked };

describe("resolveTarget with --live", () => {
  const live = { ...base, live: true, branch: onRelease };

  it("is prod with the live key, once the host is typed back from the release branch", () => {
    for (const typed of [PROD_HOST, "ep-prod-123-pooler.us-east-1.aws.neon.tech"]) {
      const target = resolveTarget({ ...live, confirmProd: typed });
      expect(target).toMatchObject({ key: LIVE_KEY, label: "live" });
      expect(target.url.hostname).toBe(PROD_HOST);
    }
  });

  it("refuses without the host typed back, before it asks for the branch", () => {
    expect(() => resolveTarget({ ...live, branch: neverAsked })).toThrow(
      /--confirm-prod=<prod host>/
    );
  });

  it("refuses another host typed back", () => {
    for (const typed of ["ep-trial-456.us-east-1.aws.neon.tech", "", "prod"]) {
      expect(() => resolveTarget({ ...live, confirmProd: typed, branch: neverAsked })).toThrow(
        /doesn't match/
      );
    }
  });

  it("refuses from any branch but the release branch, and names it", () => {
    expect(() =>
      resolveTarget({ ...live, confirmProd: PROD_HOST, branch: () => "redesign" })
    ).toThrow("Prod is changed from clean-branch only (this is redesign).");
  });

  it("refuses --no-stripe and --url-env", () => {
    expect(() => resolveTarget({ ...live, confirmProd: PROD_HOST, noStripe: true })).toThrow(
      /--no-stripe is for rehearsals/
    );
    expect(() =>
      resolveTarget({ ...live, confirmProd: PROD_HOST, urlEnv: "REHEARSAL_DATABASE_URL" })
    ).toThrow(/--live runs on PROD_DATABASE_URL/);
  });

  it("refuses a missing prod URL, a missing live key and a test key in its place", () => {
    expect(() =>
      resolveTarget({ ...live, confirmProd: PROD_HOST, env: { ...env, PROD_DATABASE_URL: "" } })
    ).toThrow("PROD_DATABASE_URL is not set.");
    expect(() =>
      resolveTarget({
        ...live,
        confirmProd: PROD_HOST,
        env: { ...env, STRIPE_LIVE_SECRET_KEY: undefined },
      })
    ).toThrow("STRIPE_LIVE_SECRET_KEY is not set.");
    expect(() =>
      resolveTarget({
        ...live,
        confirmProd: PROD_HOST,
        env: { ...env, STRIPE_LIVE_SECRET_KEY: TEST_KEY },
      })
    ).toThrow(/not a live key/);
  });
});

describe("resolveTarget without --live", () => {
  it("is DATABASE_URL with the test key, and never asks for the branch", () => {
    const target = resolveTarget(base);
    expect(target).toMatchObject({ key: TEST_KEY, label: "test, DATABASE_URL" });
    expect(target.url.hostname).toBe("ep-trial-456.us-east-1.aws.neon.tech");
  });

  it("a rehearsal: the variable named, and no key with --no-stripe", () => {
    const target = resolveTarget({
      ...base,
      urlEnv: "REHEARSAL_DATABASE_URL",
      noStripe: true,
      env: { ...env, STRIPE_SECRET_KEY: undefined },
    });
    expect(target).toMatchObject({ key: null, label: "no Stripe, REHEARSAL_DATABASE_URL" });
    expect(target.url.hostname).toBe("ep-rh-789.us-east-1.aws.neon.tech");
  });

  it("refuses the prod host under any name, --no-stripe included", () => {
    for (const noStripe of [true, false]) {
      expect(() =>
        resolveTarget({
          ...base,
          noStripe,
          urlEnv: "REHEARSAL_DATABASE_URL",
          env: { ...env, REHEARSAL_DATABASE_URL: PROD.replace("-pooler", "") },
        })
      ).toThrow(/is the prod database. Prod runs with --live only/);
    }
    expect(() => resolveTarget({ ...base, env: { ...env, DATABASE_URL: PROD } })).toThrow(
      /Prod runs with --live only/
    );
  });

  it("refuses when PROD_DATABASE_URL is unset: the prod host can't be ruled out", () => {
    expect(() =>
      resolveTarget({ ...base, env: { ...env, PROD_DATABASE_URL: undefined } })
    ).toThrow(/can't be ruled out/);
  });

  it("refuses --confirm-prod on its own", () => {
    expect(() => resolveTarget({ ...base, confirmProd: PROD_HOST })).toThrow(/goes with --live/);
  });

  it("refuses a live key in the test key's place, and a missing test key", () => {
    expect(() =>
      resolveTarget({ ...base, env: { ...env, STRIPE_SECRET_KEY: LIVE_KEY } })
    ).toThrow(/Test mode needs a test key/);
    expect(() =>
      resolveTarget({ ...base, env: { ...env, STRIPE_SECRET_KEY: undefined } })
    ).toThrow("STRIPE_SECRET_KEY is not set.");
  });

  it("never puts a URL or a key in a refusal", () => {
    const bad = [
      { ...env, DATABASE_URL: PROD },
      { ...env, PROD_DATABASE_URL: undefined },
      { ...env, STRIPE_SECRET_KEY: LIVE_KEY },
    ];
    for (const badEnv of bad) {
      try {
        resolveTarget({ ...base, env: badEnv });
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(Refusal);
        expect((error as Error).message).not.toMatch(/postgresql:|u:p@|sk_(live|test)_/);
      }
    }
  });
});

describe("planFor", () => {
  it("at 0087 (the cutover): the logged disputes, and no stamp yet", () => {
    const plan = planFor({ rebuilt: true, rebuildLog: true, figuresStamp: false }, ASKED);
    expect(plan.refusal).toBeNull();
    expect(plan.disputes).toBe("logged");
    expect(plan.disputesNote).toBeNull();
    expect(plan.stamp).toBe(false);
    expect(plan.stampNote).toMatch(/0105 adds it/);
  });

  it("between 0088 and 0104: no log and no stamp, both said", () => {
    const plan = planFor({ rebuilt: true, rebuildLog: false, figuresStamp: false }, ASKED);
    expect(plan.refusal).toBeNull();
    expect(plan.disputes).toBe("placeholders");
    expect(plan.disputesNote).toMatch(/rebuild_log is gone/);
    expect(plan.stamp).toBe(false);
    expect(plan.stampNote).not.toBeNull();
  });

  it("at the journal's end: the log is gone and said so, and every trip is stamped", () => {
    const plan = planFor({ rebuilt: true, rebuildLog: false, figuresStamp: true }, ASKED);
    expect(plan.refusal).toBeNull();
    expect(plan.disputes).toBe("placeholders");
    expect(plan.disputesNote).toMatch(/rebuild_log is gone \(0088 dropped it\)/);
    expect(plan.disputesNote).toMatch(/not re-synced/);
    expect(plan.stamp).toBe(true);
    expect(plan.stampNote).toBeNull();
  });

  it("the trial's shape before 0088 landed there: the log and the stamp together", () => {
    const plan = planFor({ rebuilt: true, rebuildLog: true, figuresStamp: true }, ASKED);
    expect(plan).toMatchObject({
      refusal: null,
      disputes: "logged",
      disputesNote: null,
      stamp: true,
      stampNote: null,
    });
  });

  it("--no-stripe stamps nothing, at 0087 or at the journal's end, and says why", () => {
    const quiet = { noStripe: true };
    const end = planFor({ rebuilt: true, rebuildLog: false, figuresStamp: true }, quiet);
    expect(end.stamp).toBe(false);
    expect(end.stampNote).toMatch(/--no-stripe/);
    const trial = planFor({ rebuilt: true, rebuildLog: true, figuresStamp: true }, quiet);
    expect(trial.stamp).toBe(false);
    const cutover = planFor({ rebuilt: true, rebuildLog: true, figuresStamp: false }, quiet);
    expect(cutover.stamp).toBe(false);
    expect(cutover.stampNote).toMatch(/0105 adds it/);
  });

  it("refuses a database the rebuild hasn't reached", () => {
    expect(planFor({ rebuilt: false, rebuildLog: false, figuresStamp: false }, ASKED).refusal).toMatch(
      /after 0087/
    );
  });
});

describe("disputeStatus", () => {
  it("sorts Stripe's statuses into the three the app keeps", () => {
    expect(disputeStatus("lost")).toBe("LOST");
    for (const won of ["won", "warning_closed", "prevented"])
      expect(disputeStatus(won)).toBe("WON");
    for (const open of [
      "needs_response",
      "under_review",
      "warning_needs_response",
      "warning_under_review",
    ]) {
      expect(disputeStatus(open)).toBe("OPEN");
    }
  });
});

describe("methodOf", () => {
  it("sorts a charge's method type", () => {
    expect(methodOf("card")).toBe("CARD");
    expect(methodOf("link")).toBe("CARD");
    expect(methodOf("us_bank_account")).toBe("BANK_DEBIT");
    for (const bnpl of ["affirm", "klarna", "afterpay_clearpay", "zip"])
      expect(methodOf(bnpl)).toBe("BNPL");
  });

  it("is null for one the app doesn't sort, so the stored method is kept", () => {
    expect(methodOf("cashapp")).toBeNull();
    expect(methodOf(undefined)).toBeNull();
  });
});

describe("idOf", () => {
  it("reads an id from a string or an expanded object", () => {
    expect(idOf("pi_1")).toBe("pi_1");
    expect(idOf({ id: "pi_2" })).toBe("pi_2");
    expect(idOf(null)).toBeNull();
    expect(idOf(undefined)).toBeNull();
  });
});
