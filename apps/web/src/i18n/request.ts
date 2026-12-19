import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import type { LocaleCode } from "@civitas/contracts";
import { LOCALE_COOKIE, negotiateLocale } from "../lib/locale.ts";
import { getSession } from "../lib/session.ts";
import { resolveTenant } from "../lib/tenant.ts";

const DEFAULT_LOCALE: LocaleCode = "en-GB";

/**
 * The locale is already validated by `negotiateLocale` (supported set only),
 * so it is safe to use in the import path. Catalogs land per locale over the
 * i18n rollout; until a locale's file exists, fall back to the source catalog.
 */
async function loadMessages(locale: LocaleCode): Promise<Record<string, unknown>> {
  try {
    return (await import(`../../messages/${locale}.json`)).default;
  } catch {
    return (await import(`../../messages/${DEFAULT_LOCALE}.json`)).default;
  }
}

export default getRequestConfig(async () => {
  const [cookieStore, requestHeaders, tenant, session] = await Promise.all([
    cookies(),
    headers(),
    resolveTenant(),
    getSession(),
  ]);
  const locale = negotiateLocale({
    userLocale: session?.locale,
    cookieLocale: cookieStore.get(LOCALE_COOKIE)?.value,
    tenantLocale: tenant?.defaultLocale,
    acceptLanguage: requestHeaders.get("accept-language"),
  });
  return {
    locale,
    messages: await loadMessages(locale),
  };
});
