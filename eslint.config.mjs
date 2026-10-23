import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";

/**
 * eslint-config-next v16 ships native flat configs — importing them directly
 * replaces the old FlatCompat wrapper, which crashed ESLint 9 with a
 * circular-structure error.
 */
/**
 * The layers (docs/ARCHITECTURE.md 1.1 and 1.5). Flat config doesn't merge a
 * rule's options: the LAST block that matches a file wins. So the blocks below
 * run from broad to specific, and each layer's block carries that layer's whole
 * ban list. They use the TypeScript rule, which allows type-only imports.
 *
 * A pattern matches the import as written, so each "@/" pattern has a "**" twin
 * for the same file reached by a relative path ("./queries/trip.writes").
 */
const msg = {
  pure: "Pure modules take data in and return data.",
  queries: "Queries are SQL only: no use cases, services or messaging.",
  useCases: "Use cases run inside ctx.tx: no database client, schema, services or UI.",
  flows: "Flows orchestrate transactions and outside calls: no schema, doors or UI.",
  doors: "Doors check access, validate, then call one use case or flow, or read.",
  ui: "UI goes through a *.data.ts door or a *.actions.ts action.",
  integrations: "Integrations wrap Stripe, Resend and Twilio: no database, queries or use cases.",
  services: "A kept CRUD service is its area's query layer: no use cases, doors, actions or UI.",
  helpers:
    "Types, validation and helpers stay out of the data layer: no database client, writes, use cases or services.",
  client: "Only services, doors, flows and infrastructure use the database client.",
  legacy: "The old booking model is deleted. Use the new modules.",
};
const components = ["@/features/**/components/*", "**/components/*"];
const G = {
  client: ["@/database/client", "**/database/client"],
  schema: [
    "@/database/schema",
    "@/database/schema/*",
    "**/database/schema",
    "**/database/schema/*",
  ],
  writes: ["@/features/*/queries/*.writes", "**/queries/*.writes"],
  queries: ["@/features/*/queries/*", "**/queries/*"],
  useCases: [
    "@/features/*/use-cases",
    "@/features/*/use-cases/*",
    "**/use-cases",
    "**/use-cases/*",
  ],
  runner: ["@/shared/lib/use-case", "**/lib/use-case"],
  doors: ["@/features/**/*.data", "**/*.data"],
  actions: ["@/features/**/*.actions", "**/*.actions"],
  services: [
    "@/shared/lib/services/*",
    "@/features/*/stripe/*",
    "@/features/owner-payouts/stripe-connect",
    "@/features/marketing/resend-marketing.service",
    "**/lib/services/*",
    "**/stripe/*",
    "**/stripe-connect",
    "**/resend-marketing.service",
  ],
  // The kept CRUD areas' query layer (1.1): doors, flows and other services call them.
  keptServices: [
    "@/features/**/*.service",
    "@/features/search/services/*",
    "**/*.service",
    "**/search/services/*",
  ],
  messaging: ["@/features/messaging/*", "@/features/messaging/use-cases/*", "**/messaging/*"],
  // Doors may use React's cache() and next/headers (1.1); every other layer bans all of `ui`.
  components,
  ui: [...components, "react", "react-dom", "next", "next/*"],
  legacy: [
    "@/features/bookings/*",
    "@/features/bookings/**",
    "@/features/booking-groups/*",
    "@/features/payments/payment.service",
    "@/features/payments/stripe-settlement.service",
    "@/features/payments/refund-allocation",
    "@/features/payments/stripe-event.service",
    "@/features/payments/payments.data",
    "@/features/owner-accounts/owner-payouts.service",
    "@/features/owner-accounts/owner-payouts.data",
    "@/features/availability/services/*",
    "@/features/users/claim-guest-bookings.service",
    "@/database/db",
    "@/database/transaction",
    "@/database/types",
    "@/shared/lib/utils/ops-revenue",
    "@/shared/lib/utils/payment-display",
    "@/shared/lib/utils/pricing-utils",
    "@/shared/lib/services/email.service",
    "**/bookings/*",
    "**/booking-groups/*",
    "**/payment.service",
    "**/stripe-settlement.service",
    "**/refund-allocation",
    "**/stripe-event.service",
    "**/payments.data",
    "**/owner-accounts/owner-payouts.service",
    "**/owner-accounts/owner-payouts.data",
    "**/availability/services/*",
    "**/claim-guest-bookings.service",
    "**/database/db",
    "**/database/transaction",
    "**/database/types",
    "**/utils/ops-revenue",
    "**/utils/payment-display",
    "**/utils/pricing-utils",
    "**/services/email.service",
  ],
};
/**
 * One layer's rules: the core rule off, and the TypeScript rule with the whole
 * ban list. A "!" pattern, last in the list, lets one module back in. `paths`
 * bans single exports of a module ({ name, importNames, message }).
 */
const ban = (groups, message, extra = {}, paths = []) => ({
  "no-restricted-imports": "off",
  "@typescript-eslint/no-restricted-imports": [
    "error",
    {
      ...(paths.length > 0 ? { paths } : {}),
      patterns: [{ group: groups.flat(), message, allowTypeImports: true }],
    },
  ],
  ...extra,
});
// 2, rule 1: only runUseCase and inTransaction call db.transaction.
const noDbTransaction = {
  "no-restricted-syntax": [
    "error",
    {
      selector: "MemberExpression[object.name='db'][property.name='transaction']",
      message:
        "Open a transaction with inTransaction (@/shared/lib/use-case): it adds the select 1 guard.",
    },
  ],
};
// db.transaction / insert / update / delete outside queries, use cases and services.
const noDbWrites = {
  "no-restricted-syntax": [
    "error",
    {
      selector:
        "MemberExpression[object.name='db'][property.name=/^(transaction|insert|update|delete)$/]",
      message: "Writes go through a use case (runUseCase) and a *.writes.ts query.",
    },
  ],
};

// Infrastructure: the use-case runner, the actor, the database client, Better
// Auth's config (its hooks call runUseCase) and messaging's plumbing.
// messaging's send, alerts and recipients are flows and get the flow block below.
const INFRA = [
  "features/messaging/*.ts",
  "shared/lib/use-case.ts",
  "shared/lib/auth/actor.ts",
  "shared/lib/auth/auth.ts",
  "database/client.ts",
];
// Integrations (1.1): Stripe, Resend, Twilio and ImageKit wrappers.
const INTEGRATIONS = [
  "features/*/stripe/**",
  "features/owner-payouts/stripe-connect.ts",
  "features/marketing/resend-marketing.service.ts",
  "shared/lib/services/**",
];
// The kept CRUD areas' services (1.1): their query layer, so they may use the client.
const KEPT_SERVICES = ["features/**/*.service.ts", "features/search/services/**"];

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  prettier,
  {
    rules: {
      // `const { omitted, ...rest } = obj` is the idiomatic way to drop keys;
      // an underscore prefix marks a deliberately unused binding.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { ignoreRestSiblings: true, argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  // Every file: nothing reaches for the old model.
  { files: ["**/*.{js,jsx,mjs,ts,tsx}"], rules: ban([G.legacy], msg.legacy) },
  // Feature and shared code no layer below claims (types, validation, helpers,
  // shared/lib/**): no database client, writes, use cases or services.
  {
    files: ["features/**/*.{ts,tsx}", "shared/**/*.{ts,tsx}"],
    rules: ban(
      [G.client, G.writes, G.useCases, G.runner, G.keptServices, G.services, G.legacy],
      msg.helpers
    ),
  },
  // Tests import what they test; they still never use the database client.
  {
    files: ["features/**/*.test.{ts,tsx}", "shared/**/*.test.{ts,tsx}"],
    rules: ban([G.client, G.legacy], msg.client),
  },
  // UI, including "use server" files under actions/, hooks and helpers under
  // components/, and the Next middleware. `@/database/schema` stays allowed:
  // kept components read pg enum lists (`boatCategoryEnum.enumValues`).
  {
    files: [
      "app/**/*.{ts,tsx}",
      "features/**/*.tsx",
      "features/**/*.actions.ts",
      "features/**/actions/**",
      "features/**/hooks/**",
      "features/**/components/**",
      "shared/components/**",
      "shared/admin/**",
      "proxy.ts",
    ],
    rules: ban(
      [G.client, G.queries, G.useCases, G.runner, G.services, G.keptServices, G.legacy],
      msg.ui
    ),
  },
  {
    files: INFRA,
    // Actions keep the UI block's ban.
    ignores: ["features/**/*.actions.ts"],
    rules: ban([G.doors, G.actions, G.ui, G.legacy], msg.flows, noDbTransaction),
  },
  // The runner itself is the one place that opens a transaction.
  { files: ["shared/lib/use-case.ts"], rules: { "no-restricted-syntax": "off" } },
  {
    files: INTEGRATIONS,
    // A kept service reaches the database, so integrations may not import one.
    // resend-marketing.service is itself an integration.
    rules: ban(
      [
        G.client,
        G.schema,
        G.queries,
        G.useCases,
        G.runner,
        G.doors,
        G.actions,
        G.ui,
        G.legacy,
        ["@/features/**/*.service", "!@/features/marketing/resend-marketing.service"],
      ],
      msg.integrations
    ),
  },
  // A kept service may open inTransaction, never run a use case.
  {
    files: KEPT_SERVICES,
    ignores: INTEGRATIONS,
    rules: ban(
      [G.writes, G.useCases, G.doors, G.actions, G.services, G.messaging, G.components, G.legacy],
      msg.services,
      noDbTransaction,
      [
        {
          name: "@/shared/lib/use-case",
          importNames: ["runUseCase"],
          message: msg.services,
          allowTypeImports: true,
        },
      ]
    ),
  },
  {
    files: ["features/**/*.data.ts", "features/*/*-access.ts"],
    rules: ban([G.schema, G.writes, G.services, G.components, G.legacy], msg.doors, noDbWrites),
  },
  // Three doors make one outside call each: the billing portal (Stripe), the
  // phone sign-in code (Twilio Verify) and the upload signature (ImageKit).
  // Each keeps the door rules with only its own integration let back in.
  ...[
    ["features/profile/profile.data.ts", "@/shared/lib/services/stripe.service"],
    ["features/auth/phone-sign-in.data.ts", "@/shared/lib/services/twilio.service"],
    ["features/media/upload.data.ts", "@/shared/lib/services/imagekit-server"],
  ].map(([file, integration]) => ({
    files: [file],
    rules: ban(
      [G.schema, G.writes, G.services, G.components, G.legacy, [`!${integration}`]],
      msg.doors,
      noDbWrites
    ),
  })),
  {
    files: [
      "features/*/use-cases/*.flow.ts",
      "features/jobs/**/*.ts",
      "features/messaging/{send,alerts,recipients}.ts",
      "features/inquiries/marketplace-email.ts",
      "features/marketing/*.flow.ts",
    ],
    ignores: ["features/jobs/jobs.data.ts"],
    rules: ban([G.schema, G.doors, G.actions, G.ui, G.legacy], msg.flows, noDbWrites),
  },
  {
    files: ["features/*/use-cases/*.ts", "features/history/log.ts"],
    ignores: ["**/*.flow.ts", "features/jobs/**"],
    rules: ban(
      [G.client, G.schema, G.doors, G.actions, G.services, G.keptServices, G.ui, G.legacy],
      msg.useCases,
      {
        "no-restricted-syntax": [
          "error",
          {
            selector: "MemberExpression[property.name='transaction']",
            message:
              "Use trySavepoint(ctx, …) for a step that may fail; use cases never open a transaction.",
          },
        ],
      }
    ),
  },
  {
    files: ["features/*/queries/**"],
    rules: ban(
      [
        G.client,
        G.useCases,
        G.runner,
        G.doors,
        G.actions,
        G.services,
        G.keptServices,
        G.messaging,
        G.ui,
        G.legacy,
      ],
      msg.queries,
      {
        "no-restricted-syntax": [
          "error",
          {
            selector: "MemberExpression[property.name='transaction']",
            message: "Queries never open a transaction.",
          },
        ],
      }
    ),
  },
  {
    files: [
      "shared/domain/**",
      "shared/money/**",
      "features/*/domain/**",
      "features/messaging/templates/**",
    ],
    rules: ban(
      [
        G.client,
        G.schema,
        G.queries,
        G.useCases,
        G.runner,
        G.doors,
        G.actions,
        G.services,
        G.keptServices,
        ["server-only"],
        G.ui,
        G.legacy,
      ],
      msg.pure
    ),
  },
  {
    // Generated output: coverage/ is written by `npm test`.
    ignores: [".next/**", "node_modules/**", "public/**", "coverage/**"],
  },
];

export default eslintConfig;
