import type { Metadata } from "next";
import { Header, Footer } from "@/components/Chrome";
import { WalletProvider } from "@/lib/wallet";
/* Self-hosted via Fontsource (no Google Fonts request at build or run
   time). Newsreader: a newspaper serif with real optical sizes, chosen
   because a bill is a printed document. Schibsted Grotesk: plain-spoken
   UI text that stays out of the serif's way. IBM Plex Mono for hashes. */
import "@fontsource-variable/newsreader";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./globals.css";
import "./redesign.css";
import "./refinements.css";

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.NODE_ENV === "production"
      ? "https://getcuota.vercel.app"
      : "http://localhost:3000");
const title = "Cuota: everyone pays their share, nobody holds the money";
const description =
  "Family, friends, or any group with the link pool USDC toward one named bill. A Soroban escrow on Stellar releases it only to the named beneficiary, or refunds everyone if the target is missed.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  openGraph: {
    type: "website",
    siteName: "Cuota",
    title,
    description,
    url: siteUrl,
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "A printed Cuota bill showing contributions filling toward a target",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: ["/opengraph-image"],
  },
};

export const viewport = { themeColor: "#294fdb" };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <WalletProvider>
          <a className="skip-link" href="#main-content">
            Skip to content
          </a>
          <Header />
          <main id="main-content">{children}</main>
          <Footer />
        </WalletProvider>
      </body>
    </html>
  );
}
