import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { OpenDataWorkspace } from "@/components/open-data-workspace";
import {
  loadOpenDataLayers,
  loadStaffOpenDataDatasets,
} from "@/lib/open-data";
import { getAccessToken, getSession } from "@/lib/session";
import { resolveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function OpenDataWorkspacePage() {
  const t = await getTranslations();
  const tenant = await resolveTenant();
  if (!tenant) {
    return (
      <main id="main-content" tabIndex={-1} className="shell">
        <section className="card empty-state">
          <h1>{t("errors.unknownMunicipality")}</h1>
          <p>{t("errors.unknownMunicipalityBody")}</p>
        </section>
      </main>
    );
  }
  if (tenant.status !== "active") {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card empty-state">
          <h1>{t("errors.serviceUnavailable")}</h1>
          <p>{t("errors.serviceSuspended")}</p>
        </section>
      </main>
    );
  }
  const [session, token] = await Promise.all([getSession(), getAccessToken()]);
  if (!session || !token) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card">
          <p className="eyebrow">{tenant.name}</p>
          <h1>{t("openData.staffTitle")}</h1>
          <p>{t("openData.signInToManage")}</p>
          <Link className="button" href="/login">
            {t("common.signIn")}
          </Link>
        </section>
      </main>
    );
  }
  if (!session.permissions.includes("layers:read")) {
    return (
      <main id="main-content" tabIndex={-1} className="shell narrow">
        <section className="card" role="alert">
          <h1>{t("openData.staffTitle")}</h1>
          <p>{t("openData.permissionReadDenied")}</p>
        </section>
      </main>
    );
  }
  const [datasetResult, layerResult] = await Promise.all([
    loadStaffOpenDataDatasets(token),
    loadOpenDataLayers(token),
  ]);
  const unavailable =
    datasetResult.kind !== "ok" || layerResult.kind !== "ok";
  return (
    <main id="main-content" tabIndex={-1} className="shell">
      <header className="edition-head">
        <p className="eyebrow">{tenant.name}</p>
        <h1>{t("openData.staffTitle")}</h1>
        <p>{t("openData.staffBody")}</p>
      </header>
      <OpenDataWorkspace
        initialDatasets={datasetResult.kind === "ok" ? datasetResult.data.items : []}
        initialLayers={layerResult.kind === "ok" ? layerResult.data : []}
        initialPagination={
          datasetResult.kind === "ok"
            ? datasetResult.data.pagination
            : undefined
        }
        canWrite={session.permissions.includes("layers:write")}
        initialUnavailable={unavailable}
      />
    </main>
  );
}
