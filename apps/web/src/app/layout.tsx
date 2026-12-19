import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Atkinson_Hyperlegible, Source_Serif_4 } from "next/font/google";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { brandingStyle } from "@/lib/branding";
import { resolveTenant } from "@/lib/tenant";

const atkinson = Atkinson_Hyperlegible({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-atkinson",
  display: "swap",
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-source-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Civitas",
  description: "Municipal operations and public information platform",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const tenant = await resolveTenant();
  return (
    <html
      lang="en"
      className={`${atkinson.variable} ${sourceSerif.variable}`}
      style={tenant ? brandingStyle(tenant.branding) : undefined}
    >
      <body>{children}</body>
    </html>
  );
}
