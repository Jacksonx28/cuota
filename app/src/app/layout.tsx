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
import "./dark.css";
import "./motion-flat.css";

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.NODE_ENV === "production"
      ? "https://getcuota.vercel.app"
      : "http://localhost:3000");
const title = "Cuota: everyone pays their share, nobody holds the money";
const description =
  "Family, friends, or any group with the link pool USDC toward one named bill. A Soroban escrow on Stellar releases it only to the named beneficiary, or contributors refund via the keeper if the target is missed (an unlocked match needs organiser cancel to release the match refund).";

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

export const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#294fdb" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1730" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("cuota-theme");if(t!=="dark"&&t!=="light"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;}catch(e){document.documentElement.dataset.theme="light";}})();`,
          }}
        />
      </head>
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
