"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { SUPPORTED_LOCALES, type LocaleCode } from "@civitas/contracts";

export function LanguageSwitcher({ locale }: { locale: LocaleCode }) {
  const router = useRouter();
  const t = useTranslations();

  async function onChange(event: React.ChangeEvent<HTMLSelectElement>) {
    await fetch("/api/locale", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ locale: event.target.value }),
    });
    router.refresh();
  }

  return (
    <label className="locale-switcher">
      <span className="sr-only">{t("common.language")}</span>
      <select
        value={locale}
        onChange={onChange}
        aria-label={t("common.language")}
      >
        {SUPPORTED_LOCALES.map((supported) => (
          <option key={supported.code} value={supported.code}>
            {supported.nativeName}
          </option>
        ))}
      </select>
    </label>
  );
}
