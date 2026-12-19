import type { Metadata } from "next";
import type { ReactNode } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { brandingStyle } from "@/lib/branding";
import { resolveTenant } from "@/lib/tenant";

export const metadata: Metadata = {
  title: "Civitas",
  description: "Municipal operations and public information platform",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const tenant = await resolveTenant();
  return (
    <html lang="en" style={tenant ? brandingStyle(tenant.branding) : undefined}>
      <body>{children}</body>
    </html>
  );
}
