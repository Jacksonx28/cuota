import type { Metadata } from "next";

const title = "Beneficiary claim | Cuota";
const description = "Only the named beneficiary can claim, with the claim code, at zero XLM.";
export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", siteName: "Cuota", title, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
