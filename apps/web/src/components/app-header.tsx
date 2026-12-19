import type { LocaleCode } from "@civitas/contracts";
import { LanguageSwitcher } from "@/components/language-switcher";
import { TenantLogo } from "@/components/tenant-logo";
import type { WebTenant } from "@/lib/tenant";

export interface IdentityModel {
  name: string;
  logoUrl: string | null;
  logoAlt: string;
  showWordmark: boolean;
}

/** What the header shows for a resolved tenant, or the Civitas default. */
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

/** Global identity bar; the switcher keeps `.locale-bar` for its e2e locator. */
export function AppHeader({
  tenant,
  locale,
}: {
  tenant: WebTenant | null;
  locale: LocaleCode;
}) {
  const identity = identityModel(tenant);
  return (
    <header className="app-header">
      <div className="app-identity">
        <TenantLogo logoUrl={identity.logoUrl} logoAlt={identity.logoAlt} />
        {tenant ? (
          <div className="app-identity-text">
            <span className="app-tenant-name">{identity.name}</span>
            <span className="app-civitas-caption">Civitas</span>
          </div>
        ) : null}
      </div>
      <div className="locale-bar">
        <LanguageSwitcher locale={locale} />
      </div>
    </header>
  );
}
