import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Atkinson_Hyperlegible, Source_Serif_4 } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { isRtlLocale } from "@civitas/contracts";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import { LanguageSwitcher } from "@/components/language-switcher";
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
      className={`${atkinson.variable} ${sourceSerif.variable}`}
      style={tenant ? brandingStyle(tenant.branding) : undefined}
    >
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <div className="locale-bar">
            <span>{tenant?.name ?? "Civitas"}</span>
            <LanguageSwitcher locale={locale} />
          </div>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
