import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { TenantBrandingForm } from "@/components/tenant-branding-form";
import { TenantProfileForm } from "@/components/tenant-profile-form";
import { fetchTenantBranding, fetchTenantProfile } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const t = await getTranslations();
  const tenant = await resolveTenant();
  const session = await getSession();
  const token = await getAccessToken();
  if (!tenant || !session || !token) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>{t("settings.title")}</h1>
          <p>{t("settings.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  const [profile, branding] = await Promise.all([
    fetchTenantProfile(token),
    fetchTenantBranding(token),
  ]);
  if (!profile) {
    return (
      <main className="shell narrow">
        <section className="card">
          <h1>{t("settings.title")}</h1>
          <p>{t("settings.profileUnavailable")}</p>
        </section>
      </main>
    );
  }
  const canEdit = session.permissions.includes("admin:manage");
  return (
    <main className="shell">
      <header className="masthead">
        <div>
          <p className="eyebrow">{t("common.municipalAdministration")}</p>
          <h1>{tenant.name}</h1>
        </div>
        <nav className="masthead-actions">
          <Link className="button ghost" href="/">
            {t("nav.dashboard")}
          </Link>
          <Link className="button ghost" href="/team">
            {t("nav.team")}
          </Link>
        </nav>
      </header>
      <div className="stack">
        <section className="card">
          <div className="card-header">
            <div>
              <h2>{t("settings.profileTitle")}</h2>
              <p className="muted">{t("settings.profileBody")}</p>
            </div>
            <span className="badge">{session.role.replace("_", " ")}</span>
          </div>
          <TenantProfileForm
            initialProfile={profile}
            canEdit={canEdit}
          />
        </section>
        <section className="card">
          <div className="card-header">
            <div>
              <h2>{t("settings.brandingTitle")}</h2>
              <p className="muted">{t("settings.brandingBody")}</p>
            </div>
          </div>
          {branding ? (
            <TenantBrandingForm
              initialBranding={branding}
              canEdit={canEdit}
              tenantName={tenant.name}
            />
          ) : (
            <p className="muted">{t("settings.brandingUnavailable")}</p>
          )}
        </section>
      </div>
    </main>
  );
}
