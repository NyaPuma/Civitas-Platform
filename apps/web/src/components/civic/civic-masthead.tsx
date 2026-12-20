import type { LocaleCode, SessionUser } from "@civitas/contracts";
import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "@/components/language-switcher";
import { TenantLogo } from "@/components/tenant-logo";
import type { WebTenant } from "@/lib/tenant";
import { CivicNav } from "./civic-nav.tsx";

export interface IdentityModel {
  name: string;
  logoUrl: string | null;
  logoAlt: string;
  showWordmark: boolean;
}

/** What the masthead shows for a resolved tenant, or the Civitas default. */
export function identityModel(tenant: WebTenant | null): IdentityModel {
  if (!tenant) {
    return {
      name: "Civitas",
      logoUrl: null,
      logoAlt: "Civitas",
      showWordmark: true,
    };
  }
  const { hasLogo, logoAlt, logoVersion } = tenant.branding;
  return {
    name: tenant.name,
    logoUrl: hasLogo ? `/api/tenant/logo?v=${logoVersion}` : null,
    logoAlt: logoAlt ?? tenant.name,
    showWordmark: !hasLogo,
  };
}

export interface CivicMastheadProps {
  tenant: WebTenant | null;
  locale: LocaleCode;
  session: SessionUser | null;
}

/**
 * The one sign-out control: a POST to the logout route, rendered only for a
 * signed-in visitor. It sits in the masthead's always-visible utility bar, not
 * in the mobile disclosure, so a shared workstation can always end the session.
 */
export function MastheadSignOut({
  signedIn,
  label,
}: {
  signedIn: boolean;
  label: string;
}) {
  if (!signedIn) return null;
  return (
    <form className="masthead-signout" action="/api/auth/logout" method="post">
      <button type="submit">{label}</button>
    </form>
  );
}

/**
 * The record's masthead: tenant identity, section navigation and language.
 * The switcher keeps `.locale-bar` for its e2e locator; below 1024 px the
 * navigation collapses into the native `<details>` disclosure.
 */
export async function CivicMasthead({
  tenant,
  locale,
  session,
}: CivicMastheadProps) {
  const t = await getTranslations("nav");
  const tCommon = await getTranslations("common");
  const identity = identityModel(tenant);
  return (
    <header className="civic-masthead">
      <div className="app-identity">
        <TenantLogo logoUrl={identity.logoUrl} logoAlt={identity.logoAlt} />
        {tenant ? (
          <div className="app-identity-text">
            <span className="app-tenant-name">{identity.name}</span>
            <span className="app-civitas-caption">Civitas</span>
          </div>
        ) : null}
      </div>
      <div className="civic-masthead-nav">
        <CivicNav session={session} />
      </div>
      <details className="civic-menu">
        <summary>{t("menu")}</summary>
        <CivicNav session={session} />
      </details>
      <div className="locale-bar">
        <LanguageSwitcher locale={locale} />
        <MastheadSignOut
          signedIn={Boolean(session)}
          label={tCommon("signOut")}
        />
      </div>
    </header>
  );
}
