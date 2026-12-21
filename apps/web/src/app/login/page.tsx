import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LoginForm } from "@/components/login-form";
import { getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const t = await getTranslations();
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("errors.unknownMunicipalityBody")}</p>
        </section>
      </main>
    );
  }
  const session = await getSession();
  if (session) redirect("/workspace");
  return (
    <main id="main-content" tabIndex={-1} className="shell narrow login-page">
      <section className="card login-card" aria-labelledby="sign-in-heading">
        <p className="eyebrow">{t("common.municipalAdministration")}</p>
        <h1 id="sign-in-heading">{t("common.signIn")}</h1>
        <p className="muted">{t("login.body")}</p>
        <LoginForm />
      </section>
      <p className="login-back">
        <Link href="/">{t("login.backToPortal")}</Link>
      </p>
    </main>
  );
}
