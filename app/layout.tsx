import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ReactNode } from "react";
import { Toaster } from "@/shared/components/ui/toaster";
import { Figtree, Montserrat } from "next/font/google";
import GoogleMapsScript from "@/shared/lib/providers/GoogleMapsScript";
import { ImageKitProvider } from "@imagekit/next";
import CookiesConsent from "@/shared/components/CookiesConsent";
import ConsentedAnalytics from "@/shared/components/ConsentedAnalytics";
import { NuqsAdapter } from "nuqs/adapters/next/app";

// Figtree is the product's one face (--font-sans); Montserrat is only the
// display face (--font-display: marketing hero h1s, the logo).
const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", display: "swap" });
const montserrat = Montserrat({
  subsets: ["latin"],
  variable: "--font-montserrat",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "KOS Yachts | Luxury Yacht Charters",
    template: "%s | KOS Yachts",
  },
  description:
    "Set sail with KOS Yachts' international fleet. From Miami luxury charters to worldwide parties & events, book unforgettable adventures.",
  // metadataBase is required for relative URLs in metadata fields (like openGraph images)
  metadataBase: new URL("https://www.kosyachts.com"),
  // OpenGraph metadata for social media sharing (Facebook, LinkedIn, etc.)
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: "KOS Yachts",
    // Title and description inherit from root metadata if not specified
    images: [
      {
        url: "/images/herooption22.jpg", // Relative URL - uses metadataBase
        width: 1200,
        height: 630,
        alt: "Luxury yachts in Miami waters - KOS Yachts",
      },
    ],
  },
  // Twitter/X card metadata
  twitter: {
    card: "summary_large_image",
    // Title and description inherit from openGraph if not specified
    images: ["/images/herooption22.jpg"], // Relative URL - uses metadataBase
  },
};

/**
 * Structured data (JSON-LD) for rich search results. It is rendered as a script tag in the
 * body, as Next's JSON-LD guide says: a metadata `other` entry becomes a <meta> tag, which
 * search engines don't read.
 */
const localBusiness = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  name: "KOS Yachts",
  legalName: "Kings of the Sea Management LLC",
  alternateName: "Kings of the Sea",
  description:
    "Luxury yacht charters in Miami with premium boat rentals and private yacht experiences",
  url: "https://www.kosyachts.com",
  logo: "https://www.kosyachts.com/icons/logo.png",
  image: [
    "https://www.kosyachts.com/images/herooption22.jpg",
    "https://www.kosyachts.com/clients/koshat.jpeg",
    "https://www.kosyachts.com/clients/niceyacht.jpg",
  ],
  category: "Yacht Charter",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Miami",
    addressRegion: "FL",
    addressCountry: "US",
  },
  telephone: "+1-305-521-8877",
  priceRange: "$$$",
  serviceArea: {
    "@type": "GeoCircle",
    geoMidpoint: {
      "@type": "GeoCoordinates",
      latitude: 25.7617,
      longitude: -80.1918,
    },
    geoRadius: "50000",
  },
  hasOfferCatalog: {
    "@type": "OfferCatalog",
    name: "Yacht Charter Services",
    itemListElement: [
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "Luxury Yacht Charters",
          description: "Premium yacht charters in Miami",
        },
      },
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "Fishing Charters",
          description: "Professional fishing charters in Miami waters",
        },
      },
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "Private Yacht Experiences",
          description: "Exclusive private yacht charters",
        },
      },
    ],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

const RootLayout = async ({ children }: { children: ReactNode }) => {
  return (
    <html lang="en">
      <head></head>
      <body
        className={`${figtree.className} ${figtree.variable} ${montserrat.variable} antialiased`}
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(localBusiness).replace(/</g, "\\u003c"),
          }}
        />
        <GoogleMapsScript />
        <ImageKitProvider urlEndpoint={process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT || ""}>
          <NuqsAdapter>{children}</NuqsAdapter>
          <Toaster />
          <CookiesConsent />
        </ImageKitProvider>
        {/* Google Tag Manager and GA4, only after the visitor accepts cookies */}
        <ConsentedAnalytics />
      </body>
    </html>
  );
};

export default RootLayout;
