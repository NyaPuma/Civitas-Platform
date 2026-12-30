import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CivicMarginRail } from "@/components/civic/civic-margin-rail";
import { CivicSectionHeader } from "@/components/civic/civic-section-header";
import { CivicTabs } from "@/components/civic/civic-tabs";
import { ApiClientsBoard } from "@/components/api-clients-board";
import { MfaSettings } from "@/components/mfa-settings";
import { PrivacyBoard } from "@/components/privacy-board";
import { SessionsBoard } from "@/components/sessions-board";
import { TenantBrandingForm } from "@/components/tenant-branding-form";
import { TenantProfileForm } from "@/components/tenant-profile-form";
import { fetchTenantBranding, fetchTenantProfile } from "@/lib/identity";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";
import { domainLabel } from "@/lib/domain-labels";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const t = await getTranslations();
  const tenant = await resolveTenant();
  const session = await getSession();
  const token = await getAccessToken();
  if (!tenant || !session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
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
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("settings.title")}</h1>
          <p>{t("settings.profileUnavailable")}</p>
        </section>
      </main>
    );
  }
  const canEdit = session.permissions.includes("admin:manage");
  const isTenantAdmin = session.role === "tenant_admin";
  return (
    <>
      <main id="main-content" tabIndex={-1} className="shell">
        <header className="edition-head">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("settings.title")}</h1>
        </header>
        <CivicTabs
          label={t("settings.title")}
          tabs={[
            {
              id: "profile",
              label: t("settings.profileTitle"),
              content: (
                <section className="card">
                  <CivicSectionHeader
                    title={t("settings.profileTitle")}
                    description={t("settings.profileBody")}
                    actions={
                      <span className="badge">
                        {domainLabel(t, "role", session.role)}
                      </span>
                    }
                  />
                  <TenantProfileForm initialProfile={profile} canEdit={canEdit} />
                </section>
              ),
            },
            {
              id: "branding",
              label: t("settings.brandingTitle"),
              content: (
                <section className="card">
                  <CivicSectionHeader
                    title={t("settings.brandingTitle")}
                    description={t("settings.brandingBody")}
                  />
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
              ),
            },
            {
              id: "account",
              label: t("settings.mfaTitle"),
              content: (
                <div className="stack">
                  <section className="card">
                    <CivicSectionHeader title={t("settings.mfaTitle")} />
                    <MfaSettings initialEnabled={session.mfaEnabled} />
                  </section>
                  <section className="card">
                    <CivicSectionHeader title={t("settings.sessionsTitle")} />
                    <SessionsBoard />
                  </section>
                </div>
              ),
            },
            ...(isTenantAdmin
              ? [
                  {
                    id: "privacy",
                    label: t("settings.privacyTitle"),
                    content: (
                      <section className="card">
                        <CivicSectionHeader title={t("settings.privacyTitle")} />
                        <PrivacyBoard />
                      </section>
                    ),
                  },
                  {
                    id: "api-clients",
                    label: t("settings.apiClientsTitle"),
                    content: (
                      <section className="card">
                        <CivicSectionHeader title={t("settings.apiClientsTitle")} />
                        <ApiClientsBoard />
                      </section>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </main>
      <CivicMarginRail
        label={t("settings.title")}
        entries={[
          { label: t("dashboard.municipality"), value: tenant.name },
          { label: t("fields.role"), value: domainLabel(t, "role", session.role) },
          {
            label: t("settings.brandingTitle"),
            value: `v${tenant.branding.logoVersion}`,
          },
        ]}
      />
    </>
  );
}
