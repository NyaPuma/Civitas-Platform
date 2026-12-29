import { getTranslations } from "next-intl/server";

/** Explicit degraded state: an upstream failure is never shown as "empty". */
export async function DegradedNote() {
  const t = await getTranslations();
  return (
    <p className="degraded-note" role="alert">
      {t("errors.serviceUnavailable")}
    </p>
  );
}
