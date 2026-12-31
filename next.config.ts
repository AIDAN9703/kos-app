import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // node-ical relies on Node built-ins and doesn't survive the server bundler
  // (manifests as "BigInt is not a function"). Load it at runtime instead.
  serverExternalPackages: ["node-ical"],
  // Whether this build is Vercel's ("1") or one made on a computer (""): the
  // browser's bot check starts only on Vercel (instrumentation-client.ts).
  env: { NEXT_PUBLIC_ON_VERCEL: process.env.VERCEL ?? "" },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "ik.imagekit.io",
      },
    ],
    qualities: [75, 80, 85, 90],
  },
  async redirects() {
    return [
      // The page lists from before app/sitemap.ts held every page: Google may still ask for them.
      ...["/sitemap-0.xml", "/server-sitemap-boats.xml"].map((source) => ({
        source,
        destination: "/sitemap.xml",
        permanent: true,
      })),
      // The old password sign-up page: the sign-in card makes accounts now. The query
      // (?callbackUrl=) rides along.
      { source: "/sign-up", destination: "/sign-in", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), payment=(self)",
          },
        ],
      },
      // Pages whose URL carries a secret (a token, a checkout session id):
      // the next page, or another site, never sees it as the referrer. The
      // later entry wins for the same header.
      ...[
        "/bookings/proposal/:path*",
        "/bookings/draft/:path*",
        "/bookings/payment-success",
        "/owner-invite/:path*",
        "/o/:path*",
        "/reset-password",
      ].map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
    ];
  },
};

export default nextConfig;
