import type { Metadata } from "next";
import type { ReactNode } from "react";
import {
  Atkinson_Hyperlegible,
  IBM_Plex_Sans,
  Noto_Sans_Arabic,
  Noto_Sans_Devanagari,
  Noto_Sans_Hebrew,
  Noto_Sans_Thai,
  Source_Serif_4,
} from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { isRtlLocale } from "@civitas/contracts";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { CivicShell } from "@/components/civic/civic-shell";
import { PwaRegister } from "@/components/pwa-register";
import { AlertBanner } from "@/components/alert-banner";
import { brandingStyle } from "@/lib/branding";
import { resolveTenant } from "@/lib/tenant";

// preload: false keeps brand faces out of the initial document; the browser
// downloads a face only when text actually uses it.
const atkinson = Atkinson_Hyperlegible({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "700"],
  variable: "--font-atkinson",
  display: "swap",
  preload: false,
});

const sourceSerif = Source_Serif_4({
  subsets: ["latin", "latin-ext", "vietnamese"],
  variable: "--font-source-serif",
  display: "swap",
  preload: false,
});

const plexSans = IBM_Plex_Sans({
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["400", "700"],
  variable: "--font-plex",
  display: "swap",
  preload: false,
});

const notoArabic = Noto_Sans_Arabic({
  subsets: ["arabic", "latin", "latin-ext"],
  weight: ["400", "700"],
  variable: "--font-noto-arabic",
  display: "swap",
  preload: false,
});

const notoHebrew = Noto_Sans_Hebrew({
  subsets: ["hebrew", "latin", "latin-ext"],
  weight: ["400", "700"],
  variable: "--font-noto-hebrew",
  display: "swap",
  preload: false,
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari", "latin", "latin-ext"],
  weight: ["400", "700"],
  variable: "--font-noto-devanagari",
  display: "swap",
  preload: false,
});

const notoThai = Noto_Sans_Thai({
  subsets: ["thai", "latin", "latin-ext"],
  weight: ["400", "700"],
  variable: "--font-noto-thai",
  display: "swap",
  preload: false,
});

const fontVariables = [
  atkinson.variable,
  sourceSerif.variable,
  plexSans.variable,
  notoArabic.variable,
  notoHebrew.variable,
  notoDevanagari.variable,
  notoThai.variable,
].join(" ");

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return {
    title: "Civitas",
    description: t("appDescription"),
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [tenant, resolvedLocale, messages] = await Promise.all([
    resolveTenant(),
    getLocale(),
    getMessages(),
  ]);
  // The request config only ever returns a negotiated, supported locale.
  const locale = resolvedLocale as LocaleCode;
  return (
    <html
      lang={locale}
      dir={isRtlLocale(locale) ? "rtl" : "ltr"}
      className={fontVariables}
      style={tenant ? brandingStyle(tenant.branding) : undefined}
    >
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <CivicShell tenant={tenant} locale={locale} banner={<AlertBanner />}>
            {children}
          </CivicShell>
          <PwaRegister />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
