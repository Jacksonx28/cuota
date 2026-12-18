import type { MetadataRoute } from "next";

const SITE = "https://getcuota.vercel.app";
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/create", "/how-it-works", "/my-bills", "/pool/demo"].map((path) => ({
    url: `${SITE}${path}`,
    changeFrequency: "weekly",
    priority: path === "" ? 1 : 0.7,
  }));
}
