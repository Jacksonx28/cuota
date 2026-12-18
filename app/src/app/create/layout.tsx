import type { Metadata } from "next";

const title = "Start a bill | Cuota";
const description = "Name the bill, name who gets paid, share the link. The organiser never holds the money.";
export const metadata: Metadata = {
  title,
  description,
  openGraph: { type: "website", siteName: "Cuota", title, description, images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
