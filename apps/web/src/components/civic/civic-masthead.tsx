import Link from "next/link";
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
  const homeHref = session ? "/workspace" : "/";
  return (
    <header className="civic-masthead">
      <div className="civic-masthead-inner">
        <Link className="app-identity" href={homeHref}>
          {identity.logoUrl || !tenant ? (
            <TenantLogo logoUrl={identity.logoUrl} logoAlt={identity.logoAlt} />
          ) : null}
          {tenant ? (
            <div className="app-identity-text">
              <span className="app-tenant-name">{identity.name}</span>
              <span className="app-civitas-caption">Civitas</span>
            </div>
          ) : null}
        </Link>
        <div className="civic-masthead-nav">
          <CivicNav session={session} variant="desktop" />
        </div>
        <div className="locale-bar">
          <Link
            className="masthead-search-link"
            href="/search"
            aria-label={t("search")}
            title={t("search")}
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </Link>
          <LanguageSwitcher locale={locale} />
          {session ? (
            <MastheadSignOut signedIn={true} label={tCommon("signOut")} />
          ) : (
            <Link className="masthead-signin" href="/login">
              {tCommon("signIn")}
            </Link>
          )}
        </div>
        <details className="civic-menu">
          <summary>{t("menu")}</summary>
          <CivicNav session={session} variant="mobile" />
        </details>
      </div>
    </header>
  );
}
