import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // node-ical relies on Node built-ins and doesn't survive the server bundler
  // (manifests as "BigInt is not a function"). Load it at runtime instead.
  serverExternalPackages: ["node-ical"],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'lh3.google.com',
      },
      {
        protocol: 'https',
        hostname: 'ik.imagekit.io',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'source.unsplash.com'
      },
    ],
    qualities: [75, 80, 85, 90, 95, 100], // Define allowed quality values
  },
  typescript: {
    ignoreBuildErrors: false, // Re-enable type checking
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
        "/reset-password",
      ].map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
    ];
  },
};

export default nextConfig;
