import type { MetadataRoute } from "next";
import { clientEnv } from "@/lib/env";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = clientEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

  return [
    {
      url: baseUrl,
      lastModified: new Date("2026-12-13T00:00:00.000Z"),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
