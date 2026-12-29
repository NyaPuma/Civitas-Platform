import type { ReactNode } from "react";
import type { LocaleCode } from "@civitas/contracts";
import { getTranslations } from "next-intl/server";
import { getSession } from "@/lib/session";
import type { WebTenant } from "@/lib/tenant";
import { CivicMasthead } from "./civic-masthead.tsx";

export interface CivicShellProps {
  tenant?: WebTenant | null;
  locale: LocaleCode;
  banner?: ReactNode;
  children: ReactNode;
}

/**
 * The page frame every route renders into: masthead above, optional full-width
 * alert banner outside the content grid, then the content grid. Pages put their
 * own `CivicMarginRail` inside the grid as a sibling of their content, because
 * a layout cannot see page data.
 */
export async function CivicShell({
  tenant = null,
  locale,
  banner = null,
  children,
}: CivicShellProps) {
  const [session, t] = await Promise.all([
    getSession(),
    getTranslations("common"),
  ]);
  return (
    <>
      <a className="skip-link" href="#main-content">
        {t("skipToContent")}
      </a>
      <CivicMasthead tenant={tenant} locale={locale} session={session} />
      {banner}
      <div className="civic-grid">{children}</div>
    </>
  );
}
