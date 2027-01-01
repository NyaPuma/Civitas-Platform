import type { MetadataRoute } from "next";
import { resolveTenant } from "@/lib/tenant";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const tenant = await resolveTenant();
  return {
    name: tenant?.name ?? "Civitas",
    short_name: tenant?.slug ?? "Civitas",
    description: "Municipal portal",
    start_url: "/",
    display: "minimal-ui",
    background_color: "#ffffff",
    theme_color: "#1d4ed8",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
