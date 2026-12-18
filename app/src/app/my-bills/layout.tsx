import type { Metadata } from "next";

const title = "My bills | Cuota";
const description = "Every bill your wallet organises, contributes to, matches, or is named to receive.";
export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", siteName: "Cuota", title, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
