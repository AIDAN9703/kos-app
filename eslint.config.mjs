import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";

/**
 * eslint-config-next v16 ships native flat configs — importing them directly
 * replaces the old FlatCompat wrapper, which crashed ESLint 9 with a
 * circular-structure error.
 */
/**
 * The data layer boundary. Pages, routes, actions and components read and
 * change data through a *.data.ts file, which checks who's asking; only data
 * files and services may use a service, and only services may use the
 * database client.
 */
const databaseClient = {
  name: "@/database/db",
  message: "Only services (*.service.ts, services/) may use the database client.",
};
const servicesOnlyForData = {
  group: [
    "@/features/**/*.service",
    "@/features/**/services/*",
    // The marketing site's "services" pages are UI, not data services.
    "!@/features/_marketing/**",
    "@/shared/lib/services/stripe.service",
  ],
  message: "Use a *.data.ts file — it checks who's asking. Only data files and services may use services.",
};

/**
 * The rebuild's layers (docs/ARCHITECTURE.md 1.1 and 1.5). Flat config doesn't
 * merge a rule's options: the LAST block that matches a file wins. So the
 * blocks below run from broad to specific, and each layer's block carries that
 * layer's whole ban list. They use the TypeScript rule, which allows type-only
 * imports, and turn the core rule above off for the files they cover. Until
 * wave 4 they cover the new folders only.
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
  legacy: "The old booking model is being deleted. Use the new modules.",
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
    "**/owner-payouts.service",
    "**/owner-payouts.data",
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
/** One layer's rules: the core rule off, and the TypeScript rule with the whole ban list. */
const ban = (groups, message, extra = {}) => ({
  "no-restricted-imports": "off",
  "@typescript-eslint/no-restricted-imports": [
    "error",
    { patterns: [{ group: groups.flat(), message, allowTypeImports: true }] },
  ],
  ...extra,
});
// db.transaction / insert / update / delete outside queries and use cases.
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

const NEW_FEATURES =
  "{customers,inquiries,trips,owner-payouts,history,messaging,reports,commissions,jobs}";
const REBUILT = "{payments,availability,boats,app-settings,owner-accounts}"; // new subfolders only, until wave 4
// Doors in kept folders are rewritten during wave 3 and join the door rules in wave 4.
const NEW_DOORS = [
  `features/${NEW_FEATURES}/**/*.data.ts`,
  "features/payments/{checkout,staff-payments,stripe-webhook}.data.ts",
  "features/boats/boat-rates.data.ts",
  "features/auth/two-factor.data.ts",
  "features/*/*-access.ts",
];
// New infrastructure files: the old core rule would flag their imports.
// messaging's send, alerts and recipients are flows and get the flow block below.
const NEW_INFRA = [
  "features/messaging/*.ts",
  "shared/lib/use-case.ts",
  "shared/lib/auth/actor.ts",
  "database/client.ts",
];
// New integrations (1.1): Stripe and Resend wrappers.
const NEW_INTEGRATIONS = [
  "features/*/stripe/**",
  "features/owner-payouts/stripe-connect.ts",
  "shared/lib/services/{resend.client,email-transport}.ts",
];
const LEGACY_FILES = [
  "features/bookings/**",
  "features/booking-groups/**",
  "features/payments/payment.service.ts",
  "features/payments/stripe-settlement.service.ts",
  "features/payments/refund-allocation.ts",
  "features/payments/stripe-event.service.ts",
  "features/payments/payments.data.ts",
  "features/owner-accounts/owner-payouts.service.ts",
  "features/owner-accounts/owner-payouts.data.ts",
  "features/availability/services/**",
  "features/users/claim-guest-bookings.service.ts",
];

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
  // Today's two boundary blocks: unchanged until wave 4 (core no-restricted-imports).
  {
    files: ["**/*.{ts,tsx}"],
    // Services may use the database; Better Auth's config is infrastructure
    // (its hooks call services); migrations live under database/.
    ignores: [
      "features/**/*.data.ts",
      "features/**/*.service.ts",
      "features/bookings/services/**",
      "features/availability/services/**",
      "shared/lib/services/**",
      "shared/lib/auth/auth.ts",
      "database/**",
    ],
    rules: {
      "no-restricted-imports": ["error", { paths: [databaseClient], patterns: [servicesOnlyForData] }],
    },
  },
  {
    // Data files call services, never the database directly.
    files: ["features/**/*.data.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [databaseClient] }],
    },
  },
  // UI: from wave 1, banned from the new internals (old UI doesn't import them).
  // `@/database/schema` stays allowed: 5 kept components read pg enum lists (`boatCategoryEnum.enumValues`).
  {
    files: [
      "app/**/*.{ts,tsx}",
      "features/**/*.tsx",
      "features/**/*.actions.ts",
      "features/**/hooks/**",
      "shared/components/**",
      "shared/admin/**",
    ],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [...G.client, ...G.queries, ...G.useCases, ...G.runner, ...G.services],
              message: msg.ui,
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    files: NEW_INFRA,
    // Actions keep the UI block's ban.
    ignores: ["features/**/*.actions.ts"],
    rules: ban([G.doors, G.actions, G.ui, G.legacy], msg.flows),
  },
  {
    files: NEW_INTEGRATIONS,
    rules: ban(
      [G.client, G.schema, G.queries, G.useCases, G.runner, G.doors, G.actions, G.ui, G.legacy],
      msg.integrations
    ),
  },
  {
    files: NEW_DOORS,
    ignores: LEGACY_FILES,
    rules: ban([G.schema, G.writes, G.services, G.components, G.legacy], msg.doors, noDbWrites),
  },
  {
    files: [
      `features/${NEW_FEATURES}/use-cases/*.flow.ts`,
      `features/${REBUILT}/use-cases/*.flow.ts`,
      "features/jobs/**/*.ts",
      "features/messaging/{send,alerts,recipients}.ts",
      "features/inquiries/marketplace-email.ts",
      "features/marketing/*.flow.ts",
    ],
    ignores: ["features/jobs/jobs.data.ts"],
    rules: ban([G.schema, G.doors, G.actions, G.ui, G.legacy], msg.flows, noDbWrites),
  },
  {
    files: [
      `features/${NEW_FEATURES}/use-cases/*.ts`,
      `features/${REBUILT}/use-cases/*.ts`,
      "features/history/log.ts",
    ],
    ignores: ["**/*.flow.ts", "features/jobs/**"],
    rules: ban([G.client, G.schema, G.doors, G.actions, G.services, G.ui, G.legacy], msg.useCases, {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name='transaction']",
          message:
            "Use trySavepoint(ctx, …) for a step that may fail; use cases never open a transaction.",
        },
      ],
    }),
  },
  {
    files: [`features/${NEW_FEATURES}/queries/**`, `features/${REBUILT}/queries/**`],
    rules: ban(
      [G.client, G.useCases, G.runner, G.doors, G.actions, G.services, G.messaging, G.ui, G.legacy],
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
