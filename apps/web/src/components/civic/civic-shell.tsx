import type { ReactNode } from "react";
import type { LocaleCode } from "@civitas/contracts";
import { getSession } from "@/lib/session";
import type { WebTenant } from "@/lib/tenant";
import { CivicMasthead } from "./civic-masthead.tsx";

export interface CivicShellProps {
  tenant?: WebTenant | null;
  locale: LocaleCode;
  children: ReactNode;
}

/**
 * The page frame every route renders into: masthead above, then the content
 * grid. Pages put their own `CivicMarginRail` inside the grid as a sibling of
 * their content, because a layout cannot see page data.
 */
export async function CivicShell({
  tenant = null,
  locale,
  children,
}: CivicShellProps) {
  const session = await getSession();
  return (
    <>
      <CivicMasthead tenant={tenant} locale={locale} session={session} />
      <div className="civic-grid">{children}</div>
    </>
  );
}
